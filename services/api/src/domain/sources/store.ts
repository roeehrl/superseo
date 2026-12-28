/**
 * How a source is made, how it is said that it was read, and the mark on the facts that came from it.
 * Chapter 02 section 4, chapter 20 (`source.add`, `source.remove`), chapter 27 section 3.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { RecognizedLink, SourceReadState } from '@superseo/api-contract/ops/main/source';
import { json, type ProductSources, type Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { WriteContext } from '../../context.ts';

export type Source = Selectable<ProductSources>;

export interface SeenRepository {
  readonly connection_id: string;
  readonly installation_id: string | null;
  /** As GitHub writes it. */
  readonly repository: string;
}

interface GrantedRepository extends SeenRepository {
  /** An admin may choose, among what GitHub granted, what the platform reads: `connection.update`. */
  readonly is_read: boolean;
}

/** The repository at each connection of the GitHub App that was granted it. GitHub does not look at capitals. */
async function grantsOf(trx: Trx, orgId: string, repository: string): Promise<GrantedRepository[]> {
  const connections = await trx
    .selectFrom('connections')
    .select(['id', 'external_id', 'granted_resources', 'selected_resources'])
    .where('org_id', '=', orgId)
    .where('provider', '=', 'github')
    .where('kind', '=', 'source')
    .where('state', 'in', ['healthy', 'degraded'])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const wanted = repository.toLowerCase();
  return connections.flatMap(({ id, external_id, granted_resources, selected_resources: selected }) => {
    const granted = (Array.isArray(granted_resources) ? granted_resources : []) as {
      ref?: unknown;
      name?: unknown;
    }[];
    for (const { ref, name } of granted) {
      const found = [name, ref].find((one) => typeof one === 'string' && one.toLowerCase() === wanted);
      if (typeof found !== 'string') continue;
      // Nobody chose: all that was granted is read.
      const is_read = selected.length === 0 || (typeof ref === 'string' && selected.includes(ref));
      return [{ connection_id: id, installation_id: external_id, repository: found, is_read }];
    }
    return [];
  });
}

/** The repository among those that the GitHub App can see and that an admin left it to read, or null. */
export async function seenRepository(
  trx: Trx,
  orgId: string,
  repository: string,
): Promise<SeenRepository | null> {
  const found = (await grantsOf(trx, orgId, repository)).find(({ is_read }) => is_read);
  if (found === undefined) return null;
  const { is_read: _, ...seen } = found;
  return seen;
}

/** Why `seenRepository` answers null, as the text and the operation of a refusal. */
export async function whyUnseen(
  trx: Trx,
  orgId: string,
  repository: string,
): Promise<{ readonly text: string; readonly operation: 'connection.update' | 'connection.connect' }> {
  return (await grantsOf(trx, orgId, repository)).length > 0
    ? {
        text: `${repository} is not among those that the connection may read. An admin chooses it there.`,
        operation: 'connection.update',
      }
    : { text: `Give the GitHub App access to ${repository}.`, operation: 'connection.connect' };
}

const isThere = () => refuse.state('there', 'The product has this source already.', 'source.list');

export interface SourceToStore {
  readonly product_id: string;
  /** What `recognizeLink` said, or the upload that holds the documents. */
  readonly from: { readonly link: RecognizedLink } | { readonly file_id: string };
  readonly is_demo?: boolean;
}

/**
 * Stores one source, which nobody has read yet. `source.add`, `product.register` and nothing else make one.
 * The caller names the record of its change. A link that the product has already is refused.
 */
export async function storeSource(
  ctx: WriteContext,
  { product_id, from, is_demo }: SourceToStore,
): Promise<Source> {
  const link = 'link' in from ? from.link : null;
  const seen = link?.repository == null ? null : await seenRepository(ctx.trx, ctx.orgId, link.repository);
  // The address is kept as it was written, so the unique key does not see two spellings of one repository.
  if (link?.repository != null) {
    const same = await ctx.trx
      .selectFrom('product_sources')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', product_id)
      .where('removed_at', 'is', null)
      .where((eb) => eb(eb.fn('lower', ['repository']), '=', link.repository?.toLowerCase() ?? ''))
      .executeTakeFirst();
    if (same !== undefined) throw isThere();
  }
  if ('file_id' in from) {
    const same = await ctx.trx
      .selectFrom('product_sources')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', product_id)
      .where('file_id', '=', from.file_id)
      .where('removed_at', 'is', null)
      .executeTakeFirst();
    if (same !== undefined) throw isThere();
  }
  const source = await ctx.trx
    .insertInto('product_sources')
    .values({
      org_id: ctx.orgId,
      product_id,
      ...(link === null
        ? { kind: 'documents', file_id: 'file_id' in from ? from.file_id : null }
        : {
            kind: link.kind,
            url: link.url,
            read_route: seen === null ? link.read_route : 'github_app',
            repository: seen?.repository ?? link.repository,
            store: link.store,
            store_item_id: link.store_item_id,
            storefront: link.storefront,
          }),
      connection_id: seen?.connection_id ?? null,
      github_installation_id: seen?.installation_id ?? null,
      is_demo: is_demo ?? false,
      added_by: ctx.who.membership_id,
      added_via_login_id: ctx.who.login_id,
    })
    .onConflict((conflict) => conflict.doNothing())
    .returningAll()
    .executeTakeFirst();
  if (source === undefined) throw isThere();
  if (seen !== null && source.repository !== null) {
    for (const metricSource of ['github_traffic', 'github_repository'] as const) {
      const existing = await ctx.trx
        .selectFrom('metric_sources')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('product_id', '=', product_id)
        .where('source', '=', metricSource)
        .where('target', '=', source.repository)
        .executeTakeFirst();
      if (existing !== undefined) continue;
      const made = await ctx.trx
        .insertInto('metric_sources')
        .values({
          id: ctx.ids.next(),
          org_id: ctx.orgId,
          product_id,
          source: metricSource,
          target: source.repository,
          connection_id: seen.connection_id,
          is_on: true,
          next_run_at: ctx.now,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returning('id')
        .executeTakeFirst();
      if (made !== undefined) {
        const jobKind =
          metricSource === 'github_traffic' ? 'collect.github_traffic' : 'collect.github_repository';
        await ctx.enqueue({
          kind: jobKind,
          payload: { metric_source_id: made.id },
          key: `${jobKind}:${made.id}`,
        });
      }
    }
  }
  return source;
}

/** Marks the facts that were read from the source and still stand. Answers how many. */
export async function markFacts(trx: Trx, orgId: string, sourceId: string, at: Date): Promise<number> {
  const marked = await trx
    .updateTable('facts')
    .set({ source_changed_at: at })
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .where('state', 'in', ['proposed', 'confirmed'])
    .where('source_changed_at', 'is', null)
    .returning('id')
    .execute();
  return marked.length;
}

export type Reading =
  | { readonly state: Extract<SourceReadState, 'reading'> }
  | { readonly state: Extract<SourceReadState, 'failed' | 'needs_sign_in'>; readonly error: string }
  | {
      readonly state: Extract<SourceReadState, 'read'>;
      /** What was read, counted by its kind: `{ pages: 14, releases: 3 }`. */
      readonly learned: Readonly<Record<string, number>>;
      /** It says something else than at the reading before, so the facts that came from it are marked. */
      readonly changed?: boolean;
    };

/** For who reads the source, such as the Learner's result and the collectors. Answers how many facts it marked. */
export async function markRead(
  call: { readonly trx: Trx; readonly orgId: string; readonly now: Date },
  sourceId: string,
  reading: Reading,
): Promise<number> {
  await call.trx
    .updateTable('product_sources')
    .set({
      read_state: reading.state,
      read_error: 'error' in reading ? reading.error : null,
      ...(reading.state === 'read'
        ? {
            last_read_at: call.now,
            read_count: Object.values(reading.learned).reduce((sum, count) => sum + count, 0),
            learned: sql`coalesce(learned, '{}'::jsonb) || ${json({ ...reading.learned })}::jsonb` as never,
          }
        : {}),
    })
    .where('org_id', '=', call.orgId)
    .where('id', '=', sourceId)
    .execute();
  return reading.state === 'read' && reading.changed === true
    ? markFacts(call.trx, call.orgId, sourceId, call.now)
    : 0;
}
