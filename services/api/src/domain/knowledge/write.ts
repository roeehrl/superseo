/**
 * The one way in which the shared knowledge changes: an item is added, edited, retired, or put back as it was, each
 * with its version and its event. Chapter 16 sections 5 and 10, chapter 21 section 21. The caller holds `lockAll`.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { ItemChangeInProposal } from '@superseo/api-contract/ops/admin/review';
import type {
  KnowledgeContent,
  KnowledgeSource,
  KnowledgeVersionContent,
} from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { readRuns, runRows } from '../evaluations/comparisons.ts';
import {
  liveOf,
  lockPlaybook,
  type PlaybookType,
  readVersions,
  type VersionRow,
} from '../evaluations/playbooks.ts';
import { dataOf } from '../sources/reach.ts';
import {
  contentFields,
  contentOf,
  diffOf,
  findItem,
  type ItemRow,
  readContent,
  readSources,
  stored,
  versionDiffSchema,
} from './item.ts';

type Retire = Extract<ItemChangeInProposal, { action: 'retire' }>;
const day = 86_400_000;

/**
 * One change of the shared knowledge at a time: two may want the same key, or one the item that another retires.
 * The playbooks are locked before it, in the order that `playbook.rollback` has, which comes here from its own lock:
 * those that hold one of the items in any version, and those of the types that the items are for, now or then.
 */
export async function lockAll(
  ctx: WriteContext,
  itemIds: readonly string[],
  types: readonly PlaybookType[] = [],
): Promise<void> {
  const { rows } = await sql<{ type: PlaybookType }>`
    select unnest(k.product_types) as type from knowledge_items k where k.id = any (${itemIds}::uuid[])
    union select p.product_type from playbook_versions p, jsonb_array_elements(p.catalog_rows) r
      where p.state in ('draft', 'in_evaluation', 'live')
        and (r ->> 'knowledge_item_id')::uuid = any (${itemIds}::uuid[])`.execute(ctx.trx);
  const all = new Set([...types, ...rows.map(({ type }) => type)]);
  for (const type of [...all].sort()) await lockPlaybook(ctx, type);
  await sql`select pg_advisory_xact_lock(hashtextextended('knowledge_items', 0))`.execute(ctx.trx);
}

/** The title of the item that has a key already, a retired one too. */
export async function takenBy(
  ctx: ReadContext,
  key: string | null | undefined,
  itemId: string | null,
): Promise<string | undefined> {
  if (key === null || key === undefined) return undefined;
  const row = await ctx.trx
    .selectFrom('knowledge_items')
    .select('title')
    .where('key', '=', key)
    .$if(itemId !== null, (query) => query.where('id', '!=', itemId ?? ''))
    .executeTakeFirst();
  return row?.title;
}

/** One entry for an address, in an order that does not depend on when a page was read. */
const inOrder = (sources: readonly KnowledgeSource[]): KnowledgeSource[] =>
  [...new Map([...sources].reverse().map((source) => [source.url, source])).values()].sort((a, b) =>
    a.url < b.url ? -1 : 1,
  );

export async function wholeOf(ctx: ReadContext, item: ItemRow): Promise<KnowledgeVersionContent> {
  const sources = (await readSources(ctx, [item.id])).get(item.id) ?? [];
  return { ...contentOf(item), sources: inOrder(sources.map(({ id: _, ...source }) => source)) };
}

const columnsOf = (values: Partial<KnowledgeContent>) => {
  const { gates, not_for, ...rest } = values;
  return {
    ...rest,
    ...(not_for === undefined ? {} : { not_for }),
    ...(gates === undefined ? {} : { gates: stored(gates) }),
  };
};

/** A page that stays keeps its row, and with it the name under which its words are quoted. */
async function putSources(ctx: WriteContext, itemId: string, sources: readonly KnowledgeSource[]) {
  await sql`delete from knowledge_sources where item_id = ${itemId}::uuid
    and not url = any (${sources.map(({ url }) => url)}::text[])`.execute(ctx.trx);
  for (const source of sources) {
    const { url: _, ...changed } = source;
    await ctx.trx
      .insertInto('knowledge_sources')
      .values({ id: ctx.ids.next(), item_id: itemId, ...source })
      .onConflict((conflict) => conflict.columns(['item_id', 'url']).doUpdateSet(changed))
      .execute();
  }
}

async function keepVersion(
  ctx: WriteContext,
  about: {
    itemId: string;
    version: number;
    before: Partial<KnowledgeVersionContent>;
    after: KnowledgeVersionContent;
    proposalId: string;
    /** Set where this change also verified the item: the day that it had before, or null where it had none. */
    verifiedBefore?: Date | null | undefined;
  },
): Promise<string> {
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('knowledge_versions')
    .values({
      id,
      item_id: about.itemId,
      version: about.version,
      diff: stored(diffOf(about.before, about.after)),
      content: stored(about.after),
      proposal_id: about.proposalId,
      verified: about.verifiedBefore !== undefined,
      verified_before: about.verifiedBefore ?? null,
      created_at: ctx.now,
    })
    .execute();
  return id;
}

/** What the platform's side does after an item changed: a new vector, and the plans are told. */
async function follows(ctx: WriteContext, itemId: string, does: { embeds: boolean; tells: boolean }) {
  if (does.embeds) {
    await ctx.enqueue({
      kind: 'knowledge.embed',
      payload: { knowledge_item_id: itemId },
      key: `knowledge.embed:${itemId}`,
    });
  }
  if (does.tells) {
    await ctx.enqueue({
      kind: 'knowledge.apply_change',
      payload: { knowledge_item_id: itemId },
      key: `knowledge.apply_change:${itemId}`,
    });
  }
}

const changed = (ctx: WriteContext, id: string, state: string) =>
  ctx.emit({ name: 'knowledge.changed', record: { kind: 'knowledge_item', id }, state_after: state });

/** Answers the item and its first version. */
export async function addItem(
  ctx: WriteContext,
  values: KnowledgeContent,
  sources: readonly KnowledgeSource[],
  proposalId: string,
): Promise<{ itemId: string; versionId: string }> {
  const itemId = ctx.ids.next();
  await ctx.trx
    .insertInto('knowledge_items')
    .values({
      ...values,
      not_for: values.not_for ?? [],
      id: itemId,
      gates: stored(values.gates),
      created_at: ctx.now,
    })
    .execute();
  await ctx.created({ table: 'knowledge_items', id: itemId, state: 'live', event: 'knowledge.changed' });
  const after = { ...values, sources: inOrder(sources) };
  await putSources(ctx, itemId, after.sources);
  const versionId = await keepVersion(ctx, { itemId, version: 1, before: {}, after, proposalId });
  await follows(ctx, itemId, { embeds: true, tells: false });
  return { itemId, versionId };
}

/** Gives the item another version. Null: it says all of this already. A retired one is told to nobody. */
async function rewrite(
  ctx: WriteContext,
  item: ItemRow,
  values: Partial<KnowledgeVersionContent>,
  made: { proposalId: string; verifiedBefore?: Date | null | undefined },
): Promise<string | null> {
  const before = await wholeOf(ctx, item);
  const { sources, ...fields } = values;
  const after = { ...before, ...fields, ...(sources === undefined ? {} : { sources: inOrder(sources) }) };
  const diff = diffOf(before, after);
  if (Object.keys(diff).length === 0) return null;
  const version = item.version + 1;
  const { sources: kept, ...content } = after;
  await ctx.trx
    .updateTable('knowledge_items')
    .set({ ...columnsOf(content), version })
    .where('id', '=', item.id)
    .execute();
  if (diff.sources !== undefined) await putSources(ctx, item.id, kept);
  const versionId = await keepVersion(ctx, { itemId: item.id, version, before, after, ...made });
  if (item.state !== 'retired') await follows(ctx, item.id, { embeds: true, tells: true });
  return versionId;
}

const dueAt = (from: Date, everyDays: number): Date => new Date(from.getTime() + everyDays * day);

/**
 * An edit that was approved. Where a page was opened and read for it, the item counts as verified today (16 section
 * 5.3). Where none was, it says something else, and the day on which its sources have to be read again stays.
 */
export async function editItem(
  ctx: WriteContext,
  itemId: string,
  values: Partial<KnowledgeVersionContent>,
  made: { proposalId: string; wasRead: boolean },
): Promise<string | null> {
  const item = await findItem(ctx, itemId);
  const { proposalId, wasRead } = made;
  const verifiedBefore = wasRead ? item.last_verified_at : undefined;
  const versionId = await rewrite(ctx, item, values, { proposalId, verifiedBefore });
  const every = values.verify_every_days ?? item.verify_every_days;
  if (wasRead && item.state === 'due') {
    await ctx.transition({
      table: 'knowledge_items',
      id: itemId,
      to: 'live',
      set: { last_verified_at: ctx.now, verify_due_at: dueAt(ctx.now, every) },
      event: 'knowledge.changed',
    });
    return versionId;
  }
  if (wasRead) await setVerified(ctx, itemId, ctx.now, dueAt(ctx.now, every));
  else if (every !== item.verify_every_days)
    await setVerified(
      ctx,
      itemId,
      item.last_verified_at,
      dueAt(item.last_verified_at ?? item.created_at, every),
    );
  await changed(ctx, itemId, item.state);
  return versionId;
}

/** A day that is past makes a live item `due` with the next minute, and has it verified (21 section 21). */
const setVerified = (ctx: WriteContext, itemId: string, at: Date | null, due: Date) =>
  ctx.trx
    .updateTable('knowledge_items')
    .set({ last_verified_at: at, verify_due_at: due })
    .where('id', '=', itemId)
    .execute();

export async function retireItem(
  ctx: WriteContext,
  itemId: string,
  why: { reason: Retire['reason'] | null; note: string | null; replacedBy: string | null },
): Promise<void> {
  await ctx.transition({
    table: 'knowledge_items',
    id: itemId,
    to: 'retired',
    set: { retired_reason: why.reason, retired_note: why.note, superseded_by: why.replacedBy },
    event: 'knowledge.retired',
  });
  await follows(ctx, itemId, { embeds: false, tells: true });
}

/** An item is live again after the proposal that retired it was rolled back. Nobody read its sources for that. */
export async function reviveItem(ctx: WriteContext, itemId: string): Promise<void> {
  const item = await findItem(ctx, itemId);
  await ctx.transition({
    table: 'knowledge_items',
    id: itemId,
    from: ['retired'],
    to: 'live',
    set: {
      retired_at: null,
      retired_reason: null,
      retired_note: null,
      superseded_by: null,
      last_verified_at: item.last_verified_at,
      verify_due_at: dueAt(item.last_verified_at ?? item.created_at, item.verify_every_days),
    },
    event: 'knowledge.changed',
  });
  await follows(ctx, itemId, { embeds: true, tells: true });
}

/** The versions that a proposal made, with the difference that each of them kept. */
export async function versionsOf(ctx: ReadContext, proposalId: string) {
  const rows = await ctx.trx
    .selectFrom('knowledge_versions')
    .select(['item_id', 'version', 'diff'])
    .where('proposal_id', '=', proposalId)
    .orderBy('item_id')
    .orderBy('version')
    .execute();
  return rows.map(({ diff, ...row }) => ({ ...row, diff: versionDiffSchema.parse(diff) }));
}

/** What taking one proposal out of an item leaves: the fields it goes back to, and the day it was verified. */
export interface Restored {
  readonly item: ItemRow;
  readonly values: Partial<KnowledgeVersionContent>;
  /** Left out: the item was verified again since, or this proposal did not verify it. */
  readonly verifiedAt?: Date | null;
}

/**
 * Takes the changes of one proposal out of an item, one field at a time, and leaves what other proposals did to it.
 * So several are rolled back in any order, as `playbook.rollback` does, and the item ends the same.
 */
export async function readRestored(ctx: ReadContext, item: ItemRow, proposalId: string): Promise<Restored> {
  const rows = await ctx.trx
    .selectFrom('knowledge_versions as v')
    .leftJoin('learning_proposals as l', 'l.id', 'v.proposal_id')
    .select(['v.diff', 'v.proposal_id', 'v.created_at', 'v.verified', 'v.verified_before', 'l.state'])
    .where('v.item_id', '=', item.id)
    .orderBy('v.version')
    .execute();
  const versions = rows.map(({ diff, ...row }) => ({ ...row, diff: versionDiffSchema.parse(diff) }));
  const isOut = (one: (typeof versions)[number]) =>
    one.proposal_id === proposalId || one.state === 'rolled_back';
  const fields = new Set(
    versions.flatMap((one) => (one.proposal_id === proposalId ? Object.keys(one.diff) : [])),
  );
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const touching = versions.filter(({ diff }) => field in diff);
    const last = touching.findLast((one) => !isOut(one));
    values[field] = last === undefined ? touching[0]?.diff[field]?.before : last.diff[field]?.after;
  }
  // From the day that stands now, back over each approval that put it there and is out.
  let at = item.last_verified_at;
  let isMoved = false;
  for (const one of versions.filter(({ verified }) => verified).reverse()) {
    if (at?.getTime() !== one.created_at.getTime() || !isOut(one)) continue;
    at = one.verified_before;
    isMoved = true;
  }
  return { item, values: readContent(values), ...(isMoved ? { verifiedAt: at } : {}) };
}

/** Refuses where another item has the key by now that this one would get back. */
export async function checkRestored(ctx: ReadContext, { item, values }: Restored): Promise<void> {
  const taken = await takenBy(ctx, values.key, item.id);
  if (taken === undefined) return;
  throw refuse.state(
    'in the way',
    `“${taken}” has the key ${values.key} now, which “${item.title}” would get back.`,
    'knowledge.propose',
  );
}

/**
 * Puts an item back. The numbers of the versions go on: a plan item or a playbook that names one always names one
 * text. An item that was retired since says what it said before, and stays out of use.
 */
export async function restoreItem(ctx: WriteContext, back: Restored, proposalId: string): Promise<void> {
  const { item, values, verifiedAt = item.last_verified_at } = back;
  await rewrite(ctx, item, values, { proposalId });
  if (item.state === 'retired') {
    await ctx.trx
      .updateTable('knowledge_items')
      .set({ last_verified_at: verifiedAt })
      .where('id', '=', item.id)
      .execute();
    return;
  }
  const every = values.verify_every_days ?? item.verify_every_days;
  if (back.verifiedAt !== undefined || every !== item.verify_every_days)
    await setVerified(ctx, item.id, verifiedAt, dueAt(verifiedAt ?? item.created_at, every));
  await changed(ctx, item.id, item.state);
}

/* ------------------------------------------------------------------------------------------------------ */
/* The playbooks that hold what changed                                                                   */
/* ------------------------------------------------------------------------------------------------------ */

/** Whether a playbook that holds this version says what the item says now. */
async function saysTheSame(ctx: ReadContext, item: ItemRow, version: number): Promise<boolean> {
  if (item.version === version) return true;
  const row = await ctx.trx
    .selectFrom('knowledge_versions')
    .select('content')
    .where('item_id', '=', item.id)
    .where('version', '=', version)
    .executeTakeFirst();
  if (row === undefined) return false;
  const { sources: _, ...kept } = readContent(row.content);
  return Object.keys(diffOf({ ...contentOf(item) }, kept)).length === 0;
}

const isRowFor = (item: ItemRow, type: PlaybookType): boolean =>
  item.state !== 'retired' &&
  item.kind === 'tactic' &&
  item.key !== null &&
  item.product_types.includes(type as never);

export interface OpenedDraft {
  readonly product_type: PlaybookType;
  readonly version: number;
}

/** The note of a draft that decisions about knowledge opened begins so. One that a person saved has their words. */
const draftNotes = {
  approved: 'A proposal was approved',
  rolled_back: 'A proposal was rolled back',
  retired: 'An item was retired at once',
} as const;
const isOurs = ({ note }: Pick<VersionRow, 'note'>): boolean =>
  Object.values(draftNotes).some((start) => note.startsWith(start));

/** The versions that can still be changed: a draft, and one that lost its comparison. */
async function changeable(ctx: ReadContext, versions: readonly VersionRow[]): Promise<VersionRow[]> {
  const compared = versions.flatMap(({ state, eval_run_id }) =>
    state === 'in_evaluation' && eval_run_id !== null ? [eval_run_id] : [],
  );
  const runs =
    compared.length === 0 ? [] : readRuns(await runRows(ctx).where('e.id', 'in', compared).execute());
  const isOver = (id: string | null) =>
    runs.some((run) => run.id === id && run.finished_at !== null && run.won !== true);
  return versions.filter(
    ({ state, eval_run_id }) => state === 'draft' || (state === 'in_evaluation' && isOver(eval_run_id)),
  );
}

/**
 * Takes what was decided up in the playbooks. A playbook itself does not change with its items: a draft has a
 * comparison of its own to win (16 section 11). What is decided one after the other is gathered in one draft for each
 * playbook, while nobody compares it. A draft that a person saved is changed only where it would bring back what is
 * not said any more: an item that is retired, or a version that a rollback took back.
 */
export async function openDrafts(
  ctx: WriteContext,
  about: {
    readonly itemIds: readonly string[];
    /** Items that a playbook for their type does not have yet, or not any more: added, or in use again. */
    readonly offered?: readonly string[];
    /** The proposal that was rolled back. */
    readonly takenBack?: string;
    readonly why: keyof typeof draftNotes;
    readonly title: string;
  },
): Promise<OpenedDraft[]> {
  const { itemIds, offered = [], takenBack = null, why, title } = about;
  const ids = [...new Set([...itemIds, ...offered])];
  if (ids.length === 0) return [];
  const known = new Map<string, ItemRow>();
  for (const id of ids) {
    const item = await findItem(ctx, id);
    known.set(id, item);
    const next = item.superseded_by;
    if (item.state === 'retired' && next !== null && !known.has(next))
      known.set(next, await findItem(ctx, next));
  }
  const bad = new Set(
    takenBack === null
      ? []
      : (await versionsOf(ctx, takenBack))
          // The last one is the item as it was before, and is what the rollback wrote just now.
          .filter(({ item_id, version }) => known.get(item_id)?.version !== version)
          .map(({ item_id, version }) => `${item_id} ${version}`),
  );
  const { rows: holding } = await sql<{ type: PlaybookType }>`
    select distinct p.product_type as type from playbook_versions p, jsonb_array_elements(p.catalog_rows) r
    where p.state in ('draft', 'in_evaluation', 'live') and (r ->> 'knowledge_item_id')::uuid = any (${ids}::uuid[])`.execute(
    ctx.trx,
  );
  const types = new Set([
    ...holding.map(({ type }) => type),
    ...offered.flatMap((id) => (known.get(id)?.product_types ?? []) as PlaybookType[]),
  ]);
  const note = `${draftNotes[why]}: ${title}`;

  /** The changes that bring a version up to what the items say now. */
  const changesOf = async (type: PlaybookType, version: VersionRow, onlyWrong: boolean) => {
    const rows: { do: 'retire' | 'set'; knowledge_item_id: string }[] = [];
    const set = (id: string) => {
      if (!rows.some((row) => row.knowledge_item_id === id)) rows.push({ do: 'set', knowledge_item_id: id });
    };
    for (const id of ids) {
      const item = known.get(id);
      if (item === undefined) continue;
      const held = version.rows.find(({ knowledge_item_id }) => knowledge_item_id === id);
      if (isRowFor(item, type)) {
        const isBehind =
          held === undefined
            ? !onlyWrong && offered.includes(id)
            : onlyWrong
              ? bad.has(`${id} ${held.version}`)
              : !(await saysTheSame(ctx, item, held.version));
        if (isBehind) set(id);
        continue;
      }
      if (held === undefined) continue;
      rows.push({ do: 'retire', knowledge_item_id: id });
      const next = known.get(item.superseded_by ?? '');
      if (next === undefined || !isRowFor(next, type)) continue;
      const has = version.rows.find(({ knowledge_item_id }) => knowledge_item_id === next.id);
      if (has === undefined) set(next.id);
    }
    return rows;
  };

  const drafts: OpenedDraft[] = [];
  for (const type of [...types].sort()) {
    const versions = await readVersions(ctx, type);
    const live = liveOf(versions);
    const open = await changeable(ctx, versions);
    const save = async (rows: Awaited<ReturnType<typeof changesOf>>, draft: VersionRow | null) => {
      const words = draft === null ? note : `${draft.note}\n${note}`;
      const saved = dataOf(
        await ctx.callAdmin('playbook.draft_save', {
          product_type: type,
          items: [],
          rows,
          note: words.slice(0, 1000).trim(),
          ...(draft === null ? {} : { version: draft.version }),
        }),
      );
      drafts.push({ product_type: type, version: saved.version });
    };
    // One that was opened before another version went live lacks what that one has.
    const gathers = open.find(
      (one) =>
        one.state === 'draft' &&
        isOurs(one) &&
        (live?.promoted_at == null || one.created_at.getTime() >= live.promoted_at.getTime()),
    );
    const base = gathers ?? live;
    if (base !== null) {
      const rows = await changesOf(type, base, false);
      if (rows.length > 0) await save(rows, gathers ?? null);
    }
    for (const one of open) {
      if (one.id === gathers?.id) continue;
      const rows = await changesOf(type, one, true);
      if (rows.length > 0) await save(rows, one);
    }
  }
  return drafts;
}

/** The names of the fields that differ, for what a call would do. */
export const fieldsOf = (values: object): string =>
  Object.keys(values)
    .sort((a, b) => (contentFields as string[]).indexOf(a) - (contentFields as string[]).indexOf(b))
    .map((field) => field.replaceAll('_', ' '))
    .join(', ');
