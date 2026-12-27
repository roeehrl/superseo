/** Records by words, for the command box. Chapter 18b section 4.5. */
import { type AgentTypeKey, agentType, agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import contracts, { type SearchedKind, searchedKindSchema } from '@superseo/api-contract/ops/main/org';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { mustBeThere } from '../../../named.ts';

interface Hit {
  readonly kind: SearchedKind;
  readonly id: string;
  readonly title: string;
  readonly detail: string | null;
  readonly state: string;
  readonly product_id: string | null;
  readonly product_key: string | null;
  readonly product_name: string | null;
  readonly changed_at: Date;
  /** What chooses the screen: the group of a task in the queue, or the kind of a draft. */
  readonly place: string | null;
  readonly due_date: string | null;
}

const runNames = JSON.stringify({
  ...Object.fromEntries(agentTypeKeys.map((key: AgentTypeKey) => [key, agentType(key).name])),
  custom: 'Own agent',
});

/**
 * One select for each kind, all with the same columns. `found` is the text in which the words are looked for.
 * A draft is found by its newest version, and a lead by the names of its people, never by their addresses.
 */
const sources: Readonly<Record<SearchedKind, (orgId: string) => RawBuilder<unknown>>> = {
  product: (orgId) => sql`
    select 'product' as kind, id, name as title, key as detail, state, id as product_id,
      updated_at as changed_at, null::text as place, null::date as due_date, concat_ws(' ', name, key) as found
    from products where org_id = ${orgId}`,
  task: (orgId) => sql`
    select 'task', id, title, kind, state, product_id, updated_at,
      case when state = 'needs_person' then queue_group end, due_date, concat_ws(' ', title, note, reason)
    from tasks where org_id = ${orgId}`,
  draft: (orgId) => sql`
    select 'draft', d.id, coalesce(nullif(d.title, ''), left(v.body, 80), 'A draft'), p.name, d.state,
      d.product_id, d.updated_at, d.kind, null::date, concat_ws(' ', d.title, v.body)
    from drafts d
    join venues p on p.id = d.venue_id
    left join lateral (
      select body from draft_versions where org_id = d.org_id and draft_id = d.id
      order by version desc limit 1
    ) v on true
    where d.org_id = ${orgId}`,
  lead: (orgId) => sql`
    select 'lead', l.id, l.name, l.domain::text, l.stage, l.product_id, l.updated_at, null, null::date,
      concat_ws(' ', l.name, l.domain::text, (
        select string_agg(p.name, ' ') from lead_people p
        where p.org_id = l.org_id and p.lead_id = l.id and p.removed_at is null))
    from leads l where l.org_id = ${orgId}`,
  venue: () => sql`
    select 'venue', id, name, network, verify_state, null::uuid, updated_at, null, null::date,
      concat_ws(' ', name, network, community, url)
    from venues`,
  run: (orgId) => sql`
    select 'run', r.id, coalesce(a.name, ${runNames}::jsonb ->> r.agent_type), r.trigger, r.state,
      r.product_id, r.updated_at, null, null::date,
      concat_ws(' ', a.name, ${runNames}::jsonb ->> r.agent_type, replace(r.state, '_', ' '))
    from runs r left join agents a on a.org_id = r.org_id and a.id = r.agent_id
    where r.org_id = ${orgId}`,
};

const kinds = searchedKindSchema.options;
const literal = (text: string): string => text.replace(/[\\%_]/g, '\\$&');

function openOf(hit: Hit): { screen: string; params: Record<string, string> } {
  const { id } = hit;
  switch (hit.kind) {
    case 'product':
      return { screen: 'ProductOverview', params: { product: hit.product_key ?? '' } };
    case 'draft':
      return { screen: hit.place === 'brief' ? 'Brief' : 'Draft', params: { draft: id } };
    case 'lead':
      return { screen: 'LeadDetail', params: { lead: id } };
    case 'venue':
      return { screen: 'VenueDetail', params: { venue: id } };
    case 'run':
      return { screen: 'RunDetail', params: { run: id } };
    case 'task': {
      // A task has no screen of its own: it is in the queue while a person is needed, and else on its day.
      const product = { product: hit.product_key ?? '' };
      if (hit.place === null) return { screen: 'Calendar', params: { ...product, from: hit.due_date ?? '' } };
      return {
        screen: 'Main',
        params: { ...product, group: hit.place === 'post_by_hand' ? 'by_hand' : hit.place },
      };
    }
  }
}

/** The records that hold every word. A place of the rulebook is of no product, so it comes with any. */
function matching(ctx: ReadContext, words: string, wanted: readonly SearchedKind[], product: string | null) {
  const all = sql.join(
    wanted.map((kind) => sql`(${sources[kind](ctx.orgId)})`),
    sql` union all `,
  );
  const each = words.split(/\s+/).map((word) => sql`found ilike ${`%${literal(word)}%`}`);
  const byWords = sql`(${sql.join(each, sql` and `)})`;
  const byId = /^[0-9a-f]{8}[0-9a-f-]*$/i.test(words)
    ? sql`id::text like ${`${words.toLowerCase()}%`}`
    : sql`false`;
  // The names of the columns come from the first select, whichever kinds were asked for.
  const columns = sql.raw('kind, id, title, detail, state, product_id, changed_at, place, due_date, found');
  return sql`with every_kind (${columns}) as (${all}), hits as (
    select * from every_kind
    where (${byWords} or ${byId})
      and (${product}::uuid is null or product_id = ${product}::uuid or kind = 'venue'))`;
}

export const searchRoutes = mainPart(contracts, {
  'org.search': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { words, limit } = input;
      const wanted = kinds.filter((kind) => input.kinds?.includes(kind) ?? true);
      const hits = matching(ctx, words, wanted, input.product_id ?? ctx.productId);
      const order = sql`array[${sql.join([...kinds])}]::text[]`;
      const counted = await sql<{ kind: SearchedKind; n: string }>`${hits}
        select kind, count(*) as n from hits group by kind order by array_position(${order}, kind)`.execute(
        ctx.trx,
      );
      const counts = counted.rows.map(({ kind, n }) => ({ kind, count: Number(n) }));
      const total = counts.reduce((sum, { count }) => sum + count, 0);
      const phrase = literal(words);
      const found =
        total === 0
          ? []
          : (
              await sql<Hit>`${hits}
        select hits.*, due_date::text as due_date, products.key as product_key, products.name as product_name
        from hits left join products on products.org_id = ${ctx.orgId} and products.id = hits.product_id
        order by case when title ilike ${`${phrase}%`} then 0 when title ilike ${`%${phrase}%`} then 1 else 2 end,
          array_position(${order}, kind), changed_at desc, hits.id
        limit ${limit}`.execute(ctx.trx)
            ).rows;
      return {
        hits: found.map((hit) => ({
          kind: hit.kind,
          id: hit.id,
          title: hit.title,
          detail: hit.detail,
          state: hit.state,
          product:
            hit.product_id === null
              ? null
              : { id: hit.product_id, key: hit.product_key ?? '', name: hit.product_name ?? '' },
          changed_at: hit.changed_at,
          open: openOf(hit),
        })),
        counts,
        total,
      };
    },
  },
});
