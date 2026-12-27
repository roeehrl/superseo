/** The rows of `approvals` as a page and an agent read them. Chapter 18a sections 8.2 and 8.3. */
import {
  breakpoint,
  breakpointSchema,
  type GuardrailCheckKey,
  guardrailCheck,
  guardrailChecks,
} from '@superseo/api-contract/manifest/guardrails';
import {
  type ApprovalRequestState,
  approvalWaitsBecause,
} from '@superseo/api-contract/manifest/machines/approval_request';
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { type Actor, refuse, type Wire } from '@superseo/api-contract/ops';
import type { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { isMainOperation, mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type ApprovalRow, isInOwnThread, shownHash } from '../release/index.ts';
import { recordOf } from '../release/rows.ts';
import { writerOf } from '../tasks_drafts/drafts.ts';
import { callerMayApprove } from './approvers.ts';
import { proposedFor } from './covering.ts';
import { leftUntil, openNotices } from './left-until.ts';
import { idsIn, namesOf } from './names.ts';
import { refsOfRows, standingRefs } from './standing-refs.ts';

export type ShownApproval = Wire<z.output<typeof approvalSchema>>;

/** How much of a text a list shows. The whole of it is in the payload. */
const startLength = 280;

/**
 * Leaves out a request that no person was told of, because it only waited for a second reader. When the reader
 * agrees that row is closed and another one is released, so it stays left out: it never waited for a person. The
 * same rule as `isSilent` of the release rule, for a query on `approvals` and for a row in any state.
 */
export const isTold: RawBuilder<boolean> = sql<boolean>`not (approvals.waits_because is not distinct from 'second_reader'
  and approvals.second_reader is not distinct from 'not_run' and approvals.second_reader_reason is null
  and approvals.decided_at is null)`;

export const selectApprovals = (trx: Trx, orgId: string) =>
  trx.selectFrom('approvals').selectAll('approvals').where('approvals.org_id', '=', orgId);

export async function findApproval(ctx: ReadContext, id: string): Promise<ApprovalRow> {
  const row = await selectApprovals(ctx.trx, ctx.orgId).where('approvals.id', '=', id).executeTakeFirst();
  if (row === undefined) throw refuse.notFound('approval');
  ctx.inScope(row.product_id);
  return row;
}

async function readVersions(ctx: ReadContext, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return ctx.trx
    .selectFrom('draft_versions as version')
    .innerJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('draft_versions as newer')
          .select(['newer.id', 'newer.version'])
          .whereRef('newer.org_id', '=', 'version.org_id')
          .whereRef('newer.draft_id', '=', 'version.draft_id')
          .whereRef('newer.version', '>', 'version.version')
          .orderBy('newer.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('guardrail_checks as held')
          .select(({ fn }) => fn.countAll<string>().as('passed'))
          .whereRef('held.org_id', '=', 'version.org_id')
          .whereRef('held.draft_version_id', '=', 'version.id')
          .where('held.result', '=', 'pass')
          .as('checked'),
      (join) => join.onTrue(),
    )
    .select([
      'version.id',
      'version.version',
      'version.body',
      'version.fields',
      'version.language',
      'version.author_kind',
      'version.author_id',
      'version.author_via_login_id',
      'version.author_agent_type',
      'version.run_id',
      'draft.id as draft_id',
      'draft.title',
      'draft.answers_url',
      'newest.id as newer_id',
      'newest.version as newer_version',
      'checked.passed',
    ])
    .where('version.org_id', '=', ctx.orgId)
    .where('version.id', 'in', [...ids])
    .execute();
}
type Version = Awaited<ReturnType<typeof readVersions>>[number];

async function readTitles(ctx: ReadContext, rows: readonly ApprovalRow[]) {
  const taskIds = idsIn(rows.map(({ task_id }) => task_id));
  const sequenceIds = idsIn(
    rows.map(({ record_kind, record_id }) => (record_kind === 'sequence' ? record_id : null)),
  );
  const tasks =
    taskIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('tasks')
          .select(['id', 'title'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', taskIds)
          .execute();
  const sequences =
    sequenceIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('sequences')
          .select(['id', 'name as title'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', sequenceIds)
          .execute();
  return new Map([...tasks, ...sequences].map(({ id, title }) => [id, title]));
}

async function readPlacements(ctx: ReadContext, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, NonNullable<ShownApproval['placement']>>();
  const rows = await ctx.trx
    .selectFrom('placements')
    .select([
      'id',
      'approval_id',
      'state',
      'url',
      'posted_at',
      'live_verified_at',
      'last_checked_at',
      'removed_at',
      'removed_by_whom',
      'removed_reason',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('approval_id', 'in', [...ids])
    .orderBy('posted_at', 'desc')
    .orderBy('id')
    .execute();
  return new Map(
    rows.map((row) => [
      row.approval_id ?? '',
      {
        id: row.id,
        state: row.state,
        url: row.url,
        posted_at: row.posted_at,
        seen_live_at: row.live_verified_at,
        last_checked_at: row.last_checked_at,
        removed:
          row.removed_at === null
            ? null
            : { at: row.removed_at, by_whom: row.removed_by_whom, reason: row.removed_reason },
      },
    ]),
  );
}

const textIn = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

/** The text that a person reads first: that of the payload itself, and only without one that of the draft. */
export function mainText(payload: Readonly<Record<string, unknown>>, body: string | null): string | null {
  const [first] = Array.isArray(payload.messages) ? (payload.messages as unknown[]) : [];
  return (
    textIn(payload.text) ??
    textIn(payload.body) ??
    textIn((first as { body?: unknown } | undefined)?.body) ??
    textIn(body) ??
    Object.values((payload.fields ?? {}) as object)
      .map(textIn)
      .find((value) => value !== null) ??
    null
  );
}

function startOf(text: string | null): ShownApproval['text'] {
  if (text === null) return null;
  const signs = [...text];
  return { start: signs.slice(0, startLength).join(''), length: signs.length };
}

function titleOf(
  row: ApprovalRow,
  version: Version | undefined,
  titles: ReadonlyMap<string, string>,
): string {
  const { subject, title } = row.payload as { subject?: unknown; title?: unknown };
  return (
    textIn(version?.title) ??
    textIn(title) ??
    textIn(subject) ??
    titles.get(row.record_id ?? '') ??
    titles.get(row.task_id ?? '') ??
    (isMainOperation(row.operation) ? mainOperation(row.operation).sentence : row.operation)
  );
}

/** Why a person is asked, in one sentence. */
export function whyItWaits(
  row: Pick<
    ApprovalRow,
    'state' | 'waits_because' | 'waits_check' | 'breakpoint' | 'second_reader' | 'second_reader_reason'
  >,
): string {
  const because = approvalWaitsBecause.find(({ key }) => key === row.waits_because);
  const meaning = because?.meaning ?? '';
  switch (row.waits_because) {
    case 'check':
      return row.waits_check === null
        ? meaning
        : `${meaning}: ${guardrailCheck(row.waits_check as GuardrailCheckKey).name}`;
    case 'second_reader':
      // Without a reason nothing failed: the reader was asked, and has not answered yet.
      if (row.second_reader === 'not_run' && row.second_reader_reason === null) {
        return row.state === 'pending'
          ? 'A second reader is reading it now. It leaves by itself if the reader agrees, and waits for a person if not'
          : 'It waited for a second reader, and for no person';
      }
      if (row.second_reader === 'not_run') {
        return `The second reader could not run: ${row.second_reader_reason}`;
      }
      return row.second_reader_reason === null ? meaning : `${meaning}: ${row.second_reader_reason}`;
    case 'breakpoint': {
      const known = breakpointSchema.safeParse(row.breakpoint);
      return known.success ? `${meaning}: ${breakpoint(known.data).does}` : meaning;
    }
    default:
      return meaning;
  }
}

const authorOf = (named: (ref: ActorRef) => Actor | null, version: Version): Actor | null =>
  named(writerOf(version)) ??
  (version.author_kind === 'platform_agent'
    ? { id: null, name: `The ${version.author_agent_type ?? 'agent'}`, via: null }
    : null);

const askerOf = (row: ApprovalRow): ActorRef => ({
  by: row.asked_by,
  via: row.asked_via_login_id,
  run: row.asked_run_id,
});
const cancellerOf = (row: ApprovalRow): ActorRef => ({
  by: row.cancelled_by,
  via: row.cancelled_via_login_id,
});

/** Whether a text is for the organization's own channel. It is looked up only where that makes another tier. */
async function channelOf(
  ctx: ReadContext,
  row: ApprovalRow,
  version: Version | undefined,
  names: Awaited<ReturnType<typeof namesOf>>,
): Promise<'own_channel' | 'elsewhere'> {
  if (version === undefined || names(row, 'own_channel').text_tier === names(row).text_tier)
    return 'elsewhere';
  const { answers_url: url } = version;
  const isOwn =
    url === null
      ? row.standing_kind !== 'reply_api'
      : await isInOwnThread(ctx.trx, ctx.orgId, { url, account_id: row.account_id });
  return isOwn ? 'own_channel' : 'elsewhere';
}

/** Shows some rows at once, in their order. */
export async function showApprovals(
  ctx: ReadContext,
  rows: readonly ApprovalRow[],
): Promise<ShownApproval[]> {
  const versions = new Map(
    (await readVersions(ctx, idsIn(rows.map(({ draft_version_id }) => draft_version_id)))).map((version) => [
      version.id,
      version,
    ]),
  );
  const ids = rows.map(({ id }) => id);
  const titles = await readTitles(ctx, rows);
  const placements = await readPlacements(ctx, ids);
  const left = await leftUntil(ctx, 'approval', ids);
  const notices = await openNotices(ctx, 'approval', ids);
  const names = await namesOf(ctx, rows);
  const refs = await standingRefs(
    ctx,
    idsIn(rows.flatMap(({ standing_approval_id, held_under_id }) => [standing_approval_id, held_under_id])),
  );
  const proposed = await proposedFor(ctx, rows);
  const proposedRefs = await refsOfRows(ctx, [...new Set(proposed.values())]);
  const mayApprove = callerMayApprove(ctx);
  const named = await actorsOf(ctx, [
    ...rows.flatMap((row) => [askerOf(row), { by: row.decided_by }, cancellerOf(row)]),
    ...[...versions.values()].map(writerOf),
  ]);
  const shown: ShownApproval[] = [];
  for (const row of rows) {
    const version = versions.get(row.draft_version_id ?? '');
    const payload = row.payload as Readonly<Record<string, unknown>>;
    shown.push({
      id: row.id,
      kind: row.kind as ShownApproval['kind'],
      state: row.state as ApprovalRequestState,
      operation: row.operation,
      title: titleOf(row, version, titles),
      product_id: row.product_id,
      campaign_id: row.campaign_id,
      venue_id: row.venue_id,
      account_id: row.account_id,
      mailbox_id: row.mailbox_id,
      ...names(row, await channelOf(ctx, row, version, names)),
      task_id: row.task_id,
      draft_id: version?.draft_id ?? null,
      draft_version_id: row.draft_version_id,
      draft_version: version?.version ?? null,
      newer_version:
        version?.newer_id == null || version.newer_version === null
          ? null
          : { id: version.newer_id, version: version.newer_version },
      record: recordOf(row),
      standing_kind: row.standing_kind as StandingKind | null,
      text_kind: row.text_kind,
      language: version?.language ?? null,
      route: row.route as ShownApproval['route'],
      author_kind: (version?.author_kind ?? null) as ShownApproval['author_kind'],
      author: version === undefined ? null : authorOf(named, version),
      payload_hash: row.payload_hash,
      fingerprint: shownHash(row.payload_hash),
      text: startOf(mainText(payload, version?.body ?? null)),
      sends: { total: row.sends_total, done: row.sends_done },
      asked: {
        kind: row.asked_by_kind as ShownApproval['asked']['kind'],
        by: named(askerOf(row)),
        run_id: row.asked_run_id,
        at: row.created_at,
        note: row.asked_note,
      },
      waits:
        row.waits_because === null
          ? null
          : {
              because: row.waits_because as NonNullable<ShownApproval['waits']>['because'],
              says: whyItWaits(row),
              check: row.waits_check as GuardrailCheckKey | null,
              breakpoint: row.breakpoint,
              held_under: refs.get(row.held_under_id ?? '') ?? null,
            },
      second_reader:
        row.second_reader === null
          ? null
          : {
              said: row.second_reader as NonNullable<ShownApproval['second_reader']>['said'],
              reason: row.second_reader_reason,
              words: row.second_reader_words,
            },
      standing_approval: refs.get(row.standing_approval_id ?? '') ?? null,
      proposed_standing: proposedRefs.get(proposed.get(row.id)?.id ?? '') ?? null,
      checks:
        version === undefined ? null : { passed: Number(version.passed ?? 0), of: guardrailChecks.length },
      may_approve: row.state === 'pending' ? await mayApprove(row) : null,
      expires_at: row.expires_at,
      leaves_at: row.leaves_at,
      use_by: row.use_by,
      decided:
        row.decided_at === null
          ? null
          : {
              by: named({ by: row.decided_by }),
              at: row.decided_at,
              channel: row.decided_channel as NonNullable<ShownApproval['decided']>['channel'],
              note: row.decision_note,
            },
      decision_note: row.decision_note,
      used_at: row.used_at,
      refused: row.refused_at === null ? null : { at: row.refused_at, reason: row.refused_reason },
      cancelled:
        row.cancelled_at === null
          ? null
          : {
              at: row.cancelled_at,
              by: named(cancellerOf(row)),
              reason: row.cancel_reason ?? '',
              replaced_by_id: row.replaced_by_id,
            },
      voided:
        row.voided_at === null
          ? null
          : { at: row.voided_at, detail: row.void_detail as Record<string, unknown> | null },
      expired_at: row.expired_at,
      placement: placements.get(row.id) ?? null,
      left_until: left.get(row.id) ?? null,
      notice: notices.get(row.id) ?? null,
      created_at: row.created_at,
    });
  }
  return shown;
}
