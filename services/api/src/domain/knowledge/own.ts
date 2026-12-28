/**
 * The shared knowledge as one organization sees it: what its plans use, its own say, and what its level shows.
 * Chapter 16 sections 6 and 13.2, chapter 18a section 12.5.
 */
import { observabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import type { Wire } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type {
  KnowledgeItem,
  KnowledgeRow,
  knowledgeSaySchema,
  VersionOrigin,
} from '@superseo/api-contract/ops/main/knowledge';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { levelsOf } from '../runs/level.ts';
import {
  changeOf,
  type ItemRow,
  items,
  playbooksOf,
  readSources,
  readVersions,
  retiredOf,
  showSource,
  sourceName,
  supportOf,
} from './item.ts';
import { appliesTo, traitsOf } from './search.ts';

export type Say = Wire<z.output<typeof knowledgeSaySchema>>;

export interface OwnRow extends ItemRow {
  readonly fits: boolean;
  readonly plan_items: number;
  readonly lessons: number;
  readonly has_say: boolean;
}

/** Whose plans, lessons, pins and vetoes count: those of one product, or of the whole organization. */
export async function productAsked(ctx: ReadContext, productId?: string): Promise<string | null> {
  const id = productId ?? ctx.productId;
  if (id === null) return null;
  ctx.inScope(id);
  const product = await ctx.trx
    .selectFrom('products')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  return id;
}

/** A plan item `i` that uses what it rests on. One that was disputed or withdrawn does not, in every count and list. */
export const stillPlanned = sql`i.state not in ('disputed', 'withdrawn')`;

/** Items with what the organization has on them, as a table to select from. */
export function ownItems(ctx: ReadContext, productId: string | null): RawBuilder<unknown> {
  const org = sql`${ctx.orgId}::uuid`;
  const product = sql`${productId}::uuid`;
  return sql`(
    select k.*,
      ((k.product_types = '{}' and k.needs = '{}') or exists (select from products p where p.org_id = ${org}
        and p.state <> 'archived' and p.type is not null and (${product} is null or p.id = ${product})
        and ${appliesTo(sql`p.type`, traitsOf)})) as fits,
      (select count(*)::int from plan_items i where i.org_id = ${org} and i.knowledge_item_ids @> array[k.id]
        and ${stillPlanned} and (${product} is null or i.product_id = ${product})
      ) as plan_items,
      (select count(*)::int from org_lessons l where l.org_id = ${org} and l.knowledge_item_id = k.id
        and (${product} is null or l.product_id is null or l.product_id = ${product})) as lessons,
      exists (select from org_knowledge_prefs f where f.org_id = ${org} and f.item_id = k.id
        and (${product} is null or f.product_id is null or f.product_id = ${product})) as has_say
    from ${items} k
  )`;
}

/**
 * Which items the level shows at all (16 section 13.2): at Outcomes the ones that the organization's own plans use,
 * at Summaries those for its product types, from Read on every one. What it pinned or vetoed itself always shows.
 */
export async function visibleItems(ctx: ReadContext): Promise<{
  readonly where: RawBuilder<boolean>;
  readonly shows: (row: Pick<OwnRow, 'fits' | 'plan_items' | 'has_say'>) => boolean;
  readonly readsAll: boolean;
  readonly textScope: 'none' | 'summary' | 'all';
}> {
  const level = (await levelsOf(ctx))('shared_knowledge');
  const { rank } = observabilityLevel(level);
  if (rank >= observabilityLevel('read').rank) {
    return { where: sql<boolean>`true`, shows: () => true, readsAll: true, textScope: 'all' };
  }
  const byType = level === 'summaries';
  return {
    where: byType
      ? sql<boolean>`(o.fits or o.plan_items > 0 or o.has_say)`
      : sql<boolean>`(o.plan_items > 0 or o.has_say)`,
    shows: ({ fits, plan_items, has_say }) => (byType && fits) || plan_items > 0 || has_say,
    readsAll: false,
    textScope: byType ? 'summary' : 'none',
  };
}

/** The pins and vetoes on items: those of the whole organization first. */
export async function sayOf(
  ctx: ReadContext,
  itemIds: readonly string[],
  productId: string | null,
): Promise<(id: string) => Say[]> {
  if (itemIds.length === 0) return () => [];
  const rows = await ctx.trx
    .selectFrom('org_knowledge_prefs as f')
    .leftJoin('products as p', (join) =>
      join.onRef('p.org_id', '=', 'f.org_id').onRef('p.id', '=', 'f.product_id'),
    )
    .selectAll('f')
    .select('p.name as product_name')
    .where('f.org_id', '=', ctx.orgId)
    .where('f.item_id', 'in', [...itemIds])
    .$if(productId !== null, (query) =>
      query.where((eb) => eb.or([eb('f.product_id', 'is', null), eb('f.product_id', '=', productId)])),
    )
    .orderBy(sql`f.product_id is not null`)
    .orderBy('p.name')
    .orderBy('f.id')
    .execute();
  const nameOf = await actorsOf(
    ctx,
    rows.map(({ set_by, set_via_login_id }) => ({ by: set_by, via: set_via_login_id })),
  );
  return (id) =>
    rows
      .filter(({ item_id }) => item_id === id)
      .map((row) => ({
        id: row.id,
        kind: row.kind as Say['kind'],
        product: row.product_id === null ? null : { id: row.product_id, name: row.product_name ?? '' },
        reason: row.reason,
        set_by: nameOf({ by: row.set_by, via: row.set_via_login_id }),
        set_at: row.updated_at,
      }));
}

export async function showOwnRows(
  ctx: ReadContext,
  rows: readonly OwnRow[],
  productId: string | null,
): Promise<Wire<KnowledgeRow>[]> {
  const say = await sayOf(
    ctx,
    rows.map(({ id }) => id),
    productId,
  );
  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    kind: row.kind,
    surface: row.surface,
    product_types: row.product_types,
    state: row.state,
    title: row.title,
    summary: row.summary,
    evidence_strength: row.evidence_strength,
    confidence: row.confidence,
    sources: row.source_count,
    last_verified_at: row.last_verified_at,
    verify_due_at: row.verify_due_at,
    stale: row.stale,
    effective_on: row.effective_on,
    change: changeOf(row),
    fits_your_products: row.fits,
    used_by: { plan_items: row.plan_items, lessons: row.lessons },
    say: say(row.id),
  }));
}

/** "Supported by results in several organizations" from three on (16 section 9.5). */
const several = 3;

export async function showOwnItem(ctx: ReadContext, id: string): Promise<Wire<KnowledgeItem>> {
  const productId = await productAsked(ctx);
  const { rows } = await sql<OwnRow>`
    select * from ${ownItems(ctx, productId)} o where o.id = ${id}::uuid`.execute(ctx.trx);
  const [row] = rows;
  if (row === undefined) throw refuse.notFound('knowledge item');
  const [found] = await showOwnRows(ctx, [row], productId);
  if (found === undefined) throw new Error('The item was read and is not there');
  const { sources: _, ...shown } = found;
  const { readsAll } = await visibleItems(ctx);
  const sources = (await readSources(ctx, [id])).get(id) ?? [];
  const support = (await supportOf(ctx, [id]))(id);
  const held = await playbooksOf(ctx, [id]);
  const isRow = row.key !== null || held.length > 0;
  const { rows: origins } = await sql<{ version: number; came_from: VersionOrigin }>`
    select version, came_from from app.knowledge_version_origins(${id}::uuid)`.execute(ctx.trx);
  const cameFrom = new Map(origins.map(({ version, came_from }) => [version, came_from]));
  return {
    ...shown,
    statement: row.statement,
    works_when: row.works_when,
    fails_when: row.fails_when,
    mechanism: row.mechanism,
    mechanism_check: row.mechanism_check,
    effort_minutes: row.effort_minutes,
    lead_time_days: row.lead_time_days,
    gates: row.gates,
    sources: sources.map(({ id: source, ...rest }) => showSource(ctx, rest, sourceName(source), readsAll)),
    retired: await retiredOf(ctx, row),
    results:
      support.supports === 0 ? null : support.supports >= several ? 'several_organizations' : 'early_results',
    support,
    playbook: isRow
      ? {
          key: row.key,
          phase: row.phase,
          route: row.route,
          text_tier: row.text_tier,
          also_for: row.also_for,
          needs: row.needs,
          not_for: row.not_for,
          held_by: held.map(({ item_id: _item, ...one }) => one),
        }
      : null,
    versions: (await readVersions(ctx, id)).map(({ version, at, changes, content }) => ({
      version,
      at,
      came_from: cameFrom.get(version) ?? 'start',
      changes,
      content,
    })),
  };
}
