/**
 * The platform's side of the learning ledger: what a proposal would change, what speaks for it and how long it has
 * waited. Chapter 16 sections 9 to 11, chapter 18b section 5.12, chapter 21 section 21.
 */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import {
  type ItemChangeInProposal,
  type Proposal,
  type ProposalDiff,
  type ProposalEvidence,
  type ProposalRef,
  type ProposalRow,
  type ProposalSource,
  proposalDiffSchema,
  proposalEvidenceSchema,
} from '@superseo/api-contract/ops/admin/review';
import type { KnowledgeContent } from '@superseo/api-contract/ops/main/knowledge';
import type { LearningProposals } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { describeGate, readRuns, runRows } from '../evaluations/comparisons.ts';
import { findSuite } from '../evaluations/suites.ts';
import { staffNames } from '../fleet/names.ts';
import { touchesOf } from './admin.ts';
import { capturesOf } from './captures.ts';
import { contentOf, type ItemRow, items, readContent, showDiff, showSource } from './item.ts';

export type StoredProposal = Selectable<LearningProposals>;

/** The states in which a proposal is in the queue. The others are ends, and `approved`. */
export const waitingStates = ['proposed', 'comparing', 'compared'] as const;
const isWaiting = (state: string): boolean => (waitingStates as readonly string[]).includes(state);

/** Where a proposal came from, as the queue is filtered (18b section 5.12). */
export function sourceOf({ kind, origin }: Pick<StoredProposal, 'kind' | 'origin'>): ProposalSource {
  if (kind === 'dated_change' || origin === 'watch') return 'dated';
  if (origin === 'lesson' || origin === 'triggered') return 'results';
  return origin === 'admin' ? 'admin' : 'research';
}
/** The same for a query over `learning_proposals l`. */
export const sourceInSql: RawBuilder<ProposalSource> = sql`case
  when l.kind = 'dated_change' or l.origin = 'watch' then 'dated'
  when l.origin in ('lesson', 'triggered') then 'results'
  when l.origin = 'admin' then 'admin' else 'research' end`;

/** A proposal of the platform. An organization's own is not in this queue, and is not said to exist. */
export async function findProposal(ctx: ReadContext, id: string): Promise<StoredProposal> {
  const row = await ctx.trx
    .selectFrom('learning_proposals')
    .selectAll()
    .where('id', '=', id)
    .where('org_id', 'is', null)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('proposal');
  return row;
}

/** What it would change. A proposal about a layer of the instructions changes no item. */
export const diffOfProposal = ({ target, diff }: Pick<StoredProposal, 'target' | 'diff'>): ProposalDiff =>
  proposalDiffSchema.parse(target === 'knowledge' ? diff : {});
export const evidenceOf = ({ evidence }: Pick<StoredProposal, 'evidence'>): ProposalEvidence[] =>
  z.array(proposalEvidenceSchema).parse(evidence);

const touched = (diff: ProposalDiff): string[] =>
  diff.changes.flatMap((change) => (change.action === 'add' ? [] : [change.knowledge_item_id]));
/** The items it changes, the one it is mainly about first. */
export const itemIdsOf = (row: StoredProposal, diff: ProposalDiff): string[] => [
  ...new Set([...(row.knowledge_item_id === null ? [] : [row.knowledge_item_id]), ...touched(diff)]),
];
const added = (diff: ProposalDiff) => diff.changes.find((change) => change.action === 'add')?.values;

/** Dates, and what follows from the sources: how strong they are and how far they agree. */
const datesAndSources = new Set<string>([
  'effective_on',
  'verify_every_days',
  'evidence_strength',
  'confidence',
] satisfies (keyof KnowledgeContent)[]);

/**
 * Whether it changes what agents do, and not only a date or a source: then it has to win a comparison before it is
 * approved (16 section 10). A dated change is a date, whatever is said of it, until it is made something else.
 */
export function needsComparison(diff: ProposalDiff, kindOf: (itemId: string) => string | undefined): boolean {
  return diff.changes.some((change) => {
    if (change.action === 'add') return change.values.kind !== 'dated_change';
    if (
      kindOf(change.knowledge_item_id) === 'dated_change' &&
      (change.action === 'retire' || (change.values.kind ?? 'dated_change') === 'dated_change')
    ) {
      return false;
    }
    return (
      change.action === 'retire' || Object.keys(change.values).some((name) => !datesAndSources.has(name))
    );
  });
}

const kindWords: Readonly<Record<string, string>> = {
  add: 'An item to add',
  edit: 'An edit',
  merge: 'Items to merge',
  retire: 'An item to retire',
  dated_change: 'A dated change',
  lesson_record: 'What results showed',
};

interface Known {
  readonly items: ReadonlyMap<string, ItemRow>;
  readonly staff: ReadonlyMap<string, string>;
  readonly versions: ReadonlyMap<string, number>;
}

async function readKnown(ctx: ReadContext, rows: readonly StoredProposal[]): Promise<Known> {
  const ids = [...new Set(rows.flatMap((row) => itemIdsOf(row, diffOfProposal(row))))];
  const found =
    ids.length === 0
      ? []
      : (await sql<ItemRow>`select * from ${items} k where k.id = any (${ids}::uuid[])`.execute(ctx.trx))
          .rows;
  const made = rows.flatMap(({ knowledge_version_id }) => knowledge_version_id ?? []);
  const versions =
    made.length === 0
      ? []
      : await ctx.trx
          .selectFrom('knowledge_versions')
          .select(['id', 'version'])
          .where('id', 'in', made)
          .execute();
  return {
    items: new Map(found.map((item) => [item.id, item])),
    staff: await staffNames(
      ctx,
      rows.flatMap((row) => [
        row.decided_by_identity_id,
        row.rolled_back_by_identity_id,
        row.proposed_by_identity_id,
      ]),
    ),
    versions: new Map(versions.map(({ id, version }) => [id, version])),
  };
}

const nameOf = (known: Known, identityId: string | null): string | null =>
  identityId === null ? null : (known.staff.get(identityId) ?? null);

function toRef(row: StoredProposal, diff: ProposalDiff, known: Known): Wire<ProposalRef> {
  const item = known.items.get(itemIdsOf(row, diff)[0] ?? '');
  return {
    id: row.id,
    kind: row.kind as ProposalRef['kind'],
    target: row.target as ProposalRef['target'],
    origin: row.origin as ProposalRef['origin'],
    source: sourceOf(row),
    state: row.state as ProposalRef['state'],
    title: item?.title ?? added(diff)?.title ?? diff.record?.claim ?? kindWords[row.kind] ?? row.kind,
    proposed_at: row.created_at,
    decided_at: row.decided_at,
    decided_by: nameOf(known, row.decided_by_identity_id),
    decision_reason: row.decision_reason,
    rolled_back_at: row.rolled_back_at,
    rolled_back_by: nameOf(known, row.rolled_back_by_identity_id),
    rollback_reason: row.rollback_reason,
  };
}

const itemRefOf = ({ id, title, version }: ItemRow) => ({ id, title, version });
const hour = 3_600_000;

function toRow(ctx: ReadContext, row: StoredProposal, known: Known): Wire<ProposalRow> {
  const diff = diffOfProposal(row);
  const item = known.items.get(itemIdsOf(row, diff)[0] ?? '');
  const about = item ?? added(diff);
  const evidence = evidenceOf(row);
  const waiting = isWaiting(row.state);
  const until = waiting ? ctx.now : (row.decided_at ?? row.expires_at ?? ctx.now);
  const dates = evidence.map(({ source_date, read_on }) => source_date ?? read_on).sort();
  return {
    ...toRef(row, diff, known),
    item: item === undefined ? null : itemRefOf(item),
    surface: about?.surface ?? diff.record?.surface ?? null,
    product_types: about?.product_types ?? (diff.record === null ? [] : [diff.record.product_type]),
    waited_hours: Math.max(0, Math.floor((until.getTime() - row.created_at.getTime()) / hour)),
    expires_at: waiting ? row.expires_at : null,
    evidence: { sources: evidence.length, newest_on: dates.at(-1) ?? null },
    needs_comparison: needsComparison(diff, (id) => known.items.get(id)?.kind),
    comparison_won: row.comparison_won,
    question: row.question,
    asked_at: row.asked_at,
    made_version: known.versions.get(row.knowledge_version_id ?? '') ?? null,
  };
}

export async function showProposalRefs(
  ctx: ReadContext,
  rows: readonly StoredProposal[],
): Promise<Wire<ProposalRef>[]> {
  const known = await readKnown(ctx, rows);
  return rows.map((row) => toRef(row, diffOfProposal(row), known));
}

export async function showProposalRows(
  ctx: ReadContext,
  rows: readonly StoredProposal[],
): Promise<Wire<ProposalRow>[]> {
  const known = await readKnown(ctx, rows);
  return rows.map((row) => toRow(ctx, row, known));
}

/** What the item said when the change was written: the version it names, where the item has moved on since. */
async function baseOf(ctx: ReadContext, item: ItemRow, version: number): Promise<Partial<KnowledgeContent>> {
  if (item.version === version) return contentOf(item);
  const kept = await ctx.trx
    .selectFrom('knowledge_versions')
    .select('content')
    .where('item_id', '=', item.id)
    .where('version', '=', version)
    .executeTakeFirst();
  return { ...contentOf(item), ...readContent(kept?.content ?? {}) };
}

const isSaid = (value: unknown): boolean =>
  value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);

/** How the comparison was graded: the graders of the cases that ran (26 section 7). */
async function gradersOf(ctx: ReadContext, evalRunId: string | null): Promise<Proposal['graded_by']> {
  if (evalRunId === null) return [];
  const [run] = readRuns(await runRows(ctx).where('e.id', '=', evalRunId).execute());
  const suite = run === undefined ? null : await findSuite(ctx, run.task);
  const ran = new Set(run?.case_results.map(({ key }) => key));
  return [
    ...new Set(
      (suite?.cases ?? [])
        .filter(({ key }) => ran.has(key))
        .flatMap(({ graders }) => graders.map(({ kind }) => kind)),
    ),
  ].sort();
}

export async function showProposal(ctx: ReadContext, row: StoredProposal): Promise<Wire<Proposal>> {
  const known = await readKnown(ctx, [row]);
  const diff = diffOfProposal(row);
  const shown = toRow(ctx, row, known);
  const readSources = evidenceOf(row).map((source, n) =>
    showSource(ctx, source, `proposal ${row.id}, source ${n + 1}`),
  );
  const captures = await capturesOf(ctx, [row.origin_run_id ?? row.id], readSources);
  const showChange = async (
    change: ItemChangeInProposal,
    n: number,
  ): Promise<Proposal['changes'][number]> => {
    const sources =
      change.action === 'retire' || change.sources === undefined
        ? null
        : change.sources.map((source, m) =>
            showSource(ctx, source, `proposal ${row.id}, change ${n + 1}, source ${m + 1}`),
          );
    const plain = { is_outdated: false, retired_reason: null, replaced_by: null };
    if (change.action === 'add') {
      return {
        ...plain,
        action: 'add',
        item: null,
        fields: showDiff({}, change.values).filter(({ after }) => isSaid(after)),
        sources:
          sources ?? readSources.flatMap(({ url, ...source }) => (url === null ? [] : [{ ...source, url }])),
      };
    }
    const item = known.items.get(change.knowledge_item_id);
    if (item === undefined) throw new Error('A proposal changes an item that is not there');
    const about = {
      ...plain,
      item: itemRefOf(item),
      is_outdated: isWaiting(row.state) && item.version !== change.based_on_version,
      sources,
    };
    if (change.action === 'edit') {
      const base = await baseOf(ctx, item, change.based_on_version);
      return { ...about, action: 'edit', fields: showDiff(base, change.values) };
    }
    const by = change.replaced_by;
    const byItem = by === null || by === 'added' ? undefined : known.items.get(by);
    const replacing = by === 'added' ? added(diff)?.title : (byItem?.title ?? (await titleOf(ctx, by)));
    return {
      ...about,
      action: 'retire',
      fields: [],
      retired_reason: change.reason,
      replaced_by: replacing === undefined ? null : { id: by === 'added' ? null : by, title: replacing },
    };
  };
  const changes: Proposal['changes'] = [];
  for (const [n, change] of diff.changes.entries()) changes.push(await showChange(change, n));

  const needsGate = shown.needs_comparison || row.eval_run_id !== null;
  return {
    ...shown,
    note: diff.note,
    weakened_by: diff.weakened_by,
    changes,
    record: diff.record,
    read_sources: readSources.map((source, n) => ({ ...source, capture_url: captures[n] ?? null })),
    touches: (await touchesOf(ctx, itemIdsOf(row, diff)))(),
    proposed_by: {
      by:
        row.origin === 'lesson'
          ? 'lesson'
          : row.origin === 'admin' || row.proposed_by_identity_id !== null
            ? 'staff'
            : 'research_run',
      name: row.origin === 'lesson' ? null : nameOf(known, row.proposed_by_identity_id),
      run_id: row.origin_run_id,
    },
    graded_by: await gradersOf(ctx, row.eval_run_id),
    // `evaluation.run` ties the run to the proposal, and what a proposal says is never changed after that.
    gate: needsGate ? await describeGate(ctx, row.eval_run_id, { isAbout: () => true, mustWin: true }) : null,
  };
}

async function titleOf(ctx: ReadContext, id: string | null): Promise<string | undefined> {
  if (id === null) return undefined;
  const row = await ctx.trx
    .selectFrom('knowledge_items')
    .select('title')
    .where('id', '=', id)
    .executeTakeFirst();
  return row?.title;
}
