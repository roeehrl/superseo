/** The apps that the account sees, and what of them a check tries. */
import { z } from 'zod';
import type { CapabilityState, CheckResult, ConnectorContext, GrantedResource } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { tried, withToken } from '../google/sign-in.ts';
import { applications, readSignedIn, reportingHost, signIn } from './account.ts';
import { tryReports } from './reports.ts';
import { aboutReviews, reviewQuota } from './reviews.ts';

const appsSchema = z.object({
  apps: z
    .array(z.object({ packageName: z.string().min(1), displayName: z.string().default('') }))
    .default([]),
  nextPageToken: z.string().optional(),
});

/** https://developers.google.com/play/developer/reporting/reference/rest/v1beta1/apps/search */
export async function readApps(context: ConnectorContext, token: string | null): Promise<GrantedResource[]> {
  const { items } = await readPages<z.infer<typeof appsSchema>['apps'][number], string>({
    provider: 'google_play',
    most_pages: 20,
    async page(from) {
      const { body } = await context.http.send({
        url: `https://${reportingHost}/v1beta1/apps:search`,
        query: { pageSize: 1000, pageToken: from },
        ...withToken(token),
        answer: appsSchema,
      });
      return { items: body.apps, next: body.nextPageToken || null };
    },
  });
  return items
    .map((app) => ({ ref: app.packageName, name: app.displayName || app.packageName, kind: 'app' }))
    .sort((a, b) => (a.ref < b.ref ? -1 : 1));
}

export const apps = readSignedIn({
  args: z.strictObject({}),
  capability: 'vitals.read',
  async run(context) {
    const found = await readApps(context, null);
    return { apps: found.map(({ ref, name }) => ({ package_name: ref, name })) };
  },
});

/** What trying one app told: that it works, why it is refused, or nothing. */
type Tried = 'works' | { readonly refused: string } | null;

const refusalOf = (error: unknown): Tried => {
  if (!(error instanceof ConnectorError)) throw error;
  if (error.kind === 'forbidden') return { refused: error.message };
  // The hour of this app is spent: it was not tried, and the others may be.
  if (error.code === reviewQuota) return null;
  throw error;
};

/** For a call that is the very one that the work makes. */
async function triedItself(work: () => Promise<unknown>): Promise<Tried> {
  try {
    await work();
    return 'works';
  } catch (error) {
    if (error instanceof ConnectorError && error.kind === 'not_found') return { refused: error.message };
    return refusalOf(error);
  }
}

/**
 * For a call that only stands near the one that the work makes. A refusal of it is one. Any other answer says
 * nothing: Google does not document whether it looks at the permission first, or at what was asked.
 */
async function triedBeside(work: () => Promise<unknown>): Promise<Tried> {
  try {
    await work();
  } catch (error) {
    // What is not there is not found, not valid, or an edit that is gone.
    const saysNothing = ['not_found', 'invalid', 'in_progress'];
    if (error instanceof ConnectorError && saysNothing.includes(error.kind)) return null;
    return refusalOf(error);
  }
  return null;
}

/**
 * Permissions are given for each app, so each app is tried, and one that lacks it is named. Null, which
 * leaves the state as it was, when none is refused and not every one is known to work.
 */
async function ofEach(
  apps: readonly string[],
  known: readonly string[],
  work: (app: string) => Promise<Tried>,
): Promise<CapabilityState | null> {
  const lacking = new Map<string, string[]>();
  let isKnown = true;
  for (const app of apps) {
    const found = await work(app);
    if (found === null) isKnown = false;
    else if (found !== 'works') lacking.set(found.refused, [...(lacking.get(found.refused) ?? []), app]);
  }
  const reasons = [...known, ...[...lacking].map(([reason, of]) => `${of.join(', ')}: ${reason}`)];
  if (reasons.length > 0) return { state: 'refused', reason: reasons.join('. ') };
  return isKnown ? { state: 'works' } : null;
}

/**
 * Tries every app that the connection reads: those that a person chose, or all of them.
 *
 * It never opens an edit, which would end one that the same account has open: that of a release script, or
 * our own of a change that is being sent. So `listing.read` and the two permissions to write are said to be
 * refused when Google says so, and are never said to work: the first real call shows that.
 */
export async function check(context: ConnectorContext): Promise<CheckResult> {
  const { http, connection } = context;
  await signIn(context);
  let resources: GrantedResource[] | null = null;
  const vitals = await tried(async () => {
    resources = await readApps(context, null);
  });
  const reports = await tryReports(context);
  const seen = (resources ?? connection?.granted_resources ?? []).map(({ ref }) => ref);
  const chosen = connection?.selected_resources ?? [];
  const gone = resources === null ? [] : chosen.filter((ref) => !seen.includes(ref));
  const apps = (chosen.length > 0 ? chosen : seen).filter((ref) => !gone.includes(ref));
  const reasons =
    gone.length > 0
      ? [`The service account no longer sees ${gone.join(', ')}`]
      : apps.length === 0
        ? ['The service account sees no app. Invite it in Users and permissions of Play Console']
        : [];
  const about = (app: string) => `${applications}/${encodeURIComponent(app)}`;
  const reading = await ofEach(apps, reasons, (app) =>
    triedBeside(() => http.send({ url: `${about(app)}/tracks/production/releases`, answer: z.object({}) })),
  );
  const reviews = await ofEach(apps, reasons, (app) =>
    triedItself(() =>
      aboutReviews(context, app, 'read', () =>
        http.send({ url: `${about(app)}/reviews`, query: { maxResults: 1 }, answer: z.object({}) }),
      ),
    ),
  );
  const canWrite = connection?.can_write === true;
  // An edit and a review with the id 0 do not exist, so nothing is changed whatever Google makes of it.
  const changing = canWrite
    ? await ofEach(apps, reasons, (app) =>
        triedBeside(() =>
          http.send({
            method: 'PATCH',
            url: `${about(app)}/edits/0/listings/en-US`,
            json: {},
            repeat: 'safe',
            answer: 'nothing',
          }),
        ),
      )
    : null;
  const replying = canWrite
    ? await ofEach(apps, reasons, (app) =>
        triedBeside(() =>
          aboutReviews(context, app, 'reply', () =>
            http.send({
              method: 'POST',
              url: `${about(app)}/reviews/0:reply`,
              json: { replyText: '' },
              repeat: 'safe',
              answer: 'nothing',
            }),
          ),
        ),
      )
    : null;
  return {
    capabilities: {
      'vitals.read':
        vitals.state === 'works' && reasons.length > 0
          ? { state: 'refused', reason: reasons.join('. ') }
          : vitals,
      'reports.read': reports,
      ...(reading === null ? {} : { 'listing.read': reading }),
      ...(reviews === null ? {} : { 'reviews.read': reviews }),
      ...(changing === null ? {} : { 'listing.write': changing }),
      ...(replying === null ? {} : { 'reviews.reply': replying }),
    },
    quota_used: null,
    ...(resources === null ? {} : { resources }),
  };
}
