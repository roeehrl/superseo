/**
 * The knowledge base as an agent reads it: nearness of meaning over pgvector, with a search by words beside it.
 * Chapter 16 sections 4 to 6. The handler of `knowledge.search` calls `embedQuery` before its transaction and
 * `searchKnowledge` inside it. A definition calls `knowledgeFor`, which goes through that route.
 */
import type { Database, Trx } from '@superseo/db';
import { isNoModel, loadRoute, type ModelLayer } from '@superseo/llm';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Reference, RunKit } from './define.ts';

export const surfaces = [
  'search',
  'answers',
  'stores',
  'oss',
  'communities',
  'outreach',
  'measure',
  'knowledge',
] as const;
export type Surface = (typeof surfaces)[number];

/** The types of 08 section 2. */
export type ProductType =
  'store_app' | 'browser_extension' | 'desktop_plugin' | 'open_source' | 'appliance' | 'business_platform';

/** The one model that makes vectors now. Those of two models cannot be compared, also where the lengths agree. */
async function embeddingModel(trx: Trx, orgId: string | null): Promise<string | null> {
  return (await loadRoute(trx, 'embed.text', orgId))?.pairs[0]?.model ?? null;
}

/**
 * The words of a search as a vector, or null where no model can make one now: the search then goes by words.
 * Makes a model call, so it stands outside a transaction.
 */
export async function embedQuery(
  model: Pick<ModelLayer, 'embed'>,
  words: string,
  orgId: string,
): Promise<readonly number[] | null> {
  if (words.trim() === '') return null;
  try {
    const { vectors } = await model.embed({ org_id: orgId, texts: [words] });
    return vectors[0] ?? null;
  } catch (error) {
    if (isNoModel(error)) return null;
    throw error;
  }
}

export interface KnowledgeSearch {
  readonly orgId: string;
  readonly productId: string | null;
  /** Left out: the type of the product, or every type where there is none. */
  readonly productType?: ProductType;
  readonly surface?: Surface;
  readonly kind?: 'tactic' | 'fact' | 'warning' | 'dated_change';
  readonly words: string;
  /** What `embedQuery` made of the words. */
  readonly vector: readonly number[] | null;
  readonly limit?: number;
}

export interface FoundItem {
  readonly id: string;
  readonly version: number;
  readonly key: string | null;
  readonly kind: string;
  readonly title: string;
  readonly summary: string;
  readonly statement: string;
  readonly works_when: string;
  readonly fails_when: string;
  readonly surface: string;
  readonly evidence_strength: string;
  readonly confidence: string;
  readonly last_verified_at: Date | null;
  readonly effective_on: string | null;
  /** Past the day it had to be verified again. It is given with that said. */
  readonly stale: boolean;
  /** The organization put it first. */
  readonly pinned: boolean;
}

/** Pinned items first, then the nearest. A vetoed or a retired item is never given. */
export async function searchKnowledge(trx: Trx, asked: KnowledgeSearch): Promise<FoundItem[]> {
  const { orgId, productId, productType, surface, kind, words, limit = 10 } = asked;
  const vector = asked.vector === null ? null : `[${asked.vector.join(',')}]`;
  const current = vector === null ? null : await embeddingModel(trx, orgId);
  const distance =
    vector === null
      ? sql<number | null>`null::float8`
      : sql<
          number | null
        >`case when k.embedding_model = ${current} then k.embedding operator(public.<=>) ${vector}::public.vector end`;
  const text = sql`to_tsvector('simple', k.title || ' ' || k.summary || ' ' || k.statement || ' ' || k.works_when)`;
  // Any of the words counts, and the ones that match more come first.
  const terms = words.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const wanted = sql`to_tsquery('simple', ${terms.join(' | ')})`;
  const { rows } = await sql<FoundItem>`
    with type as (
      select coalesce(${productType ?? null}::text, (
        select p.type from products p where p.org_id = ${orgId}::uuid and p.id = ${productId}::uuid
      )) as is
    ), found as (
      select k.*, ${distance} as distance, ts_rank(${text}, ${wanted}) as rank,
        exists (select 1 from org_knowledge_prefs f where f.org_id = ${orgId}::uuid and f.item_id = k.id
          and f.kind = 'pin' and (f.product_id is null or f.product_id = ${productId}::uuid)) as pinned
      from knowledge_items k cross join type
      where k.state <> 'retired'
        and (${surface ?? null}::text is null or k.surface = ${surface ?? null}::text)
        and (${kind ?? null}::text is null or k.kind = ${kind ?? null}::text)
        and (type.is is null or k.product_types = '{}' or type.is = any (k.product_types) or type.is = any (k.also_for))
        and not exists (select 1 from org_knowledge_prefs f where f.org_id = ${orgId}::uuid and f.item_id = k.id
          and f.kind = 'veto' and (f.product_id is null or f.product_id = ${productId}::uuid))
    )
    select id, version, key, kind, title, summary, statement, works_when, fails_when, surface,
      evidence_strength, confidence, last_verified_at, effective_on::text as effective_on, pinned,
      (state = 'due' or coalesce(verify_due_at < app.now(), false)) as stale
    from found
    where ${terms.length === 0} or distance is not null or rank > 0 or pinned
    order by pinned desc, distance asc nulls last, rank desc, last_verified_at desc nulls last, id
    limit ${limit}`.execute(trx);
  return rows;
}

/** The text that the vector of an item is made from. */
const embeddedText = (item: {
  title: string;
  statement: string;
  works_when: string;
  fails_when: string;
}): string =>
  [
    item.title,
    item.statement,
    ...(item.works_when === '' ? [] : [`Works when: ${item.works_when}`]),
    ...(item.fails_when === '' ? [] : [`Fails when: ${item.fails_when}`]),
  ].join('\n');

export interface EmbedKnowledge {
  /** The handle of the admin app: the main app may not write the shared knowledge. */
  readonly platform: Database;
  readonly model: Pick<ModelLayer, 'embed'>;
}

const perCall = 50;

/**
 * Gives a vector to each item that has none, that changed since, or whose vector is of an earlier model. Called
 * after a change of the knowledge base and after a change of the route of `embed.text`. Answers how many.
 */
export async function embedKnowledge(deps: EmbedKnowledge, itemIds?: readonly string[]): Promise<number> {
  const { platform, model } = deps;
  const caller = { kind: 'job', app: 'admin' } as const;
  let done = 0;
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const items = await platform.transaction(caller, async (trx) => {
      const current = await embeddingModel(trx, null);
      if (current === null) throw new Error('No model is set for embed.text');
      let query = trx
        .selectFrom('knowledge_items')
        .select(['id', 'version', 'title', 'statement', 'works_when', 'fails_when'])
        .where('state', '!=', 'retired')
        .where('id', '>', after);
      query =
        itemIds === undefined
          ? query.where((eb) =>
              eb.or([eb('embedding', 'is', null), eb('embedding_model', 'is distinct from', current)]),
            )
          : query.where('id', 'in', [...itemIds]);
      return query.orderBy('id').limit(perCall).execute();
    });
    if (items.length === 0) return done;
    const { model: maker, vectors } = await model.embed({ org_id: null, texts: items.map(embeddedText) });
    await platform.transaction(caller, async (trx) => {
      for (const [index, { id, version }] of items.entries()) {
        const vector = vectors[index];
        if (vector === undefined) throw new Error('The model left an item without its vector');
        const { numUpdatedRows } = await trx
          .updateTable('knowledge_items')
          .set({ embedding: `[${vector.join(',')}]`, embedding_model: maker })
          .where('id', '=', id)
          // It was changed meanwhile: whoever changed it asks for the vector of the new text.
          .where('version', '=', version)
          .executeTakeFirst();
        done += Number(numUpdatedRows);
      }
    });
    after = items.at(-1)?.id ?? after;
  }
}

const shownItem = z.looseObject({
  title: z.string(),
  statement: z.string().optional(),
  summary: z.string().optional(),
  works_when: z.string().optional(),
  fails_when: z.string().optional(),
  confidence: z.string().optional(),
  stale: z.boolean().optional(),
});
const shownItems = z.looseObject({ items: z.array(shownItem) });

/** For the `gather` of a definition: the knowledge that fits a task, as blocks of layer 9. */
export async function knowledgeFor(
  kit: RunKit,
  asked: Readonly<Record<string, unknown>>,
): Promise<readonly Reference[]> {
  const answer = await kit.call('knowledge.search', asked);
  if (answer.status !== 'ok') return [];
  const found = shownItems.safeParse(answer.data);
  if (!found.success || found.data.items.length === 0) return [];
  const text = found.data.items
    .map((item) => {
      const { title, statement, summary, works_when, fails_when, confidence, stale } = item;
      const lines = [
        `## ${title}`,
        statement || summary || '',
        works_when ? `Works when: ${works_when}` : '',
        fails_when ? `Fails when: ${fails_when}` : '',
        confidence ? `Confidence: ${confidence}` : '',
        stale === true ? 'Not verified lately: say so where you rest on it.' : '',
      ];
      return lines.filter((line) => line !== '').join('\n');
    })
    .join('\n\n');
  return [{ title: 'What the platform knows about this', text, isKnowledge: true }];
}
