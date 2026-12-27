/** Answers of Bluesky, written from its documentation and its lexicons, with made-up accounts and texts. */
import type { Exchange } from '../src/core/exchange.ts';
import type { Recording } from '../src/core/recording.ts';

export const server = 'https://bsky.social/xrpc';
export const publicIndex = 'https://public.api.bsky.app/xrpc';

export const mina = { did: 'did:plc:mina2222222222222222222', handle: 'mina.bsky.social' };
export const omar = { did: 'did:plc:omar3333333333333333333', handle: 'omar.example' };
export const password = 'abcd-efgh-2345-wxyz';
export const credential = {
  ...mina,
  app_password: password,
  access_token: 'made-up-access-token-of-mina',
  refresh_token: 'made-up-refresh-token-of-mina',
};

type Query = Readonly<Record<string, string | number | readonly string[]>>;
interface Told {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
}

function exchange(
  method: string,
  address: string,
  query: Query,
  body: unknown,
  json: unknown,
  { status = 200, headers = {} }: Told,
): Exchange {
  const url = new URL(address);
  for (const [name, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) url.searchParams.append(name, String(item));
  }
  return {
    request: { method, url: url.href, ...(body === null ? {} : { body }) },
    response: {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
      ...(json === null ? {} : { json }),
    },
  };
}
export const get = (method: string, query: Query, json: unknown, told: Told = {}) =>
  exchange('GET', `${server}/${method}`, query, null, json, told);
export const getPublic = (method: string, query: Query, json: unknown, told: Told = {}) =>
  exchange('GET', `${publicIndex}/${method}`, query, null, json, told);
export const send = (method: string, body: unknown, json: unknown, told: Told = {}) =>
  exchange('POST', `${server}/${method}`, {}, body, json, told);

export const recorded = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'bluesky',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.bsky.app/docs/category/http-reference',
  exchanges,
});

export const uri = (who: { did: string }, key: string) => `at://${who.did}/app.bsky.feed.post/${key}`;
const cid = (key: string) => `bafyreimadeup${key}`;
export const ref = (who: { did: string }, key: string) => ({ uri: uri(who, key), cid: cid(key) });

export interface Written {
  readonly text: string;
  readonly at: string;
  readonly record?: Readonly<Record<string, unknown>>;
  readonly view?: Readonly<Record<string, unknown>>;
}
/** A post as Bluesky's index shows it. */
export const view = (who: typeof mina, key: string, { text, at, record = {}, view: more = {} }: Written) => ({
  ...ref(who, key),
  author: {
    ...who,
    displayName: who.handle.split('.')[0],
    avatar: `https://cdn.bsky.app/img/avatar/plain/${who.did}/made-up`,
    labels: [],
    createdAt: '2024-03-01T08:00:00.000Z',
  },
  record: { $type: 'app.bsky.feed.post', createdAt: at, langs: ['en'], text, ...record },
  bookmarkCount: 0,
  replyCount: 2,
  repostCount: 1,
  likeCount: 9,
  quoteCount: 0,
  indexedAt: at,
  labels: [],
  ...more,
});

/** The same as the connector answers it. */
export const answered = (
  who: typeof mina,
  key: string,
  { text, at }: Written,
  more: Readonly<Record<string, unknown>> = {},
) => ({
  ref: uri(who, key),
  url: `https://bsky.app/profile/${who.handle}/post/${key}`,
  conversation_ref: uri(who, key),
  in_reply_to: null,
  author: {
    ref: who.did,
    handle: who.handle,
    name: who.handle.split('.')[0],
    url: `https://bsky.app/profile/${who.handle}`,
  },
  text,
  languages: ['en'],
  posted_at: at,
  edited_at: null,
  links: [],
  tags: [],
  replies: 2,
  reposts: 1,
  likes: 9,
  quotes: 0,
  can_reply: true,
  labels: [],
  ...more,
});

export const session = (more: Readonly<Record<string, unknown>> = {}) => ({
  ...mina,
  accessJwt: '[hidden]',
  refreshJwt: '[hidden]',
  active: true,
  ...more,
});
export const wrongPassword = { error: 'AuthenticationRequired', message: 'Invalid identifier or password' };
