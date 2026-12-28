/** Google Analytics of one property, which adds up the visits that a test gives it, by any dimensions. */
import { answer } from '../../../../packages/connectors/test/google_analytics.recordings.ts';
import type { Answers } from './world.ts';

/** One line: when, how it came, and what it brought. An event is credited to the same arrival. */
export interface Visit {
  readonly date: string;
  readonly channel?: string;
  readonly source?: string;
  readonly tag?: string;
  readonly host?: string;
  readonly sessions?: number;
  readonly event?: string;
  readonly key_events?: number;
}

const compact = (date: string) => date.replaceAll('-', '');
const wordOf: Readonly<Record<string, (visit: Visit) => string>> = {
  date: ({ date }) => compact(date),
  eventName: ({ event = '' }) => event,
  sessionDefaultChannelGroup: ({ channel = 'Direct' }) => channel,
  sessionSource: ({ source = '(direct)' }) => source,
  sessionMedium: () => '(none)',
  sessionManualCampaignName: () => '(not set)',
  sessionManualAdContent: ({ tag = '(not set)' }) => tag,
  defaultChannelGroup: ({ channel = 'Direct' }) => channel,
  source: ({ source = '(direct)' }) => source,
  medium: () => '(none)',
  manualCampaignName: () => '(not set)',
  manualAdContent: ({ tag = '(not set)' }) => tag,
};
const countOf: Readonly<Record<string, (visit: Visit) => number>> = {
  sessions: ({ sessions = 0 }) => sessions,
  engagedSessions: () => 0,
  keyEvents: ({ key_events = 0 }) => key_events,
};

interface Report {
  readonly dateRanges: readonly [{ startDate: string; endDate: string }];
  readonly dimensions: readonly { name: string }[];
  readonly metrics: readonly { name: string }[];
  readonly dimensionFilter?: {
    andGroup: { expressions: { filter: { inListFilter: { values: string[] } } }[] };
  };
}

export const analytics =
  (
    visits: readonly Visit[],
    { zone = 'Asia/Jerusalem', metadata = {} }: { zone?: string; metadata?: object } = {},
  ): Answers =>
  ({ url, body }) => {
    if (url.pathname.endsWith('/dataRetentionSettings'))
      return { json: { eventDataRetention: 'FOURTEEN_MONTHS' } };
    if (url.pathname.endsWith('/dataStreams') || url.pathname.endsWith('/keyEvents')) return { json: {} };
    if (url.pathname.endsWith('/properties/1000')) {
      return { json: { name: 'properties/1000', displayName: 'codonic.dev', timeZone: zone } };
    }
    if (!url.pathname.endsWith(':runReport')) return undefined;
    const { dateRanges, dimensions, metrics, dimensionFilter } = body as unknown as Report;
    const [{ startDate, endDate }] = dateRanges;
    const hosts = dimensionFilter?.andGroup.expressions[0]?.filter.inListFilter.values;
    const names = {
      dimensions: dimensions.map(({ name }) => name),
      metrics: metrics.map(({ name }) => name),
    };
    const rows = new Map<string, number[]>();
    for (const visit of visits) {
      if (visit.date < startDate || visit.date > endDate) continue;
      if (hosts !== undefined && !hosts.includes(visit.host ?? '')) continue;
      const counts = names.metrics.map((name) => countOf[name]?.(visit) ?? 0);
      // Google leaves out a row in which every metric is zero.
      if (counts.every((count) => count === 0)) continue;
      const key = JSON.stringify(names.dimensions.map((name) => wordOf[name]?.(visit)));
      const before = rows.get(key) ?? counts.map(() => 0);
      rows.set(
        key,
        counts.map((count, n) => count + (before[n] ?? 0)),
      );
    }
    const lines = [...rows]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, counts]) => [...(JSON.parse(key) as string[]), ...counts.map(String)]);
    const given = answer(names, lines) as { metadata?: object };
    return { json: { ...given, metadata: { ...given.metadata, timeZone: zone, ...metadata } } };
  };
