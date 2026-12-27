/**
 * What App Store Connect answers, written from Apple's documentation of the API 4.6.1 with invented apps, ids
 * and numbers. Nobody recorded them from an account yet.
 */
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { Recording } from '../src/core/recording.ts';

const documentation = 'https://developer.apple.com/documentation/appstoreconnectapi';
const origin = 'https://api.appstoreconnect.apple.com';
type Exchanged = Recording['exchanges'][number];
type Query = Readonly<Record<string, string | number>>;

export const recording = (name: string, ...exchanges: Exchanged[]): Recording => ({
  provider: 'app_store_connect',
  name,
  origin: 'written',
  recorded_at: null,
  source: documentation,
  exchanges,
});

const address = (base: string, query: Query) => {
  const url = new URL(base);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  return url.href;
};
const json = { 'content-type': 'application/json' };
export const quota = (left: number) => ({ 'x-rate-limit': `user-hour-lim:3500;user-hour-rem:${left};` });

/** A record, or a page of a list with the cursor of the next one. */
export const get = (
  path: string,
  query: Query,
  data: unknown,
  more: { included?: unknown[]; next?: string; headers?: Record<string, string> } = {},
): Exchanged => ({
  request: { method: 'GET', url: address(`${origin}${path}`, query) },
  response: {
    status: 200,
    headers: { ...json, ...more.headers },
    json: {
      data,
      ...(more.included === undefined ? {} : { included: more.included }),
      links: {
        self: `${origin}${path}`,
        ...(more.next === undefined
          ? {}
          : { next: address(`${origin}${path}`, { ...query, cursor: more.next }) }),
      },
    },
  },
});
export const list = (
  path: string,
  query: Query,
  data: unknown[],
  more: Parameters<typeof get>[3] = {},
): Exchanged => get(path, { limit: 200, ...query }, data, more);

export const send = (method: 'POST' | 'PATCH', path: string, body: unknown, data: unknown): Exchanged => ({
  request: { method, url: `${origin}${path}`, body },
  response: { status: method === 'POST' ? 201 : 200, headers: json, json: { data, links: {} } },
});
export const remove = (path: string): Exchanged => ({
  request: { method: 'DELETE', url: `${origin}${path}` },
  response: { status: 204, headers: {} },
});
export const failed = (
  path: string,
  status: number,
  error: Record<string, unknown>,
  headers: Record<string, string> = {},
): Exchanged => ({
  request: { method: 'GET', url: `${origin}${path}` },
  response: {
    status,
    headers: { ...json, ...headers },
    json: { errors: [{ id: '8f5b7f0e', status: String(status), ...error }] },
  },
});

export const item = (type: string, id: string, attributes: object, relationships?: object) => ({
  type,
  id,
  attributes,
  ...(relationships === undefined ? {} : { relationships }),
});
export const to = (type: string, id: string) => ({ data: { type, id } });
export const many = (type: string, ...ids: string[]) => ({ data: ids.map((id) => ({ type, id })) });

// ------------------------------------------------------------------------------------------------- the app

export const app = '6740000001';
export const otherApp = '6740000002';
const appItem = (id: string, name: string) =>
  item('apps', id, {
    name,
    bundleId: `example.shop.${name.toLowerCase()}`,
    sku: name.toUpperCase(),
    primaryLocale: 'en-US',
  });
export const library = () =>
  get(`/v1/apps/${app}/assetLibrary`, {}, { type: 'appAssetLibraries', id: 'library-1' });
export const appsList = () =>
  list('/v1/apps', { sort: 'name' }, [appItem(app, 'Pad'), appItem(otherApp, 'Sketch')]);

export const lookup = (territory: string, results: unknown[]): Exchanged => ({
  request: {
    method: 'GET',
    url: address('https://itunes.apple.com/lookup', { id: app, country: territory.toLowerCase() }),
  },
  response: {
    status: 200,
    headers: { 'content-type': 'text/javascript; charset=utf-8' },
    json: { resultCount: results.length, results },
  },
});
export const shown = {
  trackName: 'Pad',
  version: '2.3',
  averageUserRating: 4.6,
  userRatingCount: 212,
  averageUserRatingForCurrentVersion: 4.7,
  userRatingCountForCurrentVersion: 31,
};

// ------------------------------------------------------------------------------------------------- reports

export const reportRequest = (id: string, stopped: boolean) =>
  item('analyticsReportRequests', id, { accessType: 'ONGOING', stoppedDueToInactivity: stopped });
export const requestsOf = (id: string, ...requests: unknown[]) =>
  list(`/v1/apps/${id}/analyticsReportRequests`, { 'filter[accessType]': 'ONGOING' }, requests);

const storage = 'https://asc-reports-example.s3.us-west-2.amazonaws.com';
/** One part of a file: its record, and the file itself behind an address that ends after minutes. */
export function segment(id: string, table: readonly (readonly (string | number)[])[], sum?: string) {
  const text = `${table.map((row) => row.join('\t')).join('\n')}\n`;
  const file = gzipSync(text);
  const url = `${storage}/${id}.txt.gz?X-Amz-Date=20270112T090000Z&X-Amz-Expires=300`;
  const record = item('analyticsReportSegments', id, {
    checksum: sum ?? createHash('md5').update(file).digest('hex'),
    sizeInBytes: file.length,
    url,
  });
  const answer: Exchanged = {
    request: { method: 'GET', url },
    response: {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
      base64: file.toString('base64'),
    },
  };
  const ended: Exchanged = {
    request: { method: 'GET', url },
    response: {
      status: 403,
      headers: { 'content-type': 'application/xml' },
      text: '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>',
    },
  };
  return { record, answer, ended };
}
