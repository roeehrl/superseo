/** Answers of X, written from its documentation, with an account that does not exist. */
import type { Exchange } from '../src/core/exchange.ts';
import type { Recording } from '../src/core/recording.ts';

export const api = 'https://api.x.com/2';
export const me = '1583098204817682433';
export const maker = '2244994945';

export const fields =
  'author_id,conversation_id,created_at,entities,in_reply_to_user_id,lang,note_tweet,public_metrics,referenced_tweets';
export const userFields = 'created_at,description,protected,public_metrics,verified';
export const ownUserFields = 'created_at,description,protected,public_metrics,subscription_type,verified';

/** Each id holds the moment it was made at. */
export const ids = {
  own: '2142637655454646273',
  asked: '2142894346859446273',
  answered: '2142901896606646273',
  old: '2123717988971446273',
  sent: '2142909446353846273',
};

export const recording = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'x',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.x.com/x-api and https://docs.x.com/fundamentals/authentication, December 2026',
  exchanges,
});

const query = (given: Record<string, string | number>) => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(given)) params.append(name, String(value));
  return Object.keys(given).length === 0 ? '' : `?${params}`;
};

export const got = (
  path: string,
  given: Record<string, string | number>,
  json: unknown,
  { status = 200, headers = {} }: { status?: number; headers?: Record<string, string> } = {},
): Exchange => ({
  request: { method: 'GET', url: `${api}${path}${query(given)}` },
  response: { status, headers: { 'content-type': 'application/json', ...headers }, json },
});

export const sent = (path: string, body: unknown, json: unknown, status = 200): Exchange => ({
  request: { method: 'POST', url: `${api}${path}`, body },
  response: { status, headers: { 'content-type': 'application/json' }, json },
});

export const problem = (name: string, title: string, detail: string, status: number) => ({
  type: `https://api.x.com/2/problems/${name}`,
  title,
  detail,
  status,
});

const metrics = (like_count: number, reply_count: number, impression_count: number) => ({
  retweet_count: 2,
  reply_count,
  like_count,
  quote_count: 1,
  bookmark_count: 3,
  impression_count,
});

export const ownPost = {
  id: ids.own,
  text: 'Pad 1.4 keeps your notes beside the page. https://t.co/ab12',
  created_at: '2027-01-11T15:00:00.000Z',
  author_id: me,
  conversation_id: ids.own,
  lang: 'en',
  entities: {
    urls: [{ start: 42, end: 59, url: 'https://t.co/ab12', expanded_url: 'https://pad.codonic.example/1-4' }],
  },
  public_metrics: metrics(14, 1, 903),
};
export const question = {
  id: ids.asked,
  text: 'Which app keeps notes beside a web page &amp; syncs them?',
  created_at: '2027-01-12T08:00:00.000Z',
  author_id: maker,
  conversation_id: ids.asked,
  lang: 'en',
  public_metrics: metrics(5, 2, 120),
};
export const answer = {
  id: ids.answered,
  text: '@codonic_pad Does it work offline?',
  created_at: '2027-01-12T08:30:00.000Z',
  author_id: maker,
  conversation_id: ids.own,
  in_reply_to_user_id: me,
  lang: 'en',
  referenced_tweets: [{ type: 'replied_to', id: ids.own }],
  public_metrics: metrics(0, 0, 11),
};
export const janes = {
  id: maker,
  username: 'jane_reads',
  name: 'Jane Bloggs',
  created_at: '2013-12-14T04:35:55.000Z',
  description: 'Reads too much',
  protected: false,
  verified: false,
  public_metrics: { followers_count: 412, following_count: 180, tweet_count: 3021, listed_count: 4 },
};
export const account = {
  id: me,
  username: 'codonic_pad',
  name: 'Codonic Pad',
  created_at: '2022-10-20T14:00:00.000Z',
  description: 'Notes beside every page',
  protected: false,
  verified: true,
  subscription_type: 'None',
  public_metrics: { followers_count: 1204, following_count: 96, tweet_count: 340, listed_count: 9 },
};

export const meta = (result_count: number, more: Record<string, unknown> = {}) => ({ result_count, ...more });
export const whoAmI = got('/users/me', { 'user.fields': ownUserFields }, { data: account });
/** The dollars that are left, as X answers them. */
export const credit = (total_balance: number) =>
  got(
    '/usage/credits',
    {},
    { data: { total_balance, prepaid_balance: total_balance, free_balance: 0, free_grants: [] } },
  );
/** The tokens of an answer are taken out of a recording by their names. */
export const tokens = (scope: string) => ({
  token_type: 'bearer',
  expires_in: 7200,
  access_token: '[hidden]',
  refresh_token: '[hidden]',
  scope,
});
