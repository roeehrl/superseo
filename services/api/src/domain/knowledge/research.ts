/** Which run of the Researcher is due next, and what it reads about. Chapter 16 section 5.4, chapter 18b section 5.12. */
import type { Wire } from '@superseo/api-contract/ops';
import type { NextResearch } from '@superseo/api-contract/ops/admin/review';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { readSchedules } from '../fleet/schedules.ts';
import { knowledgeSurfaces, productTypes } from './item.ts';

const day = 86_400_000;
/** `measure` and `knowledge` hold the platform's own rules, and no tactic is for them (08 section 1). */
const scannedSurfaces = knowledgeSurfaces.filter(
  (surface) => surface !== 'measure' && surface !== 'knowledge',
);

/** What the Scan of a day reads: each pair of product type and surface once in 28 days (16 section 5.4). */
export function scanPairsOf(at: Date): NonNullable<NextResearch>['scans'] {
  const today = Math.floor(at.getTime() / day);
  return productTypes
    .flatMap((product_type) => scannedSurfaces.map((surface) => ({ product_type, surface })))
    .filter((_pair, n) => (today + n) % 28 === 0);
}

/**
 * The first of the three: the Scan on its schedule, the Verify of the item that is due first, and the Watch of a
 * dated change, which is read at midnight UTC every Monday, and every day in the 30 days before it takes effect.
 */
export async function nextResearch(ctx: ReadContext): Promise<Wire<NextResearch>> {
  const { rows } = await sql<{
    kind: 'verify' | 'watch';
    at: Date;
    id: string;
    title: string;
    version: number;
  }>`
    (select 'verify' as kind, d.at, k.id, k.title, k.version
      from knowledge_items k cross join lateral (
        select case
          when k.state = 'due' then
            base.at + make_interval(days => greatest(1, ceil(extract(epoch from (${ctx.now}::timestamptz - base.at)) / (14 * 86400))::int) * 14)
          else coalesce(k.verify_due_at, k.last_verified_at + make_interval(days => k.verify_every_days))
        end as at
        from (select coalesce(k.verify_due_at, k.last_verified_at, k.created_at) as at) base
      ) d
      where (
        k.state = 'live'
        or (k.state = 'due'
          and (k.kind <> 'dated_change' or k.effective_on < (${ctx.now}::timestamptz at time zone 'UTC')::date)
          and not exists (select from learning_proposals p where p.org_id is null and p.knowledge_item_id = k.id
            and p.state in ('proposed', 'comparing', 'compared')))
      ) and d.at is not null order by d.at, k.id limit 1)
    union all
    (select 'watch', w.at at time zone 'UTC', k.id, k.title, k.version
      from knowledge_items k cross join lateral (
        select min(m) as at
        from generate_series(date_trunc('day', ${ctx.now}::timestamptz at time zone 'UTC') + interval '1 day',
          k.effective_on::timestamp, interval '1 day') m
        where m < date_trunc('day', ${ctx.now}::timestamptz at time zone 'UTC') + interval '9 days'
          and (extract(isodow from m) = 1 or k.effective_on <= m::date + 30)
      ) w
      where k.state in ('live', 'due') and k.effective_on > (${ctx.now}::timestamptz at time zone 'UTC')::date
        and w.at is not null order by w.at, k.effective_on, k.id limit 1)`.execute(ctx.trx);
  const runs: NonNullable<Wire<NextResearch>>[] = rows.map(({ kind, at, ...item }) => ({
    kind,
    // One that is overdue is queued with the next minute.
    at: new Date(Math.max(at.getTime(), ctx.now.getTime())),
    item,
    scans: [],
  }));
  const scan = (await readSchedules(ctx)).find(({ kind }) => kind === 'research.scan')?.next_run_at ?? null;
  if (scan !== null) {
    const at = new Date(scan);
    runs.push({ kind: 'scan', at, item: null, scans: scanPairsOf(at) });
  }
  return runs.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())[0] ?? null;
}
