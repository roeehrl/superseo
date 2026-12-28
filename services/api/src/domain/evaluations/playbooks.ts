/**
 * The versions of the six playbooks: what is in each, how two differ, which comparison they stand on, and which
 * one serves. Chapter 16 section 11.3, chapter 08 section 1, chapter 21 section 25.
 */
import type { PlaybookVersionState } from '@superseo/api-contract/manifest/machines/playbook_version';
import { type OutputOf, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/playbook';
import {
  playbookItemSchema,
  type playbookRowSchema,
  type playbookVersionSchema,
} from '@superseo/api-contract/ops/admin/playbook';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { stepVersion } from '../instructions/step-version.ts';
import { watchMs } from '../models/routes.ts';
import { stopShadow } from '../models/shadows.ts';
import {
  describeRuns,
  type Gate,
  gateOf,
  type MustPass,
  type RunRow,
  readMustPass,
  readRuns,
  runRows,
} from './comparisons.ts';

export type PlaybookType = z.output<typeof playbookVersionSchema>['product_type'];
export type PlaybookVersion = Wire<z.output<typeof playbookVersionSchema>>;
type PlaybookAnswer = Wire<OutputOf<(typeof contracts.operations)['playbook.get']>>;
type ShownRow = Wire<z.output<typeof playbookRowSchema>>;

export type LayerItem = {
  id: string;
  version: number;
  text: string;
  source?: string | undefined;
};
export type CatalogRow = {
  knowledge_item_id: string;
  version: number;
};

/** The items of a layer as they are kept. */
export const itemsSchema = z.array(
  playbookItemSchema
    .extend({
      source: z
        .string()
        .nullish()
        .transform((source) => source ?? undefined),
    })
    .strip(),
);
const catalogSchema = z.array(z.object({ knowledge_item_id: z.string(), version: z.number() }));

function versionRows(ctx: ReadContext) {
  return ctx.trx
    .selectFrom('playbook_versions as p')
    .leftJoin('instruction_versions as i', 'i.id', 'p.instruction_version_id')
    .leftJoin('platform_staff as author', 'author.identity_id', 'p.created_by_identity_id')
    .leftJoin('platform_staff as promoter', 'promoter.identity_id', 'p.promoted_by_identity_id')
    .selectAll('p')
    .select([
      'i.items as layer_items',
      'i.summary as layer_summary',
      'i.proposal_id as layer_proposal_id',
      'author.email as author',
      'promoter.email as promoter',
    ])
    .orderBy('p.version', 'desc');
}
type StoredVersion = Awaited<ReturnType<ReturnType<typeof versionRows>['execute']>>[number];

export interface VersionRow
  extends Omit<StoredVersion, 'product_type' | 'state' | 'layer_items' | 'catalog_rows' | 'layer_summary'> {
  product_type: PlaybookType;
  state: PlaybookVersionState;
  items: LayerItem[];
  rows: CatalogRow[];
  summary: string;
}

const readVersion = ({ layer_items, layer_summary, catalog_rows, ...row }: StoredVersion): VersionRow => ({
  ...row,
  product_type: row.product_type as PlaybookType,
  state: row.state as PlaybookVersionState,
  items: itemsSchema.parse(layer_items ?? []),
  rows: catalogSchema.parse(catalog_rows),
  summary: layer_summary ?? '',
});

/** Every version of a playbook, the newest first. */
export async function readVersions(ctx: ReadContext, type: PlaybookType): Promise<VersionRow[]> {
  return (await versionRows(ctx).where('p.product_type', '=', type).execute()).map(readVersion);
}

/** One change of a playbook at a time, until the transaction ends: one version is live, and each has its number. */
export async function lockPlaybook(ctx: WriteContext, type: PlaybookType): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`playbook_versions ${type}`}, 0))`.execute(
    ctx.trx,
  );
}

export function versionOf(versions: readonly VersionRow[], version: number): VersionRow {
  const found = versions.find((one) => one.version === version);
  if (found === undefined) throw refuse.notFound('version of this playbook');
  return found;
}
export const liveOf = (versions: readonly VersionRow[]) =>
  versions.find(({ state }) => state === 'live') ?? null;
export const nameOf = (row: Pick<VersionRow, 'product_type' | 'version'>) =>
  `${row.product_type}, version ${row.version}`;
export const refOf = ({ product_type, version }: VersionRow) => ({ product_type, version });

/** What a version is read against: the one that served before it, or the live one for one that never served. */
export function comparedWith(row: VersionRow, versions: readonly VersionRow[]): VersionRow | null {
  if (row.previous_id !== null) return versions.find(({ id }) => id === row.previous_id) ?? null;
  return row.promoted_at === null ? liveOf(versions) : null;
}

/** What the versions stand on: every run about them, and what has to pass now. */
export interface Standing {
  runs: readonly RunRow[];
  mustPass: MustPass;
}
export async function readStanding(ctx: ReadContext, versions: readonly VersionRow[]): Promise<Standing> {
  const runs = await readRunsAbout(ctx, versions);
  return { runs, mustPass: await readMustPass(ctx, runs) };
}

/** Whether the comparison of a version opens the gate. It has to win, against the version that is live. */
export function winOf(
  row: VersionRow,
  versions: readonly VersionRow[],
  { runs, mustPass }: Standing,
  now: Date,
): Gate {
  const liveId = liveOf(versions)?.id ?? null;
  return gateOf(
    runs.find(({ id }) => id === row.eval_run_id),
    {
      isAbout: (candidate) =>
        candidate.playbook_version_id === row.id &&
        candidate.instruction_version_id === row.instruction_version_id,
      mustWin: true,
      ...(row.promoted_at === null
        ? { isAgainstLive: (baseline) => (baseline?.playbook_version_id ?? null) === liveId }
        : {}),
    },
    mustPass,
    now,
  );
}

/** Every run about one of these versions, the newest first. */
export async function readRunsAbout(ctx: ReadContext, versions: readonly VersionRow[]): Promise<RunRow[]> {
  if (versions.length === 0) return [];
  return readRuns(
    await runRows(ctx)
      .where(
        sql<string>`e.candidate ->> 'playbook_version_id'`,
        'in',
        versions.map(({ id }) => id),
      )
      .orderBy('e.created_at', 'desc')
      .orderBy('e.id', 'desc')
      .execute(),
  );
}

const isSame = (a: LayerItem, b: LayerItem) =>
  a.version === b.version && a.text === b.text && a.source === b.source;

function countChanges(before: VersionRow | null, after: VersionRow): PlaybookVersion['changes'] {
  const items = after.items.map((item) => {
    const old = before?.items.find(({ id }) => id === item.id);
    return old === undefined ? 'added' : isSame(old, item) ? 'same' : 'rewritten';
  });
  const rows = after.rows.map((row) => {
    const old = before?.rows.find(({ knowledge_item_id }) => knowledge_item_id === row.knowledge_item_id);
    return old === undefined ? 'added' : old.version === row.version ? 'same' : 'rewritten';
  });
  const count = (words: readonly string[], retired: number) => ({
    added: words.filter((word) => word === 'added').length,
    rewritten: words.filter((word) => word === 'rewritten').length,
    retired,
    same: words.filter((word) => word === 'same').length,
  });
  const left = <Item>(old: readonly Item[], now: readonly Item[], key: (item: Item) => string) =>
    old.filter((item) => !now.some((one) => key(one) === key(item))).length;
  return {
    items: count(
      items,
      left(before?.items ?? [], after.items, ({ id }) => id),
    ),
    rows: count(
      rows,
      left(before?.rows ?? [], after.rows, (row) => row.knowledge_item_id),
    ),
  };
}

/** Versions as every answer shows them. `versions` holds all of the playbook. */
export async function describeVersions(
  ctx: ReadContext,
  rows: readonly VersionRow[],
  versions: readonly VersionRow[],
): Promise<PlaybookVersion[]> {
  const standing = await readStanding(ctx, rows);
  const { runs } = standing;
  const comparisons = await describeRuns(ctx, runs);
  const shadowed = rows.filter(({ state }) => state === 'in_shadow').map(({ id }) => id);
  const shadows =
    shadowed.length === 0
      ? []
      : await ctx.trx
          .selectFrom('shadow_runs')
          .select(['id', 'candidate_playbook_version_id'])
          .where('candidate_playbook_version_id', 'in', shadowed)
          .orderBy('started_at', 'desc')
          .execute();
  return rows.map((row) => {
    const before = comparedWith(row, versions);
    const { promoted_at } = row;
    const watchedUntil = promoted_at === null ? null : new Date(promoted_at.getTime() + watchMs);
    const isProven = runs.some(
      (run) =>
        run.candidate.playbook_version_id === row.id &&
        run.candidate.whole_suite &&
        run.passed === true &&
        run.finished_at !== null &&
        promoted_at !== null &&
        run.finished_at > promoted_at,
    );
    return {
      id: row.id,
      product_type: row.product_type,
      version: row.version,
      state: row.state,
      note: row.note,
      summary: row.summary,
      items: row.items.length,
      rows: row.rows.length,
      compared_with: before?.version ?? null,
      changes: countChanges(before, row),
      saved_by: row.author,
      created_at: row.created_at,
      promoted_at,
      promoted_by: row.promoter,
      retired_at: row.retired_at,
      gate: {
        ...winOf(row, versions, standing, ctx.now),
        comparison: comparisons.find(({ id }) => id === row.eval_run_id) ?? null,
      },
      override:
        row.override_reason === null ? null : { reason: row.override_reason, is_not_evaluated: !isProven },
      shadow_run_id: shadows.find((one) => one.candidate_playbook_version_id === row.id)?.id ?? null,
      shadow_ends_at: row.shadow_ends_at,
      watched_until:
        row.state === 'live' && row.previous_id !== null && watchedUntil !== null && watchedUntil > ctx.now
          ? watchedUntil
          : null,
      rolls_back_to:
        row.state === 'live' ? (versions.find(({ id }) => id === row.previous_id)?.version ?? null) : null,
    };
  });
}

/**
 * Refuses a version that would bring back what was taken away since it was saved: a row of the catalog that was
 * retired, or a change whose proposal was rolled back (16 section 11.3).
 */
export async function refuseTakenBack(ctx: ReadContext, row: VersionRow): Promise<void> {
  const ids = row.rows.map(({ knowledge_item_id }) => knowledge_item_id);
  const { rows } = await sql<{ key: string | null; why: string }>`
    select i.key, 'retired' as why from knowledge_items i
    where i.id = any (${ids}::uuid[]) and i.state = 'retired'
    union all
    select i.key, 'rolled back' from knowledge_versions v
      join knowledge_items i on i.id = v.item_id
      join learning_proposals p on p.id = v.proposal_id and p.state = 'rolled_back'
    where (v.item_id, v.version) in (select x.knowledge_item_id, x.version
      from jsonb_to_recordset(${JSON.stringify(row.rows)}::jsonb) as x (knowledge_item_id uuid, version integer))
    union all
    select null, 'rolled back' from learning_proposals p
    where p.id = ${row.layer_proposal_id}::uuid and p.state = 'rolled_back'
    order by 1`.execute(ctx.trx);
  if (rows.length === 0) return;
  const words = rows.map(({ key, why }) => `${key ?? 'its instruction layer'} was ${why}`);
  throw refuse.state(
    'holding what was taken back',
    `Since it was saved, ${words.join(', ')}. Save a version without it.`,
    'playbook.draft_save',
  );
}

/** One version for the answer of an operation that changed it. */
export async function describeVersion(
  ctx: ReadContext,
  type: PlaybookType,
  id: string,
): Promise<PlaybookVersion> {
  const versions = await readVersions(ctx, type);
  const [shown] = await describeVersions(
    ctx,
    versions.filter((one) => one.id === id),
    versions,
  );
  if (shown === undefined) throw new Error(`The version ${id} of the playbook was not kept`);
  return shown;
}

/** The names and the facts of catalog rows, by their item. */
async function readRows(ctx: ReadContext, rows: readonly CatalogRow[]): Promise<Map<CatalogRow, ShownRow>> {
  if (rows.length === 0) return new Map();
  const ids = [...new Set(rows.map((row) => row.knowledge_item_id))];
  const items = await ctx.trx
    .selectFrom('knowledge_items')
    .select(['id', 'key', 'title', 'version', 'phase', 'route', 'text_tier', 'state'])
    .where('id', 'in', ids)
    .execute();
  const made = await ctx.trx
    .selectFrom('knowledge_versions')
    .select(['item_id', 'version', 'proposal_id'])
    .where('item_id', 'in', ids)
    .execute();
  return new Map(
    rows.flatMap((row) => {
      const item = items.find(({ id }) => id === row.knowledge_item_id);
      if (item === undefined) return [];
      const version = made.find((one) => one.item_id === item.id && one.version === row.version);
      return [
        [
          row,
          {
            knowledge_item_id: item.id,
            key: item.key,
            title: item.title,
            version: row.version,
            current_version: item.version,
            phase: item.phase as ShownRow['phase'],
            route: item.route as ShownRow['route'],
            text_tier: item.text_tier as ShownRow['text_tier'],
            state: item.state as ShownRow['state'],
            proposal_id: version?.proposal_id ?? null,
          },
        ] as const,
      ];
    }),
  );
}

type Whole = Pick<PlaybookAnswer, 'layer' | 'layer_retired' | 'catalog' | 'catalog_retired'>;

/** The whole of a version, each part with what became of it since `before`. */
export async function readWhole(
  ctx: ReadContext,
  row: VersionRow,
  before: VersionRow | null,
): Promise<Whole> {
  const shown = await readRows(ctx, [...row.rows, ...(before?.rows ?? [])]);
  const show = (item: LayerItem) => ({ ...item, source: item.source ?? null });
  return {
    layer: row.items.map((item) => {
      const old = before?.items.find(({ id }) => id === item.id);
      const change = old === undefined ? 'added' : isSame(old, item) ? 'same' : 'rewritten';
      return { ...show(item), change, before: change === 'rewritten' ? (old?.text ?? null) : null };
    }),
    layer_retired: (before?.items ?? [])
      .filter((item) => !row.items.some(({ id }) => id === item.id))
      .map(show),
    catalog: row.rows.flatMap((one) => {
      const facts = shown.get(one);
      if (facts === undefined) return [];
      const old = before?.rows.find((other) => other.knowledge_item_id === one.knowledge_item_id);
      const change = old === undefined ? 'added' : old.version === one.version ? 'same' : 'rewritten';
      return [{ ...facts, change, before_version: change === 'rewritten' ? (old?.version ?? null) : null }];
    }),
    catalog_retired: (before?.rows ?? [])
      .filter((one) => !row.rows.some((other) => other.knowledge_item_id === one.knowledge_item_id))
      .flatMap((one) => shown.get(one) ?? []),
  };
}

/** Whether a call shows the same instruction layer with both: what an item says, and nothing about it. */
export const isSameLayer = (a: VersionRow | null, b: VersionRow | null): boolean =>
  JSON.stringify(a?.items.map(({ text }) => text) ?? []) ===
  JSON.stringify(b?.items.map(({ text }) => text) ?? []);

/**
 * The version of a playbook whose instruction layer this is, with its catalog rows. It is how the job `eval.run`
 * knows which rows go with each side of a comparison: a side names the version of the layer, and each version of a
 * playbook has a layer of its own. Null for a layer of no playbook.
 */
export async function playbookOfLayer(
  { trx }: Pick<ReadContext, 'trx'>,
  instructionVersionId: string,
): Promise<{ id: string; product_type: PlaybookType; version: number; rows: CatalogRow[] } | null> {
  const row = await trx
    .selectFrom('playbook_versions')
    .select(['id', 'product_type', 'version', 'catalog_rows'])
    .where('instruction_version_id', '=', instructionVersionId)
    .executeTakeFirst();
  if (row === undefined) return null;
  const { catalog_rows, ...version } = row;
  return {
    ...version,
    product_type: version.product_type as PlaybookType,
    rows: catalogSchema.parse(catalog_rows),
  };
}

type Watched = NonNullable<PlaybookAnswer['watch']>['since'];
type Counted = Watched['sent_back'];

/** What the watch reads with: a handler has it, and so has a job of the platform. */
type Watcher = Pick<ReadContext, 'trx' | 'now'>;

async function readSignals(ctx: Watcher, type: PlaybookType, from: Date, until: Date): Promise<Watched> {
  const { rows } = await sql<{ signal: string; n: number; of_all: number }>`
    select signal, n, of_all from app.playbook_signals(${type}, ${from}, ${until})`.execute(ctx.trx);
  const of = (signal: string): Counted => {
    const row = rows.find((one) => one.signal === signal);
    return { count: row?.n ?? 0, of: row?.of_all ?? 0 };
  };
  const day = (at: Date) => at.toISOString().slice(0, 10);
  return {
    from: day(from),
    until: day(until),
    sent_back: of('sent_back'),
    rewritten: of('rewritten'),
    checks_flagged: of('checks_flagged'),
  };
}

/**
 * Small numbers say little: a change is one only when the difference is more than twice the square root of the two
 * counts (15 section 11.1). The two times saw different numbers of texts, so both counts are taken for each text.
 */
export function hasRisen(before: Counted, since: Counted): boolean {
  if (before.of === 0 || since.of === 0) return false;
  const difference = since.count / since.of - before.count / before.of;
  return difference > 2 * Math.sqrt(since.count / since.of ** 2 + before.count / before.of ** 2);
}

/** The 28 days before a promotion, and the time since, at most as long (16 section 11.3). */
export async function readWatch(
  ctx: Watcher,
  row: Pick<VersionRow, 'product_type' | 'promoted_at' | 'retired_at'>,
): Promise<PlaybookAnswer['watch']> {
  const at = row.promoted_at;
  if (at === null) return null;
  const end = Math.min(at.getTime() + watchMs, ctx.now.getTime() + 1, row.retired_at?.getTime() ?? Infinity);
  const before = await readSignals(ctx, row.product_type, new Date(at.getTime() - watchMs), at);
  const since = await readSignals(ctx, row.product_type, at, new Date(end));
  return { before, since, has_worsened: risenIn({ before, since }).length > 0 };
}

const signals = ['sent_back', 'rewritten', 'checks_flagged'] as const;
const risenIn = ({ before, since }: { before: Watched; since: Watched }) =>
  signals.filter((signal) => hasRisen(before[signal], since[signal]));

/**
 * The live versions that do worse than what served before them, inside the 28 days of their watch, for the job that
 * raises the alert (16 section 11.3). Nothing is changed by it: a person decides. Read as the admin app.
 */
export async function readWorsened(ctx: Watcher) {
  const live = await ctx.trx
    .selectFrom('playbook_versions')
    .select(['id', 'product_type', 'version', 'promoted_at', 'retired_at'])
    .where('state', '=', 'live')
    .where('previous_id', 'is not', null)
    .where('promoted_at', '>', new Date(ctx.now.getTime() - watchMs))
    .orderBy('product_type')
    .execute();
  const worsened = [];
  for (const { id, version, ...row } of live) {
    const product_type = row.product_type as PlaybookType;
    const watch = await readWatch(ctx, { ...row, product_type });
    if (watch === null || !watch.has_worsened) continue;
    worsened.push({
      playbook_version_id: id,
      product_type,
      version,
      risen: risenIn(watch).map((signal) => ({
        signal,
        before: watch.before[signal],
        since: watch.since[signal],
      })),
    });
  }
  return worsened;
}

/**
 * Ends every shadow run of a playbook, because the version it was held against serves no more. A version that was
 * in shadow waits for a person again. Answers the runs that ended.
 */
async function endShadows(ctx: WriteContext, versions: readonly VersionRow[]): Promise<string[]> {
  const running = await ctx.trx
    .selectFrom('shadow_runs')
    .select('id')
    .where(
      'candidate_playbook_version_id',
      'in',
      versions.map(({ id }) => id),
    )
    .where('ended_at', 'is', null)
    .orderBy('started_at')
    .execute();
  for (const { id } of running) await stopShadow(ctx, id);
  for (const { id, state } of versions) {
    if (state !== 'in_shadow') continue;
    await ctx.transition({ table: 'playbook_versions', id, to: 'in_evaluation', as: 'playbook.shadow_stop' });
  }
  return running.map(({ id }) => id);
}

/** Makes the instruction layer of a version the one that runs which start now read. */
async function putLayerInService(ctx: WriteContext, next: VersionRow): Promise<void> {
  const layer = await ctx.trx
    .selectFrom('instructions')
    .select(['id', 'current_version_id'])
    .where('org_id', 'is', null)
    .where('layer', '=', 'playbook')
    .where('product_type', '=', next.product_type)
    .forUpdate()
    .executeTakeFirst();
  if (layer === undefined || layer.current_version_id === next.instruction_version_id) return;
  // The layer of a playbook has no state of its own to decide: it follows the version of the playbook.
  const current = await ctx.trx
    .selectFrom('instruction_versions')
    .select('id')
    .where('instruction_id', '=', layer.id)
    .where('state', '=', 'current')
    .execute();
  for (const { id } of current) await stepVersion(ctx, id, ['current'], 'superseded');
  if (next.instruction_version_id !== null) {
    await stepVersion(ctx, next.instruction_version_id, ['draft', 'superseded'], 'current');
  }
  await ctx.trx
    .updateTable('instructions')
    .set({ current_version_id: next.instruction_version_id })
    .where('id', '=', layer.id)
    .execute();
}

/**
 * Takes the live version out of service and puts `next` in its place. New runs use it, and those under way finish
 * on theirs. The caller holds the lock of `lockPlaybook`.
 */
export async function putInService(
  ctx: WriteContext,
  {
    versions,
    next,
    set,
  }: {
    versions: readonly VersionRow[];
    next: VersionRow;
    set: Readonly<Record<string, unknown>>;
  },
): Promise<string[]> {
  const from = liveOf(versions);
  const ended = await endShadows(ctx, versions);
  if (from !== null) await ctx.transition({ table: 'playbook_versions', id: from.id, to: 'retired' });
  await ctx.transition({ table: 'playbook_versions', id: next.id, to: 'live', set });
  await putLayerInService(ctx, next);
  return ended;
}

/**
 * The approved proposals of the learning ledger behind a version: those that made its instruction layer or that
 * one of its comparisons was for, and those that made a row of its catalog say what the version before did not.
 */
export async function proposalsBehind(ctx: ReadContext, from: VersionRow, next: VersionRow) {
  const changed = from.rows.filter(
    (row) =>
      !next.rows.some(
        (old) => old.knowledge_item_id === row.knowledge_item_id && old.version === row.version,
      ),
  );
  const layerId = from.instruction_version_id;
  const { rows } = await sql<{ id: string; target: 'knowledge' | 'instruction' | 'playbook' }>`
    select l.id, l.target from learning_proposals l
    where l.org_id is null and l.state = 'approved' and (
      l.instruction_version_id = ${layerId}::uuid
      or l.eval_run_id in (select e.id from eval_runs e where e.candidate ->> 'playbook_version_id' = ${from.id})
      or l.id = (select i.proposal_id from instruction_versions i where i.id = ${layerId}::uuid)
      or l.id in (
        select v.proposal_id from knowledge_versions v
        join jsonb_to_recordset(${JSON.stringify(changed)}::jsonb) as c (knowledge_item_id uuid, version int)
          on c.knowledge_item_id = v.item_id and c.version = v.version
      )
    )
    order by l.created_at, l.id`.execute(ctx.trx);
  return rows;
}

/**
 * Sets them to rolled back, and with that the "proposed for the platform" entry of a lesson behind one, which
 * reads the state of its proposal. A change of the shared knowledge is undone with it, by the operation whose
 * work that is.
 */
export async function rollBackProposals(
  ctx: WriteContext,
  proposals: Awaited<ReturnType<typeof proposalsBehind>>,
  reason: string,
): Promise<void> {
  for (const { id, target } of proposals) {
    if (target === 'knowledge') {
      await ctx.callAdmin('review.rollback', { proposal_id: id, reason }, { confirm: true });
      continue;
    }
    await ctx.transition({
      table: 'learning_proposals',
      id,
      from: ['approved'],
      to: 'rolled_back',
      set: { rollback_reason: reason },
      as: 'review.rollback',
      event: 'proposal.rolled_back',
    });
    const stored = await ctx.trx
      .selectFrom('learning_proposals')
      .select('shared_ref')
      .where('id', '=', id)
      .executeTakeFirst();
    if (stored?.shared_ref !== null && stored?.shared_ref !== undefined) {
      await ctx.enqueue({
        kind: 'knowledge.apply_change',
        payload: { learning_proposal_id: id },
        key: `knowledge.apply_change:${id}`,
      });
    }
  }
}
