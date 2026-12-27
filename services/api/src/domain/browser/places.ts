/**
 * Which addresses a session may open, and where it can start. Chapter 04 section 7.1, chapter 21 section
 * 14.1 and chapter 23 section 14. The engine derives both from the records: no caller names a host.
 */

import { type RunsOn, sessionPlace } from '@superseo/api-contract/manifest/machines/browser_session';
import { timer } from '@superseo/api-contract/manifest/timers';
import { refuse } from '@superseo/api-contract/ops';
import { hostsForTask, isListed, neverOpened } from '@superseo/guardrails/browser';
import { type BrowserRule, browserRuleShape } from '@superseo/guardrails/shapes';
import type { ReadContext } from '../../context.ts';
import { readSwitches } from '../../pipeline/switches.ts';
import type { SessionRow } from './records.ts';

export interface BrowserPlace {
  readonly id: string;
  readonly name: string;
  readonly url: string | null;
  readonly hosts: readonly string[];
  readonly rule: BrowserRule;
}

/** The places of the rulebook, with their browser rule. A rule that cannot be read allows nothing. */
export async function readPlaces(ctx: ReadContext, ids: readonly (string | null)[]): Promise<BrowserPlace[]> {
  const named = [...new Set(ids.filter((id) => id !== null))];
  if (named.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'name', 'url', 'hosts', 'browser_rule'])
    .where('id', 'in', named)
    .execute();
  return rows.map(({ browser_rule, ...venue }) => ({
    ...venue,
    rule: browserRuleShape.catch(browserRuleShape.parse({})).parse(browser_rule),
  }));
}

export const hostsOf = (place: BrowserPlace): string[] =>
  hostsForTask({
    venue_hosts: place.hosts,
    rule: place.rule,
    addresses: place.url === null ? [] : [place.url],
  });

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
  const places = await readPlaces(ctx, ids);
  const host = URL.parse(address)?.hostname.toLowerCase() ?? '';
  return ids
    .map((id) => places.find((place) => place.id === id))
    .find((place) => place !== undefined && isListed(host, hostsOf(place)));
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

/** The cloud broker runs at most two sessions at once, signed-in and open-web together (25 section 2). */
const cloudSlots = 2;

/** The broker counts the sessions of everybody. Here only the organization's own are seen. */
async function cloudIsFull(ctx: ReadContext): Promise<boolean> {
  const { count } = await ctx.trx
    .selectFrom('browser_sessions')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('org_id', '=', ctx.orgId)
    .where('place', '=', 'cloud')
    .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
    .executeTakeFirstOrThrow();
  return Number(count) >= cloudSlots;
}

/** What a session on the open web waits for. It always runs in the cloud. */
export const openWebWaitsFor = async (ctx: ReadContext): Promise<WaitsFor | null> =>
  (await cloudIsFull(ctx)) ? 'cloud_slot' : null;

export interface AccountToOpen {
  readonly id: string;
  readonly runs_on: string;
}

/**
 * Where the account may run now. While the platform's switch is off "every account behaves as `runner_only`"
 * (04 section 7.1), whatever it is set to.
 */
export const effectiveRunsOn = (runs_on: string, cloudIsOn: boolean): RunsOn =>
  cloudIsOn ? (runs_on as RunsOn) : 'runner_only';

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
  const profiles = await ctx.trx
    .selectFrom('browser_profiles as profile')
    .leftJoin('runners as runner', (join) =>
      join.onRef('runner.id', '=', 'profile.runner_id').onRef('runner.org_id', '=', 'profile.org_id'),
    )
    .select([
      'profile.place',
      'runner.state',
      'runner.refused_at',
      'runner.online_since',
      'runner.offline_since',
    ])
    .where('profile.org_id', '=', ctx.orgId)
    .where('profile.account_id', '=', account.id)
    .where('profile.state', '=', 'ready')
    .execute();
  const runs_on = effectiveRunsOn(account.runs_on, cloudIsOn);
  const mayUse = (place: 'cloud' | 'runner') =>
    runs_on === 'runner_first' || runs_on === (place === 'cloud' ? 'cloud_only' : 'runner_only');
  const cloud = mayUse('cloud') && profiles.some(({ place }) => place === 'cloud');
  const runners = mayUse('runner')
    ? profiles.filter(
        ({ place, state, refused_at }) => place === 'runner' && state === 'enrolled' && refused_at === null,
      )
    : [];
  if (!cloud && runners.length === 0) {
    if (!cloudIsOn && profiles.some(({ place }) => place === 'cloud')) {
      throw refuse.paused(
        'Signed-in sessions in the cloud are off for this organization, and the account is signed in there alone. A person signs in on a runner, with `sign_in_at`.',
        { operation: 'runner.list' },
      );
    }
    throw refuse.state(
      'signed out',
      'The account has no sign-in in a place where it may run. A person signs in first, with `sign_in_at`.',
      'browser.session_open',
    );
  }
  const waits = (waits_for: WaitsFor | null, runner_offline_since: Date | null = null) => ({
    waits_for,
    runner_offline_since,
  });
  const inCloud = async () => waits((await cloudIsFull(ctx)) ? 'cloud_slot' : null);
  if (runners.length === 0) return inCloud();
  if (runners.some(({ online_since }) => online_since !== null)) return waits(null);

  // One that was never heard of has been away for longer than any wait.
  const last = Math.max(...runners.map(({ offline_since }) => offline_since?.getTime() ?? 0));
  const since = last === 0 ? null : new Date(last);
  const patience = (timer('runner_offline').lasts?.counts[0] ?? 0) * 60_000;
  const isAway = ctx.now.getTime() - last >= patience;
  const { order } = sessionPlace(runs_on)[isAway ? 'runner_offline' : 'runner_online'];
  if (order[0] === 'cloud' && cloud) {
    const { waits_for } = await inCloud();
    return waits(waits_for, since);
  }
  return waits('runner', since);
}
