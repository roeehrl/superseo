/**
 * The sign-in of an account in one place: when it is ready, when it is lost, and the task by which a person
 * renews it. Chapter 21 section 14.1 and chapter 24 section 10.
 */
import { randomBytes } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { isListed } from '@superseo/guardrails/browser';
import type { ReadContext, WriteContext } from '../../context.ts';
import { raiseTask } from '../machines/raise-task.ts';
import { deskOf, follow } from '../release/desk.ts';
import { lookAtSignIn } from './door.ts';
import { googleSsoHosts, hostsOf, readPlaces } from './places.ts';
import type { HandoffRow, SessionRow } from './records.ts';

/** Nothing goes to a runner that is not the organization's, or that the platform gives no work. */
export async function needsRunner(ctx: ReadContext, id: string) {
  const runner = await ctx.trx
    .selectFrom('runners')
    .select(['state', 'refused_at', 'online_since', 'sealing_key'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (runner === undefined) throw refuse.notFound('runner');
  if (runner.state !== 'enrolled') {
    throw refuse.state(runner.state, 'Only an enrolled runner opens a browser.', 'runner.enroll_start');
  }
  if (runner.refused_at !== null) {
    throw refuse.state('refused', 'This runner opens nothing more. Update it first.', 'runner.get');
  }
  return runner;
}

/** An account set to "Runner only" has no sign-in state on the server (24 section 10). */
export function mayLiveInCloud(account: { readonly runs_on: string }): void {
  if (account.runs_on !== 'runner_only') return;
  throw refuse.state(
    'runner only',
    'This account keeps nothing in the cloud. Name one of your runners, or change where it runs.',
    'account.update',
  );
}

const signInKind = 'communities.account_setup';
/** What a new task and the return of a sign-in both name. */
const signInTask = (profileId: string) =>
  ({ kind: signInKind, record: { kind: 'browser_profile', id: profileId } }) as const;

function openSignInTasks(
  trx: Trx,
  orgId: string,
  record: { readonly kind: 'browser_profile' | 'account'; readonly id: string },
) {
  return trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', orgId)
    .where('kind', '=', signInKind)
    .where('record_kind', '=', record.kind)
    .where('record_id', '=', record.id)
    .where('state', '=', 'needs_person')
    .execute();
}

const asksFor = {
  sign_in: 'The page still asks for the sign-in.',
  captcha: 'The page still shows a check that a person passes.',
  code: 'The page still asks for a code.',
  device_approval: 'The page still waits for a yes on another device.',
  passkey: 'The page still asks for a passkey.',
} as const;

/**
 * A sign-in counts when the page shows it (24 section 10). A person who hands back too early keeps the keyboard and
 * reads why. Where the page tells nothing, their word counts: they hand it back a second time from the same page.
 */
async function mustBeSignedIn(ctx: WriteContext, sessionId: string): Promise<void> {
  const seen = await lookAtSignIn(ctx, sessionId);
  if (seen === null || seen.shows === 'signed_in') return;
  if (seen.shows === 'asks') {
    throw refuse.state(
      'not signed in',
      `${asksFor[seen.wall ?? 'sign_in']} Finish it there, and then hand the session back.`,
      'browser.handoff_return',
    );
  }
  if (seen.is_same_page) return;
  throw refuse.state(
    'perhaps not signed in',
    'The page still offers a sign-in. Look whether the account is signed in. If it is, hand the session back once more.',
    'browser.handoff_return',
  );
}

/**
 * The person signed in and handed the session back. A cloud profile gets the name of its file and a key of its
 * own, wrapped with the organization's data key: the broker writes the cookies there when the session closes.
 */
export async function finishSignIn(
  ctx: WriteContext,
  session: SessionRow,
  handoff: HandoffRow,
): Promise<void> {
  if (session.kind !== 'sign_in' || session.profile_id === null) return;
  const { trx, orgId } = ctx;
  const profile = await trx
    .selectFrom('browser_profiles')
    .select(['id', 'place', 'state', 'file_key', 'signed_in_origins'])
    .where('org_id', '=', orgId)
    .where('id', '=', session.profile_id)
    .forUpdate()
    .executeTakeFirst();
  if (profile?.state !== 'signing_in') return;
  await mustBeSignedIn(ctx, session.id);
  const account =
    session.account_id === null
      ? undefined
      : await trx
          .selectFrom('accounts')
          .select('venue_id')
          .where('org_id', '=', orgId)
          .where('id', '=', session.account_id)
          .executeTakeFirst();
  const venueHosts =
    account === undefined ? [] : (await readPlaces(ctx, [account.venue_id])).flatMap(hostsOf);
  // A host such as `*.forum.example` stays as it is: a write anywhere under it is one in a signed-in scope.
  // Auxiliary Google SSO hosts stay out of `signed_in_origins` unless the account's own venue lists them.
  const sites = session.allow_list
    .filter((host) => {
      const normalized = host.trim().toLowerCase().replace(/\.$/, '');
      if (!googleSsoHosts.has(normalized)) return true;
      return isListed(normalized, venueHosts);
    })
    .map((host) => `https://${host}`);
  const file =
    profile.place === 'cloud' && profile.file_key === null
      ? {
          file_key: `${orgId}/${profile.id}`,
          wrapped_key: await ctx.secrets.seal(
            ctx.port,
            { table: 'browser_profiles', id: profile.id },
            randomBytes(32),
          ),
        }
      : {};
  await ctx.transition({
    table: 'browser_profiles',
    id: profile.id,
    from: ['signing_in'],
    to: 'ready',
    set: {
      ...file,
      state_reason: null,
      signed_in_origins: [
        ...new Set([
          ...profile.signed_in_origins,
          ...sites,
          ...(handoff.origin === null ? [] : [handoff.origin]),
        ]),
      ],
    },
  });
  // The tasks that asked for this sign-in, by the profile or, where the profile was gone, by its account.
  const waiting = [
    ...(await openSignInTasks(trx, orgId, signInTask(profile.id).record)),
    ...(session.account_id === null
      ? []
      : await openSignInTasks(trx, orgId, { kind: 'account', id: session.account_id })),
  ];
  for (const { id } of waiting) {
    await follow(deskOf(ctx), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
  }
}

/**
 * A sign-in that ends before the person finished it. A profile that was never signed in is removed, as the
 * timer of a hand-off that lapses does it.
 */
export async function leaveSignIn(ctx: WriteContext, profileId: string | null, reason: string) {
  if (profileId === null) return;
  const profile = await ctx.trx
    .selectFrom('browser_profiles')
    .select('signed_in_at')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', profileId)
    .where('state', '=', 'signing_in')
    .forUpdate()
    .executeTakeFirst();
  if (profile === undefined) return;
  if (profile.signed_in_at === null) {
    await ctx.trx
      .deleteFrom('browser_profiles')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', profileId)
      .execute();
    return;
  }
  await follow(deskOf(ctx), 'browser_profiles', profileId, {
    from: ['signing_in'],
    to: 'needs_sign_in',
    set: { state_reason: reason },
  });
}

/**
 * The task by which a person signs in again (04 section 7.1), one while it is open. It is the product's that
 * uses the account, or the oldest one's. Null where there is no product. For the broker too, when a session
 * finds itself signed out.
 */
export async function raiseSignIn(
  call: PortCall<Trx>,
  profileId: string,
  reason: string,
): Promise<string | null> {
  const orgId = call.orgId ?? '';
  const waiting = await openSignInTasks(call.trx, orgId, signInTask(profileId).record);
  if (waiting[0] !== undefined) return waiting[0].id;
  const profile = await call.trx
    .selectFrom('browser_profiles as profile')
    .innerJoin('accounts as account', (join) =>
      join.onRef('account.id', '=', 'profile.account_id').onRef('account.org_id', '=', 'profile.org_id'),
    )
    .select(['account.id', 'account.handle'])
    .where('profile.org_id', '=', orgId)
    .where('profile.id', '=', profileId)
    .executeTakeFirst();
  if (profile === undefined) return null;
  const product = await call.trx
    .selectFrom('products')
    .select('products.id')
    .where('products.org_id', '=', orgId)
    .where('products.state', '<>', 'archived')
    .orderBy(
      (eb) =>
        eb.exists(
          eb
            .selectFrom('product_venues')
            .select('product_venues.id')
            .whereRef('product_venues.org_id', '=', 'products.org_id')
            .whereRef('product_venues.product_id', '=', 'products.id')
            .where('product_venues.account_id', '=', profile.id),
        ),
      'desc',
    )
    .orderBy('products.created_at')
    .limit(1)
    .executeTakeFirst();
  if (product === undefined) return null;
  return raiseTask(call, {
    product_id: product.id,
    title: `Sign in again as ${profile.handle}`,
    reason,
    ...signInTask(profileId),
  });
}
