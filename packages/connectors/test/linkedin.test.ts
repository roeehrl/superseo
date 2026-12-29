import type { RatePort } from '@superseo/api-contract/ports';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import { readTarget } from '../src/providers/linkedin/address.ts';
import connector from '../src/providers/linkedin/index.ts';
import { toLittle } from '../src/providers/linkedin/little.ts';

const app = { client_id: 'superseo-linkedin', client_secret: 'made-up-app-secret' };
const credential = { access_token: 'made-up-access-token', refresh_token: 'made-up-refresh-token' };
const connection = { external_id: '782bbtaQ', scopes: ['openid', 'w_member_social'] };
const redirect_uri = 'https://app.superseo.example/connections/callback';
const json = { 'content-type': 'application/json' };
const rest = 'https://api.linkedin.com/rest';

const recording = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'linkedin',
  name,
  origin: 'written',
  recorded_at: null,
  source:
    'https://learn.microsoft.com/en-us/linkedin/shared/authentication and /linkedin/marketing/community-management/shares, version 202611',
  exchanges,
});

const member = (more: Record<string, unknown> = {}): Exchange => ({
  request: { method: 'GET', url: 'https://api.linkedin.com/v2/userinfo' },
  response: { status: 200, headers: json, json: { sub: '782bbtaQ', ...more } },
});
const tokens = (body: Record<string, string>, more: Record<string, unknown> = {}): Exchange => ({
  request: {
    method: 'POST',
    url: 'https://www.linkedin.com/oauth/v2/accessToken',
    body: { ...body, client_id: app.client_id, client_secret: '[hidden]' },
  },
  response: {
    status: 200,
    headers: json,
    json: { access_token: '[hidden]', expires_in: 5_184_000, scope: 'openid,w_member_social', ...more },
  },
});
const withCode = { grant_type: 'authorization_code', code: 'AQTQ-made-up', redirect_uri };
const renewable = { refresh_token: '[hidden]', refresh_token_expires_in: 31_536_000 };

const postBody = (commentary: string, more: Record<string, unknown> = {}) => ({
  author: 'urn:li:person:782bbtaQ',
  commentary,
  visibility: 'PUBLIC',
  distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
  lifecycleState: 'PUBLISHED',
  isReshareDisabledByAuthor: false,
  ...more,
});
const posted = (body: unknown, headers: Record<string, string> = { 'x-restli-id': share }): Exchange => ({
  request: { method: 'POST', url: `${rest}/posts`, body },
  response: { status: 201, headers, text: '' },
});
const share = 'urn:li:share:7284102958371635200';
const activity = 'urn:li:activity:7284102959012345856';
const comment = (path: string, body: unknown, object = activity): Exchange => ({
  request: { method: 'POST', url: `${rest}/socialActions/${path}/comments`, body },
  response: {
    status: 201,
    headers: { ...json, 'x-restli-id': '7284110000000000001' },
    json: {
      actor: 'urn:li:person:782bbtaQ',
      commentUrn: `urn:li:comment:(${object},7284110000000000001)`,
      created: { actor: 'urn:li:person:782bbtaQ', time: 1_799_744_400_000 },
      id: '7284110000000000001',
      message: { attributes: [], text: 'It does, since 1.4.' },
      object,
    },
  },
});

describeConnector(connector, {
  credential,
  app,
  connection,
  check: { recording: recording('the member', member()), works: ['posts.write'] },
  connect: {
    given: { code: 'AQTQ-made-up', state: 'the-state-of-this-consent' },
    recording: recording('a consent that ends', tokens(withCode), member()),
    grant: {
      credential: { access_token: '[hidden]', refresh_token: null },
      expires_at: null,
      ends_at: new Date('2027-03-13T09:00:00Z'),
      external_id: '782bbtaQ',
      external_name: 'LinkedIn member 782bbtaQ',
      scopes: ['openid', 'w_member_social'],
      can_write: true,
      resources: [],
    },
  },
  renew: {
    recording: recording(
      'a new token',
      tokens({ grant_type: 'refresh_token', refresh_token: '[hidden]' }, renewable),
    ),
    renewal: {
      credential: { access_token: '[hidden]', refresh_token: '[hidden]' },
      expires_at: new Date('2027-03-13T09:00:00Z'),
      ends_at: new Date('2028-01-12T09:00:00Z'),
    },
  },
  reads: {},
  writes: {
    send_post: {
      args: { text: 'Pad 1.4 is out (finally). #buildinpublic' },
      recording: recording(
        'a post',
        posted(postBody('Pad 1.4 is out \\(finally\\). {hashtag|\\#|buildinpublic}')),
      ),
      answer: { id: share, url: `https://www.linkedin.com/feed/update/${share}/` },
    },
    send_reply: {
      args: {
        post_url:
          'https://www.linkedin.com/posts/jane-bloggs_notes-activity-7284102959012345856-Ab3d?utm_source=share',
        text: 'It does, since 1.4.',
      },
      recording: recording(
        'an answer to a post',
        comment('urn%3Ali%3Aactivity%3A7284102959012345856', {
          actor: 'urn:li:person:782bbtaQ',
          object: activity,
          message: { text: 'It does, since 1.4.' },
        }),
      ),
      answer: {
        id: `urn:li:comment:(${activity},7284110000000000001)`,
        url: `https://www.linkedin.com/feed/update/${activity}/?commentUrn=urn%3Ali%3Acomment%3A(activity%3A7284102959012345856%2C7284110000000000001)`,
      },
    },
  },
});

interface Given {
  readonly keep?: Record<string, unknown>;
  readonly scopes?: string[];
  readonly app?: Record<string, string>;
  readonly rates?: RatePort;
  readonly id?: string;
}

function at(exchanges: Exchange[], given: Given = {}) {
  const clock = createTestClock();
  const played = replay({ name: 'a test', exchanges });
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: given.rates ?? { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    {
      orgId: 'a0000000-0000-4000-8000-000000000000',
      connection: {
        id: given.id ?? 'a0000000-0000-4000-8000-000000000001',
        host: '',
        external_name: 'LinkedIn member 782bbtaQ',
        can_write: true,
        granted_resources: [],
        selected_resources: [],
        ...connection,
        ...(given.scopes === undefined ? {} : { scopes: given.scopes }),
      },
      credential: given.keep ?? credential,
      app: given.app ?? app,
    },
  );
  const run = <R>(work: Promise<R>) => drive(clock, work);
  const refused = (work: Promise<unknown>) =>
    run(
      work.then(
        () => null,
        (error: unknown) => error,
      ),
    );
  return { context, played, run, refused };
}

describe('the consent of LinkedIn', () => {
  test('asks for the member and for posts in their name, and for nothing more', async () => {
    const { context } = at([]);
    const { url, keep } = await connector.connect.start(context, {
      redirect_uri,
      state: 'state-1',
      can_write: true,
    });
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      response_type: 'code',
      client_id: app.client_id,
      redirect_uri,
      state: 'state-1',
      scope: 'openid profile email w_member_social',
    });
    expect(keep).toEqual({});
  });

  test('is renewed where LinkedIn gives the means', async () => {
    const { context, run } = at([tokens(withCode, renewable), member({ name: 'Jane Bloggs' })]);
    const grant = await run(
      connector.connect.finish(context, { params: { code: 'AQTQ-made-up' }, redirect_uri }),
    );
    expect(grant).toMatchObject({
      expires_at: new Date('2027-03-13T09:00:00Z'),
      ends_at: new Date('2028-01-12T09:00:00Z'),
      external_name: 'Jane Bloggs',
    });
  });

  test('says so when the member said no, or gave no leave to post', async () => {
    const no = at([]);
    const params = { error: 'user_cancelled_authorize', error_description: 'The user cancelled' };
    expect(await no.refused(connector.connect.finish(no.context, { params, redirect_uri }))).toMatchObject({
      kind: 'forbidden',
      code: 'user_cancelled_authorize',
    });
    const less = at([tokens(withCode, { scope: 'openid' }), member()]);
    expect(
      await less.run(
        connector.connect.finish(less.context, { params: { code: 'AQTQ-made-up' }, redirect_uri }),
      ),
    ).toMatchObject({ can_write: false, scopes: ['openid'] });
  });

  test('cannot be renewed without a refresh token', async () => {
    const { context, refused } = at([], { keep: { access_token: 'made-up', refresh_token: null } });
    expect(await refused(connector.renew(context, { ends_at: null }))).toMatchObject({
      kind: 'credential_refused',
    });
  });
});

describe('the comments of LinkedIn', () => {
  const comments = 'w_member_social_feed';
  const check = async (scopes: string[]) => {
    const { context, run } = at([member()], { scopes });
    return (await run(connector.check(context))).capabilities;
  };

  test('are not said to work by the scope of the posts alone', async () => {
    expect(await check(['openid', 'w_member_social'])).toEqual({ 'posts.write': { state: 'works' } });
    expect(await check(['openid', 'w_member_social', comments])).toEqual({
      'posts.write': { state: 'works' },
      'replies.write': { state: 'works' },
    });
    expect(await check(['openid'])).toMatchObject({
      'posts.write': { state: 'refused' },
      'replies.write': { state: 'refused' },
    });
  });

  test('are asked for once the app of the platform has their scope', async () => {
    const { context } = at([], { app: { ...app, more_scopes: comments } });
    const given = { redirect_uri, state: 'state-1', can_write: true };
    const { url } = await connector.connect.start(context, given);
    expect(new URL(url).searchParams.get('scope')).toBe(`openid profile email w_member_social ${comments}`);
  });
});

describe('the quota of LinkedIn', () => {
  /** A bucket for each caller, as the real port keeps them. The clock stands still. */
  const buckets = () => {
    const left = new Map<string, number>();
    const rates: RatePort = {
      take: async ({ name, amount, burst = amount }, who) => {
        const key = `${name} ${who}`;
        const now = left.get(key) ?? burst;
        if (now < 1) return { ok: false, retry_at: new Date('2027-01-13T09:00:00Z') };
        left.set(key, now - 1);
        return { ok: true };
      },
    };
    return rates;
  };
  const connected = (id: number) => `a0000000-0000-4000-8000-${String(id).padStart(12, '0')}`;

  test('is not used up by the checks of many members', async () => {
    const rates = buckets();
    for (let hour = 0; hour < 600; hour += 1) {
      const { context, run } = at([member()], { rates, id: connected(hour % 60) });
      await run(connector.check(context));
    }
    const { context, run } = at([posted(postBody('Hi'))], { rates, id: connected(1) });
    expect(
      await run(connector.writes.send_post.run(context, { text: 'Hi' }, { key: 'placement-1' })),
    ).toMatchObject({ id: share });
  });

  test('is held for each member, with room for the check of every hour', () => {
    const [own, whole] = connector.limits;
    expect(own.scope).toBe('connection');
    expect(own.amount + own.burst).toBeLessThanOrEqual(100);
    expect(own.amount).toBeGreaterThan(24);
    expect(whole.scope).toBe('app');
    // The hourly checks of a thousand members, and as many calls again.
    expect(whole.amount).toBeGreaterThan(2 * 24 * 1_000);
    expect(whole.amount + whole.burst).toBeLessThanOrEqual(100_000);
  });
});

test('a text that LinkedIn does not take is refused before it is approved', () => {
  const { send_post: post, send_reply: reply } = connector.writes;
  const post_url = `https://www.linkedin.com/feed/update/${activity}/`;
  expect(post.args.safeParse({ text: 'a'.repeat(3_000) }).success).toBe(true);
  expect(post.args.safeParse({ text: 'a'.repeat(3_001) }).success).toBe(false);
  expect(reply.args.safeParse({ post_url, text: 'a'.repeat(1_250) }).success).toBe(true);
  expect(reply.args.safeParse({ post_url, text: 'a'.repeat(1_251) }).success).toBe(false);
});

describe('what LinkedIn refuses', () => {
  const answering = async (status: number, body: unknown, headers: Record<string, string> = {}) => {
    const { context, refused } = at([
      { ...posted(postBody('Hi')), response: { status, headers: { ...json, ...headers }, json: body } },
    ]);
    return refused(connector.writes.send_post.run(context, { text: 'Hi' }, { key: 'placement-1' }));
  };

  test.each([
    ['credential_refused', 401, { status: 401, serviceErrorCode: 65601, message: 'The token was revoked' }],
    ['forbidden', 403, { status: 403, serviceErrorCode: 100, message: 'Not enough permissions' }],
    ['app_refused', 426, { status: 426, code: 'NONEXISTENT_VERSION', message: 'The version is not active' }],
    ['invalid', 422, { status: 422, message: 'Content is a duplicate of urn:li:share:1' }],
  ])('is told apart: %s for %i', async (kind, status, body) => {
    expect(await answering(status, body)).toMatchObject({ kind, happened: 'no' });
  });

  test('waits for the next day when the calls of this one are used up', async () => {
    const message = 'Resource level throttle limit for calls to this resource is reached.';
    const date = 'Tue, 12 Jan 2027 09:00:00 GMT';
    expect(await answering(429, { status: 429, message }, { date })).toMatchObject({
      kind: 'quota_spent',
      retry_at: new Date('2027-01-13T00:00:00Z'),
    });
  });

  test('tells an ended refresh token from a wrong request', async () => {
    const renewal = tokens({ grant_type: 'refresh_token', refresh_token: '[hidden]' });
    const refusing = (error: string, error_description: string) => {
      const { context, refused } = at([
        { ...renewal, response: { status: 400, headers: json, json: { error, error_description } } },
      ]);
      return refused(connector.renew(context, { ends_at: null }));
    };
    const ended = 'The provided authorization grant or refresh token is invalid, expired or revoked';
    expect(await refusing('invalid_request', ended)).toMatchObject({ kind: 'credential_refused' });
    expect(await refusing('invalid_request', 'A parameter is missing')).toMatchObject({ kind: 'invalid' });
    expect(await refusing('invalid_client', 'Client authentication failed')).toMatchObject({
      kind: 'app_refused',
    });
  });
});

describe('the posts of LinkedIn', () => {
  test('can show a page, with the title that was given', async () => {
    const article = { url: 'https://pad.codonic.example/1-4', title: 'Pad 1.4', description: 'Offline' };
    const { context, run, played } = at([
      posted(
        postBody('It is out', {
          content: { article: { source: article.url, title: 'Pad 1.4', description: 'Offline' } },
        }),
      ),
    ]);
    const args = connector.writes.send_post.args.parse({ text: 'It is out', article });
    expect(await run(connector.writes.send_post.run(context, args, { key: 'placement-1' }))).toMatchObject({
      id: share,
    });
    const [headers] = played.asked.map((asked) => asked.headers);
    expect(headers?.get('linkedin-version')).toBe('202611');
    expect(headers?.get('x-restli-protocol-version')).toBe('2.0.0');
    expect(headers?.get('authorization')).toBe('Bearer made-up-access-token');
  });

  test('are not taken for lost when LinkedIn does not name one', async () => {
    const { context, refused } = at([posted(postBody('Hi'), {})]);
    const error = await refused(
      connector.writes.send_post.run(context, { text: 'Hi' }, { key: 'placement-1' }),
    );
    expect(error).toMatchObject({ kind: 'unexpected_answer', happened: 'unknown' });
    expect(String(error)).toContain('x-restli-id');
  });

  test('keep the signs of a text, and its hashtags', () => {
    expect(toLittle('a_b [c] {d} *e* <f> g|h ~i @j \\k')).toBe(
      'a\\_b \\[c\\] \\{d\\} \\*e\\* \\<f\\> g\\|h \\~i \\@j \\\\k',
    );
    expect(toLittle('C# is #1, says #dev_tools and #naïve.')).toBe(
      'C\\# is \\#1, says {hashtag|\\#|dev\\_tools} and {hashtag|\\#|naïve}.',
    );
    expect(toLittle('https://a.example/x#part')).toBe('https://a.example/x\\#part');
  });
});

describe('an address of LinkedIn', () => {
  const comment = `urn:li:comment:(${activity},7284109999999999999)`;
  test.each([
    [`https://www.linkedin.com/feed/update/${activity}/`, { post: activity, comment: null }],
    ['https://de.linkedin.com/feed/update/urn%3Ali%3Ashare%3A71', { post: 'urn:li:share:71', comment: null }],
    [
      'https://www.linkedin.com/posts/jane_a-share-of-it-ugcPost-71-xY',
      { post: 'urn:li:ugcPost:71', comment: null },
    ],
    [
      `https://www.linkedin.com/feed/update/${activity}?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A7284102959012345856%2C7284109999999999999%29`,
      { post: activity, comment },
    ],
    [
      `https://www.linkedin.com/feed/update/urn:li:share:71?commentUrn=${encodeURIComponent(comment)}`,
      { post: activity, comment },
    ],
    ['https://www.linkedin.com/in/jane-bloggs/', null],
    ['https://www.linkedin.com/pulse/an-article-jane', null],
    ['https://linkedin.com.evil.example/feed/update/urn:li:activity:71', null],
    ['no address', null],
  ])('%s', (address, target) => {
    expect(readTarget(address)).toEqual(target);
  });

  test('of a comment is answered under it', async () => {
    const { context, run } = at([
      nested({
        actor: 'urn:li:person:782bbtaQ',
        object: activity,
        message: { text: 'Yes' },
        parentComment: comment,
      }),
    ]);
    const args = connector.writes.send_reply.args.parse({
      post_url: `https://www.linkedin.com/feed/update/${activity}?commentUrn=${encodeURIComponent(comment)}`,
      text: ' Yes ',
    });
    expect(await run(connector.writes.send_reply.run(context, args, { key: 'placement-1' }))).toMatchObject({
      id: `urn:li:comment:(${activity},7284110000000000001)`,
    });
  });

  test('of something else is refused before anything is sent', () => {
    expect(
      connector.writes.send_reply.args.safeParse({
        post_url: 'https://www.linkedin.com/in/jane/',
        text: 'Hi',
      }).success,
    ).toBe(false);
  });
});

function nested(body: unknown): Exchange {
  return comment(
    'urn%3Ali%3Acomment%3A%28urn%3Ali%3Aactivity%3A7284102959012345856%2C7284109999999999999%29',
    body,
  );
}
