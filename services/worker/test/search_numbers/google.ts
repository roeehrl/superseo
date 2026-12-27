/** Search Console of one small site, which answers any question about the days that a test gives it. */
import { row } from '../../../../packages/connectors/test/google_search_console.recordings.ts';
import type { Answers } from './world.ts';

type Figures = readonly [clicks: number | undefined, impressions: number, position?: number];
export interface SiteDay {
  readonly total: Figures;
  /** By the dimensions of the breakdown, as `query,page`. */
  readonly rows?: Readonly<Record<string, readonly (readonly [keys: readonly string[], ...Figures])[]>>;
  readonly branded?: readonly [branded: number | null, non_branded: number | null];
}
export interface SiteNumbers {
  /** By the type and the scope, as `web overall`, and then by the day. */
  readonly [report: string]: Readonly<Record<string, SiteDay>>;
}

const rowOf = (keys: readonly string[], [clicks, impressions, position]: Figures) => {
  const { clicks: _, ctr: __, ...rest } = row([...keys], clicks ?? 0, impressions, position);
  return clicks === undefined ? rest : { ...rest, clicks, ctr: clicks / impressions };
};

export const searchConsole =
  (site: SiteNumbers, { open = '2027-01-10', hasSplit = true } = {}): Answers =>
  ({ url, body }) => {
    if (!url.pathname.endsWith('/searchAnalytics/query')) return undefined;
    const { type, scope, startDate, endDate, dimensions, startRow } = body as {
      type: string;
      scope: string;
      startDate: string;
      endDate: string;
      dimensions: string[];
      startRow: number;
    };
    const days = Object.entries(site[`${type} ${scope}`] ?? {}).filter(
      ([date]) => date >= startDate && date <= endDate,
    );
    if (dimensions.join() === 'date,brandedClassification') {
      if (!hasSplit) return { json: {} };
      const rows = days.flatMap(([date, { branded = [null, null] }]) =>
        (['BRANDED', 'NON_BRANDED'] as const).flatMap((word, n) => {
          const clicks = branded[n];
          return clicks == null ? [] : [rowOf([date, word], [clicks, 10, 1])];
        }),
      );
      return { json: { rows, metadata: { first_incomplete_date: open } } };
    }
    if (dimensions.join() === 'date') {
      const rows = days.map(([date, { total }]) => rowOf([date], total));
      return { json: { rows, metadata: { first_incomplete_date: open } } };
    }
    const rows = startRow > 0 ? [] : (days[0]?.[1].rows?.[dimensions.join()] ?? []);
    return { json: { rows: rows.map(([keys, ...figures]) => rowOf(keys, figures)) } };
  };
