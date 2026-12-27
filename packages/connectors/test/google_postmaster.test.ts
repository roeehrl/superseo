import { provider } from '@superseo/api-contract/manifest/providers';
import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic, people } from '@superseo/testing/world';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/google_postmaster/index.ts';
import { codeForTokens, hidden, renewal, written } from './google_search_console.recordings.ts';
import { createSetting, app as platformApp, status } from './setting.ts';

const recorded = written(
  'google_postmaster',
  'https://developers.google.com/workspace/gmail/postmaster and its discovery document v2 of 2026-12-21',
);
const base = 'https://www.googleapis.com/auth/';
const scope = `${base}postmaster.traffic.readonly`;
const granted = [scope, 'openid', `${base}userinfo.email`];
const credential = { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' };
const app = { client_id: 'client-1.apps.googleusercontent.com', client_secret: 'marker-secret-1' };

const date = (text: string) => {
  const [year, month, day] = text.split('-').map(Number);
  return { year, month, day };
};
const ask = (domain: string, from: string, to: string, json: unknown, more = {}, status?: number) =>
  [
    'POST',
    `https://gmailpostmastertools.googleapis.com/v2/domains/${domain}/domainStats:query`,
    {
      metricDefinitions: [{ name: 'spam_rate', baseMetric: { standardMetric: 'SPAM_RATE' } }],
      timeQuery: { dateRanges: { dateRanges: [{ start: date(from), end: date(to) }] } },
      aggregationGranularity: 'DAILY',
      pageSize: 200,
      ...more,
    },
    json,
    status,
  ] as Parameters<typeof recorded>[1];
const stat = (day: string, value: unknown) => ({
  name: `domains/mail.example.com/domainStats/${day}`,
  metric: 'spam_rate',
  date: date(day),
  value,
});
const denied = {
  error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' },
};
const noScope = {
  error: {
    code: 403,
    message: 'Request had insufficient authentication scopes.',
    status: 'PERMISSION_DENIED',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
        reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
        domain: 'googleapis.com',
      },
    ],
  },
};
const args = { domain: 'mail.example.com', from: '2027-01-05', to: '2027-01-11' };

describeConnector(connector, {
  credential,
  app,
  connection: { external_id: '1002003004', external_name: 'omar@example.com', can_write: false },
  check: {
    recording: recorded('a day of its own domain', ask('example.com', '2027-01-09', '2027-01-09', {})),
    works: ['spam_rate.read'],
  },
  connect: {
    given: { code: '4/0AbCode' },
    keep: { verifier: 'marker-verifier-1' },
    recording: recorded('a consent', codeForTokens(granted.join(' ')), [
      'GET',
      'https://openidconnect.googleapis.com/v1/userinfo',
      null,
      {
        sub: '1002003004',
        picture: 'https://example.com/a.png',
        email: 'omar@example.com',
        email_verified: true,
      },
    ]),
    grant: {
      external_id: '1002003004',
      external_name: 'omar@example.com',
      credential: { access_token: hidden, refresh_token: hidden },
      expires_at: new Date('2027-01-12T09:59:59Z'),
      scopes: granted,
      can_write: false,
      resources: [],
    },
  },
  renew: {
    recording: recorded('a renewal', renewal(granted.join(' '))),
    renewal: {
      credential: { access_token: hidden, refresh_token: 'marker-refresh-1' },
      expires_at: new Date('2027-01-12T09:59:59Z'),
    },
  },
  reads: {
    spam_rate: {
      args,
      recording: recorded(
        'two pages, and days without a figure',
        ask('mail.example.com', '2027-01-05', '2027-01-11', {
          domainStats: [stat('2027-01-09', { floatValue: 0.0031 }), stat('2027-01-06', { doubleValue: 0 })],
          nextPageToken: 'p2',
        }),
        ask(
          'mail.example.com',
          '2027-01-05',
          '2027-01-11',
          { domainStats: [stat('2027-01-10', { floatValue: 0.001 })] },
          { pageToken: 'p2' },
        ),
      ),
      answer: {
        domain: 'mail.example.com',
        state: 'reported',
        days: [
          { day: '2027-01-06', spam_rate: 0 },
          { day: '2027-01-09', spam_rate: 0.0031 },
          { day: '2027-01-10', spam_rate: 0.001 },
        ],
      },
      needs: ['domainStats.0.date', 'domainStats.0.value', 'domainStats.0.metric'],
    },
  },
  writes: {},
});

function play(recording: Recording) {
  const clock = createTestClock();
  const { context } = createContext(
    {
      fetch: replay(recording).fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', credential, app },
  );
  return { context, run: <R>(work: Promise<R>) => drive(clock, work) };
}

describe('what Postmaster Tools says', () => {
  const answerTo = (json: unknown, status?: number) => {
    const { context, run } = play(
      recorded('one answer', ask(args.domain, args.from, args.to, json, {}, status)),
    );
    return run(connector.reads.spam_rate.run(context, args));
  };

  test('no figure is told from a figure of zero', async () => {
    expect(await answerTo({})).toEqual({ domain: args.domain, state: 'nothing_reported', days: [] });
    expect(await answerTo({ domainStats: [stat('2027-01-06', { floatValue: 0 })] })).toMatchObject({
      state: 'reported',
      days: [{ spam_rate: 0 }],
    });
  });

  test('a domain that the account does not have is said, and the connection stays well', async () => {
    expect(await answerTo(denied, 403)).toEqual({ domain: args.domain, state: 'no_access', days: [] });
  });

  test('a scope that is missing is a permission that is missing', async () => {
    await expect(answerTo(noScope, 403)).rejects.toMatchObject({ kind: 'forbidden' });
  });

  test('a figure that is no share of 1 fails, and is never stored as one', async () => {
    const wrong = { domainStats: [stat('2027-01-06', { floatValue: 12 })] };
    await expect(answerTo(wrong)).rejects.toMatchObject({ kind: 'unexpected_answer' });
  });

  test('the check works with a domain that is not theirs, and refuses without the scope', async () => {
    const check = (json: unknown) => {
      const { context, run } = play(
        recorded('a check', ask('gmail.com', '2027-01-09', '2027-01-09', json, {}, 403)),
      );
      return run(connector.check(context));
    };
    expect((await check(denied)).capabilities['spam_rate.read']).toEqual({ state: 'works' });
    expect((await check(noScope)).capabilities['spam_rate.read']).toMatchObject({ state: 'refused' });
  });

  test('asks for figures and for who it is, and for nothing that changes a domain', async () => {
    const { context } = play(recorded('nothing'));
    const given = { redirect_uri: 'https://app.superseo.example/back', state: 'state', can_write: true };
    const { url } = await connector.connect.start(context, given);
    expect(new URL(url).searchParams.get('scope')).toBe(`${scope} openid email`);
  });

  test('a domain is a name and no path', () => {
    const { args: schema } = connector.reads.spam_rate;
    expect(schema.safeParse({ ...args, domain: '../users' }).success).toBe(false);
    expect(schema.safeParse({ ...args, from: '2027-01-12' }).success).toBe(false);
  });
});

/** It waits for the manifest: while that gives the provider no kind of connection, the host makes none. */
const canBeConnected = provider('google_postmaster').connection_kind !== null;

test.runIf(canBeConnected)('an admin connects it, and the daily read has a figure', async () => {
  const setting = await createSetting([connector]);
  try {
    const { host, asOmar, apps, asked } = setting;
    apps.set('google@', platformApp(JSON.stringify(app)));
    setting.provider(({ url, token }) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return { ...credential, expires_in: 3600, scope: granted.join(' '), token_type: 'Bearer' };
      }
      if (token !== credential.access_token) return status(401);
      if (url.endsWith('/userinfo')) return { sub: '1002003004', email: 'omar@example.com' };
      if (url.includes('/domains/example.com/')) return {};
      if (url.includes('/domains/mail.example.com/')) {
        return { domainStats: [stat('2027-01-10', { floatValue: 0.0031 })] };
      }
      throw new Error(`Nobody expected ${url}`);
    });
    const redirect_uri = 'https://app.superseo.example/callback';
    const prepared = await host.connect.prepare(codonic.id, {
      provider: 'google_postmaster',
      redirect_uri,
      can_write: false,
    });
    const { url, connection_id } = await asOmar('connection.connect', (call) =>
      host.connect.begin(call, prepared),
    );
    const made = await host.connect.finish(codonic.id, {
      state: new URL(url).searchParams.get('state') ?? '',
      params: { code: '4/0AbCode' },
      redirect_uri,
      membership_id: people.omar.membershipId,
    });
    await asOmar('connection.connect', (call) => host.connect.complete(call, made));
    expect(await host.check(codonic.id, connection_id)).toBe('healthy');
    expect(await setting.row(connection_id)).toMatchObject({
      external_name: 'omar@example.com',
      can_write: false,
    });

    const read = { provider: 'google_postmaster', connection_id, method: 'spam_rate', args };
    expect((await host.read(codonic.id, read)).answer).toEqual({
      domain: 'mail.example.com',
      state: 'reported',
      days: [{ day: '2027-01-10', spam_rate: 0.0031 }],
    });
    expect(asked.at(-1)?.token).toBe(credential.access_token);
  } finally {
    await setting.database.drop();
  }
});
