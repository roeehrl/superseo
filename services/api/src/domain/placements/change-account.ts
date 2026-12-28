/** Accounts that a person adds and describes. Chapter 13 section 5.6 and chapter 18b section 3.2. */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/account';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { pauseWhereGiverGone } from '../release/trips.ts';
import { runwayJob } from '../runway/index.ts';
import { assertOwner } from '../tasks_drafts/tasks.ts';
import { findAccount, mustBeKept } from './accounts.ts';
import { asideOf } from './aside.ts';
import type { AccountRow } from './pace.ts';

type Operations = (typeof contracts)['operations'];
type AddInput = InputOf<Operations['account.add']>;
type UpdateInput = InputOf<Operations['account.update']>;

/** `u/dana`, `@dana` and `dana` are one account. */
export const plainHandle = (handle: string): string =>
  handle
    .trim()
    .replace(/^\/?u\//i, '')
    .replace(/^@/, '')
    .toLowerCase();

/** An account is one of the network, whatever place in it was named. */
async function networkOf(ctx: ReadContext, venueId: string) {
  const network = await ctx.trx
    .selectFrom('venues as v')
    .innerJoin('venues as n', 'n.network', 'v.network')
    .select(['n.id', 'n.name', 'n.network'])
    .where('v.id', '=', venueId)
    .where('n.community', 'is', null)
    .executeTakeFirst();
  if (network !== undefined) return network;
  const known = await ctx.trx
    .selectFrom('venues')
    .select('name')
    .where('id', '=', venueId)
    .executeTakeFirst();
  if (known === undefined) throw refuse.notFound('place');
  throw refuse.invalid('venue_id', `The network of ${known.name} is not in the rulebook. Ask for it first.`);
}

/** Two people who add the same account at once take turns. */
const lockNetwork = (ctx: WriteContext, venueId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`accounts ${ctx.orgId} ${venueId}`}, 0))`.execute(
    ctx.trx,
  );

const kept = (ctx: ReadContext, venueId: string) =>
  ctx.trx
    .selectFrom('accounts')
    .select(['id', 'handle', 'owner_id', 'is_brand_account'])
    .where('org_id', '=', ctx.orgId)
    .where('venue_id', '=', venueId)
    .where('removed_at', 'is', null)
    .execute();

/** One account for each member on one network (13 section 5.6). An organization's own are not counted. */
async function assertOwnersFirst(ctx: ReadContext, venueId: string, ownerId: string, except: string | null) {
  const other = (await kept(ctx, venueId)).find(
    ({ id, owner_id, is_brand_account }) => id !== except && owner_id === ownerId && !is_brand_account,
  );
  if (other !== undefined)
    throw refuse.state(
      'taken',
      `This member has the account ${other.handle} there. A member has one account on a network.`,
      'account.get',
    );
}

/** Its age, its standing and its share are read from the network, and never typed. */
export const askForReading = (ctx: WriteContext, id: string) =>
  ctx.enqueue({
    kind: 'collect.account_activity',
    payload: { account_id: id },
    key: `collect.account_activity:${id}`,
  });

export const recorded = (ctx: WriteContext, account: Pick<AccountRow, 'id' | 'handle'>) =>
  ctx.record({ kind: 'account', id: account.id, name: account.handle });

export async function addAccount(ctx: WriteContext, input: AddInput): Promise<string> {
  const network = await networkOf(ctx, input.venue_id);
  if (input.created_on !== undefined && new Date(input.created_on) > ctx.now)
    throw refuse.invalid('created_on', 'Give a day that has passed.');
  // An account named after the product speaks for the organization, and is nobody's own.
  const owner_id =
    input.owner_id === undefined ? (input.is_brand_account ? null : ctx.who.membership_id) : input.owner_id;
  if (owner_id !== null) await assertOwner(ctx, owner_id);
  await lockNetwork(ctx, network.id);
  const same = (await kept(ctx, network.id)).find(
    ({ handle }) => plainHandle(handle) === plainHandle(input.handle),
  );
  if (same !== undefined)
    throw refuse.state('added', `${same.handle} on ${network.name} is there already.`, 'account.get');
  if (owner_id !== null && !input.is_brand_account) await assertOwnersFirst(ctx, network.id, owner_id, null);
  const account = await ctx.trx
    .insertInto('accounts')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      venue_id: network.id,
      owner_id,
      handle: input.handle,
      label: input.label,
      note: input.note,
      is_brand_account: input.is_brand_account,
      created_on: input.created_on ?? null,
      runs_on: input.runs_on,
      github_login: network.network === 'github' ? plainHandle(input.handle) : null,
      added_by: ctx.who.membership_id,
      added_via_login_id: ctx.who.login_id,
    })
    .returning(['id', 'handle'])
    .executeTakeFirstOrThrow();
  recorded(ctx, account);
  await askForReading(ctx, account.id);
  await ctx.enqueue(runwayJob(ctx.orgId));
  return account.id;
}

export async function updateAccount(ctx: WriteContext, input: UpdateInput): Promise<void> {
  const account = await findAccount(ctx, input.account_id, true);
  mustBeKept(account);
  const { label = account.label, note = account.note, owner_id = account.owner_id } = input;
  const { runs_on = account.runs_on } = input;
  const next = { label, note, owner_id, runs_on };
  const changed = (['label', 'note', 'owner_id', 'runs_on'] as const).filter(
    (field) => next[field] !== account[field],
  );
  if (changed.length === 0) {
    ctx.unchanged();
    return;
  }
  if (changed.includes('owner_id') && owner_id !== null) {
    await assertOwner(ctx, owner_id);
    if (!account.is_brand_account) {
      await lockNetwork(ctx, account.venue_id);
      await assertOwnersFirst(ctx, account.venue_id, owner_id, account.id);
    }
  }
  await ctx.trx
    .updateTable('accounts')
    .set(next)
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', account.id)
    .execute();
  recorded(ctx, account);
  // Who gave a standing approval for it may have done so because the account was theirs.
  const standing_approvals_paused = changed.includes('owner_id')
    ? await pauseWhereGiverGone(asideOf(ctx))
    : [];
  ctx.audit({
    details: { changed, ...(standing_approvals_paused.length === 0 ? {} : { standing_approvals_paused }) },
  });
  // Who may be asked, and where its sessions run, move the dates of what waits for it.
  if (changed.includes('owner_id') || changed.includes('runs_on')) await ctx.enqueue(runwayJob(ctx.orgId));
}

export async function askForStanding(ctx: WriteContext, id: string): Promise<AccountRow> {
  const account = await findAccount(ctx, id, true);
  mustBeKept(account);
  recorded(ctx, account);
  await askForReading(ctx, account.id);
  return account;
}
