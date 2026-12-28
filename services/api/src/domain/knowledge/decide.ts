/**
 * The door into the shared knowledge: an admin's edit is proposed, and a proposal is approved, rejected or rolled
 * back. A person decides each of them. Chapter 16 sections 10 and 11, chapter 21 section 21.
 */
import type { AdminInput, Wire } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type {
  ItemChangeInProposal,
  ProposalDiff,
  ProposalEvidence,
  ProposalRow,
} from '@superseo/api-contract/ops/admin/review';
import type {
  EvidenceStrength,
  KnowledgeSource,
  KnowledgeVersionContent,
} from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { describeGate } from '../evaluations/comparisons.ts';
import { touchesOf } from './admin.ts';
import { diffOf, findItem, type ItemRow, items, stored } from './item.ts';
import {
  diffOfProposal,
  evidenceOf,
  findProposal,
  itemIdsOf,
  needsComparison,
  type StoredProposal,
  showProposalRows,
} from './proposals.ts';
import {
  addItem,
  checkRestored,
  editItem,
  fieldsOf,
  lockAll,
  openDrafts,
  type Restored,
  readRestored,
  restoreItem,
  retireItem,
  reviveItem,
  takenBy,
  versionsOf,
  wholeOf,
} from './write.ts';

type Of<Action> = Extract<ItemChangeInProposal, { action: Action }>;
const partsOf = ({ changes }: Pick<ProposalDiff, 'changes'>) => ({
  adds: changes.filter((change): change is Of<'add'> => change.action === 'add'),
  edits: changes.filter((change): change is Of<'edit'> => change.action === 'edit'),
  retires: changes.filter((change): change is Of<'retire'> => change.action === 'retire'),
});

async function readItems(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, ItemRow>> {
  if (ids.length === 0) return new Map();
  const { rows } = await sql<ItemRow>`select * from ${items} k where k.id = any (${ids}::uuid[])`.execute(
    ctx.trx,
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/** The items that a set of changes is about, with those that take the place of others. */
const namedIn = (changes: readonly ItemChangeInProposal[]): string[] => [
  ...new Set(
    changes.flatMap((change) => {
      if (change.action === 'add') return [];
      const by = change.action === 'retire' ? change.replaced_by : null;
      return [change.knowledge_item_id, ...(by === null || by === 'added' ? [] : [by])];
    }),
  ),
];

/** The sources that an item to add comes with: its own, or the pages of the proposal. */
const sourcesOfAdd = (change: Of<'add'>, evidence: readonly ProposalEvidence[]): KnowledgeSource[] =>
  change.sources ?? evidence.flatMap(({ url, ...source }) => (url === null ? [] : [{ ...source, url }]));

const rowOf = async (ctx: WriteContext, id: string): Promise<Wire<ProposalRow>> => {
  const [shown] = await showProposalRows(ctx, [await findProposal(ctx, id)]);
  if (shown === undefined) throw new Error('The proposal was changed and is not there');
  ctx.record({ kind: 'learning_proposal', id, name: String(shown.title) });
  return shown;
};

/* ------------------------------------------------------------------------------------------------------ */
/* Proposing                                                                                              */
/* ------------------------------------------------------------------------------------------------------ */

const strongest = ['documented', 'measured', 'vendor_published', 'practitioner', 'own_results'] as const;
/** What a source is worth: one that was only seen in a search result is no more than Practitioner (16 §5.4). */
const worthOf = ({ source_kind, opened }: KnowledgeSource): number =>
  opened ? strongest.indexOf(source_kind) : Math.max(strongest.indexOf(source_kind), 3);

const bestOf = (sources: readonly KnowledgeSource[]): EvidenceStrength =>
  strongest[Math.min(...sources.map(worthOf))] as EvidenceStrength;

/** What results on the platform showed. It has no address, so it is no source of the item and speaks for it here. */
const resultsIn = (evidence: readonly ProposalEvidence[]) =>
  evidence.filter(({ url, source_kind }) => url === null && source_kind === 'own_results');

/**
 * The strength of an item is "the strongest kind among its sources" after an edit too (16 section 5.1), and it keeps
 * one that was opened. An edit that touches neither is not asked: what it says of the item is what the comparison
 * and the reviewer look at.
 */
function checkEdited(
  { values, sources }: Pick<Of<'edit'>, 'values' | 'sources'>,
  whole: KnowledgeVersionContent,
  evidence: readonly ProposalEvidence[],
): void {
  if (sources === undefined && values.evidence_strength === undefined) return;
  if (sources !== undefined && !sources.some(({ opened }) => opened)) {
    throw refuse.invalid('changes', 'It would keep no source that was opened and read.');
  }
  const results = resultsIn(evidence).map((one) => ({ ...one, url: '', opened: true }));
  const all = [...(sources ?? whole.sources), ...results];
  if (all.length === 0) {
    throw refuse.invalid('changes', 'It has no source that says how strong it is. Name its sources with it.');
  }
  const best = bestOf(all);
  if ((values.evidence_strength ?? whole.evidence_strength) !== best) {
    throw refuse.invalid(
      'changes',
      `An item has the strength of its best source, which would be ${best.replaceAll('_', ' ')}.`,
    );
  }
}

/** Whether a page was opened and read for this edit: one of the proposal, or one that the item did not have so. */
const wasReadFor = (
  { sources = [] }: Pick<Of<'edit'>, 'sources'>,
  whole: KnowledgeVersionContent,
  evidence: readonly ProposalEvidence[],
): boolean =>
  evidence.some(({ url, opened }) => url !== null && opened) ||
  sources.some(
    ({ url, read_on, opened }) =>
      opened && !whole.sources.some((old) => old.url === url && old.opened && old.read_on >= read_on),
  );

/** An item to add has a source that was opened, and enters at the strength of its best one. 16 §5.4, 21 §21. */
function checkAdded(change: Of<'add'>, evidence: readonly ProposalEvidence[]): void {
  const sources = sourcesOfAdd(change, evidence);
  if (!sources.some(({ opened }) => opened)) {
    throw refuse.invalid('evidence', 'An item to add needs one source that was opened and read.');
  }
  const best = bestOf(sources);
  if (change.values.evidence_strength !== best) {
    throw refuse.invalid(
      'changes',
      `An item enters at the strength of its best source, which is ${best.replaceAll('_', ' ')}.`,
    );
  }
  if (change.values.kind === 'dated_change' && change.values.effective_on === null) {
    throw refuse.invalid('changes', 'A dated change needs its day, `effective_on`.');
  }
}

/** One item at a time: what belongs to one decision, and nothing beside it. */
function checkShape(changes: readonly ItemChangeInProposal[]): void {
  const { adds, edits, retires } = partsOf({ changes: [...changes] });
  const no = (text: string) => refuse.invalid('changes', text);
  if (adds.length + edits.length > 1)
    throw no('Change one item at a time. Propose the others by themselves.');
  if (adds.length === 1 && retires.some(({ replaced_by }) => replaced_by !== 'added'))
    throw no('An item that is retired with one that is added has `added` in `replaced_by`.');
  if (adds.length === 0 && retires.some(({ replaced_by }) => replaced_by === 'added'))
    throw no('Nothing is added here that could replace it.');
  const [edit] = edits;
  if (
    edit !== undefined &&
    retires.some(({ reason, replaced_by }) => reason !== 'merged' || replaced_by !== edit.knowledge_item_id)
  ) {
    throw no('Beside an edit only items that are merged into the edited one are retired.');
  }
  if (adds.length + edits.length === 0 && retires.length > 1)
    throw no('Retire one item at a time. Propose the others by themselves.');
  const ids = [...edits, ...retires].map(({ knowledge_item_id }) => knowledge_item_id);
  if (new Set(ids).size < ids.length) throw no('It names one item twice.');
}

/** Whether the items are still those that the changes were written for. */
async function checkItems(
  ctx: ReadContext,
  changes: readonly ItemChangeInProposal[],
  known: ReadonlyMap<string, ItemRow>,
): Promise<void> {
  for (const change of changes) {
    if (change.action !== 'add') {
      const item = known.get(change.knowledge_item_id);
      if (item === undefined)
        throw refuse.invalid('changes', `The shared knowledge has no item ${change.knowledge_item_id}.`);
      if (item.state === 'retired')
        throw refuse.state('retired', `“${item.title}” is not in use any more.`, 'knowledge.get');
      if (item.version !== change.based_on_version) {
        throw refuse.state(
          'outdated',
          `“${item.title}” has version ${item.version} now, and this was written for version ${change.based_on_version}. Propose it again from the item as it is.`,
          'knowledge.propose',
        );
      }
    }
    if (change.action === 'retire') {
      if (change.replaced_by === null || change.replaced_by === 'added') continue;
      const by = known.get(change.replaced_by);
      if (change.replaced_by === change.knowledge_item_id)
        throw refuse.invalid('changes', 'An item cannot take its own place.');
      if (by === undefined)
        throw refuse.invalid('changes', `The shared knowledge has no item ${change.replaced_by}.`);
      if (by.state === 'retired')
        throw refuse.state('retired', `“${by.title}” would take its place and is retired.`, 'knowledge.get');
      continue;
    }
    const itemId = change.action === 'edit' ? change.knowledge_item_id : null;
    const taken = await takenBy(ctx, change.values.key, itemId);
    if (taken !== undefined)
      throw refuse.invalid('changes', `“${taken}” has the key ${change.values.key} already.`);
  }
}

/** A dated change, whatever is done to it. */
const isDated = (change: ItemChangeInProposal, known: ReadonlyMap<string, ItemRow>): boolean =>
  (change.action === 'add' ? change.values.kind : known.get(change.knowledge_item_id)?.kind) ===
  'dated_change';

export async function propose(ctx: WriteContext, input: AdminInput<'knowledge.propose'>) {
  const { changes, note, evidence = [], weakened_by = '' } = input;
  checkShape(changes);
  const { adds, edits, retires } = partsOf({ changes: [...changes] });
  for (const change of adds) checkAdded(change, evidence);
  const known = await readItems(ctx, namedIn(changes));
  await checkItems(ctx, changes, known);
  for (const { knowledge_item_id, values, sources } of edits) {
    const item = known.get(knowledge_item_id);
    if (item === undefined) continue;
    const whole = await wholeOf(ctx, item);
    if (
      Object.keys(diffOf({ ...whole }, { ...values, ...(sources === undefined ? {} : { sources }) }))
        .length === 0
    )
      throw refuse.invalid('changes', `“${item.title}” says this already.`);
    checkEdited({ values, sources }, whole, evidence);
    const after = { ...whole, ...values };
    if (after.kind === 'dated_change' && after.effective_on === null)
      throw refuse.invalid('changes', 'A dated change needs its day, `effective_on`.');
  }
  const diff = { changes: [...changes], note, weakened_by, record: null } satisfies ProposalDiff;
  const same = await ctx.trx
    .selectFrom('learning_proposals')
    .select('id')
    .where('org_id', 'is', null)
    .where('origin', '=', 'admin')
    .where('state', 'in', ['proposed', 'comparing', 'compared'])
    .where('diff', '=', stored(diff))
    .where('evidence', '=', stored(evidence))
    .executeTakeFirst();
  if (same !== undefined) {
    ctx.unchanged();
    return rowOf(ctx, same.id);
  }
  const id = ctx.ids.next();
  const main = edits[0] ?? (adds.length === 0 ? retires[0] : undefined);
  const kind = changes.every((change) => isDated(change, known))
    ? 'dated_change'
    : edits.length > 0
      ? retires.length > 0
        ? 'merge'
        : 'edit'
      : retires.length > 0
        ? 'retire'
        : 'add';
  await ctx.trx
    .insertInto('learning_proposals')
    .values({
      id,
      org_id: null,
      kind,
      target: 'knowledge',
      scope: 'platform',
      origin: 'admin',
      knowledge_item_id: main?.knowledge_item_id ?? null,
      diff: stored(diff),
      evidence: stored(evidence),
      proposed_by_identity_id: ctx.who.identity_id,
      created_at: ctx.now,
    })
    .execute();
  await ctx.created({ table: 'learning_proposals', id, state: 'proposed' });
  ctx.audit({ details: { kind, knowledge_item_ids: namedIn(changes) } });
  return rowOf(ctx, id);
}

/* ------------------------------------------------------------------------------------------------------ */
/* Approving and rejecting                                                                                */
/* ------------------------------------------------------------------------------------------------------ */

/** One decision about a proposal at a time. */
const lockProposal = (ctx: WriteContext, id: string) =>
  sql`select id from learning_proposals where id = ${id}::uuid for update`.execute(ctx.trx);

const nextOf: Readonly<Record<string, string>> = {
  comparing: 'evaluation.run_get',
  approved: 'review.rollback',
  rejected: 'knowledge.propose',
  rolled_back: 'knowledge.propose',
  expired: 'knowledge.propose',
};
function mustWait(row: StoredProposal): void {
  if (row.state === 'proposed' || row.state === 'compared') return;
  throw refuse.state(
    row.state.replace('_', ' '),
    row.state === 'comparing'
      ? 'Its comparison is still running. Decide when it has ended.'
      : 'It is decided. A new proposal begins with what the item says now.',
    nextOf[row.state],
  );
}

function mustBeKnowledge({ target }: StoredProposal, instead: string): void {
  if (target === 'knowledge') return;
  throw refuse.invalid(
    'proposal_id',
    `It is about ${target === 'playbook' ? 'a playbook' : 'the instructions of the agents'}. That is decided with ${target}.${instead}.`,
  );
}

/** What an approval would do, checked against the items as they are now. */
export async function readApproval(ctx: ReadContext, input: AdminInput<'review.approve'>) {
  if (input.override_reason !== undefined) ctx.needRole('owner');
  const row = await findProposal(ctx, input.proposal_id);
  mustBeKnowledge(row, 'promote');
  mustWait(row);
  const diff = diffOfProposal(row);
  if (diff.changes.length === 0 && diff.record?.relates_to == null) {
    throw refuse.state(
      'without a change',
      'It changes no item and speaks for none. Propose the item that it should become, and reject this one.',
      'knowledge.propose',
    );
  }
  const known = await readItems(ctx, namedIn(diff.changes));
  await checkItems(ctx, diff.changes, known);
  // A research run and a lesson write proposals too, and they come through this door as well.
  const { adds, edits } = partsOf(diff);
  for (const change of adds) checkAdded(change, evidenceOf(row));
  for (const change of edits) {
    const item = known.get(change.knowledge_item_id);
    if (item !== undefined) checkEdited(change, await wholeOf(ctx, item), evidenceOf(row));
  }
  if (input.eval_run_id !== undefined && input.eval_run_id !== row.eval_run_id)
    throw refuse.invalid('eval_run_id', 'It is not the last comparison of this proposal.');
  let isOverridden = false;
  // One that lost is not approved either where nobody had to compare it (21 §21, the state `compared`).
  if (needsComparison(diff, (id) => known.get(id)?.kind) || row.comparison_won === false) {
    const gate = await describeGate(ctx, row.eval_run_id, { isAbout: () => true, mustWin: true });
    isOverridden = !gate.is_met;
    if (isOverridden && !(gate.can_be_overridden && input.override_reason !== undefined))
      throw refuse.state('not through its comparison', `${gate.why}.`, 'evaluation.run');
  }
  return { row, diff, known, isOverridden };
}

const titled = (known: ReadonlyMap<string, ItemRow>, id: string): string => `“${known.get(id)?.title ?? id}”`;
const times = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** What rests on the items, in words. */
export async function wordsOfTouches(ctx: ReadContext, itemIds: readonly string[]): Promise<string> {
  const { plan_items, organizations, playbooks } = (await touchesOf(ctx, itemIds))();
  return [
    plan_items === 0
      ? 'No plan rests on it.'
      : `${times(plan_items, 'plan item rests', 'plan items rest')} on it, in ${times(organizations, 'organization', 'organizations')}. Their supervisors plan again. This edits no plan.`,
    ...(playbooks === 0
      ? []
      : [
          `A draft is opened of ${times(playbooks, 'playbook', 'playbooks')}, with a comparison of its own to win.`,
        ]),
  ].join(' ');
}

/** The playbooks that serve and that an item to add would be a row of. */
async function playbooksFor(ctx: ReadContext, { kind, key, product_types }: Of<'add'>['values']) {
  if (kind !== 'tactic' || key === null || product_types.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('playbook_versions')
    .select('product_type')
    .where('state', '=', 'live')
    .where('product_type', 'in', product_types)
    .execute();
  return rows.map(({ product_type }) => product_type);
}

export async function wouldApprove(ctx: ReadContext, input: AdminInput<'review.approve'>) {
  const { row, diff, known, isOverridden } = await readApproval(ctx, input);
  const { adds, edits, retires } = partsOf(diff);
  const offered = [];
  for (const { values } of adds) offered.push(...(await playbooksFor(ctx, values)));
  return {
    what: [
      ...adds.map(({ values }) => `“${values.title}” would be added to the shared knowledge.`),
      ...(offered.length === 0
        ? []
        : [
            `It would be a row in a draft of ${times(offered.length, 'playbook', 'playbooks')}, with a comparison of its own to win.`,
          ]),
      ...edits.map(
        ({ knowledge_item_id: id, values, sources }) =>
          `${titled(known, id)} would have version ${(known.get(id)?.version ?? 0) + 1}, with another ${fieldsOf({ ...values, ...(sources === undefined ? {} : { sources }) })}.`,
      ),
      ...retires.map(({ knowledge_item_id }) => `${titled(known, knowledge_item_id)} would be retired.`),
      ...(diff.changes.length === 0 ? ['The record would be accepted, and no item changes.'] : []),
      ...(diff.changes.length === adds.length ? [] : [await wordsOfTouches(ctx, itemIdsOf(row, diff))]),
      ...(isOverridden ? ['It goes live without a won comparison.'] : []),
    ].join(' '),
  };
}

/** An organization whose lesson was behind it hears of the decision. Which one it is, nobody knows here (16 §9.4). */
async function tellLesson(ctx: WriteContext, row: StoredProposal): Promise<void> {
  if (row.shared_ref === null) return;
  await ctx.enqueue({
    kind: 'knowledge.apply_change',
    payload: { learning_proposal_id: row.id },
    key: `knowledge.apply_change:${row.id}`,
  });
}

export async function approve(ctx: WriteContext, input: AdminInput<'review.approve'>) {
  await lockProposal(ctx, input.proposal_id);
  const found = await findProposal(ctx, input.proposal_id);
  const { changes } = diffOfProposal(found);
  const types = changes.flatMap((change) =>
    change.action === 'retire' ? [] : (change.values.product_types ?? []),
  );
  await lockAll(ctx, namedIn(changes), types);
  const { row, diff, isOverridden, known } = await readApproval(ctx, input);
  const reason = (isOverridden ? input.override_reason : input.reason) ?? input.reason ?? null;
  await ctx.transition({
    table: 'learning_proposals',
    id: row.id,
    to: 'approved',
    set: { decision_reason: reason },
    event: 'proposal.approved',
  });
  const { adds, edits, retires } = partsOf(diff);
  let added: string | null = null;
  let versionId: string | null = null;
  for (const change of adds) {
    const made = await addItem(ctx, change.values, sourcesOfAdd(change, evidenceOf(row)), row.id);
    added = made.itemId;
    versionId ??= made.versionId;
  }
  for (const { knowledge_item_id, values, sources } of edits) {
    const item = known.get(knowledge_item_id);
    if (item === undefined) throw new Error('An item that was checked is not there');
    const wasRead = wasReadFor({ sources }, await wholeOf(ctx, item), evidenceOf(row));
    const change = { ...values, ...(sources === undefined ? {} : { sources }) };
    const made = { proposalId: row.id, wasRead };
    versionId = (await editItem(ctx, knowledge_item_id, change, made)) ?? versionId;
  }
  for (const { knowledge_item_id, reason: why, replaced_by } of retires) {
    await retireItem(ctx, knowledge_item_id, {
      reason: why,
      note: null,
      replacedBy: replaced_by === 'added' ? added : replaced_by,
    });
  }
  if (versionId !== null) {
    await ctx.trx
      .updateTable('learning_proposals')
      .set({ knowledge_version_id: versionId })
      .where('id', '=', row.id)
      .execute();
  }
  await tellLesson(ctx, row);
  const shown = await rowOf(ctx, row.id);
  const changed = [...edits, ...retires].map(({ knowledge_item_id }) => knowledge_item_id);
  // What makes an edited item a row of a catalog is its kind, its key and its types.
  const becomesRow = edits.filter(({ values }) => values.kind ?? values.key ?? values.product_types);
  const playbook_drafts = await openDrafts(ctx, {
    itemIds: changed,
    offered: [
      ...(added === null ? [] : [added]),
      ...becomesRow.map(({ knowledge_item_id }) => knowledge_item_id),
    ],
    why: 'approved',
    title: String(shown.title),
  });
  ctx.audit({
    ...(reason === null ? {} : { reason }),
    details: {
      eval_run_id: row.eval_run_id,
      is_overridden: isOverridden,
      added: adds.length,
      edited: edits.length,
      retired: retires.length,
      playbook_drafts: playbook_drafts.length,
    },
  });
  return { ...shown, playbook_drafts };
}

export async function reject(ctx: WriteContext, { proposal_id, reason }: AdminInput<'review.reject'>) {
  await lockProposal(ctx, proposal_id);
  const row = await findProposal(ctx, proposal_id);
  mustWait(row);
  await ctx.transition({
    table: 'learning_proposals',
    id: row.id,
    to: 'rejected',
    set: { decision_reason: reason },
  });
  await tellLesson(ctx, row);
  ctx.audit({ reason });
  return rowOf(ctx, row.id);
}

/* ------------------------------------------------------------------------------------------------------ */
/* Rolling back                                                                                           */
/* ------------------------------------------------------------------------------------------------------ */

/** What an approval did, as the items and their versions have it. */
export async function readRollback(ctx: ReadContext, proposalId: string) {
  const row = await findProposal(ctx, proposalId);
  mustBeKnowledge(row, 'rollback');
  if (row.state !== 'approved') {
    throw refuse.state(
      row.state.replace('_', ' '),
      'Only what was approved is rolled back.',
      row.state === 'proposed' || row.state === 'compared' ? 'review.reject' : 'review.get',
    );
  }
  const versions = await versionsOf(ctx, row.id);
  const retires = partsOf(diffOfProposal(row)).retires.map(({ knowledge_item_id }) => knowledge_item_id);
  const known = await readItems(ctx, [...new Set([...versions.map(({ item_id }) => item_id), ...retires])]);
  const stands = (id: string) => known.get(id)?.state !== 'retired';
  // The first version of an item is what brought it in.
  const added = versions.flatMap(({ item_id, version }) => (version === 1 ? [item_id] : []));
  const edited: Restored[] = [];
  for (const id of new Set(versions.map(({ item_id }) => item_id))) {
    const item = known.get(id);
    if (item === undefined || added.includes(id)) continue;
    const back = await readRestored(ctx, item, row.id);
    await checkRestored(ctx, back);
    edited.push(back);
  }
  return {
    row,
    known,
    added: added.filter(stands),
    edited,
    retired: retires.filter((id) => known.has(id) && !stands(id)),
  };
}

export async function wouldRollBack(ctx: ReadContext, { proposal_id }: AdminInput<'review.rollback'>) {
  const { known, added, edited, retired } = await readRollback(ctx, proposal_id);
  // What was retired since is in no plan and in no agent's hands, so nothing follows for it.
  const all = [
    ...added,
    ...edited.flatMap(({ item }) => (item.state === 'retired' ? [] : [item.id])),
    ...retired,
  ];
  return {
    what: [
      ...edited.map(({ item }) => {
        const says = `“${item.title}” would say again what it said before, as version ${item.version + 1}.`;
        return item.state === 'retired'
          ? `${says} It was retired since then, and stays out of use.`
          : `${says} What other proposals changed since then stays.`;
      }),
      ...added.map((id) => `${titled(known, id)} would be retired.`),
      ...retired.map((id) => `${titled(known, id)} would be in use again.`),
      ...(all.length > 0
        ? [await wordsOfTouches(ctx, all)]
        : edited.length === 0
          ? ['It changed no item that is in use.']
          : []),
    ].join(' '),
  };
}

export async function rollBack(ctx: WriteContext, { proposal_id, reason }: AdminInput<'review.rollback'>) {
  await lockProposal(ctx, proposal_id);
  const found = await findProposal(ctx, proposal_id);
  const made = (await versionsOf(ctx, found.id)).map(({ item_id }) => item_id);
  await lockAll(ctx, [...made, ...namedIn(diffOfProposal(found).changes)]);
  const { row, added, edited, retired } = await readRollback(ctx, proposal_id);
  await ctx.transition({
    table: 'learning_proposals',
    id: row.id,
    to: 'rolled_back',
    set: { rollback_reason: reason },
    event: 'proposal.rolled_back',
  });
  for (const id of retired) await reviveItem(ctx, id);
  for (const back of edited) await restoreItem(ctx, back, row.id);
  for (const id of added) await retireItem(ctx, id, { reason: null, note: reason, replacedBy: null });
  const shown = await rowOf(ctx, row.id);
  await tellLesson(ctx, row);
  const playbook_drafts = await openDrafts(ctx, {
    itemIds: [...edited.map(({ item }) => item.id), ...added],
    offered: retired,
    takenBack: row.id,
    why: 'rolled_back',
    title: String(shown.title),
  });
  ctx.audit({
    reason,
    details: {
      edited: edited.length,
      retired: added.length,
      in_use_again: retired.length,
      playbook_drafts: playbook_drafts.length,
    },
  });
  return { ...shown, playbook_drafts };
}

/* ------------------------------------------------------------------------------------------------------ */
/* Retiring at once                                                                                       */
/* ------------------------------------------------------------------------------------------------------ */

export async function readRetirement(ctx: ReadContext, input: AdminInput<'knowledge.retire_now'>) {
  const item = await findItem(ctx, input.knowledge_item_id);
  if (item.state === 'retired')
    throw refuse.state('retired', 'No agent is given it any more.', 'knowledge.get');
  if (input.replaced_by === undefined) return { item, by: null };
  const by = (await readItems(ctx, [input.replaced_by])).get(input.replaced_by);
  if (by === undefined || by.id === item.id || by.state === 'retired')
    throw refuse.invalid('replaced_by', 'Name another item that is in use.');
  return { item, by };
}

export async function wouldRetire(ctx: ReadContext, input: AdminInput<'knowledge.retire_now'>) {
  const { item, by } = await readRetirement(ctx, input);
  return {
    what: [
      `“${item.title}” would be retired for every organization at once, with no comparison.`,
      ...(by === null ? [] : [`“${by.title}” is named in its place.`]),
      await wordsOfTouches(ctx, [item.id]),
    ].join(' '),
  };
}

export async function retireNow(ctx: WriteContext, input: AdminInput<'knowledge.retire_now'>) {
  await lockAll(ctx, [input.knowledge_item_id]);
  const { item, by } = await readRetirement(ctx, input);
  const { reason, because = 'rule_changed' } = input;
  await retireItem(ctx, item.id, { reason: because, note: reason, replacedBy: by?.id ?? null });
  const playbook_drafts = await openDrafts(ctx, {
    itemIds: [item.id],
    why: 'retired',
    title: item.title,
  });
  ctx.record({ kind: 'knowledge_item', id: item.id, name: item.title });
  ctx.audit({
    reason,
    details: { because, replaced_by: by?.id ?? null, playbook_drafts: playbook_drafts.length },
  });
  return { item: await findItem(ctx, item.id), playbook_drafts };
}
