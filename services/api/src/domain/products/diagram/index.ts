/** `product.diagram_get`: one of five drawings of a product. Chapter 18b section 2.6. */
import { refuse } from '@superseo/api-contract/ops';
import type { DiagramKind, ProductType } from '@superseo/api-contract/ops/main/product';
import type { ReadContext } from '../../../context.ts';
import { zoneOf } from '../../release/slots.ts';
import { addDays, localTime, weekOf } from '../../release/zone.ts';
import type { Product } from '../find.ts';
import { heldProfiles } from '../profile.ts';
import { surfacesOfProduct } from '../show.ts';
import { type AskedWindow, type Rose, readSurfaces } from '../surfaces.ts';
import { drawCommunities } from './communities.ts';
import { type Asked, createDrawing, type Drawing } from './drawing.ts';
import { drawFlow } from './flow.ts';
import { drawKeywords } from './keywords.ts';
import { acceptedStates } from './records.ts';
import { drawRelationships } from './relationships.ts';
import { drawStrategy } from './strategy.ts';

type Draw = (ctx: ReadContext, asked: Asked, drawing: Drawing) => Promise<void>;
const drawings: Readonly<Record<DiagramKind, Draw>> = {
  strategy: drawStrategy,
  flow: drawFlow,
  relationships: drawRelationships,
  keywords: drawKeywords,
  communities: drawCommunities,
};

/** The product's surfaces and its stores, by its type, its sources and the traits that it has. */
export async function roseOf(ctx: ReadContext, product: Product): Promise<Rose> {
  const profile = (await heldProfiles(ctx.trx, ctx.orgId, [product.id])).get(product.id);
  const { surfaces, sources, type } = await surfacesOfProduct(ctx, product, profile);
  return {
    productId: product.id,
    surfaces,
    stores: storesOf(
      type,
      sources.map(({ store }) => store),
    ),
  };
}

/** The stores that are among the sources, or those where a product of the type would be. */
function storesOf(type: ProductType | null, linked: readonly (string | null)[]): (string | null)[] {
  const stores = linked.filter((store) => store !== null);
  if (stores.length > 0) return stores;
  if (type === 'store_app') return ['app_store', 'google_play'];
  return type === 'browser_extension' ? ['chrome_web_store'] : [];
}

export async function drawDiagram(
  ctx: ReadContext,
  product: Product,
  given: {
    readonly diagram: DiagramKind;
    readonly node?: string | undefined;
    readonly window: AskedWindow;
    readonly week?: string | undefined;
  },
) {
  const today = localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId)).date;
  const monday = weekOf(given.week ?? today);
  const drawing = createDrawing();
  await drawings[given.diagram](
    ctx,
    {
      product,
      window: given.window,
      week: { from: monday, to: addDays(monday, 6) },
      today,
      readings: async () => readSurfaces(ctx, await roseOf(ctx, product), given.window),
    },
    drawing,
  );
  const accepted = await ctx.trx
    .selectFrom('plan_items')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('state', 'in', acceptedStates)
    .limit(1)
    .executeTakeFirst();
  const nodes = drawing.nodes();
  if (given.node !== undefined && !drawing.has(given.node)) throw refuse.notFound('node in this drawing');
  const behind = given.node === undefined ? undefined : drawing.behind(given.node);
  return {
    product_id: product.id,
    diagram: given.diagram,
    has_plan: accepted !== undefined,
    window: drawing.window,
    week: drawing.week,
    columns: drawing.columns.map((column) => ({
      ...column,
      nodes: nodes.filter((node) => node.column === column.id).length,
    })),
    clusters: drawing.clusters,
    nodes,
    links: drawing.links(),
    missing: drawing.missing,
    chosen:
      given.node === undefined
        ? null
        : {
            node_id: given.node,
            what: behind?.what ?? null,
            numbers: [...(behind?.numbers ?? [])],
            plan_items: [...(behind?.plan_items ?? [])],
            sources: [...(behind?.sources ?? [])],
          },
  };
}
