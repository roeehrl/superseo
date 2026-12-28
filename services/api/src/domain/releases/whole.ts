/** One approval and one standing approval, with everything their pages show. Chapter 18a sections 8.3 and 8.11. */
import { type StandingKind, standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import type { MainData, Wire } from '@superseo/api-contract/ops';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { readFacts } from '../release/facts.ts';
import { type ApprovalRow, capCeiling, readPlace, type StandingRow } from '../release/index.ts';
import { storedAs, timesOf } from '../release/payload.ts';
import { aboutRow } from '../release/rows.ts';
import { paceSlot } from '../release/slots.ts';
import { runsAloneIfAnswered } from '../runway/index.ts';
import { showChecks } from '../tasks_drafts/drafts.ts';
import { findApproval, isTold, selectApprovals, showApprovals } from './approvals.ts';
import { approversOf } from './approvers.ts';
import { asBefore, couldCover, wouldCover } from './covering.ts';
import { examplesOf, wholeExamples } from './examples.ts';
import { heldBy } from './held-by.ts';
import { scopeAnswer } from './preview.ts';
import { findStanding, historyOf, showStanding, tripsOf } from './standings.ts';

type WholeApproval = Wire<MainData<'approval.get'>>;
type WholeStanding = Wire<MainData<'standing.get'>>;

/** In the order of `approval.list`, the newest first, which a person walks through. */
async function positionOf(ctx: ReadContext, row: ApprovalRow): Promise<WholeApproval['position']> {
  if (row.state !== 'pending') return null;
  const { rows } = await sql<{ number: number; of: number }>`
    select (count(*) filter (where (created_at, id) >= (${row.created_at}::timestamptz, ${row.id}::uuid)))::integer
      as number, count(*)::integer as of
    from approvals where org_id = ${ctx.orgId} and state = 'pending' and (${isTold} or id = ${row.id})
      and (${ctx.productId}::uuid is null or product_id = ${ctx.productId})`.execute(ctx.trx);
  return rows[0] ?? null;
}

/** What a yes would set off now: the moment it leaves by the pace of its place, and a pause that would hold it. */
export async function afterYes(ctx: ReadContext, row: ApprovalRow): Promise<WholeApproval['after_yes']> {
  if (row.state !== 'pending') return null;
  const payload = row.payload as ReleasePayload;
  if (storedAs({ operation: row.operation, payload, payload_hash: row.payload_hash }) === 'input') {
    return {
      leaves_at: ctx.now,
      paused: null,
      says: 'The call is made at once, exactly as it was asked for.',
    };
  }
  const item = aboutRow(row);
  const facts = await readFacts(ctx.trx, ctx.orgId, item);
  const from = new Date(Math.max(ctx.now.getTime(), timesOf(payload).send_at?.getTime() ?? 0));
  const leaves_at = await paceSlot(ctx.trx, ctx.orgId, { ...item, approval_id: row.id }, facts, from);
  const paused = await heldBy(ctx, row);
  const when = leaves_at <= ctx.now ? 'at once' : `at ${leaves_at.toISOString()}`;
  return {
    leaves_at,
    paused,
    says:
      paused === null
        ? `It leaves ${when}, and nothing else does.`
        : `It would leave ${when}, but it waits while this is on: ${paused}`,
  };
}

export async function readApproval(ctx: ReadContext, id: string): Promise<WholeApproval> {
  const row = await findApproval(ctx, id);
  const [shown] = await showApprovals(ctx, [row]);
  if (shown === undefined) throw new Error('A row that is shown has an answer');
  const checks =
    row.draft_version_id === null
      ? []
      : await ctx.trx
          .selectFrom('guardrail_checks')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('draft_version_id', '=', row.draft_version_id)
          .execute();
  const named = await actorsOf(
    ctx,
    checks.flatMap(({ flags }) =>
      (flags as { accepted?: { by?: string; via_login_id?: string | null } }[]).flatMap(({ accepted }) =>
        accepted === undefined ? [] : [{ by: accepted.by ?? null, via: accepted.via_login_id ?? null }],
      ),
    ),
  );
  const isStanding = row.kind === 'standing';
  return {
    ...shown,
    payload: row.payload as Record<string, unknown>,
    check_results: row.draft_version_id === null ? [] : showChecks(checks, named),
    position: await positionOf(ctx, row),
    after_yes: await afterYes(ctx, row),
    if_nobody:
      row.state !== 'pending' || row.expires_at === null
        ? null
        : {
            at: row.expires_at,
            says: 'It expires, and nothing is sent. No approval is ever given by default.',
          },
    answer: {
      status: isStanding ? 'released' : 'pending_approval',
      released_under: row.standing_approval_id,
    },
    approver: await approversOf(ctx, row),
  };
}

/** The requests that a person approved as they were written, and that this scope would have let out. */
async function approvedLikeIt(ctx: ReadContext, row: StandingRow): Promise<ApprovalRow[]> {
  const since = new Date(ctx.now.getTime() - standingLimits.propose_window_days * 86_400_000);
  const rows = await selectApprovals(ctx.trx, ctx.orgId)
    .where('approvals.kind', '=', 'item')
    .where('approvals.product_id', '=', row.product_id)
    .where('approvals.standing_kind', '=', row.kind)
    .where('approvals.state', 'in', ['approved', 'used'])
    .where('approvals.decided_at', '>=', since)
    .orderBy('approvals.decided_at', 'desc')
    .orderBy('approvals.id', 'desc')
    .execute();
  const like: ApprovalRow[] = [];
  for (const approval of rows) {
    const item = aboutRow(approval);
    if (!couldCover(row, item)) continue;
    const facts = asBefore(await readFacts(ctx.trx, ctx.orgId, item));
    if (await wouldCover(ctx, row, item, facts, approval.created_at)) like.push(approval);
  }
  return like;
}

/** What the place says about automated posts and what the account risks, before a person lets the platform post as them. */
async function placeRuleOf(ctx: ReadContext, row: StandingRow): Promise<WholeStanding['place_rule']> {
  if (row.kind !== 'browser_post' || row.venue_id === null) return null;
  const entry = await ctx.trx
    .selectFrom('venues')
    .select(['automation_rule', 'automation_rule_read_on', 'account_risk'])
    .where('id', '=', row.venue_id)
    .executeTakeFirst();
  return entry ?? null;
}

export async function readStandingApproval(ctx: ReadContext, id: string): Promise<WholeStanding> {
  const row = await findStanding(ctx, id);
  const kind = row.kind as StandingKind;
  const place = row.venue_id === null ? null : await readPlace(ctx.trx, ctx.orgId, row.venue_id);
  const mailbox =
    row.mailbox_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('mailboxes')
          .select('cap_ceiling')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', row.mailbox_id)
          .executeTakeFirst();
  return {
    ...(await showStanding(ctx, row)),
    ...scopeAnswer(kind, capCeiling(kind, place, mailbox?.cap_ceiling ?? null)),
    examples: await wholeExamples(ctx, await examplesOf(ctx, row)),
    place_rule: await placeRuleOf(ctx, row),
    runs_alone:
      row.state === 'proposed'
        ? await runsAloneIfAnswered(ctx.trx, { orgId: ctx.orgId, now: ctx.now, hard: ctx.hard }, row.id)
        : null,
    trips: tripsOf(kind),
    approved_like_it: await showApprovals(ctx, await approvedLikeIt(ctx, row)),
    history: await historyOf(ctx, row),
    approver: await approversOf(ctx, row),
  };
}
