/**
 * The analytics reports of the App Store as values. Chapter 11 sections 4.3 and 7, chapter 15 section 7.4.
 *
 * Apple makes a file for each report and day, and each holds some days before it again. Files are never merged: for a
 * day the newest file that has it counts, with all of its rows and nothing of an older one. The standard report has the
 * totals, the source and the territory. The detailed one has the campaign and the page, and leaves out more rows of few
 * people, so its splits are smaller than the total.
 *
 * https://developer.apple.com/documentation/analytics-reports/data-completeness-corrections
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { addDays } from '../api.ts';
import type { CollectorRun, Point } from '../collecting/index.ts';
import { createTally, type Kept, type Split, type Subject } from './splits.ts';

const arrival = {
  date: z.iso.date(),
  source: z.string().nullable(),
  campaign: z.string().nullable(),
  page_title: z.string().nullable(),
  territory: z.string(),
};
export const filesShape = z.object({
  request: z.object({ id: z.string(), stopped: z.boolean() }).nullable(),
  files: z.array(z.object({ id: z.string(), made_on: z.iso.date() })),
});
export const reportShape = z.discriminatedUnion('report', [
  z.object({
    report: z.literal('discovery'),
    rows: z.array(z.object({ ...arrival, event: z.string(), count: z.number() })),
  }),
  z.object({
    report: z.literal('downloads'),
    rows: z.array(z.object({ ...arrival, kind: z.string(), count: z.number() })),
  }),
  z.object({
    report: z.literal('sessions'),
    rows: z.array(
      z.object({
        ...arrival,
        downloaded_on: z.iso.date().nullable(),
        sessions: z.number(),
        devices: z.number(),
      }),
    ),
  }),
]);
type Report = z.infer<typeof reportShape>;
type Kind = Report['report'];
type Detail = 'standard' | 'detailed';

export const reports = [
  { report: 'discovery', detail: 'standard' },
  { report: 'discovery', detail: 'detailed' },
  { report: 'downloads', detail: 'standard' },
  { report: 'downloads', detail: 'detailed' },
  { report: 'sessions', detail: 'standard' },
] as const satisfies readonly { report: Kind; detail: Detail }[];

const metricsOf = {
  discovery: ['appstore.impressions', 'appstore.page_views'],
  downloads: ['appstore.first_downloads'],
  sessions: ['appstore.sessions', 'appstore.kept_7d'],
} as const satisfies Record<Kind, readonly string[]>;
export const reportKinds = ['discovery', 'downloads', 'sessions'] as const satisfies readonly Kind[];
export const awaitedShape = z.array(z.enum(reportKinds)).catch([]);
export const appleMetrics: readonly string[] = Object.values(metricsOf).flat();

/** The days after which Apple calls a day complete: a file of the 12th has the 9th to its end. */
const completeAfter = { discovery: 3, downloads: 2, sessions: 5 } as const satisfies Record<Kind, number>;

/** The dimension of each split, and the report that has it. */
const splitsOf = {
  standard: ['source', 'territory'],
  detailed: ['campaign', 'page'],
} as const satisfies Record<Detail, readonly string[]>;

const keptAfterDays = 7;

type Row = Report['rows'][number];
/** What one row of a report counts, for each metric of the report. */
function countsOf(row: Row): (readonly [metric: string, value: number])[] {
  if ('event' in row) {
    if (row.event === 'impression') return [['appstore.impressions', row.count]];
    return row.event === 'page_view' ? [['appstore.page_views', row.count]] : [];
  }
  if ('kind' in row)
    return row.kind === 'first_time_download' ? [['appstore.first_downloads', row.count]] : [];
  const isKept = row.downloaded_on !== null && row.downloaded_on === addDays(row.date, -keptAfterDays);
  return [
    ['appstore.sessions', row.sessions],
    ...(isKept ? [['appstore.kept_7d', row.devices] as const] : []),
  ];
}

export interface ReadFile {
  readonly detail: Detail;
  readonly made_on: string;
  readonly report: Report;
}

/** The days of some files, each with the newest file that has it. The files come from the oldest to the newest. */
export function newestOfEachDay(files: readonly ReadFile[]) {
  const days = new Map<string, { detail: Detail; report: Kind; day: string; made_on: string; rows: Row[] }>();
  for (const { detail, made_on, report } of files) {
    const own = new Map<string, Row[]>();
    for (const row of report.rows) {
      const rows = own.get(row.date);
      if (rows === undefined) own.set(row.date, [row]);
      else rows.push(row);
    }
    for (const [day, rows] of own) {
      days.set(`${report.report} ${detail} ${day}`, { detail, report: report.report, day, made_on, rows });
    }
  }
  return days;
}
export type AppleDays = ReturnType<typeof newestOfEachDay>;

export function applePoints(subject: Subject, days: AppleDays, kept: readonly Kept[]): Point[] {
  const tally = createTally(subject);
  for (const { detail, day, rows } of days.values()) {
    for (const row of rows) {
      const names = {
        source: row.source,
        territory: row.territory,
        campaign: row.campaign,
        page: row.page_title,
      };
      for (const [metric, value] of countsOf(row)) {
        if (detail === 'standard') tally.add(metric, day, null, null, value);
        for (const split of splitsOf[detail]) tally.add(metric, day, split, names[split], value);
      }
    }
  }
  const reportOf = (metric: string): Kind =>
    (Object.keys(metricsOf) as Kind[]).find((kind) =>
      (metricsOf[kind] as readonly string[]).includes(metric),
    ) ?? 'discovery';
  const detailOf = (split: Split): Detail =>
    (splitsOf.detailed as readonly Split[]).includes(split) ? 'detailed' : 'standard';
  const dayOf = (metric: string, day: string, split: Split) =>
    days.get(`${reportOf(metric)} ${detailOf(split)} ${day}`);
  // Of a day that is in the report, a metric with no row was left out by Apple because of few people.
  const expected = [...days.values()].flatMap(({ detail, report, day }): Kept[] =>
    detail === 'detailed'
      ? []
      : metricsOf[report].map((metric) => ({
          metric,
          day,
          dimensions: { [subject.dimension]: subject.name },
          value: null,
          provisional: false,
        })),
  );
  const isKept = new Set(expected.map(({ metric, day }) => `${metric} ${day}`));
  const isTotal = ({ dimensions }: Kept) => Object.keys(dimensions).length === 1;
  return tally.points({
    kept: [...kept.filter((one) => !isTotal(one) || !isKept.has(`${one.metric} ${one.day}`)), ...expected],
    gone: 'withheld',
    isRead: (metric, day, split) => dayOf(metric, day, split) !== undefined,
    isOpen: (metric, day, split) =>
      day > addDays(dayOf(metric, day, split)?.made_on ?? day, -completeAfter[reportOf(metric)]),
  });
}

export type LastDays = Readonly<Partial<Record<Kind, string>>>;

/** The last day that is kept of some reports. One that has none yet is left out. */
export async function lastDaysOf(
  { trx, orgId }: PortCall<Trx>,
  { product_id }: Pick<CollectorRun, 'product_id'>,
  subject: Subject,
  kinds: readonly Kind[],
): Promise<LastDays> {
  const { rows } = await sql<{ metric: string; day: string }>`
    select metric_key as metric, max(day)::text as day from metric_snapshots
    where org_id = ${orgId} and product_id = ${product_id} and source = 'appstore_reports'
      and metric_key = any(${kinds.flatMap((kind) => [...metricsOf[kind]])}::text[])
      and dimensions ->> ${subject.dimension} = ${subject.name}
    group by metric_key`.execute(trx);
  return Object.fromEntries(
    kinds.flatMap((kind) => {
      const last = rows
        .flatMap(({ metric, day }) => ((metricsOf[kind] as readonly string[]).includes(metric) ? [day] : []))
        .sort()
        .at(-1);
      return last === undefined ? [] : [[kind, last]];
    }),
  );
}

/**
 * The days that no report has, between the last that was kept and the first that a report brings again. Each report
 * comes back at its own time: `left` are those that did not yet. One mark for all of them where they lost the same days.
 */
export function gapsOf(awaited: readonly Kind[], lastDays: LastDays, days: AppleDays) {
  const left: Kind[] = [];
  const lost: { kind: Kind; from: string; to: string }[] = [];
  for (const kind of awaited) {
    const last = lastDays[kind];
    const [first] = [...days.values()]
      .flatMap(({ report, day }) => (report === kind && (last === undefined || day > last) ? [day] : []))
      .sort();
    if (first === undefined) {
      left.push(kind);
      continue;
    }
    if (last === undefined) continue;
    const [from, to] = [addDays(last, 1), addDays(first, -1)];
    if (from <= to) lost.push({ kind, from, to });
  }
  const [one] = lost;
  const isOne =
    lost.length === reportKinds.length && lost.every(({ from, to }) => from === one?.from && to === one.to);
  const gaps =
    isOne && one !== undefined
      ? [{ subject: 'appstore_reports', from: one.from, to: one.to }]
      : lost.flatMap(({ kind, from, to }) => metricsOf[kind].map((subject) => ({ subject, from, to })));
  return { gaps, left };
}
