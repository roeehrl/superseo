/** An account as the operations of every group answer it. Chapter 18b section 3.2, chapter 27 section 6. */
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import { accountSeenSchema } from '@superseo/api-contract/ops/main/account';
import { sql } from 'kysely';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { showProfiles } from '../browser/profiles.ts';
import { showSessions } from '../browser/records.ts';
import { groupBy } from '../metrics/groups.ts';
import { codeMailboxesForOwner, codeSenderForVenue } from './code-source.ts';
import { type AccountRow, pacesOf } from './pace.ts';
import { newestPlacements } from './placements.ts';

export type ShownAccount = Wire<MainData<'account.list'>['items'][number]>;
type FullAccount = Wire<MainData<'account.get'>>;

const mostBeside = 20;
const mostHistory = 100;

/** The account by its id, held for the change when `lock` is set. One that was removed is found too. */
export async function findAccount(
  ctx: Pick<ReadContext, 'trx' | 'orgId'>,
  id: string,
  lock = false,
): Promise<AccountRow> {
  const query = ctx.trx
    .selectFrom('accounts')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  const account = await (lock ? query.forUpdate() : query).executeTakeFirst();
  if (account === undefined) throw refuse.notFound('account');
  return account;
}

/** For a change of an account that is still in use. */
export function mustBeKept(account: Pick<AccountRow, 'removed_at'>): void {
  if (account.removed_at !== null)
    throw refuse.state('removed', 'Add it again to go on with it.', 'account.add');
}

/** Without the accounts that a place of another product names, and none of this one. */
export const servesProduct = (productId: string | null) =>
  productId === null
    ? sql<boolean>`true`
    : sql<boolean>`(not exists (select from product_venues pv
        where pv.org_id = accounts.org_id and pv.account_id = accounts.id)
      or exists (select from product_venues pv where pv.org_id = accounts.org_id
        and pv.account_id = accounts.id and pv.product_id = ${productId}))`;

const refsOf = (row: AccountRow): Record<'owner' | 'added' | 'paused' | 'removed' | 'codes', ActorRef> => ({
  owner: { by: row.owner_id },
  added: { by: row.added_by, via: row.added_via_login_id },
  paused: { by: row.paused_by, via: row.paused_via_login_id },
  removed: { by: row.removed_by, via: row.removed_via_login_id },
  codes: { by: row.code_source_set_by },
});

export async function showAccounts(
  ctx: ReadContext,
  rows: readonly AccountRow[],
): Promise<(row: AccountRow) => ShownAccount> {
  const paces = await pacesOf(ctx, rows);
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => Object.values(refsOf(row))),
  );
  const profiles =
    rows.length === 0
      ? []
      : await ctx.trx
          .selectFrom('browser_profiles')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where(
            'account_id',
            'in',
            rows.map(({ id }) => id),
          )
          .orderBy('place')
          .orderBy('created_at')
          .orderBy('id')
          .execute();
  const showProfile = await showProfiles(ctx, profiles);
  const ofAccount = groupBy(profiles, ({ account_id }) => account_id);
  return (row) => {
    const pace = paces.get(row.id);
    if (pace === undefined) throw new Error('The pace of this account was not read');
    const refs = refsOf(row);
    return {
      id: row.id,
      venue_id: row.venue_id,
      ...pace,
      handle: row.handle,
      label: row.label,
      note: row.note,
      owner: named(refs.owner),
      owner_id: row.owner_id,
      is_brand_account: row.is_brand_account,
      connection_id: row.connection_id,
      created_on: row.created_on,
      karma: row.karma,
      standing: row.standing as ShownAccount['standing'],
      standing_reason: row.standing_reason,
      standing_at: row.standing_at,
      activity_read_at: row.activity_read_at,
      paused: row.paused_at === null ? null : { by: named(refs.paused), at: row.paused_at },
      over_pace_at: row.over_pace_at,
      unchanged_suggestion_at: row.unchanged_suggestion_at,
      runs_on: row.runs_on as ShownAccount['runs_on'],
      code_source: row.code_source as ShownAccount['code_source'],
      sign_ins: (ofAccount.get(row.id) ?? []).map((profile) => {
        const shown = showProfile(profile);
        return {
          id: shown.id,
          place: shown.place,
          runner: shown.runner,
          state: shown.state,
          state_reason: shown.state_reason,
          signed_in_at: shown.signed_in_at,
          last_used_at: shown.last_used_at,
          sign_in_ends_at: shown.sign_in_ends_at,
          session_id: shown.session_id,
          last_28_days: shown.last_28_days,
          suggestion: shown.suggestion,
        };
      }),
      first_used_at: row.first_used_at,
      added: { by: named(refs.added), at: row.created_at },
      removed: row.removed_at === null ? null : { by: named(refs.removed), at: row.removed_at },
    };
  };
}

/** One account, and the parameter of its screen. */
export async function showAccount(ctx: ReadContext, row: AccountRow): Promise<ShownAccount> {
  ctx.show({ account: row.id });
  return (await showAccounts(ctx, [row]))(row);
}

/**
 * The codes that the broker entered in 28 days, and the sign-in steps that a person was asked for. A hand-off for
 * something outside the approved payload is about a write and no sign-in.
 */
async function codesOf({ trx, orgId, now }: ReadContext, id: string): Promise<FullAccount['codes_28_days']> {
  const since = new Date(now.getTime() - 28 * 86_400_000);
  const entered = await trx
    .selectFrom('browser_sessions')
    .select([
      sql<number>`coalesce(sum(codes_from_authenticator), 0)::integer`.as('from_authenticator'),
      sql<number>`coalesce(sum(codes_from_mailbox), 0)::integer`.as('from_mailbox'),
    ])
    .where('org_id', '=', orgId)
    .where('account_id', '=', id)
    .where('created_at', '>', since)
    .executeTakeFirstOrThrow();
  const handoffs = await trx
    .selectFrom('handoffs as h')
    .innerJoin('browser_sessions as s', (join) =>
      join.onRef('s.org_id', '=', 'h.org_id').onRef('s.id', '=', 'h.session_id'),
    )
    .select(['h.reason', sql<number>`count(*)::integer`.as('count')])
    .where('h.org_id', '=', orgId)
    .where('s.account_id', '=', id)
    .where('h.opened_at', '>', since)
    .where('h.reason', '!=', 'outside_payload')
    .groupBy('h.reason')
    .orderBy('h.reason')
    .execute();
  return { ...entered, handoffs: handoffs as FullAccount['codes_28_days']['handoffs'] };
}

const reportOperation = 'account.standing_report';
const seenShape = accountSeenSchema.catch('warning');

/** An event holds no words of a person. What they saw is in the audit row that the same call left. */
async function reportsOf({ trx, orgId }: ReadContext, id: string) {
  const rows = await trx
    .selectFrom('audit_log')
    .select(['at', 'reason', 'details'])
    .where('org_id', '=', orgId)
    .where('record_kind', '=', 'account')
    .where('record_id', '=', id)
    .where('operation', '=', reportOperation)
    .where('outcome', '=', 'ok')
    .orderBy('at', 'desc')
    .limit(mostHistory)
    .execute();
  return rows.map(({ at, reason, details }) => ({
    at,
    reported: { saw: seenShape.parse((details as { saw?: unknown }).saw), note: reason },
  }));
}

export async function wholeAccount(ctx: ReadContext, row: AccountRow): Promise<FullAccount> {
  const { trx, orgId, productId } = ctx;
  const shown = await showAccount(ctx, row);
  let sessionsOf = trx
    .selectFrom('browser_sessions')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('account_id', '=', row.id);
  if (productId !== null) sessionsOf = sessionsOf.where('product_id', '=', productId);
  const sessions = await sessionsOf
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(mostBeside)
    .execute();
  const events = await trx
    .selectFrom('events')
    .select(['at', 'name', 'membership_id', 'login_id', 'run_id'])
    .where('org_id', '=', orgId)
    .where('record_kind', '=', 'account')
    .where('record_id', '=', row.id)
    .orderBy('number', 'desc')
    .limit(mostHistory)
    .execute();
  const reports = events.some(({ name }) => name === reportOperation || name === 'account.standing_changed')
    ? await reportsOf(ctx, row.id)
    : [];
  const refOf = (event: (typeof events)[number]): ActorRef => ({
    by: event.membership_id,
    via: event.login_id,
    run: event.run_id,
  });
  const { codes } = refsOf(row);
  const named = await actorsOf(ctx, [codes, ...events.map(refOf)]);
  const mailboxes = await codeMailboxesForOwner(trx, orgId, row.owner_id);
  const { sender } = await codeSenderForVenue(trx, row.venue_id);
  return {
    ...shown,
    has_mailbox: mailboxes.length > 0,
    has_code_sender: sender !== null,
    code_source_set:
      row.code_source_set_at === null ? null : { by: named(codes), at: row.code_source_set_at },
    codes_28_days: await codesOf(ctx, row.id),
    sessions: sessions.map(await showSessions(ctx, sessions)),
    placements: await newestPlacements(ctx, { account_id: row.id, limit: mostBeside }),
    history: events.map((event) => ({
      at: event.at,
      what: event.name,
      by: named(refOf(event)),
      reported:
        event.name === reportOperation || event.name === 'account.standing_changed'
          ? (reports.find(({ at }) => at.getTime() === event.at.getTime())?.reported ?? null)
          : null,
    })),
  };
}
