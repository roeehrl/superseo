/**
 * An item of the shared knowledge as both servers read it: the row, what last happened to it, its sources and its
 * versions. Chapter 16 sections 4 and 5, chapter 27 section 14.
 */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import {
  type KnowledgeContent,
  type KnowledgeSource,
  type KnowledgeVersionContent,
  type knowledgeChangeSchema,
  knowledgeContentSchema,
  type knowledgeFieldChangeSchema,
  knowledgeSurfaceSchema,
  knowledgeVersionContentSchema,
  type ShownSource,
} from '@superseo/api-contract/ops/main/knowledge';
import { productTypeSchema } from '@superseo/api-contract/ops/main/product';
import { type JsonValue, json } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';

/** The route files of the admin server import no contract of the main one. */
export const knowledgeSurfaces = knowledgeSurfaceSchema.options;
export const productTypes = productTypeSchema.options;

type FieldChange = z.infer<typeof knowledgeFieldChangeSchema>;
type ChangeHow = z.infer<typeof knowledgeChangeSchema>['how'];

export interface ItemRow extends KnowledgeContent {
  readonly id: string;
  readonly version: number;
  readonly state: 'live' | 'due' | 'retired';
  readonly last_verified_at: Date | null;
  readonly verify_due_at: Date | null;
  readonly stale: boolean;
  readonly superseded_by: string | null;
  readonly retired_at: Date | null;
  readonly retired_reason:
    | 'contradicted'
    | 'rule_changed'
    | 'dated_change_arrived'
    | 'results_contradict'
    | 'merged'
    | null;
  readonly retired_note: string | null;
  readonly created_at: Date;
  readonly source_count: number;
  readonly version_count: number;
  readonly changed_how: ChangeHow;
  readonly changed_at: Date;
  /** The names of the fields that the last version changed. */
  readonly changed_fields: string[];
}

/** Past the day it had to be verified again: it is still used, and is marked (16 section 5.3). */
const isStale = sql<boolean>`(k.state = 'due' or (k.state <> 'retired' and coalesce(k.verify_due_at < app.now(), false)))`;

/**
 * Every item with what last happened to it, as a table to select from. When a version came and when the sources
 * were read again are stored moments. `updated_at` is not one: it moves with a new vector too.
 */
export const items: RawBuilder<unknown> = sql`(
  select k.id, k.key, k.kind, k.title, k.summary, k.statement, k.works_when, k.fails_when, k.surface,
    k.product_types, k.also_for, k.needs, k.not_for, k.phase, k.route, k.text_tier, k.mechanism, k.mechanism_check,
    k.effort_minutes, k.lead_time_days, k.gates, k.evidence_strength, k.confidence, k.verify_every_days,
    k.effective_on::text as effective_on, k.version, k.state, k.last_verified_at, k.verify_due_at,
    ${isStale} as stale, k.superseded_by, k.retired_at, k.retired_reason, k.retired_note, k.created_at,
    (select count(*)::int from knowledge_sources s where s.item_id = k.id) as source_count,
    (select count(*)::int from knowledge_versions v where v.item_id = k.id) as version_count,
    case when k.state = 'retired' then 'retired'
      when k.last_verified_at > coalesce(last.created_at, k.created_at) then 'verified'
      when k.version > 1 then 'changed' else 'added' end as changed_how,
    case when k.state = 'retired' then k.retired_at
      else greatest(k.last_verified_at, coalesce(last.created_at, k.created_at)) end as changed_at,
    case when k.state <> 'retired' and k.version > 1
        and coalesce(k.last_verified_at <= last.created_at, true)
      then array(select jsonb_object_keys(last.diff) order by 1) else '{}' end as changed_fields
  from knowledge_items k
  left join lateral (
    select v.created_at, v.diff from knowledge_versions v where v.item_id = k.id order by v.version desc limit 1
  ) last on true
)`;

export async function findItem(ctx: ReadContext, id: string): Promise<ItemRow> {
  const { rows } = await sql<ItemRow>`select * from ${items} k where k.id = ${id}::uuid`.execute(ctx.trx);
  if (rows[0] === undefined) throw refuse.notFound('knowledge item');
  return rows[0];
}

export const changeOf = (row: ItemRow) => ({
  how: row.changed_how,
  at: row.changed_at,
  fields: row.changed_fields,
});

/** The names of items, retired ones too. */
export async function itemRefs(
  ctx: ReadContext,
  ids: readonly (string | null)[],
): Promise<ReadonlyMap<string, { id: string; title: string; version: number }>> {
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  if (wanted.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('knowledge_items')
    .select(['id', 'title', 'version'])
    .where('id', 'in', wanted)
    .execute();
  return new Map(rows.map((row) => [row.id, row]));
}

export async function retiredOf(ctx: ReadContext, row: ItemRow) {
  if (row.retired_at === null) return null;
  const replaced = (await itemRefs(ctx, [row.superseded_by])).get(row.superseded_by ?? '');
  return {
    at: row.retired_at,
    reason: row.retired_reason,
    note: row.retired_note,
    replaced_by: replaced === undefined ? null : { id: replaced.id, title: replaced.title },
  };
}

/* ------------------------------------------------------------------------------------------------------ */
/* Sources                                                                                                */
/* ------------------------------------------------------------------------------------------------------ */

/**
 * A source without what it says. A quote is text from outside, so it goes beside the data, under `name`. `isQuoted`
 * is false for a caller whose level hides the sources: `outside` is not filtered by level.
 */
export function showSource<Url extends string | null>(
  ctx: ReadContext,
  source: Omit<KnowledgeSource, 'url'> & { readonly url: Url },
  name: string,
  isQuoted = true,
): Omit<ShownSource, 'url'> & { url: Url } {
  const { quote, url, publisher, source_kind, source_date, read_on, opened } = source;
  const has = isQuoted && quote !== '';
  if (has) {
    ctx.outside({
      from: publisher === '' ? (url ?? 'a source') : publisher,
      source: name,
      read_at: `${read_on}T00:00:00.000Z`,
      text: quote,
    });
  }
  return { url, publisher, source_kind, source_date, read_on, opened, quoted_as: has ? name : null };
}

/** The sources of items, the newest read first. */
export async function readSources(
  ctx: ReadContext,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, (KnowledgeSource & { id: string })[]>> {
  const found = new Map<string, (KnowledgeSource & { id: string })[]>();
  if (itemIds.length === 0) return found;
  const { rows } = await sql<KnowledgeSource & { id: string; item_id: string }>`
    select id, item_id, url, publisher, source_kind, source_date::text as source_date, read_on::text as read_on,
      opened, quote
    from knowledge_sources where item_id = any (${itemIds}::uuid[])
    order by item_id, read_on desc, source_date desc nulls last, id`.execute(ctx.trx);
  for (const { item_id, ...source } of rows) found.set(item_id, [...(found.get(item_id) ?? []), source]);
  return found;
}
export const sourceName = (id: string): string => `knowledge_source ${id}`;

/* ------------------------------------------------------------------------------------------------------ */
/* Versions                                                                                               */
/* ------------------------------------------------------------------------------------------------------ */

/** `knowledge_versions.diff`: `{ "<field>": { before, after } }`, where `sources` is a field too. */
export const versionDiffSchema = z.record(z.string(), z.object({ before: z.unknown(), after: z.unknown() }));
/** What a version kept. The first ones of the seed can hold less than the whole. */
const keptSchema = z.object(knowledgeVersionContentSchema.shape).partial();

export const readContent = (content: unknown): Partial<KnowledgeVersionContent> => {
  const kept = keptSchema.parse(content);
  // A field that is not there is left out, and is not there as `undefined`.
  return Object.fromEntries(Object.entries(kept).filter(([, value]) => value !== undefined));
};

const sourceText = z.array(z.looseObject({ url: z.string().nullish(), publisher: z.string().nullish() }));
/** What a page says is not repeated in a difference: of a source it names the address, or who published it. */
const shown = (field: string, value: unknown): unknown => {
  const sources = field === 'sources' ? sourceText.safeParse(value) : undefined;
  return sources?.success
    ? sources.data.map(({ url, publisher }) => url ?? publisher ?? '')
    : (value ?? null);
};
export const contentFields = Object.keys(knowledgeContentSchema.shape) as (keyof KnowledgeContent)[];

const placeOf = (field: string): number => {
  const place = (contentFields as string[]).indexOf(field);
  return place < 0 ? contentFields.length : place;
};
/** In the order in which the contract names the fields: the database keeps the keys in another one. */
const showFields = (diff: z.infer<typeof versionDiffSchema>): FieldChange[] =>
  Object.entries(diff)
    .sort(([a], [b]) => placeOf(a) - placeOf(b))
    .map(([field, { before, after }]) => ({
      field,
      before: shown(field, before),
      after: shown(field, after),
    }));

/** The part of a row that a proposal can change. */
export const contentOf = (row: ItemRow): KnowledgeContent =>
  Object.fromEntries(contentFields.map((field) => [field, row[field]])) as unknown as KnowledgeContent;

type Values = Readonly<Partial<Record<string, unknown>>>;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The difference between two contents over the fields that `after` names, as `knowledge_versions.diff` keeps it. */
export function diffOf(before: Values, after: Values): z.infer<typeof versionDiffSchema> {
  return Object.fromEntries(
    Object.entries(after)
      .filter(([field, value]) => !same(before[field], value))
      .map(([field, value]) => [field, { before: before[field] ?? null, after: value ?? null }]),
  );
}
/** The same as an answer has it. */
export const showDiff = (before: Values, after: Values): FieldChange[] => showFields(diffOf(before, after));

/** For a `jsonb` column. */
export const stored = (value: unknown) => json(value as JsonValue);

export interface VersionRow {
  readonly id: string;
  readonly version: number;
  readonly at: Date;
  readonly changes: FieldChange[];
  readonly content: Partial<KnowledgeContent>;
  readonly sources: KnowledgeSource[];
  readonly proposal_id: string | null;
}

/** The versions of an item, the newest first. `before`: only the ones under this number. */
export async function readVersions(
  ctx: ReadContext,
  itemId: string,
  { before, limit }: { readonly before?: number | undefined; readonly limit?: number } = {},
): Promise<VersionRow[]> {
  const rows = await ctx.trx
    .selectFrom('knowledge_versions')
    .selectAll()
    .where('item_id', '=', itemId)
    .$if(before !== undefined, (query) => query.where('version', '<', before ?? 0))
    .orderBy('version', 'desc')
    .$if(limit !== undefined, (query) => query.limit(limit ?? 0))
    .execute();
  return rows.map((row) => {
    const { sources = [], ...content } = readContent(row.content);
    return {
      id: row.id,
      version: row.version,
      at: row.created_at,
      changes: showFields(versionDiffSchema.parse(row.diff)),
      content,
      sources,
      proposal_id: row.proposal_id,
    };
  });
}

/* ------------------------------------------------------------------------------------------------------ */
/* Playbooks and support                                                                                  */
/* ------------------------------------------------------------------------------------------------------ */

export interface HeldBy {
  readonly item_id: string;
  readonly product_type: Wire<KnowledgeContent['product_types'][number]>;
  readonly version: number;
  readonly item_version: number;
  /** The wording of that version. Null where it was not kept. */
  readonly text: string | null;
}

/** The playbooks that serve now and hold an item in their catalog (08 section 1). */
export async function playbooksOf(ctx: ReadContext, itemIds: readonly string[]): Promise<HeldBy[]> {
  if (itemIds.length === 0) return [];
  const { rows } = await sql<HeldBy>`
    select held.item_id, p.product_type, p.version, held.item_version,
      case when k.version = held.item_version then k.statement else v.content ->> 'statement' end as text
    from playbook_versions p
    cross join lateral (
      select (r ->> 'knowledge_item_id')::uuid as item_id, (r ->> 'version')::int as item_version
      from jsonb_array_elements(p.catalog_rows) r
    ) held
    join knowledge_items k on k.id = held.item_id
    left join knowledge_versions v on v.item_id = held.item_id and v.version = held.item_version
    where p.state = 'live' and held.item_id = any (${itemIds}::uuid[])
    order by p.product_type, held.item_id`.execute(ctx.trx);
  return rows;
}

export interface Support {
  readonly supports: number;
  readonly contradicts: number;
}
/** How many organizations' results speak for an item and against it. Never which (16 section 9.4). */
export async function supportOf(
  ctx: ReadContext,
  itemIds: readonly string[],
): Promise<(id: string) => Support> {
  const found =
    itemIds.length === 0
      ? []
      : (
          await sql<Support & { item_id: string }>`
            select item_id, count(*) filter (where direction = 'supports')::int as supports,
              count(*) filter (where direction = 'contradicts')::int as contradicts
            from knowledge_support where item_id = any (${itemIds}::uuid[]) group by item_id`.execute(ctx.trx)
        ).rows;
  const byItem = new Map(found.map(({ item_id, ...support }) => [item_id, support]));
  return (id) => byItem.get(id) ?? { supports: 0, contradicts: 0 };
}
