/** A revision as every operation answers it. Chapter 15 section 12.3, chapter 18a section 9.5. */
import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { CampaignState } from '@superseo/api-contract/manifest/machines/campaign';
import type { RevisionState } from '@superseo/api-contract/manifest/machines/revision';
import type { TaskState } from '@superseo/api-contract/manifest/machines/task';
import type { TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { WaitsBecause } from '@superseo/api-contract/ops/main/plan';
import {
  type Revision,
  type RevisionDiff,
  type RevisionFull,
  type RevisionLine,
  revisionDiffSchema,
  type revisionEvidenceSchema,
} from '@superseo/api-contract/ops/main/revision';
import type { Revisions } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type Evidence, openEvidence } from '../metrics/evidence.ts';
import { evidenceOf, showInsights } from '../metrics/insights.ts';
import { placeOf, selectTasks, type TaskView } from '../tasks_drafts/tasks.ts';
import { refOf } from '../venues/index.ts';
import { byIds, threadsOf } from './names.ts';
import { checksOf } from './revision-checks.ts';
import { proposerOf } from './run.ts';
import { showWaiting } from './waiting.ts';

export type RevisionRow = Selectable<Revisions>;
type Shown = Wire<Revision>;
type ShownFull = Wire<RevisionFull>;
type RestsOn = Wire<z.output<typeof revisionEvidenceSchema>>;
type QueueTask = ShownFull['queue']['added'][number];

export const diffOf = (row: Pick<RevisionRow, 'diff'>): RevisionDiff => revisionDiffSchema.parse(row.diff);

/** How the event and the audit row name it. */
export const aboutRevision = (row: Pick<RevisionRow, 'id' | 'subject' | 'product_id'>) => ({
  kind: 'revision',
  id: row.id,
  name: row.subject,
  product_id: row.product_id,
});

/** The row, for a caller who may see its product. A change locks it. */
export async function findRevision(ctx: ReadContext, id: string, lock = false): Promise<RevisionRow> {
  const query = ctx.trx
    .selectFrom('revisions')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  const row = await (lock ? query.forUpdate() : query).executeTakeFirst();
  if (row === undefined) throw refuse.notFound('revision');
  ctx.inScope(row.product_id);
  ctx.show({ revision: row.id });
  return row;
}

/** Why a revision is not accepted by default. Chapter 15 section 12.3, chapter 28 section 4. */
async function whyRevisionWaits(ctx: ReadContext, row: RevisionRow): Promise<WaitsBecause[]> {
  const disputed = await ctx.trx
    .selectFrom('insights')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', row.insight_ids)
    .where('state', '=', 'disputed')
    .limit(1)
    .executeTakeFirst();
  return [
    ...(row.discards_campaign ? (['discards_campaign'] as const) : []),
    ...(row.origin === 'platform' ? [] : (['not_ours'] as const)),
    ...(disputed === undefined ? [] : (['insight_disputed'] as const)),
    ...(row.state === 'in_discussion' ? (['in_discussion'] as const) : []),
  ];
}

const deciderOf = (row: RevisionRow): ActorRef => ({ by: row.decided_by, via: row.decided_via_login_id });
const undoerOf = (row: RevisionRow): ActorRef => ({ by: row.undone_by, via: row.undone_via_login_id });
const authorOf = (row: RevisionRow): ActorRef => proposerOf({ ...row, proposed_run_id: row.run_id });

export async function showRevisions(ctx: ReadContext, rows: readonly RevisionRow[]): Promise<Shown[]> {
  if (rows.length === 0) return [];
  const campaigns = await byIds(
    rows.map(({ campaign_id }) => campaign_id),
    (wanted) =>
      ctx.trx
        .selectFrom('campaigns')
        .select(['id', 'name', 'state'])
        .where('org_id', '=', ctx.orgId)
        .where('id', 'in', wanted)
        .execute(),
  );
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => [authorOf(row), deciderOf(row)]),
  );
  const shown: Shown[] = [];
  for (const row of rows) {
    const campaign = campaigns.get(row.campaign_id);
    if (campaign === undefined) throw new Error('A revision has no campaign');
    const { added, removed, changed } = diffOf(row);
    shown.push({
      id: row.id,
      product_id: row.product_id,
      campaign: { ...campaign, state: campaign.state as CampaignState },
      subject: row.subject,
      state: row.state as RevisionState,
      ...(await showWaiting(ctx, 'revision', row, () => whyRevisionWaits(ctx, row))),
      origin: row.origin as Shown['origin'],
      expected_effect: row.expected_effect,
      risk: row.risk,
      discards_campaign: row.discards_campaign,
      changes: { added: added.length, removed: removed.length, changed: changed.length },
      insight_ids: row.insight_ids,
      reading_id: row.reading_id,
      proposed: {
        by: named(authorOf(row)),
        at: row.created_at,
        run_id: row.run_id,
        is_persons: row.origin !== 'platform',
      },
      decided: row.decided_at === null ? null : { by: named(deciderOf(row)), at: row.decided_at },
      rejected_reason: row.rejected_reason,
      applied_at: row.applied_at,
      not_applied_reason: row.not_applied_reason,
      replaces_id: row.replaces_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  }
  return shown;
}

const sourceOf = (one: Evidence): string | null => {
  if (one.kind === 'value') return one.value?.source ?? null;
  if (one.kind === 'check') return one.check === null ? null : 'A mechanism check';
  return one.experiment === null ? null : `A listing test, ${one.experiment.store}`;
};

/** The insights behind each revision of a list, in their order, by the id of the revision. Chapter 18a section 9.4. */
export async function restsOn(
  ctx: ReadContext,
  rows: readonly RevisionRow[],
): Promise<ReadonlyMap<string, RestsOn[]>> {
  const insights = [
    ...(
      await byIds(
        rows.flatMap(({ insight_ids }) => insight_ids),
        (wanted) =>
          ctx.trx
            .selectFrom('insights')
            .selectAll()
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', wanted)
            .execute(),
      )
    ).values(),
  ];
  const shown = await showInsights(ctx, insights);
  const evidence = await openEvidence(ctx, [...new Set(insights.flatMap(evidenceOf))]);
  const opened = new Map(evidence.map((one) => [one.reference, one]));
  const behind = new Map<string, RestsOn>(
    shown.map((insight) => {
      const found = insight.evidence.flatMap((reference) => opened.get(reference) ?? []);
      const windows = found.flatMap((one) =>
        one.kind === 'value' && one.value !== null ? [one.value.window] : [],
      );
      const from = windows.map((one) => one.from).sort()[0];
      const to = windows
        .map((one) => one.to)
        .sort()
        .at(-1);
      return [
        insight.id,
        {
          insight_id: insight.id,
          sentence: insight.sentence,
          confidence: insight.confidence,
          sources: [...new Set(found.flatMap((one) => sourceOf(one) ?? []))],
          window: from === undefined || to === undefined ? null : { from, to },
        },
      ];
    }),
  );
  return new Map(
    rows.map(({ id, insight_ids }) => [id, insight_ids.flatMap((insight) => behind.get(insight) ?? [])]),
  );
}

const heldTask = (task: TaskView): QueueTask => ({
  task_id: task.id,
  title: task.title,
  state: task.state as TaskState,
  venue: placeOf(task),
  route: task.route as TaskRoute | null,
  text_tier: task.text_tier as TextTier | null,
  due_date: task.due_date,
  due_date_now: null,
  minutes: task.minutes,
});

/** What changes in the person's queue, from the lines of the diff that are about tasks. */
async function queueOf(ctx: ReadContext, row: RevisionRow, diff: RevisionDiff): Promise<ShownFull['queue']> {
  const isTask = ({ part }: RevisionLine): boolean => part === 'task';
  const named = [...diff.removed, ...diff.changed].filter(isTask);
  const tasks = await byIds(
    named.map(({ task_id }) => task_id),
    (wanted) => selectTasks(ctx.trx, ctx.orgId).where('tasks.id', 'in', wanted).execute(),
  );
  const venues = await byIds(
    [...diff.added, ...named].map(({ venue_id }) => venue_id),
    (wanted) =>
      ctx.trx
        .selectFrom('venues')
        .select(['id', 'name', 'network', 'community'])
        .where('id', 'in', wanted)
        .execute(),
  );
  const planned = (line: RevisionLine): QueueTask => {
    const venue = venues.get(line.venue_id ?? '');
    return {
      task_id: null,
      title: line.what,
      state: null,
      venue: venue === undefined ? null : refOf(venue),
      route: line.route,
      text_tier: line.text_tier,
      due_date: line.due_date,
      due_date_now: null,
      minutes: line.minutes ?? 0,
    };
  };
  const added = diff.added.filter(isTask).map(planned);
  const removed = diff.removed.filter(isTask).map((line) => {
    const task = tasks.get(line.task_id ?? '');
    return task === undefined ? planned(line) : heldTask(task);
  });
  const changed = diff.changed.filter(isTask).map((line) => {
    const task = tasks.get(line.task_id ?? '');
    if (task === undefined) return { before: line.minutes ?? 0, after: planned(line) };
    const now = heldTask(task);
    const next = planned(line);
    const after: QueueTask = {
      ...now,
      venue: next.venue ?? now.venue,
      route: line.route ?? now.route,
      text_tier: line.text_tier ?? now.text_tier,
      due_date: line.due_date ?? now.due_date,
      due_date_now: line.due_date === null || line.due_date === now.due_date ? null : now.due_date,
      minutes: line.minutes ?? now.minutes,
    };
    return { before: now.minutes, after };
  });
  const made = await selectTasks(ctx.trx, ctx.orgId)
    .where('tasks.record_kind', '=', 'revision')
    .where('tasks.record_id', '=', row.id)
    .orderBy('tasks.due_date')
    .orderBy('tasks.id')
    .execute();
  const sum = (of: readonly { readonly minutes: number }[]) =>
    of.reduce((total, { minutes }) => total + minutes, 0);
  return {
    added,
    removed,
    moved: changed.map(({ after }) => after),
    made: made.map(heldTask),
    minutes:
      sum(added) -
      sum(removed) +
      changed.reduce((total, { before, after }) => total + after.minutes - before, 0),
  };
}

export async function showRevisionFull(ctx: ReadContext, id: string): Promise<ShownFull> {
  const row = await findRevision(ctx, id);
  const [shown] = await showRevisions(ctx, [row]);
  if (shown === undefined) throw refuse.notFound('revision');
  const diff = diffOf(row);
  const insights = await ctx.trx
    .selectFrom('insights')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', row.insight_ids)
    .execute();
  const placeIn = ({ id: insightId }: { readonly id: string }) => row.insight_ids.indexOf(insightId);
  insights.sort((a, b) => placeIn(a) - placeIn(b));
  const reading =
    row.reading_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('readings')
          .select(['id', 'block_start', 'block_end'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', row.reading_id)
          .executeTakeFirst();
  const replacedBy = await ctx.trx
    .selectFrom('revisions')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('replaces_id', '=', row.id)
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  const threads = await threadsOf(ctx, 'revision', [row.id]);
  const isWaiting = row.state === 'proposed' || row.state === 'in_discussion';
  const named = await actorsOf(ctx, [undoerOf(row)]);
  return {
    ...shown,
    reasoning: row.reasoning,
    diff,
    insights: await showInsights(ctx, insights),
    reading: reading ?? null,
    checks: isWaiting ? await checksOf(ctx, row, diff) : [],
    queue: await queueOf(ctx, row, diff),
    thread_id: threads.get(row.id) ?? null,
    replaced_by_id: replacedBy?.id ?? null,
    undone:
      row.undone_at === null
        ? null
        : { by: named(undoerOf(row)), at: row.undone_at, reason: row.undo_reason },
  };
}
