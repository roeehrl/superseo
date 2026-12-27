/** Google Play and the Chrome Web Store, in the form of Google's documentation. */
import { type Answered, type Answers, token } from './world.ts';

export const app = 'dev.codonic.pad';
export const bucket = 'pubsite_prod_rev_01234567890123456789';
const folder = `stats/store_performance/store_performance_${app}_`;

export interface PlayFile {
  readonly month: string;
  readonly breakdown: 'country' | 'traffic_source';
  readonly generation: string;
  /** The rows without their head and without the name of the app. */
  readonly rows: readonly (readonly (string | number)[])[];
}
const heads = {
  country: 'Date,Package name,Country / region,Store listing visitors,Store listing acquisitions',
  traffic_source:
    'Date,Package name,Traffic source,Search term,UTM source,UTM campaign,Store listing visitors,Store listing acquisitions',
} as const;
const nameOf = ({ month, breakdown }: PlayFile) => `${folder}${month.replace('-', '')}_${breakdown}.csv`;

export function play(files: readonly PlayFile[]): Answers {
  return ({ url }) => {
    if (url.host === 'oauth2.googleapis.com') return { json: token };
    const objects = `/storage/v1/b/${bucket}/o`;
    if (url.host !== 'storage.googleapis.com' || !url.pathname.startsWith(objects)) return undefined;
    const about = (file: PlayFile) => ({
      name: nameOf(file),
      generation: file.generation,
      updated: '2027-01-11T06:30:00.000Z',
      size: '2048',
    });
    if (url.pathname === objects) return { json: { items: files.map(about) } };
    const file = files.find(
      (one) => nameOf(one) === decodeURIComponent(url.pathname.slice(objects.length + 1)),
    );
    if (file === undefined) return googleError(404, 'NOT_FOUND', 'No such object');
    if (url.searchParams.get('alt') !== 'media') return { json: about(file) };
    const lines = file.rows.map(([date, ...cells]) => [date, app, ...cells].join(','));
    return { bytes: Buffer.from(`\ufeff${[heads[file.breakdown], ...lines].join('\n')}\n`, 'utf16le') };
  };
}

/** A refusal and a limit in the form of Google's APIs. */
export const googleError = (
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): Answered => ({ status, headers, json: { error: { code: status, message, status: code } } });

// --------------------------------------------------------------------------------------------------- vitals

type Rates = Readonly<Record<string, string | null>>;
/** `sets` by Google's name of each: the rates of its last day, the 10th. A set that is not named has no day. */
export function vitals(sets: Readonly<Record<string, Rates>>): Answers {
  const at = { year: 2027, month: 1, day: 10 };
  return ({ method, url }) => {
    if (url.host === 'oauth2.googleapis.com') return { json: token };
    const [, set = '', isQuery] =
      /^\/v1beta1\/apps\/dev\.codonic\.pad\/(\w+?)(:query)?$/.exec(url.pathname) ?? [];
    if (url.host !== 'playdeveloperreporting.googleapis.com' || set === '') return undefined;
    if (method === 'GET') {
      const latestEndTime = { ...at, day: 11 };
      return { json: { freshnessInfo: { freshnesses: [{ aggregationPeriod: 'DAILY', latestEndTime }] } } };
    }
    if (isQuery === undefined) return undefined;
    const rates = sets[set];
    const metrics = Object.entries(rates ?? {}).map(([metric, value]) => ({
      metric,
      ...(value === null ? {} : { decimalValue: { value } }),
    }));
    return { json: rates === undefined ? {} : { rows: [{ startTime: at, metrics }] } };
  };
}

// ---------------------------------------------------------------------------------------- Chrome Web Store

export const extension = 'ljjhjaakmncibonnjpaoglbhcjeolhkk';

export interface ChromeStore {
  /** Each row: the day, the metric in the words of Google, the value, and the value of the dimension. */
  readonly rows: Readonly<Record<string, readonly (readonly [string, string, number, string?])[]>>;
  readonly status?: object;
  /** The dimensions by which the store divides nothing. */
  readonly undivided?: readonly string[];
}
export function chrome({ rows, status, undivided = [] }: ChromeStore): Answers {
  return ({ url }) => {
    const [, asks] =
      /^\/v2\/publishers\/[\w-]{36}\/items\/ljjhjaakmncibonnjpaoglbhcjeolhkk:(\w+)$/.exec(url.pathname) ?? [];
    if (asks === 'fetchStatus') {
      const publishedItemRevisionStatus = { state: 'PUBLISHED', distributionChannels: [] };
      return { json: { itemId: extension, publishedItemRevisionStatus, ...status } };
    }
    if (asks !== 'queryMetrics') return undefined;
    const dimension = url.searchParams.get('dimensions') ?? 'total';
    if (undivided.includes(dimension)) return googleError(400, 'INVALID_ARGUMENT', 'Not a dimension');
    const asked = url.searchParams.getAll('metrics');
    const part = (name: string) =>
      ['year', 'month', 'day']
        .map((one) => (url.searchParams.get(`timeSpec.${name}.${one}`) ?? '').padStart(2, '0'))
        .join('-');
    const given = (rows[dimension] ?? []).filter(
      ([day, metric]) => asked.includes(metric) && day >= part('firstDate') && day <= part('lastDate'),
    );
    return {
      json: {
        metricRows: given.map(([day, metric, value, by]) => {
          const [year, month, date] = day.split('-').map(Number);
          return {
            date: { year, month, day: date },
            ...(by === undefined ? {} : { dimensionValues: [by] }),
            metricValues: [{ metric, value: String(value) }],
          };
        }),
      },
    };
  };
}
