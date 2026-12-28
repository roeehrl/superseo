import { describeConnector } from '../src/core/suite.ts';
import { consentConnector, keyConnector, post, recorded } from './sample.ts';

const api = 'https://api.sample.example';

describeConnector(keyConnector, {
  credential: { account_id: 'account-1', api_key: 'marker-api-key-1' },
  check: {
    recording: recorded('x', 'a good key', [
      'GET',
      `${api}/me`,
      null,
      200,
      { name: 'Codonic', may_write: true },
    ]),
    works: ['posts.read', 'posts.write'],
  },
  connect: {
    given: { account_id: 'account-1', api_key: 'marker-api-key-1' },
    recording: recorded('x', 'who the key is', ['GET', `${api}/me`, null, 200, { name: 'Codonic' }]),
    grant: { external_id: 'account-1', external_name: 'Codonic', can_write: false },
  },
  reads: {
    search: {
      args: { words: 'seo' },
      recording: recorded(
        'x',
        'two pages',
        ['GET', `${api}/search?q=seo`, null, 200, { posts: [post('1'), post('2')], next: 'p2' }],
        ['GET', `${api}/search?page=p2&q=seo`, null, 200, { posts: [post('3', 'More', null)], next: null }],
      ),
      answer: [post('1'), post('2'), post('3', 'More', null)],
      needs: ['posts', 'posts.0.id', 'posts.0.likes', 'next'],
    },
  },
  writes: {
    post: {
      args: { text: 'Hello' },
      recording: recorded('x', 'a post', ['POST', `${api}/posts`, { text: 'Hello' }, 201, { id: 'p1' }]),
      answer: { id: 'p1' },
    },
    reply: {
      args: { to: '9', text: 'Yes' },
      recording: recorded('x', 'a reply', [
        'POST',
        `${api}/replies`,
        { to: '9', text: 'Yes' },
        201,
        { id: 'r1' },
      ]),
      answer: { id: 'r1' },
      found: recorded('x', 'it is there', [
        'GET',
        `${api}/posts/9/replies`,
        null,
        200,
        { mine: [{ id: 'r1', text: 'Yes' }] },
      ]),
      not_found: recorded('x', 'it is not there', ['GET', `${api}/posts/9/replies`, null, 200, { mine: [] }]),
    },
    like: {
      args: { id: '9' },
      recording: recorded('x', 'a like', ['PUT', `${api}/likes/9`, { id: '9' }, 200, { id: '9' }]),
      answer: { id: '9' },
    },
  },
});

const social = 'https://social.example';
const token = (access: string, refresh: string) => ({
  access_token: access,
  refresh_token: refresh,
  expires_in: 7200,
  scope: 'read write:statuses',
});
// A recording holds no token, so what stands in its place is what the adapter gets.
const hidden = '[hidden]';

describeConnector(consentConnector, {
  credential: { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' },
  app: { client_id: 'client-1', client_secret: 'marker-client-secret' },
  connection: { host: 'social.example' },
  now: '2027-01-12T09:00:00Z',
  check: {
    recording: recorded('mastodon', 'a good token', [
      'GET',
      `${social}/api/v1/accounts/verify_credentials`,
      null,
      200,
      { id: '7', acct: 'dana' },
    ]),
    works: ['posts.read'],
  },
  connect: {
    given: { code: 'the-code' },
    keep: { verifier: 'the-verifier' },
    recording: recorded(
      'mastodon',
      'a consent',
      [
        'POST',
        `${social}/oauth/token`,
        {
          grant_type: 'authorization_code',
          code: 'the-code',
          redirect_uri: 'https://app.superseo.example/connections/callback',
          code_verifier: hidden,
          client_id: 'client-1',
          client_secret: hidden,
        },
        200,
        token(hidden, hidden),
      ],
      ['GET', `${social}/api/v1/accounts/verify_credentials`, null, 200, { id: '7', acct: 'dana' }],
    ),
    grant: {
      external_id: '7',
      external_name: '@dana@social.example',
      expires_at: new Date('2027-01-12T11:00:00Z'),
      can_write: true,
      scopes: ['read', 'write:statuses'],
    },
  },
  renew: {
    recording: recorded('mastodon', 'a renewal', [
      'POST',
      `${social}/oauth/token`,
      { grant_type: 'refresh_token', refresh_token: hidden, client_id: 'client-1', client_secret: hidden },
      200,
      token(hidden, hidden),
    ]),
    renewal: { expires_at: new Date('2027-01-12T11:00:00Z') },
  },
  reads: {
    timeline: {
      args: { tag: 'seo' },
      recording: recorded('mastodon', 'a tag', [
        'GET',
        `${social}/api/v1/timelines/tag/seo`,
        null,
        200,
        [{ id: '1' }],
      ]),
      answer: [{ id: '1' }],
      needs: ['0.id'],
    },
  },
  writes: {},
});
