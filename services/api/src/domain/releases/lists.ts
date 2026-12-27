/** The two lists, with the numbers over their tabs. Chapter 18a sections 8.2 and 8.10. */
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import type { InputOf, MainData, Wire } from '@superseo/api-contract/ops';
import type approvalContracts from '@superseo/api-contract/ops/main/approval';
import type standingContracts from '@superseo/api-contract/ops/main/standing';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, localTime, momentOf } from '../release/zone.ts';
import { isTold, selectApprovals, showApprovals } from './approvals.ts';
import { approversOf } from './approvers.ts';
import { choicesFor } from './choices.ts';
import { selectStandings, showStandings } from './standings.ts';

type ApprovalFilter = InputOf<(typeof approvalContracts)['operations']['approval.list']>;
type StandingFilter = InputOf<(typeof standingContracts)['operations']['standing.list']>;
type Summary = NonNullable<Wire<MainData<'approval.list'>>['summary']>;

async function summarize(ctx: ReadContext, productId: string | null): Promise<Summary> {
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const since = addDays(localTime(ctx.now, zone).date, 1 - standingLimits.propose_window_days);
  const from = momentOf({ date: since, minutes: 0 }, zone);
  const mine = sql`approvals.org_id = ${ctx.orgId}
    and (${productId}::uuid is null or approvals.product_id = ${productId}) and ${isTold}`;
  const { rows } = await sql<{
    waiting: number;
    approved: number;
    sent_back: number;
    expired: number;
    asked: number;
    app: number;
    phone: number;
    approval_page: number;
    minutes_to_decide: number | null;
    left_under_standing: number;
    first_expires_at: Date | null;
  }>`
    select
      (count(*) filter (where state = 'pending'))::integer as waiting,
      (count(*) filter (where recent and state in ('approved', 'used')))::integer as approved,
      (count(*) filter (where recent and state = 'sent_back'))::integer as sent_back,
      (count(*) filter (where recent and state in ('expired', 'cancelled', 'void')))::integer as expired,
      (count(*) filter (where recent and kind <> 'standing'))::integer as asked,
      (count(*) filter (where recent and decided_channel = 'app'))::integer as app,
      (count(*) filter (where recent and decided_channel = 'phone'))::integer as phone,
      (count(*) filter (where recent and decided_channel = 'approval_page'))::integer as approval_page,
      round((percentile_cont(0.5) within group (order by greatest(extract(epoch from decided_at - created_at), 0))
        filter (where recent and decided_at is not null)) / 60)::integer as minutes_to_decide,
      (count(*) filter (where recent and kind = 'standing'
        and (state = 'used' or sends_done > 0 or sending_since is not null)))::integer as left_under_standing,
      min(expires_at) filter (where state = 'pending') as first_expires_at
    from (select approvals.*, approvals.created_at >= ${from} as recent from approvals where ${mine}) held`.execute(
    ctx.trx,
  );
  const [counted] = rows;
  if (counted === undefined) throw new Error('A count answers one row');
  const waiting = await sql<{ product_id: string; name: string; waiting: number }>`
    select p.id as product_id, p.name, count(*)::integer as waiting
    from approvals join products p on p.org_id = approvals.org_id and p.id = approvals.product_id
    where ${mine} and approvals.state = 'pending' group by p.id, p.name order by p.name, p.id`.execute(
    ctx.trx,
  );
  const { app, phone, approval_page, ...numbers } = counted;
  const { active, paused, proposed } = await countStandings(ctx, productId);
  return {
    since,
    ...numbers,
    standing: { active, paused, proposed },
    products: waiting.rows,
    decided_by_channel: { app, phone, approval_page },
  };
}

async function countStandings(ctx: ReadContext, productId: string | null) {
  const counts = { proposed: 0, active: 0, paused: 0, ended: 0, declined: 0 };
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .select(({ fn }) => ['state', fn.countAll<string>().as('count')])
    .where('org_id', '=', ctx.orgId)
    .$if(productId !== null, (query) =>
      query.where((eb) => eb.or([eb('product_id', '=', productId), eb('product_id', 'is', null)])),
    )
    .groupBy('state')
    .execute();
  for (const { state, count } of rows) counts[state as keyof typeof counts] = Number(count);
  return counts;
}

export async function listApprovals(
  ctx: ReadContext,
  input: ApprovalFilter,
): Promise<Wire<MainData<'approval.list'>>> {
  await mustBeThere(ctx, input);
  const productId = input.product_id ?? ctx.productId;
  const after = readCursor(input.cursor);
  const { states, kinds, run_id, draft_id, decided_after } = input;
  let query = selectApprovals(ctx.trx, ctx.orgId).where(isTold);
  if (productId !== null) query = query.where('approvals.product_id', '=', productId);
  if (states !== undefined) query = query.where('approvals.state', 'in', states);
  if (kinds !== undefined) query = query.where('approvals.kind', 'in', kinds);
  if (run_id !== undefined) query = query.where('approvals.asked_run_id', '=', run_id);
  if (decided_after !== undefined) {
    query = query.where('approvals.decided_at', '>=', new Date(decided_after));
  }
  for (const key of [
    'campaign_id',
    'venue_id',
    'account_id',
    'mailbox_id',
    'task_id',
    'standing_approval_id',
  ] as const) {
    const id = input[key];
    if (id !== undefined) query = query.where(`approvals.${key}`, '=', id);
  }
  if (draft_id !== undefined) {
    query = query.where('approvals.draft_version_id', 'in', (eb) =>
      eb
        .selectFrom('draft_versions')
        .select('draft_versions.id')
        .where('draft_versions.org_id', '=', ctx.orgId)
        .where('draft_versions.draft_id', '=', draft_id),
    );
  }
  const rows = await query
    .where(isAfter('approvals.created_at', 'approvals.id', after))
    .orderBy('approvals.created_at', 'desc')
    .orderBy('approvals.id', 'desc')
    .limit(input.limit + 1)
    .execute();
  const page = toPage(
    rows,
    input.limit,
    ({ created_at, id }) => [created_at, id],
    (row) => row,
  );
  return {
    items: await showApprovals(ctx, page.items),
    next_cursor: page.next_cursor,
    summary: after === undefined ? await summarize(ctx, productId) : null,
    approver: await approversOf(ctx),
  };
}

export async function listStandings(
  ctx: ReadContext,
  input: StandingFilter,
): Promise<Wire<MainData<'standing.list'>>> {
  await mustBeThere(ctx, input);
  const productId = input.product_id ?? ctx.productId;
  const { states, kinds } = input;
  let query = selectStandings(ctx.trx, ctx.orgId);
  if (productId !== null) {
    query = query.where((eb) => eb.or([eb('product_id', '=', productId), eb('product_id', 'is', null)]));
  }
  if (states !== undefined) query = query.where('state', 'in', states);
  if (kinds !== undefined) query = query.where('kind', 'in', kinds);
  for (const key of ['venue_id', 'account_id', 'mailbox_id'] as const) {
    const id = input[key];
    if (id !== undefined) query = query.where(key, '=', id);
  }
  const rows = await query
    .where(isAfter('created_at', 'id', readCursor(input.cursor)))
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(input.limit + 1)
    .execute();
  const page = toPage(
    rows,
    input.limit,
    ({ created_at, id }) => [created_at, id],
    (row) => row,
  );
  return {
    items: await showStandings(ctx, page.items),
    next_cursor: page.next_cursor,
    counts: await countStandings(ctx, productId),
    approver: await approversOf(ctx),
    choices: input.with_choices ? await choicesFor(ctx, productId) : null,
  };
}
