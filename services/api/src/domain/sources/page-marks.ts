/**
 * What marks a page of the site, and what takes the mark away. Chapter 09 sections 3 and 5.5, chapter 21 section 25.
 *
 *   a block was read         two pages that compete, a page that declined, one that is seen and not clicked, a
 *                            comparison whose source moved, a page without impressions, and each of these that is over
 *   a fact was retired       the pages that say it need a refresh at once
 *   a change of a page is live   what asked for that change is done
 *
 * `../machines/after.ts` calls `markPages` with each change, so it holds whichever handler or job made it. The age of
 * a page is judged by the crawl, which knows when its text changed. A page that a person left alone keeps its state.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { moveRow } from '../machines/move.ts';
import { isOn, type Mark } from '../metrics/marks.ts';
import {
  addDays,
  changesPageInSql,
  type Days,
  enoughImpressions,
  numbersOf,
  wholePages,
  windowOf,
} from './pages.ts';

interface Changed {
  readonly table: string;
  readonly from: string;
  readonly to: string;
  readonly row: Readonly<Record<string, unknown>>;
}
interface Of {
  readonly orgId: string;
  readonly productId: string;
}
interface Page {
  readonly id: string;
  readonly url: string;
  readonly kind: string;
  readonly state: string;
  readonly state_reason: string;
  readonly index_state: string | null;
  readonly created_at: Date;
}

/** How the reasons begin. The crawl looks at its own in the same way. */
const why = {
  age: 'No real change for',
  fact: 'A fact on it changed',
  declined: 'Its impressions and its position fell in two windows running',
  unclicked: "It is seen in Google's AI features and seldom clicked",
  moved: 'A source behind the comparison changed',
  weak: 'It had no impressions for three windows',
} as const;
const asks = (page: Page, ...reasons: (keyof typeof why)[]): boolean =>
  reasons.some((reason) => page.state_reason.startsWith(why[reason]));

const blockDays = 28;
/** Two pages compete from these numbers on. Assumed in 09 section 5.5. */
const competing = { share: 0.2, impressions: 20, changedDays: 5, topPlaces: 10 };
/** "Low" is less than half of what the pages of the same product have together in the AI features. */
const lowRate = 0.5;

const toState = (
  { trx, orgId, clock, operation }: PortCall<Trx>,
  id: string,
  from: readonly string[],
  to: string,
  state_reason: string,
) =>
  moveRow(trx, {
    table: 'site_pages',
    id,
    ...(orgId === null ? {} : { orgId }),
    from,
    to,
    set: { state_reason },
    now: clock.now(),
    operation,
  });

/** The pairs of pages that take turns for one group of queries: the page, and the pages it competes with. */
async function competitors(trx: Trx, of: Of, source: string, days: Days): Promise<Map<string, Set<string>>> {
  // The rows of single queries, of the pages that a person did not leave alone.
  const { rows } = await sql<{ label: string; pages: string[] }>`
    with r as (
      select q.group_id, s.query, s.page, s.date, s.impressions, s.position
      from (select * from search_rows where ${wholePages(of, source, days)} and query is not null) s
        join search_queries q on q.org_id = s.org_id and q.product_id = s.product_id and q.text = s.query
      where q.group_id is not null
    ), shares as (
      select group_id, page, sum(impressions) as impressions,
        sum(sum(impressions)) over (partition by group_id) as of_group,
        sum(position * impressions) / nullif(sum(impressions) filter (where position is not null), 0) as place
      from r group by group_id, page
    ), main as (
      select distinct on (group_id) group_id, query from r
      group by group_id, query order by group_id, sum(impressions) desc, query
    ), shown as (
      select distinct on (r.group_id, r.date) r.group_id, r.date, r.page
      from r join main m on m.group_id = r.group_id and m.query = r.query
      where r.impressions > 0
      order by r.group_id, r.date, r.impressions desc, r.position nulls last, r.page
    ), swaps as (
      select group_id, count(*) filter (where page <> before) as days
      from (select group_id, page, lag(page) over (partition by group_id order by date) as before from shown) d
      group by group_id
    )
    select g.label, array_agg(s.page order by s.impressions desc, s.page) as pages
    from shares s join swaps w on w.group_id = s.group_id
      join query_groups g on g.org_id = ${of.orgId} and g.id = s.group_id
      join site_pages p on p.org_id = ${of.orgId} and p.product_id = ${of.productId} and p.url = s.page
    where w.days >= ${competing.changedDays} and not p.left_alone and p.state <> 'retired'
      and s.impressions >= ${competing.impressions} and s.impressions >= ${competing.share} * s.of_group
    group by g.id, g.label
    having count(*) > 1 and count(*) filter (where s.place > ${competing.topPlaces} or s.place is null) > 0
    order by g.label`.execute(trx);
  const groups = new Map<string, Set<string>>();
  for (const { label, pages } of rows)
    for (const page of pages) groups.set(page, (groups.get(page) ?? new Set()).add(label));
  return groups;
}

/** The marks overlapping these days, including open-ended annotations that started before the window. */
const marksOf = (trx: Trx, { orgId, productId }: Of, { from, to }: Days): Promise<Mark[]> =>
  trx
    .selectFrom('annotations')
    .selectAll()
    .where((eb) => eb.or([eb('org_id', '=', orgId), eb('org_id', 'is', null)]))
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]))
    .where('starts_on', '<=', to)
    .where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', from)]))
    .execute();

const placeOf = (counted: { weighted: string | number | null; positioned: string | number } | undefined) =>
  counted === undefined || counted.weighted === null || Number(counted.positioned) === 0
    ? null
    : Number(counted.weighted) / Number(counted.positioned);

/** The pages that Google's AI features showed often in these days and few people opened. */
async function unclicked(trx: Trx, of: Of, source: string, days: Days): Promise<Set<string>> {
  const { rows } = await sql<{ page: string; clicks: string; impressions: string }>`
    select page, sum(clicks) as clicks, sum(impressions) as impressions from search_rows
    where org_id = ${of.orgId} and ${wholePages(of, source, days, 'generative_ai')} and query is null
    group by page`.execute(trx);
  const sum = (key: 'clicks' | 'impressions') => rows.reduce((all, row) => all + Number(row[key]), 0);
  // Where the source counts no click there at all, it does not say that nobody clicked (26, test 6).
  if (sum('clicks') === 0) return new Set();
  const usual = sum('clicks') / sum('impressions');
  return new Set(
    rows
      .filter(
        ({ clicks, impressions }) =>
          Number(impressions) >= enoughImpressions && Number(clicks) / Number(impressions) < usual * lowRate,
      )
      .map(({ page }) => page),
  );
}

/** The comparisons that say something whose source changed after they said it. */
async function onMovedSources(trx: Trx, { orgId, productId }: Of): Promise<Set<string>> {
  const { rows } = await sql<{ id: string }>`
    select distinct s.id from site_pages s
      join placements p on p.org_id = s.org_id and p.product_id = s.product_id and p.state = 'live'
      join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
      cross join lateral jsonb_array_elements(v.facts_used) as u (used)
      join facts f on f.org_id = s.org_id and f.id = (u.used->>'fact_id')::uuid
    where s.org_id = ${orgId} and s.product_id = ${productId} and s.kind = 'comparison'
      and f.source_changed_at > p.posted_at and ${changesPageInSql}`.execute(trx);
  return new Set(rows.map(({ id }) => id));
}

/** The fact that is retired and still stands on a page, by its page: in the newest change of it that is live. */
async function retiredOn(trx: Trx, { orgId, productId }: Of): Promise<Map<string, string>> {
  const { rows } = await sql<{ id: string; statement: string }>`
    select distinct on (newest.id) newest.id, f.statement from (
        select distinct on (s.id) s.id, v.facts_used from site_pages s
          join placements p on p.org_id = s.org_id and p.product_id = s.product_id and p.state = 'live'
          join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
        where s.org_id = ${orgId} and p.product_id = ${productId} and s.state <> 'retired' and not s.left_alone
          and ${changesPageInSql}
        order by s.id, p.posted_at desc, p.id desc) newest
      cross join lateral jsonb_array_elements(newest.facts_used) as u (used)
      join facts f on f.org_id = ${orgId} and f.id = (u.used->>'fact_id')::uuid and f.state = 'retired'
    order by newest.id, f.retired_at desc`.execute(trx);
  return new Map(rows.map(({ id, statement }) => [id, statement]));
}

/** Judges each page of the product by the block that was read, and by the two before it. */
async function judge(call: PortCall<Trx>, of: Of, block: Days): Promise<void> {
  const { trx } = call;
  const window = await windowOf(trx, of, '28d');
  // The numbers of the block are not there: then nothing is said about any page.
  if (window === null || window.to < block.to) return;
  const { source } = window;
  const pages: Page[] = await trx
    .selectFrom('site_pages')
    .select(['id', 'url', 'kind', 'state', 'state_reason', 'index_state', 'created_at'])
    .where('org_id', '=', of.orgId)
    .where('product_id', '=', of.productId)
    .where('state', '<>', 'retired')
    .where('left_alone', '=', false)
    .orderBy('id')
    .execute();
  if (pages.length === 0) return;
  const urls = pages.map(({ url }) => url);
  const back = (blocks: number): Days => ({
    from: addDays(block.from, -blocks * blockDays),
    to: addDays(block.to, -blocks * blockDays),
  });
  const [now, before, first] = [
    await numbersOf(trx, of, source, block, urls),
    await numbersOf(trx, of, source, back(1), urls),
    await numbersOf(trx, of, source, back(2), urls),
  ];
  const all = { from: back(2).from, to: block.to };
  // Before the first day with numbers of whole pages, a page without them is not one that nobody saw.
  const { rows: starts } = await sql<{ day: string | null }>`
    select min(date)::text as day from search_rows
    where org_id = ${of.orgId} and product_id = ${of.productId} and source = ${source}
      and search_type = 'web' and scope = 'overall' and page is not null and query is null`.execute(trx);
  const isCovered = (starts[0]?.day ?? all.to) <= all.from;
  const marks = await marksOf(trx, of, all);
  const compete = await competitors(trx, of, source, block);
  const seldom = await unclicked(trx, of, source, block);
  const moved = await onMovedSources(trx, of);

  // A page that competed could not say that it needs a refresh too.
  const saying = await retiredOn(trx, of);

  const hasDeclined = ({ id, url }: Page): boolean => {
    const blocks = [first, before, now].map((block) => block.get(url));
    const seen = blocks.map((counted) => Number(counted?.impressions ?? 0));
    const places = blocks.map(placeOf);
    const [s0 = 0, s1 = 0, s2 = 0] = seen;
    const [p0, p1, p2] = places;
    if (p0 == null || p1 == null || p2 == null) return false;
    if (s0 < enoughImpressions || s1 >= s0 || s2 >= s1 || p1 <= p0 || p2 <= p1) return false;
    const about = { metric: 'search.impressions', surface: 'search', product_id: of.productId };
    return !marks.some((mark) => isOn(mark, { ...about, words: [url, id] }));
  };
  const isWeak = ({ url, index_state, created_at }: Page): boolean =>
    isCovered &&
    created_at.toISOString().slice(0, 10) <= all.from &&
    // A page that asks not to be indexed is one that was dealt with.
    !/noindex/i.test(index_state ?? '') &&
    [first, before, now].every((block) => Number(block.get(url)?.impressions ?? 0) === 0);

  for (const page of pages) {
    const groups = compete.get(page.url);
    if (groups !== undefined) {
      const text = `It takes turns with another page of the site for: ${[...groups].join(', ')}`;
      await toState(call, page.id, ['new', 'ok', 'needs_refresh', 'weak'], 'competing', text);
      continue;
    }
    const retired = saying.get(page.id);
    const causes = [
      retired === undefined ? null : `${why.fact}: ${retired}`,
      hasDeclined(page) ? why.declined : null,
      seldom.has(page.url) ? why.unclicked : null,
      moved.has(page.id) ? why.moved : null,
    ];
    const refresh = causes.find((cause) => cause !== null) ?? null;
    const weak = refresh === null && isWeak(page);
    // Its cause is gone. What a fact or its age asked for waits for the change of the page.
    const isOver =
      page.state === 'competing' ||
      (page.state === 'weak' && !weak) ||
      (page.state === 'needs_refresh' && refresh === null && asks(page, 'declined', 'unclicked', 'moved'));
    if (isOver) await toState(call, page.id, [page.state], 'ok', '');
    if (refresh !== null) await toState(call, page.id, ['new', 'ok', 'weak'], 'needs_refresh', refresh);
    else if (weak) await toState(call, page.id, ['new', 'ok'], 'weak', why.weak);
  }
  if (isCovered) await freezeSilentPilots(call, of, source, [first, before, now], all.from);
}

/** Freezes pilot page sets whose pages had zero impressions across three full 28-day windows (09 §5.2). */
async function freezeSilentPilots(
  call: PortCall<Trx>,
  of: Of,
  _source: string,
  windows: readonly Map<string, { impressions: string | number }>[],
  windowStart: string,
): Promise<void> {
  const pilots = await call.trx
    .selectFrom('page_sets')
    .select(['id', 'pilot_started_at'])
    .where('org_id', '=', of.orgId)
    .where('product_id', '=', of.productId)
    .where('state', '=', 'pilot')
    .where('pilot_started_at', 'is not', null)
    .orderBy('id')
    .execute();
  for (const pilot of pilots) {
    if (pilot.pilot_started_at === null) continue;
    if (pilot.pilot_started_at.toISOString().slice(0, 10) > windowStart) continue;
    const setPages = await call.trx
      .selectFrom('site_pages')
      .select('url')
      .where('org_id', '=', of.orgId)
      .where('product_id', '=', of.productId)
      .where('page_set_id', '=', pilot.id)
      .where('state', '!=', 'retired')
      .execute();
    if (setPages.length === 0) continue;
    const silent = setPages.every((page) =>
      windows.every((blk) => Number(blk.get(page.url)?.impressions ?? 0) === 0),
    );
    if (!silent) continue;
    await moveRow(call.trx, {
      table: 'page_sets',
      id: pilot.id,
      orgId: of.orgId,
      from: ['pilot'],
      to: 'frozen',
      set: { frozen_at: call.clock.now() },
      now: call.clock.now(),
      operation: call.operation,
    });
  }
}

/** The pages that say this fact, because a change of them that is live rests on it. */
async function refreshSaying(call: PortCall<Trx>, orgId: string, fact: Changed['row']): Promise<void> {
  const holds = JSON.stringify([{ fact_id: fact.id }]);
  const { rows } = await sql<{ id: string }>`
    select distinct s.id from site_pages s
      join placements p on p.org_id = s.org_id and p.product_id = s.product_id and p.state = 'live'
      join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
    where s.org_id = ${orgId} and not s.left_alone and v.facts_used @> ${holds}::jsonb and ${changesPageInSql}
    order by s.id`.execute(call.trx);
  const reason = `${why.fact}: ${String(fact.statement)}`;
  for (const { id } of rows) {
    await toState(call, id, ['new', 'ok', 'weak'], 'needs_refresh', reason);
    await call.trx
      .updateTable('site_pages')
      .set({ state_reason: reason, updated_at: call.clock.now() })
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .where('state', '=', 'needs_refresh')
      .execute();
  }
}

/** A change of a page is live: a refresh that its age, a fact or a source asked for is made. */
async function refreshed(call: PortCall<Trx>, orgId: string, placementId: string): Promise<void> {
  const { rows } = await sql<Page>`
    select s.id, s.url, s.kind, s.state, s.state_reason, s.index_state, s.created_at from site_pages s
      join placements p on p.org_id = s.org_id and p.product_id = s.product_id
      join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
    where s.org_id = ${orgId} and p.id = ${placementId} and s.state = 'needs_refresh' and ${changesPageInSql}
      and not exists (select from jsonb_array_elements(v.facts_used) as u (used)
        join facts f on f.org_id = s.org_id and f.id = (u.used->>'fact_id')::uuid
        where f.state = 'retired')
    order by s.id`.execute(call.trx);
  for (const page of rows)
    if (asks(page, 'age', 'fact', 'moved')) await toState(call, page.id, ['needs_refresh'], 'ok', '');
}

export async function markPages(call: PortCall<Trx>, { table, to, row }: Changed): Promise<void> {
  const { orgId } = call;
  if (orgId === null) return;
  if (table === 'facts' && to === 'retired') return refreshSaying(call, orgId, row);
  if (table === 'placements' && to === 'live') return refreshed(call, orgId, String(row.id));
  if (table !== 'readings' || !['read', 'read_again'].includes(to)) return;
  // A block that is read once more says nothing about the pages when a later one was read.
  const reading = await call.trx
    .selectFrom('readings')
    .select(['id', 'product_id', 'block_start', 'block_end'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', String(row.product_id))
    .where('state', '<>', 'due')
    .orderBy('block_start', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow();
  if (reading.id !== row.id) return;
  await judge(
    call,
    { orgId, productId: reading.product_id },
    { from: reading.block_start, to: reading.block_end },
  );
}
