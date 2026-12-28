/** The row of a product, and the refusals that every change of one shares. */
import { refuse } from '@superseo/api-contract/ops';
import type { Products } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { ReadContext } from '../../context.ts';

export type Product = Selectable<Products>;

/** The product, for a caller who may see it, with its key for the address of its screens. A change locks it. */
export async function findProduct(ctx: ReadContext, id: string, lock = false): Promise<Product> {
  let query = ctx.trx.selectFrom('products').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const product = await query.executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  ctx.inScope(product.id);
  ctx.show({ product: product.key });
  return product;
}

/** An archived product is read only. */
export function mustBeInUse(product: Product): void {
  if (product.state === 'archived') {
    throw refuse.state('archived', 'An admin can restore it first.', 'product.restore');
  }
}

/** How the event and the audit row name it. */
export const about = (product: Pick<Product, 'id' | 'name'>) => ({
  kind: 'product',
  id: product.id,
  name: product.name,
  product_id: product.id,
});

/** "1 fact", "31 facts". */
export const some = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);
