/**
 * What Google answers, written from its documentation with values that were made up: nobody could record a
 * real account yet. Tokens are hidden, as in every recording.
 */
import type { Exchange } from '../src/core/exchange.ts';
import type { Recording } from '../src/core/recording.ts';

export const hidden = '[hidden]';
export const at = 'Tue, 12 Jan 2027 09:00:00 GMT';

type Call = [method: 'GET' | 'POST', url: string, body: unknown, json: unknown, status?: number];

const exchangeOf = ([method, url, body, json, status = 200]: Call): Exchange => ({
  request: { method, url, ...(body === null ? {} : { body }) },
  response: { status, headers: { 'content-type': 'application/json; charset=UTF-8', date: at }, json },
});

export const written =
  (provider: string, source: string) =>
  (name: string, ...calls: Call[]): Recording => ({
    provider,
    name,
    origin: 'written',
    recorded_at: null,
    source,
    exchanges: calls.map(exchangeOf),
  });

/** The consent of a person, and its renewal: the same for every reader of Google's. */
export const codeForTokens = (scope: string): Call => [
  'POST',
  'https://oauth2.googleapis.com/token',
  {
    grant_type: 'authorization_code',
    code: '4/0AbCode',
    redirect_uri: 'https://app.superseo.example/connections/callback',
    code_verifier: hidden,
    client_id: 'client-1.apps.googleusercontent.com',
    client_secret: hidden,
  },
  { access_token: hidden, expires_in: 3599, refresh_token: hidden, scope, token_type: 'Bearer' },
];
export const renewal = (scope: string): Call => [
  'POST',
  'https://oauth2.googleapis.com/token',
  {
    grant_type: 'refresh_token',
    refresh_token: hidden,
    client_id: 'client-1.apps.googleusercontent.com',
    client_secret: hidden,
  },
  { access_token: hidden, expires_in: 3599, scope, token_type: 'Bearer' },
];
export const accountToken: Call = [
  'POST',
  'https://oauth2.googleapis.com/token',
  { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: hidden },
  { access_token: hidden, expires_in: 3600, token_type: 'Bearer' },
];

/** Whose account it is. With `openid` alone Google says nothing else of a person but a picture. */
export const accountId = '104729104729104729104';
export const whose: Call = [
  'GET',
  'https://openidconnect.googleapis.com/v1/userinfo',
  null,
  { sub: accountId, picture: 'https://lh3.googleusercontent.com/a/default-user' },
];

export const recorded = written(
  'google_search_console',
  'https://developers.google.com/webmaster-tools/v1 and its discovery document of 2026-12-16',
);

const api = 'https://searchconsole.googleapis.com';
export const site = 'sc-domain:codonic.dev';
const ofSite = `${api}/webmasters/v3/sites/sc-domain%3Acodonic.dev`;

export const sites: Call = [
  'GET',
  `${api}/webmasters/v3/sites`,
  null,
  {
    siteEntry: [
      { siteUrl: 'https://www.hopsesh.example/', permissionLevel: 'siteFullUser' },
      { siteUrl: site, permissionLevel: 'siteOwner' },
      { siteUrl: 'https://old.codonic.dev/', permissionLevel: 'siteUnverifiedUser' },
      {
        siteUrl: 'sc-creator-profile:youtube.com/channel/1',
        permissionLevel: 'siteOwner',
        platformProperty: {},
      },
    ],
  },
];

export const query = (asked: Record<string, unknown>, json: unknown, status?: number): Call => [
  'POST',
  `${ofSite}/searchAnalytics/query`,
  { type: 'web', scope: 'overall', dataState: 'all', rowLimit: 25_000, startRow: 0, ...asked },
  json,
  status,
];
export const row = (keys: string[], clicks: number, impressions: number, position?: number) => ({
  keys,
  clicks,
  impressions,
  ctr: clicks / impressions,
  ...(position === undefined ? {} : { position }),
});
export const oneDay = (day: string, json: unknown, more: Record<string, unknown> = {}) =>
  query({ startDate: day, endDate: day, dimensions: ['date'], ...more }, json);

export const inspection = (url: string, json: unknown, status?: number): Call => [
  'POST',
  `${api}/v1/urlInspection/index:inspect`,
  { inspectionUrl: url, siteUrl: site, languageCode: 'en-US' },
  json,
  status,
];
export const indexed = (url: string) => ({
  inspectionResult: {
    inspectionResultLink:
      'https://search.google.com/search-console/inspect?resource_id=sc-domain:codonic.dev',
    indexStatusResult: {
      verdict: 'PASS',
      coverageState: 'Submitted and indexed',
      robotsTxtState: 'ALLOWED',
      indexingState: 'INDEXING_ALLOWED',
      lastCrawlTime: '2027-01-10T04:12:55Z',
      pageFetchState: 'SUCCESSFUL',
      googleCanonical: url,
      userCanonical: url,
      sitemap: ['https://codonic.dev/sitemap.xml'],
      referringUrls: ['https://codonic.dev/'],
      crawledAs: 'MOBILE',
    },
  },
});

export const sitemapsOf = (index: string | null, json: unknown): Call => [
  'GET',
  `${ofSite}/sitemaps${index === null ? '' : `?sitemapIndex=${encodeURIComponent(index)}`}`,
  null,
  json,
];
export const sitemapEntry = (path: string, more: Record<string, unknown> = {}) => ({
  path,
  lastSubmitted: '2026-12-01T08:00:00.000Z',
  isPending: false,
  isSitemapsIndex: false,
  type: 'sitemap',
  lastDownloaded: '2027-01-11T02:30:12.512Z',
  warnings: '0',
  errors: '0',
  contents: [{ type: 'web', submitted: '42', indexed: '0' }],
  ...more,
});
