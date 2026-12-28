/** Answers of a Mastodon server, written from its documentation, with made-up accounts and texts. */
import type { Exchange } from '../src/core/exchange.ts';
import type { Recording } from '../src/core/recording.ts';

export const host = 'social.example';
export const credential = { access_token: 'made-up-token-of-mina-4711' };
export const app = { client_id: 'made-up-client-id', client_secret: 'made-up-client-secret-0815' };

type Query = Readonly<Record<string, string | number | boolean | readonly string[]>>;
interface Told {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
}

function exchange(
  method: string,
  path: string,
  query: Query,
  body: unknown,
  json: unknown,
  { status = 200, headers = {} }: Told,
): Exchange {
  const url = new URL(`https://${host}${path}`);
  for (const [name, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) url.searchParams.append(name, String(item));
  }
  return {
    request: { method, url: url.href, ...(body === null ? {} : { body }) },
    response: {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
      json,
    },
  };
}
export const get = (path: string, query: Query, json: unknown, told: Told = {}) =>
  exchange('GET', path, query, null, json, told);
export const send = (path: string, body: unknown, json: unknown, told: Told = {}) =>
  exchange('POST', path, {}, body, json, told);
/** The page after this one, as Mastodon says it. */
export const next = (path: string, max_id: string) => ({
  headers: {
    link: `<https://${host}${path}?max_id=${max_id}>; rel="next", <https://${host}${path}?min_id=9>; rel="prev"`,
  },
});

export const recorded = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'mastodon',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.joinmastodon.org/methods/',
  exchanges,
});

export const mina = {
  id: '101',
  username: 'mina',
  acct: 'mina',
  display_name: 'Mina',
  locked: false,
  bot: false,
  created_at: '2023-05-02T00:00:00.000Z',
  note: '<p>I make Codonic</p>',
  url: `https://${host}/@mina`,
  followers_count: 230,
  following_count: 88,
  statuses_count: 412,
  last_status_at: '2027-01-12',
};
export const omar = {
  ...mina,
  id: '202',
  username: 'omar',
  acct: 'omar@example.com',
  display_name: '',
  url: 'https://example.com/@omar',
};

export interface Written {
  readonly content: string;
  readonly at: string;
  readonly more?: Readonly<Record<string, unknown>>;
}
export const status = (who: typeof mina, id: string, { content, at, more = {} }: Written) => ({
  id,
  created_at: at,
  in_reply_to_id: null as string | null,
  in_reply_to_account_id: null,
  sensitive: false,
  spoiler_text: '',
  visibility: 'public',
  language: 'en',
  uri: `https://${host}/users/${who.username}/statuses/${id}`,
  url: `https://${host}/@${who.username}/${id}`,
  replies_count: 1,
  reblogs_count: 2,
  favourites_count: 3,
  quotes_count: 0,
  edited_at: null,
  content,
  reblog: null,
  account: who,
  media_attachments: [],
  mentions: [],
  tags: [],
  emojis: [],
  card: null,
  poll: null,
  ...more,
});

/** The same as the connector answers it. */
export const answered = (
  who: typeof mina,
  id: string,
  text: string,
  at: string,
  more: Readonly<Record<string, unknown>> = {},
) => ({
  ref: id,
  url: `https://${host}/@${who.username}/${id}`,
  conversation_ref: id,
  in_reply_to: null,
  author: {
    ref: who.id,
    handle: who.acct.includes('@') ? who.acct : `${who.acct}@${host}`,
    name: who.display_name || null,
    url: who.url,
    is_bot: false,
    is_limited: false,
  },
  text,
  content_note: '',
  languages: ['en'],
  visibility: 'public',
  posted_at: at,
  edited_at: null,
  links: [],
  tags: [],
  replies: 1,
  reposts: 2,
  likes: 3,
  quotes: 0,
  ...more,
});
