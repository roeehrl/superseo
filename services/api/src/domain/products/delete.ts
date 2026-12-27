/** The end of an archived product's records. Chapter 20 section 3, chapter 21 section 2, D33. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type Product, some } from './find.ts';

/** What a person counts, of the many tables that go. `app.product_parts` has them all. */
const counted = [
  { table: 'facts', kind: 'facts', one: 'fact', many: 'facts' },
  { table: 'plan_items', kind: 'plan_items', one: 'plan item', many: 'plan items' },
  { table: 'tasks', kind: 'tasks', one: 'task', many: 'tasks' },
  { table: 'drafts', kind: 'drafts', one: 'draft', many: 'drafts' },
  { table: 'leads', kind: 'leads', one: 'lead', many: 'leads' },
  { table: 'metric_snapshots', kind: 'numbers', one: 'number', many: 'numbers' },
  { table: 'samples', kind: 'answers', one: 'sampled answer', many: 'sampled answers' },
  { table: 'runs', kind: 'runs', one: 'run', many: 'runs' },
] as const;

const countOf = async (ctx: ReadContext, table: string, productId: string): Promise<number> => {
  const { rows } = await sql<{ n: string }>`select count(*) as n from ${sql.table(table)}
    where org_id = ${ctx.orgId} and product_id = ${productId}`.execute(ctx.trx);
  return Number(rows[0]?.n ?? 0);
};

export function mustBeArchived(product: Product): void {
  if (product.state !== 'archived') {
    throw refuse.state(product.state.replaceAll('_', ' '), 'Archive it first.', 'product.archive');
  }
}

export async function whatGoes(ctx: ReadContext, productId: string) {
  const deleted = [];
  for (const { table, kind, one, many } of counted) {
    const count = await countOf(ctx, table, productId);
    if (count > 0) deleted.push({ kind, count, words: some(count, one, many) });
  }
  return { deleted, placements_kept: await countOf(ctx, 'placements', productId) };
}

export const deleteWords = (
  product: Product,
  { deleted, placements_kept }: Awaited<ReturnType<typeof whatGoes>>,
): string => {
  const what = deleted.length === 0 ? '' : `: ${deleted.map(({ words }) => words).join(', ')}`;
  const kept =
    placements_kept === 0 ? 'Placements' : `Its ${some(placements_kept, 'placement', 'placements')}`;
  return `Deletes ${product.name} for good, with its plan, drafts and numbers${what}. ${kept} and the do-not-contact list stay. It cannot be undone.`;
};

export async function deleteProduct(ctx: WriteContext, product: Product): Promise<void> {
  const { rows } = await sql<{ gone: boolean }>`select app.delete_product(${product.id}) as gone`.execute(
    ctx.trx,
  );
  if (rows[0]?.gone !== true) throw new Error(`The product ${product.id} was locked and is not there`);
}
