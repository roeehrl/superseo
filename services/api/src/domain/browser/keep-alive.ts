/**
 * The short visits that keep a sign-in alive: "the broker makes a short visit before a sign-in would lapse, so that
 * sites ask less often" (21 section 14, 28 section 5). `keep_alive_due_at` of a profile says when. The job
 * `browser.keep_alive` queues the session here, and from then on it is one like any other, with no write.
 */
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { allowList, readPlaces, ssoAddressesForAccount } from './places.ts';

const hour = 60 * 60_000;
/** Two visits to one site are never closer together than this. */
export const visitsApartMs = 24 * hour;

/** When a visit that came to nothing is made again: before the sign-in ends, and no sooner than in an hour. */
export function nextTry(now: Date, signInEndsAt: Date | null): Date {
  const left = signInEndsAt === null ? visitsApartMs : (signInEndsAt.getTime() - now.getTime()) / 2;
  return new Date(now.getTime() + Math.min(Math.max(left, hour), visitsApartMs));
}

export interface Visiting {
  readonly call: PortCall<Trx>;
  readonly machines: MachinePort<Trx>;
  /** The platform's own hosts: `platform_hosts` of the port `browser`. */
  readonly platform_hosts: readonly string[];
}

/**
 * Queues a visit for each sign-in of the account that is due, in the place of that sign-in. It answers the ids of
 * the new sessions. A second run finds nothing: the time of each has moved on to the next try, and a visit that
 * goes well moves it further, to the end that the site then gives the sign-in.
 */
export async function queueKeepAlive(
  { call, machines, platform_hosts }: Visiting,
  accountId: string,
): Promise<string[]> {
  const { trx, clock, ids } = call;
  const org_id = call.orgId ?? '';
  const now = clock.now();
  const account = await trx
    .selectFrom('accounts')
    .select(['handle', 'venue_id'])
    .where('org_id', '=', org_id)
    .where('id', '=', accountId)
    .where('removed_at', 'is', null)
    // Nothing is done as an account that a person paused (04 section 7.1).
    .where('paused_at', 'is', null)
    .executeTakeFirst();
  if (account === undefined) return [];
  const due = await trx
    .selectFrom('browser_profiles')
    .select(['id', 'signed_in_origins', 'sign_in_ends_at'])
    .where('org_id', '=', org_id)
    .where('account_id', '=', accountId)
    .where('state', '=', 'ready')
    .where('keep_alive_due_at', '<=', now)
    .orderBy('id')
    .forUpdate()
    .execute();
  const places = due.length === 0 ? [] : await readPlaces({ trx }, [account.venue_id]);
  const ssoAddresses = due.length === 0 ? [] : await ssoAddressesForAccount(trx, org_id, accountId);
  const made: string[] = [];
  for (const profile of due) {
    await trx
      .updateTable('browser_profiles')
      .set({ keep_alive_due_at: nextTry(now, profile.sign_in_ends_at) })
      .where('org_id', '=', org_id)
      .where('id', '=', profile.id)
      .execute();
    // One that waits for its machine still, or runs, is that visit. So is any other session of this profile.
    const has = await trx
      .selectFrom('browser_sessions')
      .select('id')
      .where('org_id', '=', org_id)
      .where('profile_id', '=', profile.id)
      .where('state', 'in', ['queued', 'starting', 'running', 'handoff', 'closing'])
      .limit(1)
      .executeTakeFirst();
    if (has !== undefined) continue;
    const id = ids.next();
    await trx
      .insertInto('browser_sessions')
      .values({
        id,
        org_id,
        kind: 'keep_alive',
        account_id: accountId,
        profile_id: profile.id,
        goal: `Keep the sign-in of ${account.handle} alive`,
        allow_list: allowList(places, [...profile.signed_in_origins, ...ssoAddresses], platform_hosts),
        queued_at: now,
      })
      .execute();
    await machines.created(call, { table: 'browser_sessions', id, state: 'queued', product_id: null });
    made.push(id);
  }
  return made;
}
