/**
 * Which addresses a session may open, and where it can start. Chapter 04 section 7.1, chapter 21 section
 * 14.1 and chapter 23 section 14. The engine derives both from the records: no caller names a host.
 */

import { refuse } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';
import { hostsForTask, isListed, neverOpened } from '@superseo/guardrails/browser';
import { autopostShape, type BrowserRule, browserRuleShape } from '@superseo/guardrails/shapes';
import type { ReadContext } from '../../context.ts';
import { readSwitches } from '../../pipeline/switches.ts';
import type { Brokers } from './brokers.ts';
import { type Scene, sceneOfSession } from './captures.ts';
import type { SessionRow } from './records.ts';
import { profilesOf, readFleet, whereSignedIn } from './where.ts';

export const googleSsoOrigin = 'https://accounts.google.com';
export const googleSsoAddresses = [
  'https://accounts.google.com',
  'https://accounts.youtube.com',
  'https://apis.google.com',
] as const;
export const googleSsoHosts: ReadonlySet<string> = new Set([
  'accounts.google.com',
  'accounts.youtube.com',
  'apis.google.com',
]);

/** Extra OAuth hosts needed when an account uses Google SSO via vault or an existing profile. */
export async function ssoAddressesForAccount(
  trx: Trx,
  orgId: string,
  accountId: string | null,
): Promise<string[]> {
  if (accountId === null) return [];
  const vault = await trx
    .selectFrom('vault_entries')
    .select('id')
    .where('org_id', '=', orgId)
    .where('account_id', '=', accountId)
    .where((eb) => eb.fn('lower', ['origin']), '=', googleSsoOrigin)
    .limit(1)
    .executeTakeFirst();
  if (vault !== undefined) return [...googleSsoAddresses];
  const profiles = await trx
    .selectFrom('browser_profiles')
    .select('signed_in_origins')
    .where('org_id', '=', orgId)
    .where('account_id', '=', accountId)
    .execute();
  const hasGoogleOrigin = profiles.some(({ signed_in_origins }) =>
    signed_in_origins.some((origin) => origin.toLowerCase() === googleSsoOrigin),
  );
  return hasGoogleOrigin ? [...googleSsoAddresses] : [];
}

export interface BrowserPlace {
  /** The entry of the rulebook. Null: the demo workspace that a scene is recorded in, which is no place there. */
  readonly id: string | null;
  readonly name: string;
  readonly url: string | null;
  readonly hosts: readonly string[];
  readonly rule: BrowserRule;
  readonly scene?: Scene;
}
/** One that the rulebook has. */
export type ListedPlace = BrowserPlace & { readonly id: string };

/** The places of the rulebook, with their browser rule. A rule that cannot be read allows nothing. */
export async function readPlaces(
  ctx: Pick<ReadContext, 'trx'> & { readonly orgId?: string },
  ids: readonly (string | null)[],
): Promise<ListedPlace[]> {
  const named = [...new Set(ids.filter((id) => id !== null))];
  if (named.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'name', 'url', 'hosts', 'network', 'is_network', 'post_route', 'browser_rule'])
    .where('id', 'in', named)
    .execute();
  const orgOverrides = new Map<
    string,
    { post_route: string | null; reply_route: string | null; autopost: unknown }
  >();
  const networkOverrides = new Map<
    string,
    { post_route: string | null; reply_route: string | null; autopost: unknown }
  >();
  if (ctx.orgId !== undefined) {
    const networks = [...new Set(rows.filter((row) => !row.is_network).map((row) => row.network))];
    const overrideRows = await ctx.trx
      .selectFrom('org_venue_overrides as own')
      .innerJoin('venues as v', 'v.id', 'own.venue_id')
      .select([
        'own.venue_id',
        'own.post_route',
        'own.reply_route',
        'own.autopost',
        'v.network',
        'v.is_network',
      ])
      .where('own.org_id', '=', ctx.orgId)
      .where((eb) =>
        eb.or([
          eb('own.venue_id', 'in', named),
          ...(networks.length === 0
            ? []
            : [eb.and([eb('v.is_network', '=', true), eb('v.network', 'in', networks)])]),
        ]),
      )
      .execute();
    for (const row of overrideRows) {
      orgOverrides.set(row.venue_id, row);
      if (row.is_network) networkOverrides.set(row.network, row);
    }
  }
  const hasAutopost = (value: unknown): boolean =>
    Object.keys(autopostShape.catch({}).parse(value ?? {})).length > 0;
  return rows.map(({ browser_rule, network, is_network, post_route, ...venue }) => {
    const parsed = browserRuleShape.catch(browserRuleShape.parse({})).parse(browser_rule);
    const own = orgOverrides.get(venue.id);
    const parent = is_network ? undefined : networkOverrides.get(network);
    const allowWrite =
      parsed.may_write ||
      post_route === 'browser' ||
      own?.post_route === 'browser' ||
      own?.reply_route === 'browser' ||
      parent?.post_route === 'browser' ||
      parent?.reply_route === 'browser' ||
      hasAutopost(own?.autopost) ||
      hasAutopost(parent?.autopost);
    return {
      id: venue.id,
      name: venue.name,
      url: venue.url,
      hosts: venue.hosts,
      rule: allowWrite ? { ...parsed, may_write: true } : parsed,
    };
  });
}

export const hostsOf = (place: BrowserPlace): string[] =>
  hostsForTask({
    venue_hosts: place.hosts,
    rule: place.rule,
    addresses: place.url === null ? [] : [place.url],
  });

/**
 * The site of the demo data, for a session that records a scene (chapter 11 section 5.5). The plan of the scene is what
 * lets the browser press and type there: `textWasApproved` holds each value to its steps.
 */
async function placeOfScene(ctx: ReadContext, session: SessionRow): Promise<BrowserPlace | undefined> {
  const scene = await sceneOfSession(ctx, session);
  if (scene === undefined) return undefined;
  const hosts = hostsForTask({ venue_hosts: [], rule: { hosts: [] }, addresses: [scene.address] });
  const rule = browserRuleShape.parse({ may_write: true });
  return { id: null, name: 'the demo workspace', url: scene.address, hosts, rule, scene };
}

/** The place that a page of a session belongs to: that of its task first, then that of its account. */
export async function placeOfPage(
  ctx: ReadContext,
  session: SessionRow,
  address: string,
): Promise<BrowserPlace | undefined> {
  const { trx, orgId } = ctx;
  const task =
    session.task_id === null
      ? undefined
      : await trx
          .selectFrom('tasks')
          .select('venue_id')
          .where('org_id', '=', orgId)
          .where('id', '=', session.task_id)
          .executeTakeFirst();
  const approval =
    session.approval_id === null
      ? undefined
      : await trx
          .selectFrom('approvals')
          .select('venue_id')
          .where('org_id', '=', orgId)
          .where('id', '=', session.approval_id)
          .executeTakeFirst();
  const account =
    session.account_id === null
      ? undefined
      : await trx
          .selectFrom('accounts')
          .select('venue_id')
          .where('org_id', '=', orgId)
          .where('id', '=', session.account_id)
          .executeTakeFirst();
  const ids = [task?.venue_id ?? null, approval?.venue_id ?? null, account?.venue_id ?? null];
  const listed = await readPlaces(ctx, ids);
  const host = URL.parse(address)?.hostname.toLowerCase() ?? '';
  const places = ids.every((id) => id === null)
    ? [await placeOfScene(ctx, session)]
    : ids.map((id) => listed.find((place) => place.id === id));
  return places.find((place) => place !== undefined && isListed(host, hostsOf(place)));
}

/** The list of a new session. Refused when it is empty, or when it has what no session may open. */
export function allowList(
  places: readonly BrowserPlace[],
  addresses: readonly string[],
  platformHosts: readonly string[],
): string[] {
  const hosts = [
    ...new Set([
      ...places.flatMap(hostsOf),
      ...hostsForTask({ venue_hosts: [], rule: { hosts: [] }, addresses }),
    ]),
  ];
  if (hosts.length === 0) {
    throw refuse.guardrail(
      'allow_list',
      'Neither the task nor its place names a site, so the session could open nothing. Name the task or the place.',
      { operation: 'venue.get' },
    );
  }
  for (const host of hosts) {
    const answer = neverOpened(`https://${host.replace(/^\*\./, '')}/`, platformHosts);
    if (!answer.ok) throw refuse.guardrail('allow_list', `${host}: ${answer.reason}.`);
  }
  return hosts;
}

export type WaitsFor = 'account' | 'runner' | 'cloud_slot' | 'switch' | 'start_after';

/**
 * The cloud broker runs at most two sessions at once, signed-in and open-web together (25 section 2). It says
 * itself how many it takes, and this stands until it did.
 */
export const cloudSlots = 2;

/** The broker's own number, where the port knows the brokers. */
async function slotsNow(ctx: ReadContext): Promise<number> {
  const { brokers } = ctx.browser as ReadContext['browser'] & { readonly brokers?: Pick<Brokers, 'find'> };
  return (await brokers?.find('cloud'))?.sessions_most ?? cloudSlots;
}

/** The broker counts the sessions of everybody. Here only the organization's own are seen. */
async function cloudIsFull(ctx: ReadContext): Promise<boolean> {
  const { count } = await ctx.trx
    .selectFrom('browser_sessions')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('org_id', '=', ctx.orgId)
    .where('place', '=', 'cloud')
    .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
    .executeTakeFirstOrThrow();
  return Number(count) >= (await slotsNow(ctx));
}

/** What a session on the open web waits for. It always runs in the cloud. */
export const openWebWaitsFor = async (ctx: ReadContext): Promise<WaitsFor | null> =>
  (await cloudIsFull(ctx)) ? 'cloud_slot' : null;

export interface AccountToOpen {
  readonly id: string;
  readonly runs_on: string;
}

/** The switches that are on for the organization, those of the platform with them. */
export const switchesOf = (ctx: ReadContext) => readSwitches(ctx.trx, ctx.orgId);

/** Another session of the account that has not ended. Its lock holds across both places. */
export async function sessionOfAccount(ctx: ReadContext, accountId: string): Promise<SessionRow | undefined> {
  return ctx.trx
    .selectFrom('browser_sessions')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', accountId)
    .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
    .executeTakeFirst();
}

/**
 * What a signed-in session waits for, by the account's `runs_on` and the sign-ins that are ready. With no
 * sign-in in any place that the account may run in, it could never start, and that is refused.
 */
export async function signedInWaitsFor(
  ctx: ReadContext,
  account: AccountToOpen,
  cloudIsOn: boolean,
): Promise<{ waits_for: WaitsFor | null; runner_offline_since: Date | null }> {
  const profiles = await profilesOf(ctx.trx, ctx.orgId, account.id);
  const fleet = await readFleet(ctx.trx);
  const where = whereSignedIn({ runs_on: account.runs_on, cloudIsOn, profiles, fleet, now: ctx.now });
  switch (where.is) {
    case 'runner':
      return { waits_for: null, runner_offline_since: null };
    case 'cloud':
      return { waits_for: (await cloudIsFull(ctx)) ? 'cloud_slot' : null, runner_offline_since: where.since };
    case 'waits':
      return { waits_for: 'runner', runner_offline_since: where.since };
    case 'switched_off':
      throw refuse.paused(
        'Signed-in sessions in the cloud are off for this organization, and the account is signed in there alone. A person signs in on a runner, with `sign_in_at`.',
        { operation: 'runner.list' },
      );
    case 'nowhere':
      throw refuse.state(
        'signed out',
        'The account has no sign-in in a place where it may run. A person signs in first, with `sign_in_at`.',
        'browser.session_open',
      );
  }
}
