/**
 * What `knowledge.search` finds: by nearness of meaning, or by the words where no vector can be had now. Chapter 16
 * sections 5.2 and 6, and the rule of chapter 08 section 1 for what applies to a product.
 */
import { embedQuery } from '@superseo/agents/knowledge';
import { CallFailed, loadRoute, type ModelLayer } from '@superseo/llm';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

/**
 * Whether an item applies: the type is one of its types or a trait of the product is in `also_for`, and the product
 * has every trait in `needs`. `type` and `traits` are SQL, and null where they are not known: with no type
 * everything applies by type, and with no traits a trait is not asked for.
 */
export const appliesTo = (
  type: RawBuilder<unknown>,
  traits: RawBuilder<unknown>,
): RawBuilder<boolean> => sql`(
  (${type} is null or k.product_types = '{}' or ${type} = any (k.product_types)
    or coalesce(k.also_for && ${traits}, false))
  and coalesce(k.needs <@ ${traits}, true)
  and not coalesce(k.not_for && ${traits}, false))`;

/**
 * The traits of a product `p`, from its confirmed profile (08 section 1). With none confirmed it has none that is
 * known, and what needs one waits. A product of no type yet was never read, and its traits stay null.
 */
export const traitsOf = sql`coalesce((select f.traits from product_profile f
  where f.org_id = p.org_id and f.product_id = p.id and f.state = 'confirmed'
  order by f.version desc limit 1), case when p.type is null then null else '{}'::text[] end)`;

/**
 * The words as a vector. Null: they are looked for as they are. A search is a READ that is worth its answer without a
 * vector too, so nothing that keeps a model from making one is a fault here: not a budget that is spent, and not
 * words that the provider refuses.
 */
export async function vectorOf(
  model: Pick<ModelLayer, 'embed'>,
  words: string,
  orgId: string,
): Promise<readonly number[] | null> {
  try {
    return await embedQuery(model, words, orgId);
  } catch (error) {
    if (error instanceof CallFailed) return null;
    throw error;
  }
}

interface Asked {
  readonly productId: string | null;
  /** Left out: the type of the product, or every type where there is none. */
  readonly productType?: string | undefined;
  readonly surface?: string | undefined;
  readonly kind?: string | undefined;
  readonly words: string;
  readonly vector: readonly number[] | null;
  readonly limit: number;
  readonly textScope?: 'none' | 'summary' | 'all';
  readonly effectiveWithinDays?: number | null | undefined;
}

/** What is pinned first, then the nearest. A vetoed or a retired item is never given. */
export async function searchItems(
  ctx: ReadContext,
  asked: Asked,
): Promise<{ id: string; pinned: boolean }[]> {
  const {
    productId,
    productType = null,
    surface = null,
    kind = null,
    words,
    limit,
    textScope = 'all',
    effectiveWithinDays = null,
  } = asked;
  const today = ctx.now.toISOString().slice(0, 10);
  const vector = asked.vector === null || textScope !== 'all' ? null : `[${asked.vector.join(',')}]`;
  // The vectors of two models cannot be compared, also where their lengths agree.
  const model =
    vector === null ? null : ((await loadRoute(ctx.trx, 'embed.text', ctx.orgId))?.pairs[0]?.model ?? null);
  const distance =
    vector === null
      ? sql`null::float8`
      : sql`case when k.embedding_model = ${model} then k.embedding operator(public.<=>) ${vector}::public.vector end`;
  const org = sql`${ctx.orgId}::uuid`;
  // At `outcomes` level, only items used by this organization's active plans may match on title/summary.
  const usedByOrg = sql`exists (select from plan_items i where i.org_id = ${org}
    and i.knowledge_item_ids @> array[k.id] and i.state not in ('disputed', 'withdrawn')
    and (${productId}::uuid is null or i.product_id = ${productId}::uuid))`;
  const text =
    textScope === 'all'
      ? sql`to_tsvector('simple', k.title || ' ' || k.summary || ' ' || k.statement || ' ' || k.works_when)`
      : sql`to_tsvector('simple', k.title || ' ' || k.summary)`;
  // Any of the words counts, and PostgreSQL's own tokenizer splits hyphenated/underscored words consistently.
  const wordQueries = words
    .trim()
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .map((word) => sql`plainto_tsquery('simple', ${word})`);
  const tsquery = wordQueries.length === 0 ? null : sql`(${sql.join(wordQueries, sql` || `)})`;
  const matchesText = tsquery === null ? sql`false` : sql`${text} @@ ${tsquery}`;
  const rankExpr =
    tsquery === null
      ? sql`0::real`
      : textScope === 'none'
        ? sql`case when ${usedByOrg} and ${matchesText} then ts_rank(${text}, ${tsquery}) else 0::real end`
        : sql`case when ${matchesText} then ts_rank(${text}, ${tsquery}) else 0::real end`;
  const said = (word: 'pin' | 'veto') => sql`exists (select from org_knowledge_prefs f where f.org_id = ${org}
    and f.item_id = k.id and f.kind = ${word} and (f.product_id is null or f.product_id = ${productId}::uuid))`;
  const { rows } = await sql<{ id: string; pinned: boolean }>`
    with about as (
      select coalesce(${productType}::text, p.type) as type, ${traitsOf} as traits
      from (select 1) one left join products p on p.org_id = ${org} and p.id = ${productId}::uuid
    ), found as (
      select k.id, k.last_verified_at, ${distance} as distance,
        ${rankExpr} as rank, ${said('pin')} as pinned
      from knowledge_items k cross join about
      where k.state <> 'retired'
        and (${surface}::text is null or k.surface = ${surface}::text)
        and (${kind}::text is null or k.kind = ${kind}::text)
        and (${effectiveWithinDays}::int is null or (k.kind = 'dated_change' and k.effective_on is not null
          and k.effective_on >= ${today}::date and k.effective_on <= ${today}::date + ${effectiveWithinDays}::int))
        and ${appliesTo(sql`about.type`, sql`about.traits`)}
        and not ${said('veto')}
    )
    select id, pinned from found
    where ${wordQueries.length === 0}::boolean or distance is not null or rank > 0 or pinned
    order by pinned desc, distance nulls last, rank desc, last_verified_at desc nulls last, id
    limit ${limit}`.execute(ctx.trx);
  return rows;
}
