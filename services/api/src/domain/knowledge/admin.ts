/**
 * The shared knowledge as the platform's team keeps it: `knowledge` of the admin server. What organizations have
 * on an item is counted, and no organization is named. Chapter 16 sections 9.3 and 10, chapter 18b section 5.12.
 */
import type { Wire } from '@superseo/api-contract/ops';
import type { AdminKnowledgeItem, AdminKnowledgeRow } from '@superseo/api-contract/ops/admin/knowledge';
import type { knowledgeTouchesSchema } from '@superseo/api-contract/ops/admin/review';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { capturesOf, readersOfItem } from './captures.ts';
import {
  changeOf,
  contentOf,
  type ItemRow,
  playbooksOf,
  readSources,
  retiredOf,
  showSource,
  sourceName,
  supportOf,
} from './item.ts';

export type Touches = z.output<typeof knowledgeTouchesSchema>;

const scopeOf = (ctx: ReadContext) => sql`${ctx.scopeOrgIds === null ? null : [...ctx.scopeOrgIds]}::uuid[]`;

const nothing: Touches = { plan_items: 0, organizations: 0, campaigns: 0, lessons: 0, playbooks: 0 };

/**
 * How much rests on items, over all organizations or those of a scoped admin (16 section 10). With no id: on any of
 * them together, which counts an organization once.
 */
export async function touchesOf(
  ctx: ReadContext,
  itemIds: readonly string[],
): Promise<(id?: string) => Touches> {
  if (itemIds.length === 0) return () => nothing;
  const { rows } = await sql<Omit<Touches, 'playbooks'> & { item_id: string | null }>`
    select item_id, plan_items::int, organizations::int, campaigns::int, lessons::int
    from app.knowledge_touches(${itemIds}::uuid[], ${scopeOf(ctx)})`.execute(ctx.trx);
  const held = await playbooksOf(ctx, itemIds);
  const byItem = new Map(rows.map(({ item_id, ...touches }) => [item_id, touches]));
  return (id) => {
    const playbooks = held.filter(({ item_id }) => id === undefined || item_id === id);
    return {
      ...nothing,
      ...byItem.get(id ?? null),
      playbooks: new Set(playbooks.map(({ product_type }) => product_type)).size,
    };
  };
}

/** How many organizations pinned an item, and how many vetoed it. */
async function saidOf(ctx: ReadContext, itemIds: readonly string[]) {
  const { rows } = await sql<{ item_id: string; pinned: number; vetoed: number }>`
    select item_id, count(distinct org_id) filter (where kind = 'pin')::int as pinned,
      count(distinct org_id) filter (where kind = 'veto')::int as vetoed
    from org_knowledge_prefs
    where item_id = any (${itemIds}::uuid[]) and (${scopeOf(ctx)} is null or org_id = any (${scopeOf(ctx)}))
    group by item_id`.execute(ctx.trx);
  const byItem = new Map(rows.map(({ item_id, ...said }) => [item_id, said]));
  return (id: string) => byItem.get(id) ?? { pinned: 0, vetoed: 0 };
}

/** The proposals about an item that nobody has decided, the longest waiting first. */
async function waitingOn(ctx: ReadContext, itemIds: readonly string[]) {
  const { rows } = await sql<{ id: string; item_id: string }>`
    select distinct l.id, l.created_at, about.item_id
    from learning_proposals l
    cross join lateral (
      select l.knowledge_item_id as item_id
      union
      select (c ->> 'knowledge_item_id')::uuid from jsonb_array_elements(coalesce(l.diff -> 'changes', '[]')) c
    ) about
    where l.org_id is null and l.state in ('proposed', 'comparing', 'compared')
      and about.item_id = any (${itemIds}::uuid[])
    order by l.created_at, l.id`.execute(ctx.trx);
  return (id: string) => rows.filter(({ item_id }) => item_id === id).map((row) => row.id);
}

export async function showAdminItems(
  ctx: ReadContext,
  rows: readonly ItemRow[],
): Promise<Wire<AdminKnowledgeRow>[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const sources = await readSources(ctx, ids);
  const support = await supportOf(ctx, ids);
  const said = await saidOf(ctx, ids);
  const touches = await touchesOf(ctx, ids);
  const waiting = await waitingOn(ctx, ids);
  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    version: row.version,
    state: row.state,
    kind: row.kind,
    title: row.title,
    summary: row.summary,
    surface: row.surface,
    product_types: row.product_types,
    evidence_strength: row.evidence_strength,
    confidence: row.confidence,
    effective_on: row.effective_on,
    last_verified_at: row.last_verified_at,
    verify_every_days: row.verify_every_days,
    verify_due_at: row.verify_due_at,
    stale: row.stale,
    change: changeOf(row),
    sources: (sources.get(row.id) ?? []).map(({ id, ...source }) => showSource(ctx, source, sourceName(id))),
    versions: row.version_count,
    support: support(row.id),
    say: said(row.id),
    touches: touches(row.id),
    waiting_proposal_ids: waiting(row.id),
  }));
}

export async function showAdminItem(ctx: ReadContext, row: ItemRow): Promise<Wire<AdminKnowledgeItem>> {
  const [shown] = await showAdminItems(ctx, [row]);
  if (shown === undefined) throw new Error('The item was read and is not there');
  const captures = await capturesOf(ctx, await readersOfItem(ctx, row.id), shown.sources);
  return {
    ...shown,
    ...contentOf(row),
    sources: shown.sources.map((source, n) => ({ ...source, capture_url: captures[n] ?? null })),
    created_at: row.created_at,
    retired: await retiredOf(ctx, row),
    playbooks: (await playbooksOf(ctx, [row.id])).map(({ product_type, version, item_version }) => ({
      product_type,
      version,
      item_version,
    })),
  };
}
