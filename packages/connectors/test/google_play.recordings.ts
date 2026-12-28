/**
 * What Google Play answers, written from its documentation with values that were made up: nobody could
 * record a real account yet. Tokens are hidden, as in every recording.
 */
import type { Exchange } from '../src/core/exchange.ts';
import type { Recording } from '../src/core/recording.ts';
import { accountToken, hidden } from './google_search_console.recordings.ts';

export const app = 'dev.codonic.pad';
export const bucket = 'pubsite_prod_rev_01234567890123456789';
export const applications = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
export const about = `${applications}/${app}`;
const uploads = about.replace('.com/', '.com/upload/');
const reporting = 'https://playdeveloperreporting.googleapis.com/v1beta1/apps';
const objects = `https://storage.googleapis.com/storage/v1/b/${bucket}/o`;

type Method = Exchange['request']['method'];
const date = 'Tue, 12 Jan 2027 09:00:00 GMT';
const json = { 'content-type': 'application/json; charset=UTF-8', date };

export const call = (
  method: Method,
  url: string,
  body: unknown,
  answer: unknown,
  status = 200,
): Exchange => ({
  request: { method, url, ...(body === null ? {} : { body }) },
  response: { status, headers: json, json: answer },
});
/** An answer with nothing in it. */
export const empty = (method: Method, url: string, body: unknown = null, status = 204): Exchange => ({
  request: { method, url, ...(body === null ? {} : { body }) },
  response: { status, headers: { date } },
});

export const token: Exchange = call(accountToken[0], accountToken[1], accountToken[2], accountToken[3]);

export const recorded = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'google_play',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://developers.google.com/android-publisher/api-ref/rest',
  exchanges,
});

export const refusal = (code: number, message: string, status: string, details: unknown[] = []) => ({
  error: { code, message, status, details },
});

// ----------------------------------------------------------------------------------------------------- apps

export const appsPages = [
  call('GET', `${reporting}:search?pageSize=1000`, null, {
    apps: [{ name: 'apps/dev.codonic.wave', packageName: 'dev.codonic.wave', displayName: 'Wave' }],
    nextPageToken: 'page-2',
  }),
  call('GET', `${reporting}:search?pageSize=1000&pageToken=page-2`, null, {
    apps: [{ name: `apps/${app}`, packageName: app, displayName: 'Pad' }],
  }),
];
/** What a check asks about one app. */
export const triedOn = (name: string) => ({
  releases: call('GET', `${applications}/${name}/tracks/production/releases`, null, {
    releases: [{ releaseName: '1.4', track: 'production' }],
  }),
  reviews: call('GET', `${applications}/${name}/reviews?maxResults=1`, null, {}),
  listing: (status: number, answer: unknown) =>
    call('PATCH', `${applications}/${name}/edits/0/listings/en-US`, {}, answer, status),
  reply: (status: number, answer: unknown) =>
    call('POST', `${applications}/${name}/reviews/0:reply`, { replyText: '' }, answer, status),
});
export const tried = {
  ...triedOn(app),
  reports: call('GET', `${objects}?prefix=stats%2F&maxResults=1&fields=items(name)`, null, {
    items: [{ name: 'stats/installs/' }],
  }),
};

// -------------------------------------------------------------------------------------------------- reviews

export const written = {
  reviewId: 'gp:AOqpTOE1',
  authorName: 'Jane Bloggs',
  comments: [
    {
      userComment: {
        text: 'Lovely\tIt draws beside every page.',
        lastModified: { seconds: '1799485200', nanos: 713_000_000 },
        starRating: 5,
        reviewerLanguage: 'en',
        device: 'trltecan',
        androidOsVersion: 34,
        appVersionCode: 140,
        appVersionName: '1.4',
        thumbsUpCount: 10,
        thumbsDownCount: 3,
        deviceMetadata: { productName: 'E5333', manufacturer: 'Sony', deviceClass: 'tablet', ramMb: 2048 },
      },
    },
  ],
};
export const answered = {
  reviewId: 'gp:AOqpTOE2',
  comments: [
    {
      userComment: {
        text: 'It stops when I turn the page',
        lastModified: { seconds: '1799571600' },
        starRating: 2,
      },
    },
    {
      developerComment: {
        text: 'Mended in 1.4. Thank you!',
        lastModified: { seconds: '1799658000', nanos: 813_000_000 },
      },
    },
  ],
};
export const reviewUrl = (id: string) => `${about}/reviews/${encodeURIComponent(id)}`;
/** The parameter of the page is called as a credential is, and is hidden as one. */
export const reviewPages = [
  call('GET', `${about}/reviews?maxResults=100`, null, {
    reviews: [written],
    tokenPagination: { nextPageToken: '12334566' },
  }),
  call('GET', `${about}/reviews?maxResults=100&token=${hidden}`, null, { reviews: [answered] }),
];
export const reviewLimit = {
  error: {
    code: 429,
    message: 'Quota exceeded for quota metric "Review reads" and limit "Review reads per hour"',
    status: 'RESOURCE_EXHAUSTED',
  },
};

// -------------------------------------------------------------------------------------------------- reports

const fields = 'items(name,generation,updated,size),nextPageToken';
export const object = (name: string, generation: string) => ({
  name,
  generation,
  updated: '2027-01-11T06:30:00.000Z',
  size: '2048',
});
const performance = `stats/store_performance/store_performance_${app}_`;
export const listUrl = (prefix: string, page: string) =>
  `${objects}?prefix=${encodeURIComponent(prefix)}&maxResults=1000&fields=${encodeURIComponent(fields)}${page}`;
export const filePages = [
  call('GET', listUrl(performance, '&pageToken=next-1'), null, {
    items: [
      object(`${performance}202701_country.csv`, '1799649000000001'),
      object(`${performance}202701_traffic_source.csv`, '1799649000000002'),
      object(`${performance}other_202701_country.csv`, '1799649000000003'),
    ],
  }),
  call('GET', listUrl(performance, ''), null, {
    items: [object(`${performance}202611_country.csv`, '1796000000000001')],
    nextPageToken: 'next-1',
  }),
];
export const reviewFiles = call('GET', listUrl(`reviews/reviews_${app}_`, ''), null, {
  items: [object(`reviews/reviews_${app}_202612.csv`, '1799000000000001')],
});

/** The content comes first and what describes it last, since a test takes a field of the last one away. */
export function report(
  path: string,
  lines: readonly string[],
  generation = '1799649000000002',
): [Exchange, Exchange] {
  const url = `${objects}/${encodeURIComponent(path)}`;
  const bytes = Buffer.from(`\ufeff${lines.join('\n')}\n`, 'utf16le');
  return [
    {
      request: { method: 'GET', url: `${url}?alt=media&generation=${generation}` },
      response: {
        status: 200,
        headers: { 'content-type': 'text/csv; charset=utf-16le', date },
        base64: bytes.toString('base64'),
      },
    },
    call('GET', `${url}?fields=name%2Cgeneration%2Cupdated%2Csize`, null, object(path, generation)),
  ];
}

// --------------------------------------------------------------------------------------------------- vitals

const zone = { id: 'America/Los_Angeles' };
const day = (year: number, month: number, of: number) => ({ year, month, day: of, timeZone: zone });
export const freshness = (set: string) =>
  call('GET', `${reporting}/${app}/${set}`, null, {
    name: `apps/${app}/${set}`,
    freshnessInfo: {
      freshnesses: [
        { aggregationPeriod: 'HOURLY', latestEndTime: { ...day(2027, 1, 12), hours: 5 } },
        { aggregationPeriod: 'DAILY', latestEndTime: day(2027, 1, 11) },
      ],
    },
  });
export const vitalsQuery = (
  set: string,
  asked: { from: [number, number, number]; to: [number, number, number]; metrics: string[]; page?: string },
  answer: unknown,
  dimensions?: string[],
) =>
  call(
    'POST',
    `${reporting}/${app}/${set}:query`,
    {
      timelineSpec: {
        aggregationPeriod: 'DAILY',
        startTime: day(...asked.from),
        endTime: day(...asked.to),
      },
      ...(dimensions === undefined ? {} : { dimensions }),
      metrics: asked.metrics,
      pageSize: 10_000,
      ...(asked.page === undefined ? {} : { pageToken: asked.page }),
    },
    answer,
  );
export const vitalsRow = (
  at: [number, number, number],
  metrics: Record<string, string | null>,
  dimensions: unknown[] = [],
) => ({
  aggregationPeriod: 'DAILY',
  startTime: day(...at),
  dimensions,
  metrics: Object.entries(metrics).map(([metric, value]) => ({
    metric,
    ...(value === null ? {} : { decimalValue: { value } }),
  })),
});

// -------------------------------------------------------------------------------------------------- listing

export const edit = `${about}/edits/1234`;
export const opened = call('POST', `${about}/edits`, {}, { id: '1234', expiryTimeSeconds: '1799748000' });
export const givenUp = empty('DELETE', edit);
export const english = {
  language: 'en-US',
  title: 'Pad',
  shortDescription: 'Write beside every page you read',
  fullDescription: 'Pad keeps a page of your own beside each page of a document.',
  video: 'https://www.youtube.com/watch?v=abcdefghijk',
};
export const listings = call('GET', `${edit}/listings`, null, {
  kind: 'androidpublisher#listingsListResponse',
  listings: [english, { language: 'de-DE', title: 'Pad' }],
});
export const details = call('GET', `${edit}/details`, null, {
  defaultLanguage: 'en-US',
  contactEmail: 'person@example.com',
});
export const imagesOf = (type: string, images: unknown[]) =>
  call('GET', `${edit}/listings/en-US/${type}`, null, { images });
export const image = (id: string, sha256: string) => ({
  id,
  url: `https://play-lh.googleusercontent.com/${id}`,
  sha1: 'da39a3ee',
  sha256,
});
export const uploaded = (type: string, query: string, size: number, id: string) =>
  call('POST', `${uploads}/edits/1234/listings/en-US/${type}?${query}`, `[${size} bytes]`, {
    image: image(id, 'f0'),
  });
export const commitUrl = `${edit}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`;
export const committed = call('POST', commitUrl, null, { id: '1234', expiryTimeSeconds: '1799748000' });
export const inReview = refusal(
  400,
  'You already have changes in review. Cancel this review or wait for it to complete before you try again. See https://developers.google.com/android-publisher/api-ref/rest/v3/applications.tracks.releases',
  'FAILED_PRECONDITION',
  [
    {
      '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
      reason: 'CHANGES_ALREADY_IN_REVIEW',
      domain: 'googleapis.com',
      metadata: { editId: '1234', method: 'edits.commit', service: 'androidpublisher.googleapis.com' },
    },
  ],
);
export { performance };
