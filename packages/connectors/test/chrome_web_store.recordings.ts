/** What the Chrome Web Store answers, written from its documentation with values that were made up. */
import { written } from './google_search_console.recordings.ts';

export const recorded = written(
  'chrome_web_store',
  'https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items and the discovery document of 2026-12-16',
);

type Call = Parameters<typeof recorded>[1];

export const publisher = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
export const item = 'ljjhjaakmncibonnjpaoglbhcjeolhkk';
export const host = `${publisher}/${item}`;
const name = `publishers/${publisher}/items/${item}`;
const api = 'https://chromewebstore.googleapis.com/v2';

const revision = (state: string, crxVersion: string, deployPercentage = 100) => ({
  state,
  distributionChannels: [{ deployPercentage, crxVersion }],
});

export const status = (json?: unknown, code?: number): Call => [
  'GET',
  `${api}/${name}:fetchStatus`,
  null,
  json ?? {
    name,
    itemId: item,
    publicKey: 'MIIBIjANBg-made-up',
    publishedItemRevisionStatus: revision('PUBLISHED', '1.2.0'),
    submittedItemRevisionStatus: revision('PENDING_REVIEW', '1.3.0', 25),
    lastAsyncUploadState: 'SUCCEEDED',
    takenDown: false,
    warned: false,
  },
  code,
];

interface Asked {
  readonly metrics: readonly string[];
  readonly from: string;
  readonly to: string;
  readonly dimension?: string;
  readonly page?: string;
}

export const metricsOf = (
  { metrics, from, to, dimension, page }: Asked,
  json: unknown,
  code?: number,
): Call => {
  const url = new URL(`${api}/${name}:queryMetrics`);
  for (const metric of metrics) url.searchParams.append('metrics', metric);
  if (dimension !== undefined) url.searchParams.set('dimensions', dimension);
  for (const [part, date] of [
    ['firstDate', from],
    ['lastDate', to],
  ] as const) {
    const [year, month, day] = date.split('-').map(Number);
    url.searchParams.set(`timeSpec.${part}.year`, String(year));
    url.searchParams.set(`timeSpec.${part}.month`, String(month));
    url.searchParams.set(`timeSpec.${part}.day`, String(day));
  }
  url.searchParams.set('pageSize', '1000');
  if (page !== undefined) url.searchParams.set('pageToken', page);
  return ['GET', url.href, null, json, code];
};

export const metricRow = (
  day: number,
  values: Record<string, string | null>,
  dimension?: string,
  uniqueUserCount?: string,
) => ({
  date: { year: 2027, month: 1, day },
  ...(dimension === undefined ? {} : { dimensionValues: [dimension] }),
  metricValues: Object.entries(values).map(([metric, value]) => ({
    metric,
    // Null: a zero, which the JSON of Google's APIs may leave out.
    ...(value === null ? {} : { value }),
    ...(uniqueUserCount === undefined ? {} : { uniqueUserCount }),
  })),
});

export const review = (id: string, rating: number, createTime: string, comment?: string) => ({
  name: `reviews/${id}`,
  item: name,
  authorInfo: { displayName: 'A made-up name' },
  rating,
  ...(comment === undefined ? {} : { comment }),
  createTime,
});

export const reviewsOf = (json: unknown, page?: string): Call => [
  'GET',
  `${api}/${name}:fetchReviews?orderBy=create_time+desc&pageSize=200${page === undefined ? '' : `&pageToken=${page}`}`,
  null,
  json,
];

export const rating = (json?: unknown, code?: number): Call => [
  'GET',
  `${api}/${name}/ratingSummary`,
  null,
  json ?? {
    name: `${name}/ratingSummary`,
    ratingCount: '41',
    rating: 4.4,
    nonEmptyReviewCount: '18',
    oneStarRatingCount: '3',
    threeStarRatingCount: '4',
    fourStarRatingCount: '5',
    fiveStarRatingCount: '29',
  },
  code,
];

/** An error as every API of Google's writes it. */
export const failure = (code: number, state: string, message: string, reason?: string) => ({
  error: {
    code,
    message,
    status: state,
    ...(reason === undefined
      ? {}
      : {
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
              reason,
              domain: 'googleapis.com',
              metadata: { service: 'chromewebstore.googleapis.com' },
            },
          ],
        }),
  },
});
