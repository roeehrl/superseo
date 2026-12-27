/** An account's sign-ins, with what the last 28 days say about each. 04 section 7.1 and 18b section 3.2. */
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import type { BrowserProfiles, Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { byId, liveStates, runnersOf } from './records.ts';

export type ProfileRow = Selectable<BrowserProfiles>;
export type ProfileShown = Wire<MainData<'browser.profile_list'>['items'][number]>;

/** A cloud profile that is challenged in more of its sessions than this does better on a runner. Assumed. */
const challengedTooOften = 0.3;

export async function findProfile(ctx: ReadContext, id: string, lock = false): Promise<ProfileRow> {
  let query = ctx.trx
    .selectFrom('browser_profiles')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const profile = await query.executeTakeFirst();
  if (profile === undefined) throw refuse.notFound('browser profile');
  return profile;
}

interface Used {
  id: string;
  sessions: number;
  challenged: number;
  codes_entered: number;
  live_id: string | null;
}

/** Counted by the account and the place, because a session keeps both when its profile is made anew. */
async function usedOf({ trx, orgId, now }: ReadContext, ids: readonly string[]) {
  const { rows } = await sql<Used>`
    select p.id,
      count(s.id) filter (where s.starting_at > ${now}::timestamptz - interval '28 days')::integer as sessions,
      count(s.id) filter (where s.starting_at > ${now}::timestamptz - interval '28 days'
        and s.challenge_count > 0)::integer as challenged,
      coalesce(sum(s.codes_from_authenticator + s.codes_from_mailbox)
        filter (where s.starting_at > ${now}::timestamptz - interval '28 days'), 0)::integer as codes_entered,
      (array_agg(s.id) filter (where s.state = any (${[...liveStates]}::text[])))[1] as live_id
    from browser_profiles p
    left join browser_sessions s on s.org_id = p.org_id and s.account_id = p.account_id
      and s.place = p.place and s.runner_id is not distinct from p.runner_id
    where p.org_id = ${orgId} and p.id = any (${[...ids]}::uuid[])
    group by p.id`.execute(trx);
  return byId(rows);
}

/** The session that holds the profile now, or null. */
export const inUse = async (ctx: ReadContext, id: string): Promise<string | null> =>
  (await usedOf(ctx, [id])).get(id)?.live_id ?? null;

export async function showProfiles(
  ctx: ReadContext,
  rows: readonly ProfileRow[],
): Promise<(row: ProfileRow) => ProfileShown> {
  const used = await usedOf(
    ctx,
    rows.map(({ id }) => id),
  );
  const accounts = byId(
    rows.length === 0
      ? []
      : await ctx.trx
          .selectFrom('accounts')
          .select(['id', 'handle', 'label', 'runs_on'])
          .where('org_id', '=', ctx.orgId)
          .where(
            'id',
            'in',
            rows.map(({ account_id }) => account_id),
          )
          .execute(),
  );
  const runners = await runnersOf(
    ctx,
    rows.map(({ runner_id }) => runner_id),
  );
  const named = await actorsOf(
    ctx,
    rows.map(({ signed_in_by }) => ({ by: signed_in_by })),
  );
  return (row) => {
    const account = accounts.get(row.account_id);
    if (account === undefined) throw new Error('A profile belongs to an account');
    const { runs_on, ...accountRef } = account;
    const { sessions = 0, challenged = 0, codes_entered = 0, live_id = null } = used.get(row.id) ?? {};
    const share = sessions === 0 ? null : challenged / sessions;
    return {
      id: row.id,
      account: accountRef,
      place: row.place as ProfileShown['place'],
      runner: runners.get(row.runner_id ?? '') ?? null,
      state: row.state as ProfileShown['state'],
      state_reason: row.state_reason,
      state_at: row.state_at,
      signed_in_origins: row.signed_in_origins,
      signed_in_at: row.signed_in_at,
      signed_in_by: named({ by: row.signed_in_by }),
      last_used_at: row.last_used_at,
      kept_alive_at: row.kept_alive_at,
      sign_in_ends_at: row.sign_in_ends_at,
      runs_on: runs_on as ProfileShown['runs_on'],
      session_id: live_id,
      last_28_days: {
        sessions,
        challenged,
        challenged_percent: share === null ? null : Math.round(share * 1000) / 10,
        codes_entered,
      },
      suggestion:
        row.place === 'cloud' && runs_on !== 'runner_only' && share !== null && share > challengedTooOften
          ? 'runner_only'
          : null,
    };
  };
}

/**
 * Which of the profiles that a machine says it holds have to go from it: the organization has no such row there
 * any more, or its sign-in is void, or it was reset and nothing was written since. The mark of a reset stays
 * whatever the state becomes, so a sign-in that was asked for while the machine was off does not keep the old
 * cookies. A profile whose session is live is being made just now, and is left alone. Null: the cloud broker,
 * which serves everybody.
 */
export async function profilesToForget(
  trx: Trx,
  machine: { readonly orgId: string; readonly runnerId: string } | null,
  held: readonly string[],
): Promise<string[]> {
  if (held.length === 0) return [];
  if (machine === null) {
    const { rows } = await sql<{ id: string }>`
      select id from app.cloud_profiles_to_forget(${[...held]}::uuid[]) as gone (id)`.execute(trx);
    return rows.map(({ id }) => id);
  }
  const { rows } = await sql<{ id: string }>`
    select p.id from browser_profiles p
    where p.org_id = ${machine.orgId} and p.runner_id = ${machine.runnerId}
      and p.id = any (${[...held]}::uuid[])
      and p.state <> 'needs_sign_in'
      and (p.reset_revision = 0 or p.revision > p.reset_revision or exists (
        select from browser_sessions s where s.org_id = p.org_id and s.profile_id = p.id
          and s.state = any (${[...liveStates]}::text[])))`.execute(trx);
  const kept = new Set(rows.map(({ id }) => id));
  return held.filter((id) => !kept.has(id));
}
