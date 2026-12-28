import contracts from '@superseo/api-contract/ops/admin/knowledge';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import {
  findItem,
  type ItemRow,
  items,
  knowledgeSurfaces,
  productTypes,
  propose,
  readVersions,
  retireNow,
  showAdminItem,
  showAdminItems,
  showProposalRefs,
  showSource,
  wouldRetire,
} from '../../domain/knowledge/index.ts';
import { pageIn, readPlaceIn } from '../../domain/venues/index.ts';
import { readCursor, toPage } from '../../page.ts';

/** For `like`, where the signs of a pattern are to be found as they are. */
const inside = (words: string): string => `%${words.replace(/[\\%_]/g, '\\$&')}%`;
const versionPlace = z.tuple([z.int().positive()]);

async function readNumbers(ctx: ReadContext) {
  const { rows } = await sql<{ surface: string; type: string | null; stale: boolean; id: string }>`
    select k.id, k.surface, k.stale, t.type
    from ${items} k left join lateral unnest(k.product_types) as t (type) on true
    where k.state <> 'retired'`.execute(ctx.trx);
  const all = [...new Map(rows.map((row) => [row.id, row])).values()];
  const count = <Key extends string>(keys: readonly Key[], of: (key: Key) => number) =>
    Object.fromEntries(keys.map((key) => [key, of(key)])) as Record<Key, number>;
  return {
    total: all.length,
    stale: all.filter(({ stale }) => stale).length,
    by_surface: count(knowledgeSurfaces, (key) => all.filter(({ surface }) => surface === key).length),
    // One that names no type is for every type.
    by_product_type: count(
      productTypes,
      (key) => rows.filter(({ type }) => type === null || type === key).length,
    ),
  };
}

export default adminRoutes(contracts, {
  'knowledge.list': {
    async run(ctx, input) {
      const { surface, product_type, kind, changed_since, stale, q, limit } = input;
      const states = input.states ?? ['live', 'due'];
      const after = readCursor(input.cursor);
      const { rows } = await sql<ItemRow>`
        select * from ${items} k where k.state = any (${states}::text[])
          and (${surface ?? null}::text is null or k.surface = ${surface ?? null}::text)
          and (${kind ?? null}::text is null or k.kind = ${kind ?? null}::text)
          and (${product_type ?? null}::text is null or k.product_types = '{}'
            or ${product_type ?? null}::text = any (k.product_types))
          and (${changed_since ?? null}::timestamptz is null
            or k.changed_at >= ${changed_since ?? null}::timestamptz)
          and (not ${stale}::boolean or k.stale)
          and (${q ?? null}::text is null
            or concat_ws(' ', k.key, k.title, k.summary, k.statement) ilike ${inside(q ?? '')})
          and (${after === undefined}::boolean
            or (k.changed_at, k.id) < (${after?.[0] ?? null}::timestamptz, ${after?.[1] ?? null}::uuid))
        order by k.changed_at desc, k.id desc limit ${limit + 1}`.execute(ctx.trx);
      const { items: shown, next_cursor } = toPage(
        rows,
        limit,
        (row) => [row.changed_at, row.id],
        (row) => row,
      );
      return { items: await showAdminItems(ctx, shown), next_cursor, numbers: await readNumbers(ctx) };
    },
  },

  'knowledge.get': {
    async run(ctx, { knowledge_item_id }) {
      return showAdminItem(ctx, await findItem(ctx, knowledge_item_id));
    },
  },

  'knowledge.history': {
    async run(ctx, { knowledge_item_id, limit, cursor }) {
      const item = await findItem(ctx, knowledge_item_id);
      const before = readPlaceIn(versionPlace, cursor)?.[0];
      const versions = await readVersions(ctx, item.id, { before, limit: limit + 1 });
      const { shown, next_cursor } = pageIn(versions, limit, ({ version }) => [version]);
      const ids = shown.flatMap(({ proposal_id }) => proposal_id ?? []);
      const proposals =
        ids.length === 0
          ? []
          : await showProposalRefs(
              ctx,
              await ctx.trx
                .selectFrom('learning_proposals')
                .selectAll()
                .where('id', 'in', ids)
                .where('org_id', 'is', null)
                .execute(),
            );
      return {
        items: shown.map(({ id, version, at, changes, content, sources, proposal_id }) => ({
          id,
          version,
          at,
          is_current: version === item.version,
          changes,
          content,
          sources: sources.map((source, n) =>
            showSource(ctx, source, `knowledge_version ${id}, source ${n + 1}`),
          ),
          proposal: proposals.find((one) => one.id === proposal_id) ?? null,
        })),
        next_cursor,
      };
    },
  },

  'knowledge.propose': { run: propose },

  'knowledge.retire_now': {
    would: wouldRetire,
    async run(ctx, input) {
      const { item, playbook_drafts } = await retireNow(ctx, input);
      return { ...(await showAdminItem(ctx, item)), playbook_drafts };
    },
  },
});
