/** A draft of a playbook, one item and one row at a time. Chapter 16 sections 3 and 11.3, chapter 08 section 1. */
import type { InputOf } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/playbook';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import {
  type CatalogRow,
  itemsSchema,
  type LayerItem,
  type PlaybookType,
  type VersionRow,
} from './playbooks.ts';

type DraftInput = InputOf<(typeof contracts.operations)['playbook.draft_save']>;

/**
 * Every item that a version of the layer ever had, but for `own`: a layer that is still being written over. An id
 * with its version names one text, whether the version that has it serves, was rolled back or is a draft yet.
 */
export async function readGivenItems(
  ctx: ReadContext,
  type: PlaybookType,
  own: string | null,
): Promise<LayerItem[]> {
  const rows = await ctx.trx
    .selectFrom('instruction_versions as v')
    .innerJoin('instructions as i', 'i.id', 'v.instruction_id')
    .select(['v.id', 'v.items'])
    .where('i.org_id', 'is', null)
    .where('i.layer', '=', 'playbook')
    .where('i.product_type', '=', type)
    .execute();
  return rows.flatMap(({ id, items }) => (id === own ? [] : itemsSchema.parse(items)));
}

function nextItemNumber(type: PlaybookType, items: readonly LayerItem[]): number {
  const numbers = items
    .map(({ id }) => Number(id.startsWith(`playbook.${type}.`) ? id.slice(`playbook.${type}.`.length) : 0))
    .filter(Number.isSafeInteger);
  return Math.max(0, ...numbers) + 1;
}

/** The instruction layer after the changes. Whatever they do not name stays word for word. */
export function changeItems(
  type: PlaybookType,
  base: readonly LayerItem[],
  changes: DraftInput['items'],
  { live, given }: { live: VersionRow | null; given: readonly LayerItem[] },
): LayerItem[] {
  let items = [...base];
  let next = nextItemNumber(type, [...given, ...base]);
  const placeOf = (id: string) => {
    const place = items.findIndex((item) => item.id === id);
    if (place < 0) throw refuse.invalid('items', `This version has no item ${id}.`);
    return place;
  };
  for (const change of changes) {
    if (change.do === 'add') {
      const item = { id: `playbook.${type}.${next}`, version: 1, text: change.text, source: change.source };
      next += 1;
      const place = change.after === undefined ? items.length : placeOf(change.after) + 1;
      items = [...items.slice(0, place), item, ...items.slice(place)];
    } else if (change.do === 'retire') {
      items = items.toSpliced(placeOf(change.id), 1);
    } else {
      const place = placeOf(change.id);
      const old = items[place] as LayerItem;
      const served = live?.items.find(({ id }) => id === change.id);
      const written = { ...old, text: change.text, source: change.source ?? old.source };
      const isAs = (one: LayerItem) => one.text === written.text && one.source === written.source;
      if (served !== undefined && isAs(served)) items = items.with(place, served);
      else if (!isAs(old)) {
        const others = given.flatMap(({ id, version }) => (id === old.id ? [version] : []));
        // A number that only this draft has is its own, however often the draft is changed.
        const version = others.includes(old.version) ? Math.max(...others) + 1 : old.version;
        items = items.with(place, { ...written, version });
      }
    }
  }
  const served = live?.items ?? [];
  const kept = served.filter((item) => items.some((one) => one.id === item.id && one.text === item.text));
  if (changes.length > 0 && served.length > 1 && kept.length === 0) {
    throw refuse.invalid(
      'items',
      'That leaves no item of the live version as it is. A playbook is changed one item at a time and never rewritten whole.',
    );
  }
  return items;
}

/** The catalog after the changes. A row is a tactic of the shared knowledge that holds for this product type. */
export async function changeRows(
  ctx: ReadContext,
  type: PlaybookType,
  base: readonly CatalogRow[],
  changes: DraftInput['rows'],
): Promise<CatalogRow[]> {
  let rows = [...base];
  for (const change of changes) {
    const id = change.knowledge_item_id;
    const place = rows.findIndex((row) => row.knowledge_item_id === id);
    if (change.do === 'retire') {
      if (place < 0) throw refuse.invalid('rows', `This version has no row ${id}.`);
      rows = rows.toSpliced(place, 1);
      continue;
    }
    const item = await ctx.trx
      .selectFrom('knowledge_items')
      .select(['key', 'kind', 'title', 'version', 'state', 'product_types'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (item === undefined) throw refuse.invalid('rows', `The shared knowledge has no item ${id}.`);
    if (item.kind !== 'tactic' || item.key === null) {
      throw refuse.invalid('rows', `${item.title}: a row of a catalog is a tactic with a key.`);
    }
    if (item.state === 'retired') throw refuse.invalid('rows', `${item.key} is retired.`);
    if (!item.product_types.includes(type)) {
      throw refuse.invalid('rows', `${item.key} is a tactic for other types of product.`);
    }
    const version = change.version ?? item.version;
    if (version !== item.version) {
      const kept = await ctx.trx
        .selectFrom('knowledge_versions')
        .select('id')
        .where('item_id', '=', id)
        .where('version', '=', version)
        .executeTakeFirst();
      if (kept === undefined) throw refuse.invalid('rows', `${item.key} has no version ${version}.`);
    }
    const row = { knowledge_item_id: id, version };
    rows = place < 0 ? [...rows, row] : rows.with(place, row);
  }
  return rows;
}

const layerKey = (type: PlaybookType) => ({ layer: 'playbook', product_type: type, org_id: null });

const hasEnded = (state: string) => ['rejected', 'rolled_back', 'expired'].includes(state);

/** Refuses a proposal that could not be what the layer changes from. A version keeps the one it came from. */
export async function checkProposal(
  ctx: ReadContext,
  id: string,
  draft: Pick<VersionRow, 'layer_proposal_id'> | null,
): Promise<void> {
  const from = draft?.layer_proposal_id ?? null;
  if (from !== null && from !== id) {
    const first = await ctx.trx
      .selectFrom('learning_proposals')
      .select('state')
      .where('id', '=', from)
      .executeTakeFirst();
    if (first !== undefined && !hasEnded(first.state)) {
      throw refuse.invalid(
        'proposal_id',
        `This version came from the proposal ${from}. Save a version of its own for the other one, or name both when they are compared together.`,
      );
    }
  }
  const proposal = await ctx.trx
    .selectFrom('learning_proposals')
    .select(['state', 'target'])
    .where('id', '=', id)
    .where('org_id', 'is', null)
    .executeTakeFirst();
  if (proposal === undefined)
    throw refuse.invalid('proposal_id', 'There is no such proposal of the platform.');
  if (proposal.target !== 'playbook') {
    throw refuse.invalid('proposal_id', 'That proposal is about something else than a playbook.');
  }
  if (hasEnded(proposal.state)) {
    throw refuse.invalid('proposal_id', `That proposal is ${proposal.state.replace('_', ' ')}.`);
  }
}

/** Whether a run or a shadow run was about this version of the layer. It is not changed any more then. */
async function wasTried(ctx: ReadContext, instructionVersionId: string): Promise<boolean> {
  const { rows } = await sql<{ tried: boolean }>`
    select exists (
      select from eval_runs where candidate ->> 'instruction_version_id' = ${instructionVersionId}
    ) or exists (
      select from playbook_versions p join shadow_runs s on s.candidate_playbook_version_id = p.id
      where p.instruction_version_id = ${instructionVersionId}
    ) as tried`.execute(ctx.trx);
  return rows[0]?.tried ?? false;
}

/** The layer that a draft may still write over: its own, while nothing was tried with it. */
export async function readOwnLayer(ctx: ReadContext, draft: VersionRow | null): Promise<string | null> {
  const id = draft?.instruction_version_id ?? null;
  return id === null || (await wasTried(ctx, id)) ? null : id;
}

/**
 * Keeps the instruction layer of a draft, and answers the version of it: the draft's own where it says the same or
 * may be written over, or a new one. A version never shares the layer of another, also where only its rows differ,
 * because the layer is how a comparison knows the two sides apart.
 */
export async function keepLayer(
  ctx: WriteContext,
  about: {
    type: PlaybookType;
    items: readonly LayerItem[];
    summary: string;
    /** The proposal it comes from. Null: the one that the draft came from, if any. */
    proposalId: string | null;
    live: VersionRow | null;
    draft: VersionRow | null;
    /** What `readOwnLayer` said. */
    own: string | null;
  },
): Promise<string> {
  const { type, items, summary, live, draft, own } = about;
  const proposalId = about.proposalId ?? draft?.layer_proposal_id ?? null;
  if (
    draft?.instruction_version_id != null &&
    draft.summary === summary &&
    draft.layer_proposal_id === proposalId &&
    JSON.stringify(draft.items) === JSON.stringify(items)
  ) {
    return draft.instruction_version_id;
  }
  const before = live?.items ?? [];
  const values = {
    items: json([...items]),
    summary,
    diff: json({
      from_version: live?.version ?? null,
      added: items.filter(({ id }) => !before.some((old) => old.id === id)).map(({ id }) => id),
      rewritten: items.flatMap((item) => {
        const old = before.find(({ id }) => id === item.id);
        return old === undefined || old.text === item.text
          ? []
          : [{ id: item.id, before: old.text, after: item.text }];
      }),
      retired: before
        .filter(({ id }) => !items.some((one) => one.id === id))
        .map(({ id, text }) => ({ id, text })),
    }),
    author_identity_id: ctx.who.identity_id,
    ...(proposalId === null ? {} : { proposal_id: proposalId }),
  };
  if (own !== null) {
    const changed = await ctx.trx
      .updateTable('instruction_versions')
      .set(values)
      .where('id', '=', own)
      .where('state', '=', 'draft')
      .returning('id')
      .executeTakeFirst();
    if (changed !== undefined) return changed.id;
  }
  await ctx.trx
    .insertInto('instructions')
    .values({ id: ctx.ids.next(), ...layerKey(type), created_at: ctx.now })
    .onConflict((conflict) => conflict.constraint('instructions_one_key').doNothing())
    .execute();
  const layer = await ctx.trx
    .selectFrom('instructions')
    .select('id')
    .where('org_id', 'is', null)
    .where('layer', '=', 'playbook')
    .where('product_type', '=', type)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const last = await ctx.trx
    .selectFrom('instruction_versions')
    .select((eb) => eb.fn.max('version').as('version'))
    .where('instruction_id', '=', layer.id)
    .executeTakeFirst();
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('instruction_versions')
    .values({
      id,
      org_id: null,
      instruction_id: layer.id,
      version: (last?.version ?? 0) + 1,
      author_kind: 'platform_admin',
      ...values,
      created_at: ctx.now,
    })
    .execute();
  return id;
}
