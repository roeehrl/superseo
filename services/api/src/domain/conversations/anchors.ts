/** The record that a thread is about. Chapter 05 section 5: "Discuss this". */
import { refuse } from '@superseo/api-contract/ops';
import type { anchorKinds } from '@superseo/api-contract/ops/main/chat';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

export type AnchorKind = (typeof anchorKinds)[number];
export interface Anchor {
  readonly kind: AnchorKind;
  readonly id: string;
}

interface Home {
  readonly table: string;
  /** The column of its name. Null: it has none, or its words came from outside. */
  readonly name: string | null;
}

const homes: Readonly<Record<AnchorKind, Home>> = {
  product: { table: 'products', name: 'name' },
  draft: { table: 'drafts', name: 'title' },
  plan_item: { table: 'plan_items', name: 'title' },
  campaign: { table: 'campaigns', name: 'name' },
  revision: { table: 'revisions', name: 'subject' },
  task: { table: 'tasks', name: 'title' },
  insight: { table: 'insights', name: null },
  reading: { table: 'readings', name: null },
  lead: { table: 'leads', name: null },
  fact: { table: 'facts', name: 'statement' },
  audience: { table: 'audiences', name: 'name' },
  org_lesson: { table: 'org_lessons', name: null },
  placement: { table: 'placements', name: null },
  approval: { table: 'approvals', name: null },
  standing_approval: { table: 'standing_approvals', name: null },
  run: { table: 'runs', name: null },
};

/** Finds the record that a call wants to talk about, with its product. */
export async function findAnchor(
  ctx: ReadContext,
  { kind, id }: Anchor,
): Promise<{ readonly product_id: string | null }> {
  const { rows } = await sql<{ product_id: string | null }>`
    select ${sql.ref(kind === 'product' ? 'id' : 'product_id')} as product_id
    from ${sql.table(homes[kind].table)} where org_id = ${ctx.orgId} and id = ${id}`.execute(ctx.trx);
  const [found] = rows;
  if (found === undefined) throw refuse.notFound(kind.replaceAll('_', ' '));
  ctx.inScope(found.product_id);
  return found;
}

/** The names of records, by `kind:id`. */
export async function anchorNames(
  ctx: ReadContext,
  anchors: readonly { readonly kind: string; readonly id: string }[],
): Promise<ReadonlyMap<string, string>> {
  const names = new Map<string, string>();
  for (const [kind, { table, name }] of Object.entries(homes)) {
    const ids = [...new Set(anchors.filter((anchor) => anchor.kind === kind).map(({ id }) => id))];
    if (name === null || ids.length === 0) continue;
    const { rows } = await sql<{ id: string; name: string | null }>`
      select id, ${sql.ref(name)} as name from ${sql.table(table)}
      where org_id = ${ctx.orgId} and id = any(${ids}::uuid[])`.execute(ctx.trx);
    for (const row of rows) if (row.name) names.set(`${kind}:${row.id}`, row.name);
  }
  return names;
}
