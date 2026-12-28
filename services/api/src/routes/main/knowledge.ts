import type { Wire } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import contracts, {
  type EvidenceStrength,
  evidenceStrengthSchema,
  type knowledgeUseSchema,
} from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import {
  findItem,
  type OwnRow,
  ownItems,
  productAsked,
  saySo,
  searchItems,
  showOwnItem,
  showOwnRows,
  stillPlanned,
  takeBack,
  vectorOf,
  visibleItems,
} from '../../domain/knowledge/index.ts';
import { pageIn, readPlaceIn } from '../../domain/venues/index.ts';
import { readCursor, toPage } from '../../page.ts';

const day = 86_400_000;
/** The strongest first, where the level tells how strong one is, and in each the one that the plans use most. */
const strongPlace = z.tuple([z.int(), z.int(), z.uuid()]);
const strongFirst = [
  'documented',
  'measured',
  'own_results',
  'vendor_published',
  'practitioner',
] as const satisfies readonly EvidenceStrength[];
/** What a search reads where the level hides a part of what it finds: more than the page shows. */
const searchedAtMost = 500;

/** Of all items in use: how many fit, how strong they are, and how many wait to be read again. */
async function readNumbers(ctx: ReadContext, productId: string | null) {
  const { rows } = await sql<Record<'total' | 'fits' | 'verified' | 'stale' | EvidenceStrength, number>>`
    select count(*)::int as total, count(*) filter (where o.fits)::int as fits,
      count(*) filter (where o.last_verified_at >= ${new Date(ctx.now.getTime() - 90 * day)})::int as verified,
      count(*) filter (where o.stale)::int as stale,
      ${sql.join(
        evidenceStrengthSchema.options.map(
          (key) => sql`count(*) filter (where o.evidence_strength = ${sql.lit(key)})::int as ${sql.id(key)}`,
        ),
      )}
    from ${ownItems(ctx, productId)} o where o.state <> 'retired'`.execute(ctx.trx);
  const { rows: said } = await sql<{ pinned: number; vetoed: number }>`
    select count(distinct item_id) filter (where kind = 'pin')::int as pinned,
      count(distinct item_id) filter (where kind = 'veto')::int as vetoed
    from org_knowledge_prefs where org_id = ${ctx.orgId}::uuid
      and (${productId}::uuid is null or product_id is null or product_id = ${productId}::uuid)`.execute(
    ctx.trx,
  );
  const [numbers] = rows;
  const [say] = said;
  if (numbers === undefined || say === undefined) throw new Error('A count answers one row');
  const { total, fits, verified, stale, ...by_evidence } = numbers;
  return {
    total,
    for_your_products: fits,
    ...say,
    by_evidence,
    verified_in_90_days: verified,
    stale,
  };
}

type Use = Wire<z.output<typeof knowledgeUseSchema>>;
interface UseRow {
  readonly kind: 'plan_item' | 'lesson';
  readonly id: string;
  readonly title: string;
  readonly state: string;
  readonly created_at: Date;
  readonly product_id: string | null;
  readonly product_name: string | null;
  readonly route: string | null;
  readonly campaign_id: string | null;
  readonly campaign_name: string | null;
}
const refOf = (id: string | null, name: string | null) => (id === null ? null : { id, name: name ?? '' });

export default mainRoutes(contracts, {
  'knowledge.list': {
    async run(ctx, input) {
      const { surface, product_type, kind, mine, changed_since, effective_within_days, limit, cursor } =
        input;
      const productId = await productAsked(ctx, input.product_id);
      const { where, readsAll } = await visibleItems(ctx);
      const today = ctx.now.toISOString().slice(0, 10);
      // A veto of an item that was retired since still stands and can be taken back, so `mine` has it.
      const states = input.states ?? [
        'live',
        'due',
        ...(changed_since !== undefined || mine ? ['retired'] : []),
      ];
      const isMatch = sql`${where} and o.state = any (${states}::text[])
        and (${surface ?? null}::text is null or o.surface = ${surface ?? null}::text)
        and (${kind ?? null}::text is null or o.kind = ${kind ?? null}::text)
        and (${effective_within_days ?? null}::int is null or (o.kind = 'dated_change' and o.effective_on is not null
          and o.effective_on::date >= ${today}::date and o.effective_on::date <= ${today}::date + ${effective_within_days ?? null}::int))
        and (${product_type ?? null}::text is null or o.product_types = '{}'
          or ${product_type ?? null}::text = any (o.product_types))
        and (not ${mine}::boolean or o.has_say)
        and (${changed_since ?? null}::timestamptz is null or o.changed_at >= ${changed_since ?? null}::timestamptz)`;
      const from = ownItems(ctx, productId);
      const numbers = await readNumbers(ctx, productId);

      if (changed_since !== undefined) {
        const after = readCursor(cursor);
        const { rows } = await sql<OwnRow>`
          select * from ${from} o where ${isMatch} and (${after === undefined}::boolean
            or (o.changed_at, o.id) < (${after?.[0] ?? null}::timestamptz, ${after?.[1] ?? null}::uuid))
          order by o.changed_at desc, o.id desc limit ${limit + 1}`.execute(ctx.trx);
        const { items, next_cursor } = toPage(
          rows,
          limit,
          (row) => [row.changed_at, row.id],
          (row) => row,
        );
        return { items: await showOwnRows(ctx, items, productId), next_cursor, numbers };
      }
      const after = readPlaceIn(strongPlace, cursor);
      // The strength is told from Read on. Below it neither the order nor the cursor gives it away.
      const rank = readsAll
        ? sql`array_position(${[...strongFirst]}::text[], o.evidence_strength)`
        : sql`0::int`;
      const { rows } = await sql<OwnRow & { rank: number }>`
        select *, ${rank} as rank from ${from} o where ${isMatch} and (${after === undefined}::boolean
          or (${rank}, -o.plan_items, o.id)
            > (${after?.[0] ?? null}::int, ${after === undefined ? null : -after[1]}::int, ${after?.[2] ?? null}::uuid))
        order by rank, o.plan_items desc, o.id limit ${limit + 1}`.execute(ctx.trx);
      const { shown, next_cursor } = pageIn(rows, limit, (row) => [row.rank, row.plan_items, row.id]);
      return { items: await showOwnRows(ctx, shown, productId), next_cursor, numbers };
    },
  },

  'knowledge.get': {
    run: (ctx, { knowledge_item_id }) => showOwnItem(ctx, knowledge_item_id),
  },

  'knowledge.search': {
    async run(ctx, input) {
      const { product_type, surface, kind, venue_id, limit } = input;
      const productId = await productAsked(ctx, input.product_id);
      const place =
        venue_id === undefined
          ? undefined
          : await ctx.trx
              .selectFrom('venues')
              .select(['name', 'network'])
              .where('id', '=', venue_id)
              .executeTakeFirst();
      if (venue_id !== undefined && place === undefined) throw refuse.notFound('place');
      // An item is about a network or a kind of place, and says so in its words: it has no field for one.
      const words = [input.words, input.query, place?.name, place?.network?.replaceAll('_', ' ')]
        .filter((part) => part !== undefined && part !== '')
        .join(' ');
      const visible = await visibleItems(ctx);
      const vector = visible.readsAll ? await vectorOf(ctx.model, words, ctx.orgId) : null;
      const found = await searchItems(ctx, {
        productId,
        productType: product_type,
        surface,
        kind,
        words,
        vector,
        textScope: visible.textScope,
        effectiveWithinDays: input.effective_within_days,
        limit: visible.readsAll ? limit : searchedAtMost,
      });
      const ids = found.map(({ id }) => id);
      const { rows } =
        ids.length === 0
          ? { rows: [] }
          : await sql<OwnRow>`
              select * from ${ownItems(ctx, productId)} o where o.id = any (${ids}::uuid[])`.execute(ctx.trx);
      const byId = new Map(rows.map((row) => [row.id, row]));
      const kept = found
        .flatMap(({ id, pinned }) => {
          const row = byId.get(id);
          return row === undefined || !visible.shows(row) ? [] : [{ row, pinned }];
        })
        .slice(0, limit);
      const shown = await showOwnRows(
        ctx,
        kept.map(({ row }) => row),
        productId,
      );
      return {
        items: kept.flatMap(({ row, pinned }, n) => {
          const item = shown[n];
          const { key, statement, works_when, fails_when } = row;
          return item === undefined ? [] : [{ ...item, key, statement, works_when, fails_when, pinned }];
        }),
        searched_by: words === '' ? null : vector === null ? 'words' : 'meaning',
      };
    },
  },

  'knowledge.used_by': {
    async run(ctx, input) {
      const { limit } = input;
      const { id } = await findItem(ctx, input.knowledge_item_id);
      const productId = await productAsked(ctx, input.product_id);
      const org = sql`${ctx.orgId}::uuid`;
      const product = sql`${productId}::uuid`;
      const after = readCursor(input.cursor);
      const { rows } = await sql<UseRow>`
        select u.*, p.name as product_name, c.name as campaign_name
        from (
          select 'plan_item' as kind, i.id, i.title, i.state, i.created_at, i.product_id, i.route, i.campaign_id
          from plan_items i where i.org_id = ${org} and i.knowledge_item_ids @> array[${id}::uuid]
            and ${stillPlanned} and (${product} is null or i.product_id = ${product})
          union all
          select 'lesson', l.id, l.statement, l.state, l.created_at, l.product_id, null, null
          from org_lessons l where l.org_id = ${org} and l.knowledge_item_id = ${id}::uuid
            and (${product} is null or l.product_id is null or l.product_id = ${product})
        ) u
        left join products p on p.org_id = ${org} and p.id = u.product_id
        left join campaigns c on c.org_id = ${org} and c.id = u.campaign_id
        where ${after === undefined}::boolean
          or (u.created_at, u.id) < (${after?.[0] ?? null}::timestamptz, ${after?.[1] ?? null}::uuid)
        order by u.created_at desc, u.id desc limit ${limit + 1}`.execute(ctx.trx);
      return toPage(
        rows,
        limit,
        (row) => [row.created_at, row.id],
        (row): Use => {
          const { kind, title, state, created_at } = row;
          const own = {
            id: row.id,
            title,
            product: refOf(row.product_id, row.product_name),
            created_at,
            state,
          };
          return (
            kind === 'lesson'
              ? { kind, ...own }
              : { kind, ...own, route: row.route, campaign: refOf(row.campaign_id, row.campaign_name) }
          ) as Use;
        },
      );
    },
  },

  'knowledge.pin': {
    run: (ctx, input) => saySo(ctx, { ...input, kind: 'pin', reason: input.reason ?? null }),
  },

  'knowledge.veto': {
    run: (ctx, input) => saySo(ctx, { ...input, kind: 'veto' }),
  },

  'knowledge.clear': {
    run: (ctx, input) => takeBack(ctx, input),
  },
});
