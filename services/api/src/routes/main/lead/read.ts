/** Reading leads: the list with what waits for a person, and one lead whole. Chapter 14 section 3. */
import { leadStateSchema } from '@superseo/api-contract/manifest/machines/lead';
import contracts, { leadKindSchema, leadSourceSchema } from '@superseo/api-contract/ops/main/lead';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  findLead,
  fromStoredSource,
  needsYou,
  type ShownLead,
  showLeads,
  showWholeLead,
  toStoredSource,
} from '../../../domain/leads/index.ts';
import { findProduct } from '../../../domain/products/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** Every word of a list with its count, the ones that nobody has included. */
const countAll = <Key extends string>(keys: readonly Key[], held: ReadonlyMap<string, number>) =>
  Object.fromEntries(keys.map((key) => [key, held.get(key) ?? 0])) as Record<Key, number>;

/** The counts of the filters. They are those of the product, so that a filter does not hide the others. */
async function countLeads(ctx: ReadContext, productId: string | null) {
  const { rows } = await sql<{
    stage: string;
    kind: string;
    source: string;
    country: string | null;
    all: number;
    needs_you: number;
    snoozed: number;
  }>`
    select l.stage, l.kind, l.source, l.country, count(*)::int as all,
      count(*) filter (where l.stage <> 'closed' and ${needsYou})::int as needs_you,
      count(*) filter (where l.snoozed_until > app.now())::int as snoozed
    from leads l where l.org_id = ${ctx.orgId} and (${productId}::uuid is null or l.product_id = ${productId})
    group by l.stage, l.kind, l.source, l.country`.execute(ctx.trx);
  const total = (keyOf: (row: (typeof rows)[number]) => string | null) => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = keyOf(row);
      if (key !== null) counts.set(key, (counts.get(key) ?? 0) + row.all);
    }
    return counts;
  };
  const sum = (key: 'all' | 'needs_you' | 'snoozed') => rows.reduce((all, row) => all + row[key], 0);
  return {
    all: sum('all'),
    needs_you: sum('needs_you'),
    snoozed: sum('snoozed'),
    by_stage: countAll(
      leadStateSchema.options,
      total((row) => row.stage),
    ),
    by_kind: countAll(
      leadKindSchema.options,
      total((row) => row.kind),
    ),
    by_source: countAll(
      leadSourceSchema.options,
      total((row) => fromStoredSource(row.source)),
    ),
    countries: [...total((row) => row.country)]
      .map(([country, leads]) => ({ country, leads }))
      .sort((a, b) => b.leads - a.leads || a.country.localeCompare(b.country)),
  };
}

/** For a search: what a person types is no pattern. */
const literally = (text: string): string => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

export const reading = mainPart(contracts, {
  'lead.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const { search } = input;
      const word = search === undefined ? '' : literally(search);
      const rows = await ctx.trx
        .selectFrom((eb) =>
          eb
            .selectFrom('leads as l')
            .selectAll('l')
            // What needs a person stands before everything else, and the cursor keeps one order for both.
            .select(
              sql<Date>`date_trunc('milliseconds', l.created_at)
                + case when l.stage <> 'closed' and ${needsYou} then interval '1000 years' else interval '0' end`.as(
                'place_at',
              ),
            )
            .where('l.org_id', '=', ctx.orgId)
            .$if(productId !== null, (query) => query.where('l.product_id', '=', productId ?? ''))
            .$if(input.stages === undefined, (query) => query.where('l.stage', '<>', 'closed'))
            .$if(input.stages !== undefined, (query) => query.where('l.stage', 'in', input.stages ?? []))
            .$if(input.kinds !== undefined, (query) => query.where('l.kind', 'in', input.kinds ?? []))
            .$if(input.sources !== undefined, (query) =>
              query.where('l.source', 'in', (input.sources ?? []).map(toStoredSource)),
            )
            .$if(input.owner_member_id !== undefined, (query) =>
              query.where('l.owner_member_id', '=', input.owner_member_id ?? ''),
            )
            .$if(input.has_owner !== undefined, (query) =>
              query.where('l.owner_member_id', input.has_owner === true ? 'is not' : 'is', null),
            )
            .$if(input.campaign_id !== undefined, (query) =>
              query.where('l.campaign_id', '=', input.campaign_id ?? ''),
            )
            .$if(input.audience_id !== undefined, (query) =>
              query.where('l.audience_id', '=', input.audience_id ?? ''),
            )
            .$if(input.country !== undefined, (query) =>
              query.where(({ fn }) => fn('lower', ['l.country']), '=', (input.country ?? '').toLowerCase()),
            )
            .$if(input.sequence_id !== undefined, (query) =>
              query.where(
                sql<boolean>`exists (select from sequence_enrollments e where e.org_id = l.org_id
                  and e.lead_id = l.id and e.sequence_id = ${input.sequence_id ?? null})`,
              ),
            )
            .$if(input.needs_you !== undefined, (query) =>
              query.where(sql<boolean>`(l.stage <> 'closed' and ${needsYou}) = ${input.needs_you ?? null}`),
            )
            .$if(input.snoozed !== undefined, (query) =>
              query.where(
                sql<boolean>`(l.snoozed_until is not null and l.snoozed_until > app.now())
                  = ${input.snoozed ?? null}`,
              ),
            )
            .$if(search !== undefined, (query) =>
              query.where(
                sql<boolean>`(l.name ilike ${word} or l.domain::text ilike ${word} or exists (
                  select from lead_people p where p.org_id = l.org_id and p.lead_id = l.id
                    and p.removed_at is null and p.name ilike ${word}))`,
              ),
            )
            .as('found'),
        )
        .selectAll()
        .where(isAfter('found.place_at', 'found.id', readCursor(input.cursor)))
        .orderBy('found.place_at', 'desc')
        .orderBy('found.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const leads = await showLeads(ctx, rows.slice(0, input.limit));
      const shown = new Map(leads.map((lead, index) => [rows[index]?.id, lead]));
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.place_at, row.id],
        (row) => shown.get(row.id) as ShownLead,
      );
      return { ...page, counts: await countLeads(ctx, productId) };
    },
  },

  'lead.get': {
    run: async (ctx, input) => showWholeLead(ctx, await findLead(ctx, input.lead_id)),
  },
});
