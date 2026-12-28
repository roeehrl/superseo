/** A source as every answer shows it, and how a handler finds one. */
import { refuse } from '@superseo/api-contract/ops';
import type { ReadRoute, SourceKind, SourceReadState } from '@superseo/api-contract/ops/main/source';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type NamedSource, whatIs } from './links.ts';
import type { Source } from './store.ts';

/** The row, for a caller who may see its product. A change locks it, and works on none that was removed. */
export async function findSource(ctx: ReadContext, id: string, lock = false): Promise<Source> {
  let query = ctx.trx
    .selectFrom('product_sources')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const source = await query.executeTakeFirst();
  if (source === undefined) throw refuse.notFound('source');
  ctx.inScope(source.product_id);
  return source;
}

export function mustBeThere(source: Source): void {
  if (source.removed_at !== null) {
    throw refuse.state('removed', 'Add the link again to use it.', 'source.add');
  }
}

/** The product, whose key is in the address of its screens. Answers its state. */
export async function showProduct(ctx: ReadContext, productId: string): Promise<string> {
  const product = await ctx.trx
    .selectFrom('products')
    .select(['key', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', productId)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  ctx.show({ product: product.key });
  return product.state;
}

/** The same for a change. The work of an archived product has stopped, and its records are only read (21 section 2). */
export async function workOn(ctx: ReadContext, productId: string): Promise<void> {
  if ((await showProduct(ctx, productId)) === 'archived') {
    throw refuse.state('archived', 'An admin can restore it first.', 'product.restore');
  }
}

/** The host with its path, `owner/name`, or the name of the file. */
export function nameOf(source: NamedSource, fileName: string | null = null): string {
  if (source.repository !== null) return source.repository;
  if (source.url !== null) return source.url.replace(/^https?:\/\/(?:www\.)?/, '');
  return fileName ?? whatIs(source);
}

const counted = (learned: unknown): Record<string, number> =>
  Object.fromEntries(
    Object.entries((learned ?? {}) as Record<string, unknown>).filter((entry): entry is [string, number] =>
      Number.isSafeInteger(entry[1]),
    ),
  );

export async function showSources(ctx: ReadContext, sources: readonly Source[]) {
  if (sources.length === 0) return [];
  const ids = sources.map(({ id }) => id);
  const facts = await ctx.trx
    .selectFrom('facts')
    .select((eb) => [
      'source_id',
      eb.fn.countAll<number>().filterWhere('state', '=', 'confirmed').as('confirmed'),
      eb.fn.countAll<number>().filterWhere('state', '=', 'proposed').as('proposed'),
      eb.fn
        .countAll<number>()
        .filterWhere('source_changed_at', 'is not', null)
        .filterWhere('state', 'in', ['confirmed', 'proposed'])
        .as('source_changed'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where('source_id', 'in', ids)
    .groupBy('source_id')
    .execute();
  const factsOf = new Map(facts.map((row) => [row.source_id, row]));
  const fileIds = sources.flatMap(({ file_id: fileId }) => (fileId === null ? [] : [fileId]));
  const files =
    fileIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('files')
          .select(['id', 'name'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', fileIds)
          .execute();
  const fileOf = new Map(files.map((file) => [file.id, file]));
  const added = (source: Source): ActorRef => ({ by: source.added_by, via: source.added_via_login_id });
  const removed = (source: Source): ActorRef => ({ by: source.removed_by, via: source.removed_via_login_id });
  const named = await actorsOf(
    ctx,
    sources.flatMap((source) => [added(source), removed(source)]),
  );
  return sources.map((source) => {
    const file = source.file_id === null ? undefined : fileOf.get(source.file_id);
    const from = factsOf.get(source.id);
    return {
      id: source.id,
      product_id: source.product_id,
      kind: source.kind as SourceKind,
      what: whatIs(source),
      name: nameOf(source, file?.name),
      url: source.url,
      repository: source.repository,
      store: source.store,
      store_item_id: source.store_item_id,
      storefront: source.storefront,
      file: file ?? null,
      read_route: source.read_route as ReadRoute | null,
      read_state: source.read_state as SourceReadState,
      read_error: source.read_error,
      last_read_at: source.last_read_at,
      read_count: source.read_count,
      learned: counted(source.learned),
      facts: {
        confirmed: Number(from?.confirmed ?? 0),
        proposed: Number(from?.proposed ?? 0),
        source_changed: Number(from?.source_changed ?? 0),
      },
      connection_id: source.connection_id,
      pull_requests: { paths: source.pr_paths, base_branch: source.pr_base_branch },
      is_demo: source.is_demo,
      added: { by: named(added(source)), at: source.created_at },
      removed: source.removed_at === null ? null : { by: named(removed(source)), at: source.removed_at },
    };
  });
}

export async function showSource(ctx: ReadContext, id: string) {
  const [shown] = await showSources(ctx, [await findSource(ctx, id)]);
  if (shown === undefined) throw refuse.notFound('source');
  return shown;
}
