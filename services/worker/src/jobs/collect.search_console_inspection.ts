/**
 * What Google's index has of single pages: the state in Google's words, the canonical it chose and the last crawl.
 * Chapter 09 section 4, chapter 15 sections 7.1 and 11.2. It is read for new and changed pages and for pages with an
 * open finding. Google answers 2,000 a day for a site, so new pages go first and the rest goes on the next day.
 *
 * An address that Google refuses is not read by that: it stays due, is asked for once a day and after the others, and
 * its place among the 2,000 is in the settings of the source.
 *
 * Each hundred is kept as it comes: what was read has cost a part of the day, whatever happens to the run.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { isIndexed } from '../api.ts';
import { type CollectorRun, collectNumbers, type Point } from '../collecting/index.ts';
import { type Later, later } from '../define.ts';
import { settleSearchIndexed } from '../mechanism_checks.ts';
import { isOfProperty } from '../search_numbers_jobs/property.ts';
import { goOnAt, putSettings } from '../search_numbers_jobs/rows.ts';

/** The day on which Google's quotas begin. */
const zone = 'America/Los_Angeles';
const mostOfDay = 2_000;
const mostOfCall = 100;
/** A page has so many days to be indexed after it was made or changed, and is looked at each day until it is. */
const daysToBeIndexed = 14;
/** The least pause before a run that Google stopped halfway goes on. */
const pauseMs = 10 * 60_000;

const inspectShape = z.object({
  pages: z.array(
    z.object({
      url: z.string(),
      index_state: z.string(),
      google_canonical_url: z.string().nullable(),
      last_crawled_at: z.string().nullable(),
    }),
  ),
  failed: z.array(z.object({ url: z.string(), kind: z.string(), reason: z.string() })),
  left: z.array(z.string()),
  continue_at: z.iso.datetime().nullable(),
});

const settingsShape = z.object({
  /** The addresses that Google refused by themselves, each with the day of the last time. */
  refused: z.array(z.object({ url: z.string(), day: z.iso.date() })).catch([]),
});
const refusedOf = (settings: unknown) => settingsShape.parse(settings).refused;

/** The pages to look at, in the order that matters, and how many of the day's inspections are used. */
async function toInspect({ trx, orgId }: PortCall<Trx>, run: CollectorRun) {
  const { product_id, source, days, ctx } = run;
  const checkedToday = sql`(p.index_checked_at at time zone ${zone})::date = ${days.to}::date`;
  const { rows } = await sql<{ url: string }>`
    select url from (
      select p.id, p.url, p.index_checked_at, p.created_at, case
        when p.index_checked_at is null then 1
        when p.content_changed_at > p.index_checked_at then 2
        when ${checkedToday} then null
        when coalesce(p.index_state, '') !~* '^(submitted and )?indexed'
          and greatest(p.created_at, p.content_changed_at)
            > ${ctx.now}::timestamptz - make_interval(days => ${daysToBeIndexed}) then 3
        when exists (select from audit_findings f where f.org_id = p.org_id and f.page_id = p.id
          and f.state in ('open', 'task_queued')) then 4
      end as turn
      from site_pages p
      where p.org_id = ${orgId} and p.product_id = ${product_id} and p.state <> 'retired') due
    where turn is not null
    order by turn, case when turn = 1 then created_at end desc, index_checked_at, id`.execute(trx);
  // The quota is the site's, and more than one product can have its pages there.
  const { rows: used } = await sql<{ url: string }>`
    select p.url from site_pages p where p.org_id = ${orgId} and ${checkedToday}`.execute(trx);
  const sources = await trx
    .selectFrom('metric_sources')
    .select(['id', 'settings'])
    .where('org_id', '=', orgId)
    .where('source', '=', source.source)
    .execute();
  const isOurs = ({ url }: { url: string }) => isOfProperty(source.target, url);
  const refusedToday = sources
    .flatMap(({ settings }) => refusedOf(settings))
    .filter((one) => one.day === days.to && isOurs(one));
  const refused = new Map(
    sources
      .filter(({ id }) => id === source.id)
      .flatMap(({ settings }) => refusedOf(settings).map(({ url, day }) => [url, day])),
  );
  const due = rows.filter((page) => isOurs(page) && refused.get(page.url) !== days.to).map(({ url }) => url);
  return {
    due: [...due.filter((url) => !refused.has(url)), ...due.filter((url) => refused.has(url))],
    used: used.filter(isOurs).length + refusedToday.length,
  };
}

type Inspected = z.infer<typeof inspectShape>;

async function keepPages(call: PortCall<Trx>, run: CollectorRun, answer: Inspected) {
  const { trx, orgId, clock } = call;
  const { product_id: productId, source, days } = run;
  const now = clock.now();
  for (const page of answer.pages) {
    await trx
      .updateTable('site_pages')
      .set({
        index_state: page.index_state,
        google_canonical_url: page.google_canonical_url,
        last_crawled_at: page.last_crawled_at === null ? null : new Date(page.last_crawled_at),
        index_checked_at: now,
      })
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('url', '=', page.url)
      .execute();
  }
  const held = await trx
    .selectFrom('metric_sources')
    .select('settings')
    .where('org_id', '=', orgId)
    .where('id', '=', source.id)
    .forUpdate()
    .executeTakeFirst();
  const before = refusedOf(held?.settings ?? {});
  const seen = new Set([...answer.pages, ...answer.failed].map(({ url }) => url));
  const refused = [
    ...answer.failed.map(({ url }) => ({ url, day: days.to })),
    ...before.filter(({ url }) => !seen.has(url)),
  ].slice(0, mostOfDay);
  if (before.length + refused.length > 0) await putSettings(call, source.id, { refused });
}

/** Every page that was read since the last good run: also those of a try that was cut short. */
async function readings({ trx, orgId }: PortCall<Trx>, { product_id, source }: CollectorRun) {
  const { rows } = await sql<{ url: string; day: string; index_state: string }>`
    select p.url, (p.index_checked_at at time zone ${zone})::date::text as day, p.index_state
    from site_pages p
    where p.org_id = ${orgId} and p.product_id = ${product_id} and p.index_state is not null
      and p.index_checked_at >= coalesce(${source.last_ok_at}::timestamptz, '-infinity')
    order by p.url`.execute(trx);
  return rows.filter(({ url }) => isOfProperty(source.target, url));
}

interface Answer {
  readonly pages: readonly { readonly url: string; readonly day: string; readonly index_state: string }[];
  /** When the rest goes on. */
  readonly goes_on: Date | null;
}

export default collectNumbers<Answer>({
  kind: 'collect.search_console_inspection',
  zone,
  async read(run): Promise<Answer | Later> {
    const { ctx, org_id, source, days } = run;
    const { due, used } = await ctx.inOrg(org_id, (call) => toInspect(call, run));
    const room = Math.max(0, mostOfDay - used);
    const now = due.slice(0, room);
    let goes_on: Date | null = null;
    for (let at = 0; at < now.length; at += mostOfCall) {
      const urls = now.slice(at, at + mostOfCall);
      const answer = await run.ask('inspect', { site_url: source.target, urls }, inspectShape);
      await ctx.inOrg(org_id, (call) => keepPages(call, run, answer));
      for (const { url, reason } of answer.failed) {
        ctx.log.warn({ url, reason }, 'Google does not inspect this address');
      }
      if (answer.continue_at === null) continue;
      goes_on = new Date(
        Math.max(new Date(answer.continue_at).getTime(), ctx.clock.now().getTime() + pauseMs),
      );
      const isNothingRead = at === 0 && answer.pages.length === 0 && answer.failed.length === 0;
      if (isNothingRead) return later(goes_on, 'Google inspects no more pages of this site before then');
      break;
    }
    return ctx.inOrg(org_id, async (call) => {
      if (goes_on === null && due.length > now.length) {
        const { rows } = await sql<{ at: Date }>`
          select (${days.to}::date + 1)::timestamp at time zone ${zone} as at`.execute(call.trx);
        goes_on = rows[0]?.at ?? null;
      }
      return { pages: await readings(call, run), goes_on };
    });
  },
  points: ({ pages }) =>
    pages.map(
      ({ url, day, index_state }): Point => ({
        metric: 'search.indexed',
        day,
        value: isIndexed(index_state) ? 1 : 0,
        dimensions: { page: url },
      }),
    ),
  async also(call, { pages, goes_on }, { product_id, source }) {
    await settleSearchIndexed(
      call,
      product_id,
      pages.map(({ url, day, index_state }) => ({ url, day, indexed: isIndexed(index_state) })),
    );
    if (goes_on !== null) await goOnAt(call, source.id, goes_on);
  },
});
