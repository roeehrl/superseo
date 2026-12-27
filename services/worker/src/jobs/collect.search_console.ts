/**
 * What Google's own search says of a site: the totals of each day, the branded split, the AI features, and the rows
 * by query, page, country and device. Chapter 09 sections 3, 4 and 7, chapter 15 sections 4.2 and 7.1.
 *
 * Days are those of California, as Google counts them. A day is asked for by itself and kept by itself, so the first
 * run, which takes all that Google holds, goes on where it was cut short. A total never comes from rows: those by
 * query leave out what Google does not show, and a query that is not shown is not a zero.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { isConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { addDays } from '../api.ts';
import { annotate, type CollectorRun, collectNumbers, type Point } from '../collecting/index.ts';
import { brandedByNames } from '../search_numbers_jobs/branded.ts';
import {
  endHistory,
  type Former,
  formerValues,
  type History,
  historyOf,
  withoutFormer,
} from '../search_numbers_jobs/history.ts';
import {
  type Dimension,
  openRunOf,
  putQueries,
  putRows,
  putSettings,
  type RowsOf,
  totalRow,
} from '../search_numbers_jobs/rows.ts';

const kind = 'collect.search_console';
/** Google keeps 16 months, and a month is 30.4 days. */
const keptDays = 487;
const values = {
  word: 'search_console',
  metrics: [
    'search.clicks',
    'search.impressions',
    'search.position',
    'search.ai_clicks',
    'search.ai_impressions',
    'search.clicks_branded',
    'search.clicks_unbranded',
  ],
} as const;
/** Later runs read the last days again (chapter 09 section 4). */
const rereads = 5;
/** Google stopped serving 100 results a page, and counts fewer impressions since. Chapter 09 section 7. */
const pagesOfHundred = '2025-09-10';

interface Report {
  readonly search_type: string;
  readonly scope: RowsOf['scope'];
  readonly breakdowns: readonly (readonly Dimension[])[];
}
/**
 * Country and device are read by themselves too, since the rows that also name the query leave out what is not shown.
 * Discover has no devices, and it, Google News and the AI features have no queries.
 */
const withQueries: Report['breakdowns'] = [
  ['query'],
  ['page'],
  ['country'],
  ['device'],
  ['query', 'page'],
  ['query', 'page', 'country', 'device'],
];
const withPages: Report['breakdowns'] = [['page'], ['country'], ['device'], ['page', 'country', 'device']];
const ofDiscover: Report['breakdowns'] = [['page'], ['country'], ['page', 'country']];
const reports: readonly Report[] = [
  { search_type: 'web', scope: 'overall', breakdowns: withQueries },
  { search_type: 'web', scope: 'generative_ai', breakdowns: withPages },
  { search_type: 'image', scope: 'overall', breakdowns: withQueries },
  { search_type: 'video', scope: 'overall', breakdowns: withQueries },
  { search_type: 'news', scope: 'overall', breakdowns: withQueries },
  { search_type: 'web_multimodal', scope: 'overall', breakdowns: withQueries },
  { search_type: 'web_multimodal', scope: 'generative_ai', breakdowns: withPages },
  { search_type: 'discover', scope: 'overall', breakdowns: ofDiscover },
  { search_type: 'discover', scope: 'generative_ai', breakdowns: ofDiscover },
  { search_type: 'google_news', scope: 'overall', breakdowns: withPages },
];

const stateShape = z.enum(['fresh', 'final']);
const figuresShape = z.object({
  /** Null: Google counts no clicks there. */
  clicks: z.number().nullable(),
  impressions: z.number(),
  position: z.number().nullable(),
});
const totalsShape = z.object({
  days: z.array(figuresShape.extend({ date: z.iso.date(), data_state: stateShape })),
});
type Total = z.infer<typeof totalsShape>['days'][number];
const splitShape = z.object({
  is_available: z.boolean(),
  days: z.array(
    z.object({
      date: z.iso.date(),
      data_state: stateShape,
      branded: figuresShape.nullable(),
      non_branded: figuresShape.nullable(),
    }),
  ),
});
const rowsShape = z.object({
  data_state: stateShape.nullable(),
  cut_off: z.boolean(),
  rows: z.array(
    figuresShape.extend({
      query: z.string().nullable(),
      page: z.string().nullable(),
      country: z.string().nullable(),
      device: z.string().nullable(),
    }),
  ),
});
/** Which of the two ways the split was made in until now. */
const settingsShape = z.object({ branded_by: z.enum(['google', 'names']).optional().catch(undefined) });

interface Range {
  readonly from: string;
  readonly to: string;
}
const isPlainWeb = ({ search_type, scope }: Report) => search_type === 'web' && scope === 'overall';

/** The days of one report. Null: Google does not have this type or scope for the property. */
async function totalsOf(run: CollectorRun, range: Range, report: Report): Promise<Total[] | null> {
  const { search_type, scope } = report;
  try {
    const args = { site_url: run.source.target, ...range, search_type, scope };
    const { days } = await run.ask('totals', args, totalsShape);
    return days.sort((a, b) => (a.date < b.date ? -1 : 1));
  } catch (error) {
    if (isPlainWeb(report) || !isConnectorError(error, 'invalid')) throw error;
    run.ctx.log.warn({ search_type, scope, reason: error.message }, 'Search Console refuses this report');
    return null;
  }
}

/** The days that are kept whole and final already. The total of a day is written with its rows. */
const daysKept = (
  { ctx, org_id, product_id }: CollectorRun,
  report: Report,
  range: Range,
  { since }: History,
) =>
  ctx.inOrg(org_id, async ({ trx }): Promise<ReadonlySet<string>> => {
    const rows = await trx
      .selectFrom('search_rows')
      .select('date')
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('source', '=', 'search_console')
      .where('search_type', '=', report.search_type)
      .where('scope', '=', report.scope)
      .where('data_state', '=', 'final')
      .where('date', '>=', range.from)
      .where('fetched_at', '>=', new Date(since))
      .where((eb) =>
        eb.and((['query', 'page', 'country', 'device'] as const).map((column) => eb(column, 'is', null))),
      )
      .execute();
    return new Set(rows.map(({ date }) => String(date)));
  });

/** Reads the rows of one day in each breakdown, and keeps them together. False: the source is gone. */
async function keepDay(run: CollectorRun, report: Report, total: Total): Promise<boolean> {
  const { ctx, org_id, product_id, source } = run;
  const { search_type, scope } = report;
  const asked = total.impressions === 0 ? [] : report.breakdowns;
  // All of them end before a failure is told, so that nothing goes on behind a run that is over.
  const answers = await Promise.allSettled(
    asked.map((breakdown) =>
      run.ask('rows', { site_url: source.target, day: total.date, search_type, scope, breakdown }, rowsShape),
    ),
  );
  const parts = answers.map((answer, n) => {
    if (answer.status === 'rejected') throw answer.reason;
    return { breakdown: asked[n] ?? [], ...answer.value };
  });
  const cut = parts.filter(({ cut_off }) => cut_off).map(({ breakdown }) => breakdown.join());
  if (cut.length > 0) {
    ctx.log.info({ day: total.date, search_type, cut }, 'Google has more rows of this day than it gives');
  }
  return ctx.inOrg(org_id, async (call) => {
    const run_id = await openRunOf(call, source.id);
    if (run_id === null) return false;
    const of = {
      product_id,
      source: 'search_console',
      date: total.date,
      search_type,
      scope,
      data_state: total.data_state,
      run_id,
    } as const;
    await putRows(call, of, [], [totalRow(total)]);
    for (const { breakdown, rows, data_state } of parts) {
      if (data_state === null) continue;
      await putRows(call, of, breakdown, rows);
      if (breakdown.length === 1 && breakdown[0] === 'query') {
        await putQueries(
          call,
          product_id,
          'search_console',
          rows.flatMap(({ query }) => query ?? []),
        );
      }
    }
    return true;
  });
}

interface SplitDay {
  readonly date: string;
  readonly data_state: 'fresh' | 'final';
  readonly branded: number | null;
  readonly unbranded: number | null;
}
interface Answer {
  readonly range: Range;
  readonly web: readonly Total[];
  readonly ai: readonly Total[];
  readonly split: readonly SplitDay[];
  readonly split_by: 'google' | 'names' | null;
  readonly history: History;
  readonly former: readonly Former[];
}

/** How the split was made until now. That of another property says nothing. */
const brandedBy = ({ source }: CollectorRun, { is_first }: History) =>
  is_first ? undefined : settingsShape.parse(source.settings).branded_by;

/**
 * Google's own split. Where the property has too few queries for it, the split by the names of the product. Once
 * Google gave one, days without it stay empty: the two ways do not make one series.
 */
async function splitOf(
  run: CollectorRun,
  range: Range,
  history: History,
): Promise<Pick<Answer, 'split' | 'split_by'>> {
  const { ctx, org_id, product_id, source } = run;
  const found = await run.ask('branded_split', { site_url: source.target, ...range }, splitShape);
  if (found.is_available) {
    const split = found.days.map(({ date, data_state, branded, non_branded }) => ({
      date,
      data_state,
      branded: branded?.clicks ?? null,
      unbranded: non_branded?.clicks ?? null,
    }));
    return { split, split_by: 'google' };
  }
  if (brandedBy(run, history) === 'google') return { split: [], split_by: null };
  const split = await ctx.inOrg(org_id, (call) => brandedByNames(call, product_id, range, history.since));
  return { split, split_by: split.length === 0 ? null : 'names' };
}

const daysOf = (metrics: readonly [string, (day: Total) => number | null][], days: readonly Total[]) =>
  days.flatMap((day, raw_row) =>
    metrics.flatMap(([metric, read]): Point[] => {
      const value = read(day);
      const provisional = day.data_state === 'fresh';
      return value === null ? [] : [{ metric, day: day.date, value, provisional, raw_row }];
    }),
  );

const points = ({ web, ai, split }: Answer): Point[] => [
  ...daysOf(
    [
      ['search.clicks', ({ clicks }) => clicks],
      ['search.impressions', ({ impressions }) => impressions],
      ['search.position', ({ position, impressions }) => (impressions === 0 ? null : position)],
    ],
    web,
  ),
  ...daysOf(
    [
      ['search.ai_clicks', ({ clicks }) => clicks],
      ['search.ai_impressions', ({ impressions }) => impressions],
    ],
    ai,
  ),
  ...split.flatMap(({ date: day, data_state, branded, unbranded }): Point[] => {
    const provisional = data_state === 'fresh';
    return [
      ...(branded === null ? [] : [{ metric: 'search.clicks_branded', day, value: branded, provisional }]),
      ...(unbranded === null
        ? []
        : [{ metric: 'search.clicks_unbranded', day, value: unbranded, provisional }]),
    ];
  }),
];

async function marks(call: PortCall<Trx>, answer: Answer, run: CollectorRun): Promise<void> {
  const { product_id, source } = run;
  const { range, web, split, split_by } = answer;
  const mark = { product_id, kind: 'source_break', source: kind } as const;
  const [first] = web;
  if (first !== undefined && first.date < pagesOfHundred && range.to >= pagesOfHundred) {
    for (const subject of ['search.impressions', 'search.position']) {
      await annotate(call, {
        ...mark,
        subject,
        starts_on: pagesOfHundred,
        note: 'Google stopped serving 100 results a page. Impressions fell and the average position rose for many sites',
      });
    }
  }
  const { history, former } = answer;
  await endHistory(call, run, history, {
    kind,
    ...values,
    former,
    points: points(answer),
    rows: 'search_console',
  });
  const before = brandedBy(run, history);
  if (split_by === null) {
    if (history.is_first) await putSettings(call, source.id, { branded_by: null });
    return;
  }
  const [start] = split;
  if (before === 'names' && split_by === 'google' && start !== undefined) {
    for (const subject of ['search.clicks_branded', 'search.clicks_unbranded']) {
      await annotate(call, {
        ...mark,
        subject,
        starts_on: start.date,
        note: 'From here on the split is Google’s own. Before, it was made from the names of the product',
      });
    }
  }
  if (before !== split_by) await putSettings(call, source.id, { branded_by: split_by });
}

export default collectNumbers<Answer>({
  kind,
  zone: 'America/Los_Angeles',
  async read(run) {
    const { ctx, org_id, product_id, days, source } = run;
    const history = await historyOf(run, source.target);
    const first = history.is_first ? null : days.from;
    const range = { from: first ?? addDays(days.to, -keptDays), to: days.to };
    const again = addDays(days.to, 1 - rereads);
    let web: Total[] = [];
    let ai: Total[] = [];
    for (const report of reports) {
      const total = await totalsOf(run, range, report);
      if (total === null || total.length === 0) continue;
      if (isPlainWeb(report)) web = total;
      else if (report.search_type === 'web') ai = total;
      const kept = await daysKept(run, report, range, history);
      // The newest first: they are what a person looks at while the first run goes back over the months.
      for (const day of [...total].reverse()) {
        const isAgain = first !== null && day.date >= again;
        if (kept.has(day.date) && !isAgain) continue;
        if (await keepDay(run, report, day)) continue;
        return { range, web, ai, split: [], split_by: null, history, former: [] };
      }
    }
    const split = await splitOf(run, range, history);
    const former = await ctx.inOrg(org_id, (call) => formerValues(call, product_id, history, values));
    return { range, web, ai, ...split, history, former };
  },
  points: (answer) => withoutFormer(points(answer), answer.former),
  also: marks,
});
