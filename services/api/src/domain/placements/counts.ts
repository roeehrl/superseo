/**
 * What a placement brought: the clicks on its link and the people who answered. Chapter 15 sections 7.6 and 9.
 * A number that cannot be known is null with its reason, and never a zero.
 */
import type { MainData, Wire } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { sourcesOf } from '../metrics/catalog.ts';
import { isCurrent } from '../metrics/rows.ts';

type Row = Wire<MainData<'placement.list'>['items'][number]>;
export type Counts = Pick<Row, 'clicks' | 'conversations'>;

const nothing: Counts = {
  clicks: { value: null, counted_by: null, why_none: 'no_link' },
  conversations: 0,
};

interface Counted {
  id: string;
  form: string | null;
  short: number;
  visits: number | null;
  is_connected: boolean;
  is_read: boolean;
  conversations: number;
}

/**
 * The platform counts a short link itself. Every other link is counted by analytics, whose rows name the
 * placement, or its tag where they were read before the post was recorded.
 */
function clicksOf({ form, short, visits, is_connected, is_read }: Counted): Counts['clicks'] {
  if (form === null) return nothing.clicks;
  if (form === 'short') return { value: short, counted_by: 'platform', why_none: null };
  if (visits === null && !is_connected) return { value: null, counted_by: null, why_none: 'not_connected' };
  // Of a source that was read and names nothing, nothing came. Of one that was not read, nobody knows.
  if (visits === null && !is_read) return { value: null, counted_by: null, why_none: 'not_read' };
  return { value: visits ?? 0, counted_by: 'analytics', why_none: null };
}

export async function countsOf(
  { trx, orgId }: ReadContext,
  ids: readonly string[],
): Promise<(id: string) => Counts> {
  if (ids.length === 0) return () => nothing;
  const { rows } = await sql<Counted>`
    with asked as (
      select p.id, p.product_id, l.id as link_id, l.form, l.tag
      from placements p left join links l on l.org_id = p.org_id and l.placement_id = p.id
      where p.org_id = ${orgId} and p.id = any(${[...ids]}::uuid[])
    ), short as (
      select c.link_id, sum(c.clicks - c.clicks_automatic)::integer as clicks from link_clicks c
      where c.org_id = ${orgId} and c.link_id in (select link_id from asked where form = 'short')
      group by c.link_id
    ), visits as (
      select s.dimensions ->> 'placement' as placement, s.dimensions ->> 'tag' as tag, sum(s.value) as value
      from metric_snapshots s
      where s.org_id = ${orgId} and s.metric_key = 'placement.visits'
        and s.product_id in (select product_id from asked where form = 'tagged')
        and s.value is not null and ${isCurrent}
      group by 1, 2
    ), answers as (
      select o.placement_id, count(distinct coalesce(o.author_handle, o.id::text))::integer as people
      from opportunities o
      where o.org_id = ${orgId} and o.origin = 'reply' and o.placement_id = any(${[...ids]}::uuid[])
        and o.reply_kind is distinct from 'moderator_note'
      group by o.placement_id
    )
    select a.id, a.form, coalesce(short.clicks, 0) as short,
      (select sum(v.value) from visits v
        where v.placement = a.id::text or (v.placement is null and v.tag = a.tag))::integer as visits,
      exists (select from metric_sources m where m.org_id = ${orgId} and m.product_id = a.product_id
        and m.is_on and m.source = any(${sourcesOf('placement.visits')}::text[])) as is_connected,
      exists (select from metric_sources m where m.org_id = ${orgId} and m.product_id = a.product_id
        and m.is_on and m.last_ok_at is not null
        and m.source = any(${sourcesOf('placement.visits')}::text[])) as is_read,
      coalesce(answers.people, 0) as conversations
    from asked a left join short on short.link_id = a.link_id
      left join answers on answers.placement_id = a.id`.execute(trx);
  const found = new Map(
    rows.map((row) => [row.id, { clicks: clicksOf(row), conversations: row.conversations }]),
  );
  return (id) => found.get(id) ?? nothing;
}
