import { generateKeyPairSync } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { type ContextOf, createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector, { serviceAccount } from '../src/providers/google_analytics/index.ts';
import {
  aboutProperty,
  accounts,
  type Call,
  property,
  recorded,
  report,
  reportUrl,
  request,
  service,
} from './google_analytics.recordings.ts';
import {
  accountId,
  accountToken,
  codeForTokens,
  hidden,
  renewal,
  whose,
} from './google_search_console.recordings.ts';

const scope = 'https://www.googleapis.com/auth/analytics.readonly';
const granted = `${scope} openid`;
const credential = { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' };
const app = { client_id: 'client-1.apps.googleusercontent.com', client_secret: 'marker-secret-1' };

const arrival = [
  'sessionDefaultChannelGroup',
  'sessionSource',
  'sessionMedium',
  'sessionManualCampaignName',
  'sessionManualAdContent',
];
const credited = ['defaultChannelGroup', 'source', 'medium', 'manualCampaignName', 'manualAdContent'];
const days = { from: '2026-12-30', to: '2027-01-12' };
const visits = ['sessions', 'engagedSessions', 'keyEvents'];
const yesterday = { from: '2027-01-11', to: '2027-01-11', dimensions: [], metrics: ['sessions'], limit: 1 };

const about = {
  time_zone: 'Asia/Jerusalem',
  is_complete: true,
  is_cut_off: false,
  truncated: [],
  continue_at: null,
  has_other_row: false,
  is_thresholded: false,
  is_sampled: false,
  quota: { tokens_left_today: 150_000, tokens_left_this_hour: 13_000 },
};
const resources = [
  { ref: 'properties/1000', name: 'codonic.dev (Codonic)', kind: 'property' },
  { ref: 'properties/2000', name: 'Hopsesh', kind: 'rollup' },
];
const tagged = {
  channel: 'Organic Social',
  is_assistant: false,
  is_organic_search: false,
  source: 'reddit',
  medium: 'community',
  campaign: 'launch',
  tag: 'pad-7k2qf',
};
const fromAssistant = {
  channel: 'AI Assistant',
  is_assistant: true,
  is_organic_search: false,
  source: 'chatgpt.com',
  medium: 'ai-assistant',
  campaign: null,
  tag: null,
};

describeConnector(connector, {
  credential,
  app,
  connection: { selected_resources: [property] },
  check: {
    recording: recorded(
      'a property with a quarter used',
      ...accounts,
      service(),
      report(yesterday, [['12']]),
    ),
    works: ['reports.read', 'properties.read'],
  },
  connect: {
    given: { code: '4/0AbCode', scope },
    keep: { verifier: 'marker-verifier-1' },
    recording: recorded('a consent', codeForTokens(granted), ...accounts, whose),
    grant: {
      external_id: accountId,
      external_name: 'Codonic and 1 more',
      credential: { access_token: hidden, refresh_token: hidden },
      expires_at: new Date('2027-01-12T09:59:59Z'),
      scopes: [scope, 'openid'],
      can_write: false,
      resources,
    },
  },
  renew: {
    recording: recorded('a renewal', renewal(granted)),
    renewal: { credential: { access_token: hidden, refresh_token: 'marker-refresh-1' } },
  },
  reads: {
    properties: {
      args: {},
      recording: recorded('two pages of accounts', ...accounts),
      answer: {
        properties: [
          {
            property: 'properties/2000',
            name: 'Hopsesh',
            kind: 'rollup',
            account: 'accounts/900',
            account_name: 'Hopsesh',
          },
          {
            property,
            name: 'codonic.dev',
            kind: 'property',
            account: 'accounts/100',
            account_name: 'Codonic',
          },
        ],
      },
      needs: [
        'accountSummaries.0.account',
        'accountSummaries.0.propertySummaries.0.property',
        'accountSummaries.0.propertySummaries.0.displayName',
      ],
    },
    property: {
      args: { property },
      recording: recorded('a property', ...aboutProperty),
      answer: {
        property,
        name: 'codonic.dev',
        time_zone: 'Asia/Jerusalem',
        currency: 'USD',
        is_360: false,
        keeps_months: 14,
        streams: [
          { kind: 'web', name: 'Site', target: 'https://codonic.dev', measurement_id: 'G-1A2BCD345E' },
          { kind: 'android', name: 'Pad', target: 'dev.codonic.pad', measurement_id: null },
        ],
        key_events: [
          { event: 'sign_up', once_per_session: false },
          { event: 'demo_request', once_per_session: true },
        ],
      },
      needs: ['keyEvents.0.eventName'],
    },
    totals: {
      args: { property, ...days },
      recording: recorded(
        'two days with visits',
        report({ ...days, dimensions: ['date'], metrics: visits }, [
          ['20270110', '40', '22', '3'],
          ['20270112', '7', '2', '0'],
        ]),
      ),
      answer: {
        ...about,
        days: [
          { date: '2027-01-10', sessions: 40, engaged_sessions: 22, key_events: 3 },
          { date: '2027-01-12', sessions: 7, engaged_sessions: 2, key_events: 0 },
        ],
      },
      needs: ['metadata.timeZone', 'metricHeaders', 'dimensionHeaders', 'rowCount', 'rows.0.metricValues'],
    },
    sessions: {
      args: { property, ...days, hosts: ['codonic.dev', 'www.codonic.dev'] },
      recording: recorded(
        'visits by the way they came',
        report(
          {
            ...days,
            dimensions: ['date', ...arrival],
            metrics: visits,
            filter: {
              andGroup: {
                expressions: [
                  {
                    filter: {
                      fieldName: 'hostName',
                      inListFilter: { values: ['codonic.dev', 'www.codonic.dev'], caseSensitive: false },
                    },
                  },
                ],
              },
            },
          },
          [
            ['20270110', 'Organic Social', 'reddit', 'community', 'launch', 'pad-7k2qf', '9', '6', '1'],
            [
              '20270111',
              'AI Assistant',
              'chatgpt.com',
              'ai-assistant',
              '(ai-assistant)',
              '(not set)',
              '3',
              '2',
              '0',
            ],
          ],
        ),
      ),
      answer: {
        ...about,
        rows: [
          { date: '2027-01-10', ...tagged, sessions: 9, engaged_sessions: 6, key_events: 1 },
          { date: '2027-01-11', ...fromAssistant, sessions: 3, engaged_sessions: 2, key_events: 0 },
        ],
      },
      needs: ['metadata.timeZone', 'metricHeaders', 'rows.0.metricValues.0.value'],
    },
    key_events: {
      args: { property, ...days },
      recording: recorded(
        'a sign-up that is credited to a tagged link',
        report({ ...days, dimensions: ['date', 'eventName', ...credited], metrics: ['keyEvents'] }, [
          ['20270110', 'sign_up', 'Organic Social', 'reddit', 'community', 'launch', 'pad-7k2qf', '2'],
        ]),
      ),
      answer: { ...about, rows: [{ date: '2027-01-10', event: 'sign_up', ...tagged, key_events: 2 }] },
      needs: ['metadata.timeZone', 'metricHeaders'],
    },
    report: {
      args: {
        property,
        ...days,
        dimensions: ['landingPage'],
        metrics: ['sessions', 'averageSessionDuration'],
        filters: [{ field: 'sessionDefaultChannelGroup', any_of: ['Organic Search'] }],
      },
      recording: recorded(
        'a report of any kind',
        report(
          {
            ...days,
            dimensions: ['landingPage'],
            metrics: ['sessions', 'averageSessionDuration'],
            filter: {
              andGroup: {
                expressions: [
                  {
                    filter: {
                      fieldName: 'sessionDefaultChannelGroup',
                      inListFilter: { values: ['Organic Search'], caseSensitive: false },
                    },
                  },
                ],
              },
            },
          },
          [['/guide', '12', '63.25']],
        ),
      ),
      answer: {
        ...about,
        rows: [
          { dimensions: { landingPage: '/guide' }, metrics: { sessions: 12, averageSessionDuration: 63.25 } },
        ],
      },
      needs: ['metadata.timeZone', 'rowCount'],
    },
  },
  writes: {},
});

function play(recording: Recording, of: Partial<ContextOf> = {}) {
  const clock = createTestClock();
  const played = replay(recording);
  const connection = {
    id: 'a0000000-0000-4000-8000-000000000001',
    host: '',
    external_id: 'accounts/100',
    external_name: 'Codonic',
    scopes: [scope],
    can_write: false,
    granted_resources: resources,
    selected_resources: [property],
  };
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', connection, credential, app, ...of },
  );
  const run = <Result>(work: Promise<Result>) => drive(clock, work);
  return {
    context,
    connection,
    played,
    run,
    totals: () => run(connector.reads.totals.run(context, { property, ...days })),
  };
}

const daily = { ...days, dimensions: ['date'], metrics: visits };
const refusal = (code: number, status: string, message: string) => ({ error: { code, message, status } });

describe('a report of Analytics', () => {
  test('is read in pages until all its rows are there', async () => {
    const rows = [
      ['20270109', '1', '1', '0'],
      ['20270110', '2', '1', '0'],
      ['20270111', '3', '1', '0'],
    ];
    const { totals, played } = play(
      recorded(
        'two pages',
        report(daily, rows.slice(0, 2), { rowCount: 3 }),
        report({ ...daily, offset: 2 }, rows.slice(2), { rowCount: 3 }),
      ),
    );
    const found = await totals();
    expect(found.days.map(({ sessions }) => sessions)).toEqual([1, 2, 3]);
    expect(found.is_complete).toBe(true);
    expect(played.left()).toEqual([]);
  });

  test('says when there is more than one read takes', async () => {
    const pages = Array.from({ length: 40 }, (_, index) =>
      report({ ...daily, offset: index }, [['20270109', '1', '1', '0']], { rowCount: 50 }),
    );
    expect(await play(recorded('forty pages of fifty', ...pages)).totals()).toMatchObject({
      is_complete: false,
      is_cut_off: true,
      truncated: [],
    });
  });

  test('with no visits is empty, and still knows the time zone', async () => {
    expect(await play(recorded('nobody came', report(daily, []))).totals()).toEqual({ ...about, days: [] });
  });

  test('says what Google left out of it', async () => {
    const metadata = {
      timeZone: 'UTC',
      dataLossFromOtherRow: true,
      subjectToThresholding: true,
      samplingMetadatas: [{ samplesReadCount: '10', samplingSpaceSize: '100' }],
    };
    const found = await play(recorded('a lossy report', report(daily, [], { metadata }))).totals();
    expect(found).toMatchObject({ has_other_row: true, is_thresholded: true, is_sampled: true });
  });

  test.each([
    [
      'the days that the property no longer keeps',
      {
        dataTruncationType: 'DATA_TRUNCATION_TYPE_PROPERTY',
        dataTruncationDate: '2027-01-05',
        dataTruncationMessage: 'Event data before this date was deleted.',
      },
      {
        type: 'property',
        before: '2027-01-05',
        ranges: [],
        message: 'Event data before this date was deleted.',
      },
    ],
    [
      'a range that may not be whole',
      {
        dataTruncationType: 'DATA_TRUNCATION_TYPE_DATE_RANGE',
        dataTruncationDateRanges: [{ startDate: '2026-12-30', endDate: '2027-01-02' }],
      },
      { type: 'date_range', before: null, ranges: [{ from: '2026-12-30', to: '2027-01-02' }], message: null },
    ],
  ])('is not complete without %s', async (_, reason, truncated) => {
    const metadata = { timeZone: 'UTC', dataTruncationReasons: [reason] };
    const rows = [['20270109', '1', '1', '0']];
    const found = await play(recorded('truncated', report(daily, rows, { metadata }))).totals();
    expect(found).toMatchObject({ is_complete: false, is_cut_off: false, truncated: [truncated] });
    expect(found.days).toHaveLength(1);
  });

  test('has fewer rows in a page when they are wide', async () => {
    const dimensions = Array.from({ length: 9 }, (_, index) => `customEvent:d${index}`);
    const metrics = Array.from({ length: 10 }, (_, index) => `customEvent:m${index}`);
    const wide = report({ ...days, dimensions, metrics, limit: 13_157 }, []);
    const { run, context, played } = play(recorded('nineteen columns', wide));
    const args = connector.reads.report.args.parse({ property, ...days, dimensions, metrics });
    await run(connector.reads.report.run(context, args));
    expect(played.left()).toEqual([]);
  });

  test('gives no campaign and no tag where Google writes a value of its own', async () => {
    const row = ['20270110', 'Organic Search', 'google', 'organic', '(organic)', '(other)', '1', '1', '0'];
    const asked = { ...days, dimensions: ['date', ...arrival], metrics: visits };
    const { run, context } = play(recorded('a search', report(asked, [row])));
    expect(await run(connector.reads.sessions.run(context, { property, ...days }))).toMatchObject({
      rows: [{ is_organic_search: true, source: 'google', campaign: null, tag: null }],
    });
  });

  test('fails when a number is none, or a day', async () => {
    for (const row of [
      ['20270109', 'many', '1', '0'],
      ['(other)', '1', '1', '0'],
    ]) {
      await expect(play(recorded('a wrong row', report(daily, [row]))).totals()).rejects.toMatchObject({
        kind: 'unexpected_answer',
      });
    }
  });

  const spentDay = 'Exhausted property tokens per day. These quota tokens will return in under 24 hours.';
  const spentHour =
    'Exhausted property tokens for a project per hour. These quota tokens will return in under an hour.';
  const spent = (asked: Parameters<typeof request>[0], message: string): Call => [
    'POST',
    reportUrl,
    request(asked),
    refusal(429, 'RESOURCE_EXHAUSTED', message),
    429,
  ];

  test.each([
    [spentDay, '2027-01-13T08:00:00.000Z'],
    [spentHour, '2027-01-12T10:00:00.000Z'],
  ])('is an answer when the quota of the property is spent: %s', async (message, continue_at) => {
    const { totals, played } = play(recorded('spent', spent(daily, message)));
    expect(await totals()).toEqual({
      ...about,
      time_zone: null,
      is_complete: false,
      continue_at,
      quota: null,
      days: [],
    });
    expect(played.asked).toHaveLength(1);
  });

  test('keeps the pages it has when the quota is spent halfway', async () => {
    const first = report(daily, [['20270109', '1', '1', '0']], { rowCount: 2 });
    const { totals } = play(recorded('halfway', first, spent({ ...daily, offset: 1 }, spentHour)));
    expect(await totals()).toMatchObject({
      time_zone: 'Asia/Jerusalem',
      is_complete: false,
      is_cut_off: false,
      continue_at: '2027-01-12T10:00:00.000Z',
      days: [{ date: '2027-01-09', sessions: 1 }],
    });
  });

  test('fails when a quota of the platform’s own project is spent, which every property shares', async () => {
    const error = {
      code: 429,
      message: 'Quota exceeded for quota metric.',
      status: 'RESOURCE_EXHAUSTED',
      details: [{ reason: 'RATE_LIMIT_EXCEEDED', metadata: { quota_unit: '1/d/{project}' } }],
    };
    const { totals } = play(recorded('ours', ['POST', reportUrl, request(daily), { error }, 429]));
    await expect(totals()).rejects.toMatchObject({ kind: 'quota_spent' });
  });

  test.each([
    [
      403,
      refusal(403, 'PERMISSION_DENIED', 'User does not have sufficient permissions for this property.'),
      'forbidden',
    ],
    [400, refusal(400, 'INVALID_ARGUMENT', 'Field foo is not a valid dimension.'), 'invalid'],
  ])('is refused with %i, and keeps what Google said', async (status, body, kind) => {
    const { totals, played } = play(recorded('a refusal', ['POST', reportUrl, request(daily), body, status]));
    await expect(totals()).rejects.toMatchObject({ kind, status, code: body.error.status, retry_at: null });
    expect(played.asked).toHaveLength(1);
  });

  test('waits a moment when too many run at once', async () => {
    const busy = refusal(429, 'RESOURCE_EXHAUSTED', 'Exhausted concurrent requests quota.');
    const { totals } = play(
      recorded('busy, then not', ['POST', reportUrl, request(daily), busy, 429], report(daily, [])),
    );
    expect(await totals()).toMatchObject({ days: [] });
  });

  test.each([
    { property: '1000', ...days },
    { property, from: '2027-01-12', to: '2027-01-11' },
    { property, ...days, hosts: [] },
  ])('%j is refused before anything is sent', (args) => {
    expect(connector.reads.totals.args.safeParse(args).success).toBe(false);
  });
});

describe('connecting Analytics', () => {
  test('asks to read, and for the number of the account', async () => {
    const { context } = play(recorded('nothing'), { connection: null });
    const { url } = await connector.connect.start(context, {
      redirect_uri: 'https://app.superseo.example/cb',
      state: 'state-1',
      can_write: true,
    });
    expect(new URL(url).searchParams.get('scope')).toBe(granted);
  });

  test('is named after the account, and not after what it opens', async () => {
    const [[method, url, body]] = accounts as [Call, Call];
    const propertySummaries = [{ property: 'properties/5', displayName: 'New' }];
    const older = { accountSummaries: [{ account: 'accounts/1', displayName: 'Older', propertySummaries }] };
    const { context, run } = play(
      recorded('others now', codeForTokens(granted), [method, url, body, older], whose),
      { connection: null, credential: { verifier: 'marker-verifier-1' } },
    );
    const given = {
      params: { code: '4/0AbCode' },
      redirect_uri: 'https://app.superseo.example/connections/callback',
    };
    expect(await run(connector.connect.finish(context, given))).toMatchObject({
      external_id: accountId,
      external_name: 'Older',
    });
  });

  test('is refused for an account with no property', async () => {
    const { context, run } = play(
      recorded('no property', codeForTokens(granted), [
        'GET',
        'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200',
        null,
        {},
      ]),
      { connection: null, credential: { verifier: 'marker-verifier-1' } },
    );
    const given = {
      params: { code: '4/0AbCode' },
      redirect_uri: 'https://app.superseo.example/connections/callback',
    };
    await expect(run(connector.connect.finish(context, given))).rejects.toMatchObject({ kind: 'forbidden' });
  });

  test('works with a service account that was added as a viewer', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const private_key = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const key_file = JSON.stringify({ client_email: 'reader@codonic.example', private_key });
    const { context, run } = play(recorded('an account', accountToken, ...accounts), {
      connection: null,
      credential: { key_file },
    });
    const grant = await run(serviceAccount.accept(context, { values: { key_file }, can_write: false }));
    expect(grant).toMatchObject({ external_id: 'reader@codonic.example', scopes: [scope], resources });
    const later = play(recorded('its report', accountToken, report(daily, [])), {
      credential: grant.credential,
    });
    expect(await later.totals()).toMatchObject({ days: [] });
  });

  test.each([
    ['GOOGLE_ANALYTICS_STANDARD', 20_000, 0.9],
    ['GOOGLE_ANALYTICS_360', 1_500_000, 0.25],
    // Fewer than a whole day of the free kind has: it is still a property of 360.
    ['GOOGLE_ANALYTICS_360', 100_000, 0.95],
  ])('its check says how much of the day of %s is used with %i left', async (level, remaining, used) => {
    const propertyQuota = { tokensPerDay: { remaining }, tokensPerProjectPerHour: { remaining: 1 } };
    const { context, run } = play(
      recorded('a quota', ...accounts, service(level), report(yesterday, [['1']], { propertyQuota })),
    );
    expect((await run(connector.check(context))).quota_used).toBeCloseTo(used);
  });

  test('its check says when the quota of the property is spent, and still works', async () => {
    const message = 'Exhausted property tokens per day.';
    const { context, run } = play(
      recorded('spent', ...accounts, service(), [
        'POST',
        reportUrl,
        request(yesterday),
        refusal(429, 'RESOURCE_EXHAUSTED', message),
        429,
      ]),
    );
    expect(await run(connector.check(context))).toMatchObject({
      quota_used: 1,
      capabilities: { 'reports.read': { state: 'works' }, 'properties.read': { state: 'works' } },
    });
  });

  test('tells the three kinds of property and of stream, and Analytics 360', async () => {
    const [[method, url, body]] = accounts as [Call, Call];
    const kinds = ['PROPERTY_TYPE_ORDINARY', 'PROPERTY_TYPE_SUBPROPERTY', 'PROPERTY_TYPE_ROLLUP'];
    const propertySummaries = kinds.map((propertyType, index) => ({
      property: `properties/${index}`,
      displayName: propertyType,
      propertyType,
    }));
    const accountSummaries = [{ account: 'accounts/1', displayName: 'A', propertySummaries }];
    const listed = play(recorded('three kinds', [method, url, body, { accountSummaries }]));
    const { properties } = await listed.run(connector.reads.properties.run(listed.context, {}));
    expect(properties.map(({ kind }) => kind)).toEqual(['property', 'subproperty', 'rollup']);

    const [, retention, [get, streams], events] = aboutProperty as [Call, Call, Call, Call];
    const dataStreams = [
      {
        type: 'IOS_APP_DATA_STREAM',
        displayName: 'Pad for iPhone',
        iosAppStreamData: { bundleId: 'dev.codonic.pad.ios' },
      },
    ];
    const paid = play(
      recorded(
        '360',
        service('GOOGLE_ANALYTICS_360'),
        retention,
        [get, streams, null, { dataStreams }],
        events,
      ),
    );
    expect(await paid.run(connector.reads.property.run(paid.context, { property }))).toMatchObject({
      is_360: true,
      streams: [{ kind: 'ios', name: 'Pad for iPhone', target: 'dev.codonic.pad.ios', measurement_id: null }],
    });
  });

  test('its check says when the chosen property cannot be opened any more', async () => {
    const { connection } = play(recorded('nothing'));
    const { context, run } = play(recorded('gone', ...accounts), {
      connection: {
        ...connection,
        granted_resources: [{ ref: 'properties/7', name: 'Sold' }],
        selected_resources: ['properties/7'],
      },
    });
    const reason = 'This Google account cannot open Sold in Analytics any more';
    expect((await run(connector.check(context))).capabilities).toMatchObject({
      'reports.read': { state: 'refused', reason },
    });
  });
});
