import { createHash, generateKeyPairSync } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { CheckResult, ConnectionFacts } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { ConnectorError } from '../src/core/errors.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { isAboutConnection } from '../src/core/health.ts';
import { replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/google_play/index.ts';
import * as given from './google_play.recordings.ts';
import { app, bucket, call, english, recorded, token } from './google_play.recordings.ts';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const email = 'superseo@codonic-play.iam.gserviceaccount.com';
const account = { client_email: email, private_key: privateKey, private_key_id: 'key-0001' };
const credential = { ...account, reports_bucket: bucket };
const key_file = JSON.stringify({ type: 'service_account', project_id: 'codonic-play', ...account });
const resources = [
  { ref: app, name: 'Pad', kind: 'app' },
  { ref: 'dev.codonic.wave', name: 'Wave', kind: 'app' },
];

const picture = Buffer.from('a picture').toString('base64');
const second = Buffer.from('another one').toString('base64');
const hash = (base64: string) => createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');

const janes = {
  review_id: 'gp:AOqpTOE1',
  author: 'Jane Bloggs',
  stars: 5,
  title: 'Lovely',
  text: 'It draws beside every page.',
  language: 'en',
  app_version: '1.4',
  app_version_code: 140,
  android_api_level: 34,
  device: 'trltecan',
  device_class: 'tablet',
  thumbs_up: 10,
  thumbs_down: 3,
  modified_at: '2027-01-09T09:00:00.713Z',
  reply_until: '2027-01-16T09:00:00.713Z',
  reply: null,
};
const johns = {
  review_id: 'gp:AOqpTOE2',
  author: null,
  stars: 2,
  title: null,
  text: 'It stops when I turn the page',
  language: null,
  app_version: null,
  app_version_code: null,
  android_api_level: null,
  device: null,
  device_class: null,
  thumbs_up: 0,
  thumbs_down: 0,
  modified_at: '2027-01-10T09:00:00.000Z',
  reply_until: '2027-01-17T09:00:00.000Z',
  reply: { text: 'Mended in 1.4. Thank you!', replied_at: '2027-01-11T09:00:00.813Z' },
};

const file = { generation: '1799649000000002', updated_at: '2027-01-11T06:30:00.000Z' };
const crash = [
  'crashRate',
  'crashRate7dUserWeighted',
  'crashRate28dUserWeighted',
  'userPerceivedCrashRate',
  'userPerceivedCrashRate7dUserWeighted',
  'userPerceivedCrashRate28dUserWeighted',
  'distinctUsers',
];
const text = 'Thank you, Jane!';
const reply = (replyText: string) =>
  call(
    'POST',
    `${given.reviewUrl('gp:AOqpTOE1')}:reply`,
    { replyText },
    {
      result: { replyText, lastEdited: { seconds: '1799744400', nanos: 796_000_000 } },
    },
  );
const janesReview = call('GET', given.reviewUrl('gp:AOqpTOE1'), null, given.written);
const newShort = 'Notes beside every page';
const patched = call(
  'PATCH',
  `${given.edit}/listings/en-US`,
  { shortDescription: newShort },
  { ...english, shortDescription: newShort },
);

describeConnector(connector, {
  credential,
  connection: { granted_resources: resources, selected_resources: [app], external_id: email },
  check: {
    recording: recorded(
      'an account with every permission',
      token,
      ...given.appsPages,
      ...[given.tried.reports, given.tried.releases, given.tried.reviews],
      given.tried.listing(404, given.refusal(404, 'Edit not found.', 'NOT_FOUND')),
      given.tried.reply(400, given.refusal(400, 'Bad Reply Request', 'INVALID_ARGUMENT')),
    ),
    // Of the other three the check knows a refusal only.
    works: ['vitals.read', 'reports.read', 'reviews.read'],
  },
  connect: {
    given: { key_file, reports_bucket: `gs://${bucket}/stats/installs/` },
    recording: recorded('a key file', token, ...given.appsPages),
    grant: {
      external_id: email,
      external_name: 'Pad and 1 more',
      credential,
      expires_at: null,
      ends_at: null,
      can_write: false,
      resources,
      scopes: [
        'https://www.googleapis.com/auth/androidpublisher',
        'https://www.googleapis.com/auth/playdeveloperreporting',
        'https://www.googleapis.com/auth/devstorage.read_only',
      ],
    },
  },
  reads: {
    apps: {
      args: {},
      recording: recorded('two pages of apps', token, ...given.appsPages),
      answer: {
        apps: [
          { package_name: app, name: 'Pad' },
          { package_name: 'dev.codonic.wave', name: 'Wave' },
        ],
      },
      needs: ['apps.0.packageName'],
    },
    listing: {
      args: { package_name: app, locales: ['en-US'], image_kinds: ['icon', 'phone_screenshots'] },
      recording: recorded(
        'a listing in two languages',
        token,
        given.opened,
        given.details,
        given.imagesOf('icon', [given.image('icon-1', 'aa')]),
        call('GET', `${given.edit}/listings/en-US/phoneScreenshots`, null, {}),
        given.givenUp,
        given.listings,
      ),
      answer: {
        package_name: app,
        default_locale: 'en-US',
        listings: [
          {
            locale: 'en-US',
            fields: {
              name: 'Pad',
              short_description: english.shortDescription,
              full_description: english.fullDescription,
              video_url: english.video,
            },
            images: {
              icon: [{ sha256: 'aa', url: 'https://play-lh.googleusercontent.com/icon-1' }],
              phone_screenshots: [],
            },
          },
        ],
      },
      needs: ['listings.0.language', 'listings.0.title'],
    },
    reviews: {
      args: { package_name: app },
      recording: recorded('two pages of reviews', token, ...given.reviewPages),
      answer: { reviews: [janes, johns], next_cursor: null },
      needs: [
        'reviews.0.reviewId',
        'reviews.0.comments',
        'reviews.0.comments.0.userComment.starRating',
        'reviews.0.comments.0.userComment.lastModified',
      ],
    },
    review: {
      args: { package_name: app, review_id: 'gp:AOqpTOE1' },
      recording: recorded('one review', token, janesReview),
      answer: janes,
      needs: ['reviewId', 'comments'],
    },
    report_files: {
      args: { package_name: app, kinds: ['store_performance'], from_month: '2026-12' },
      recording: recorded('two pages of files', token, ...given.filePages),
      answer: {
        files: [
          {
            kind: 'store_performance',
            breakdown: 'country',
            month: '2027-01',
            generation: '1799649000000001',
            updated_at: '2027-01-11T06:30:00.000Z',
            bytes: 2048,
          },
          {
            kind: 'store_performance',
            breakdown: 'traffic_source',
            month: '2027-01',
            generation: '1799649000000002',
            updated_at: '2027-01-11T06:30:00.000Z',
            bytes: 2048,
          },
        ],
        is_complete: true,
      },
      needs: ['items.0.name'],
    },
    store_performance: {
      args: { package_name: app, month: '2027-01', breakdown: 'traffic_source' },
      recording: recorded(
        'visitors by the way they came',
        token,
        ...given.report(`${given.performance}202701_traffic_source.csv`, [
          'Date,Package name,Traffic source,Search term,UTM source,UTM campaign,Store listing acquisitions,Store listing visitors,Store listing conversion rate',
          `2027-01-04,${app},Google Play search,"notes, ""pdf""",,,3,20,0.15`,
          `2027-01-04,${app},Third-party referrals,,bluesky,launch,2,"1,200",0.0017`,
          `2027-01-04,${app},Google Play search,Other,,,1,9,0.11`,
        ]),
      ),
      answer: {
        ...file,
        rows: [
          {
            date: '2027-01-04',
            country: null,
            traffic_source: 'Google Play search',
            search_term: 'notes, "pdf"',
            utm_source: null,
            utm_campaign: null,
            visitors: 20,
            acquisitions: 3,
          },
          {
            date: '2027-01-04',
            country: null,
            traffic_source: 'Third-party referrals',
            search_term: null,
            utm_source: 'bluesky',
            utm_campaign: 'launch',
            visitors: 1200,
            acquisitions: 2,
          },
          {
            date: '2027-01-04',
            country: null,
            traffic_source: 'Google Play search',
            search_term: 'Other',
            utm_source: null,
            utm_campaign: null,
            visitors: 9,
            acquisitions: 1,
          },
        ],
      },
      needs: ['generation', 'updated'],
    },
    ratings: {
      args: { package_name: app, month: '2027-01' },
      recording: recorded(
        'ratings by country',
        token,
        ...given.report(`stats/ratings/ratings_${app}_202701_country.csv`, [
          'Date,Package Name,Country,Daily Average Rating,Total Average Rating',
          `2027-01-04,${app},US,NA,4.16`,
          `2027-01-05,${app},DE,5.00,4.50`,
        ]),
      ),
      answer: {
        ...file,
        breakdown: 'country',
        rows: [
          { date: '2027-01-04', value: 'US', daily_average: null, total_average: 4.16 },
          { date: '2027-01-05', value: 'DE', daily_average: 5, total_average: 4.5 },
        ],
      },
      needs: ['generation'],
    },
    review_file: {
      args: { package_name: app, month: '2026-12' },
      recording: recorded(
        'the reviews of a month',
        token,
        ...given.report(`reviews/reviews_${app}_202612.csv`, [
          'Package Name,App Version Code,App Version Name,Reviewer Language,Device,Review Submit Date and Time,Review Submit Millis Since Epoch,Review Last Update Date and Time,Review Last Update Millis Since Epoch,Star Rating,Review Title,Review Text,Developer Reply Date and Time,Developer Reply Millis Since Epoch,Developer Reply Text,Review Link',
          `${app},140,1.4,en,hammerhead,2026-12-02T19:12:32Z,1796238752000,2026-12-03T19:12:32Z,1796325152000,4,Good,"Works, mostly",2026-12-04T10:00:00Z,1796378400000,Thank you,https://play.google.com/console/developers/1/app/2/user-feedback/review-details?reviewId=gp%3AAOqpTOE9&corpus=PUBLIC_REVIEWS`,
          `${app},,,de,,2026-12-05T08:00:00Z,,2026-12-05T08:00:00Z,,5,,,,,,https://play.google.com/apps/publish/?dev_acc=01234#ReviewPlace:id=gp:AOqpTOE8`,
          `${app},,,de,,2026-12-06T08:00:00Z,,,,3,,,,,,https://play.google.com/store/apps/details?id=${app}`,
        ]),
      ),
      answer: {
        ...file,
        reviews: [
          {
            review_id: 'gp:AOqpTOE9',
            stars: 4,
            title: 'Good',
            text: 'Works, mostly',
            language: 'en',
            app_version: '1.4',
            device: 'hammerhead',
            written_at: new Date(1_796_238_752_000).toISOString(),
            changed_at: new Date(1_796_325_152_000).toISOString(),
            reply: { text: 'Thank you', replied_at: new Date(1_796_378_400_000).toISOString() },
          },
          {
            // The form of the link that Google documents.
            review_id: 'gp:AOqpTOE8',
            stars: 5,
            title: null,
            text: '',
            language: 'de',
            app_version: null,
            device: null,
            written_at: '2026-12-05T08:00:00.000Z',
            changed_at: null,
            reply: null,
          },
          {
            // The id in this address is that of the app.
            review_id: null,
            stars: 3,
            title: null,
            text: '',
            language: 'de',
            app_version: null,
            device: null,
            written_at: '2026-12-06T08:00:00.000Z',
            changed_at: null,
            reply: null,
          },
        ],
      },
      needs: ['generation'],
    },
    vitals: {
      args: { package_name: app, set: 'crash', from: '2027-01-09', to: '2027-01-12' },
      recording: recorded(
        'two days of crashes',
        token,
        given.freshness('crashRateMetricSet'),
        given.vitalsQuery(
          'crashRateMetricSet',
          // The 11th and the 12th are not there yet.
          { from: [2027, 1, 9], to: [2027, 1, 11], metrics: crash },
          {
            rows: [
              given.vitalsRow([2027, 1, 9], {
                crashRate: '0.0125',
                crashRate28dUserWeighted: '0.01',
                userPerceivedCrashRate: '',
                distinctUsers: '200',
              }),
              given.vitalsRow([2027, 1, 10], { crashRate: null, distinctUsers: '100' }),
            ],
          },
        ),
      ),
      answer: {
        set: 'crash',
        by: null,
        available_to: '2027-01-10',
        rows: [
          {
            date: '2027-01-09',
            value: null,
            start_type: null,
            users: 200,
            metrics: {
              crash_rate: 0.0125,
              crash_rate_7d: null,
              crash_rate_28d: 0.01,
              user_perceived_crash_rate: 0,
              user_perceived_crash_rate_7d: null,
              user_perceived_crash_rate_28d: null,
            },
          },
          {
            date: '2027-01-10',
            value: null,
            start_type: null,
            users: 100,
            metrics: {
              crash_rate: null,
              crash_rate_7d: null,
              crash_rate_28d: null,
              user_perceived_crash_rate: null,
              user_perceived_crash_rate_7d: null,
              user_perceived_crash_rate_28d: null,
            },
          },
        ],
        is_complete: true,
      },
      needs: ['rows.0.startTime', 'rows.0.metrics'],
    },
  },
  writes: {
    reply_to_review: {
      args: { package_name: app, review_id: 'gp:AOqpTOE1', text },
      recording: recorded('a first reply', token, janesReview, reply(text)),
      answer: { review_id: 'gp:AOqpTOE1', text, replied_at: '2027-01-12T09:00:00.796Z' },
    },
    change_listing: {
      args: {
        package_name: app,
        locale: 'en-US',
        fields: { name: 'Pad', short_description: newShort },
        images: [
          { kind: 'icon', files: [{ media_type: 'image/png', base64: picture }] },
          {
            kind: 'phone_screenshots',
            files: [
              { media_type: 'image/png', base64: picture, is_ai_made: false },
              { media_type: 'image/jpeg', base64: second, is_ai_made: true },
            ],
          },
        ],
      },
      recording: recorded(
        'a new short description and new screenshots',
        token,
        given.opened,
        given.listings,
        patched,
        given.imagesOf('icon', [given.image('icon-1', hash(picture))]),
        given.imagesOf('phoneScreenshots', [given.image('phone-1', 'aa')]),
        call('DELETE', `${given.edit}/listings/en-US/phoneScreenshots`, null, { deleted: [] }),
        given.uploaded(
          'phoneScreenshots',
          'uploadType=media&aiGeneratedState=aiGeneratedStateNotAiGenerated',
          9,
          'phone-2',
        ),
        given.uploaded(
          'phoneScreenshots',
          'uploadType=media&aiGeneratedState=aiGeneratedStateAiGeneratedDeveloperAttested',
          11,
          'phone-3',
        ),
        given.imagesOf('phoneScreenshots', [given.image('phone-2', 'f0'), given.image('phone-3', 'f0')]),
        given.committed,
      ),
      answer: {
        package_name: app,
        locale: 'en-US',
        outcome: 'sent_for_review',
        changed: ['short_description', 'phone_screenshots'],
        edit_id: '1234',
      },
    },
  },
});

// ------------------------------------------------------------------------------------ what is Play's alone

function play(
  exchanges: readonly Exchange[],
  of: { connection?: Partial<ConnectionFacts>; credential?: Record<string, unknown> } = {},
) {
  const clock = createTestClock();
  const played = replay(recorded('one of its own', ...exchanges));
  const { context, arrived } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    {
      orgId: 'a0000000-0000-4000-8000-000000000000',
      connection: {
        id: 'a0000000-0000-4000-8000-000000000001',
        host: '',
        external_id: email,
        external_name: 'Pad',
        scopes: [],
        can_write: true,
        granted_resources: resources,
        selected_resources: [],
        ...of.connection,
      },
      credential: of.credential ?? credential,
    },
  );
  type Named = keyof typeof connector.reads | keyof typeof connector.writes;
  const run = (name: Named, args: unknown, more: { open_since?: Date } = {}): Promise<unknown> => {
    const { reads, writes } = connector as unknown as {
      reads: Record<string, { args: { parse(args: unknown): unknown }; run: Run }>;
      writes: Record<string, { args: { parse(args: unknown): unknown }; run: Run }>;
    };
    const operation = reads[name] ?? writes[name];
    if (operation === undefined) throw new Error(`There is no ${name}`);
    return drive(clock, operation.run(context, operation.args.parse(args), { key: 'placement-1', ...more }));
  };
  const check = (): Promise<CheckResult> => drive(clock, connector.check(context));
  const accept = (values: Record<string, string>) => {
    const { connect } = connector;
    return drive(clock, connect.accept(context, { values, can_write: true }));
  };
  return { run, check, accept, played, arrived };
}
type Run = (context: unknown, args: unknown, write: { key: string; open_since?: Date }) => Promise<unknown>;

describe('connecting', () => {
  test('says what is wrong with what was typed, and repeats none of it', async () => {
    const { accept } = play([]);
    await expect(accept({ key_file: '{"client_email":"a"}' })).rejects.toMatchObject({
      kind: 'invalid',
      message: 'This is not the key file of a Google service account',
    });
    await expect(accept({ key_file, reports_bucket: 'gs://my-bucket' })).rejects.toMatchObject({
      kind: 'invalid',
    });
    const broken = JSON.stringify({ ...account, private_key: 'marker-no-key' });
    const error = await accept({ key_file: broken }).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'credential_refused' });
    expect(String(error)).not.toContain('marker-no-key');
  });

  test('an account that nobody invited is refused, and a deleted key is a refused credential', async () => {
    const [firstPage] = given.appsPages;
    const alone = { ...(firstPage as Exchange), response: { status: 200, headers: {}, json: {} } };
    await expect(play([token, alone]).accept({ key_file })).rejects.toMatchObject({
      kind: 'forbidden',
      message: `${email} sees no app. Invite it in Users and permissions of Play Console`,
    });
    const refused = { ...token, response: { ...token.response, status: 400 } };
    const invalid = (error: string) => ({
      ...refused,
      response: { ...refused.response, json: { error, error_description: 'Invalid JWT Signature.' } },
    });
    for (const code of ['invalid_grant', 'invalid_client']) {
      await expect(play([invalid(code)]).accept({ key_file })).rejects.toMatchObject({
        kind: 'credential_refused',
      });
    }
  });

  test('one app, no bucket, and leave to write', async () => {
    const page = given.appsPages[1] as Exchange;
    const only = {
      ...page,
      request: { ...page.request, url: page.request.url.replace('&pageToken=page-2', '') },
    };
    const grant = await play([token, only]).accept({ key_file, reports_bucket: '' });
    expect(grant).toMatchObject({
      external_name: 'Pad',
      can_write: true,
      credential: { reports_bucket: null },
    });
  });
});

describe('its check', () => {
  const lacks = 'The current user has insufficient permissions to perform the requested operation.';
  const oldForm = { error: { code: 401, message: lacks, errors: [{ reason: 'permissionDenied' }] } };
  const denied = given.refusal(403, 'The caller does not have permission', 'PERMISSION_DENIED');

  test('tells each missing permission apart, though Google answers 401 to one of them', async () => {
    const { releases, reviews, reports, listing, reply: replying } = given.tried;
    const { check, played } = play(
      [
        token,
        ...given.appsPages,
        { ...reports, response: { status: 403, headers: {}, json: denied } },
        releases,
        { ...reviews, response: { status: 401, headers: {}, json: oldForm } },
        listing(403, denied),
        replying(403, denied),
      ],
      { connection: { selected_resources: [app] } },
    );
    const { capabilities } = await check();
    expect(capabilities).toMatchObject({
      'vitals.read': { state: 'works' },
      'reports.read': {
        state: 'refused',
        reason: expect.stringContaining(
          'Account permissions -> View app information and download bulk reports (read-only)',
        ),
      },
      'reviews.read': { state: 'refused', reason: expect.stringContaining(lacks) },
      'listing.write': { state: 'refused' },
      'reviews.reply': { state: 'refused' },
    });
    expect(played.left()).toEqual([]);
  });

  test('handles HTTP 204 No Content on releases and reviews check probes', async () => {
    const { reports, listing, reply: replying } = given.tried;
    const { check, played } = play(
      [
        token,
        ...given.appsPages,
        reports,
        given.empty('GET', `${given.about}/tracks/production/releases`),
        given.empty('GET', `${given.about}/reviews?maxResults=1`),
        listing(404, given.refusal(404, 'Edit not found.', 'NOT_FOUND')),
        replying(400, given.refusal(400, 'Bad Reply Request', 'INVALID_ARGUMENT')),
      ],
      { connection: { selected_resources: [app] } },
    );
    const { capabilities } = await check();
    expect(capabilities).toMatchObject({
      'vitals.read': { state: 'works' },
      'reports.read': { state: 'works' },
      'reviews.read': { state: 'works' },
    });
    expect(played.left()).toEqual([]);
  });

  test('a connection that only reads is never tried for writing, and no edit is opened', async () => {
    const { releases, reviews } = given.tried;
    const { check, played } = play([token, ...given.appsPages, releases, reviews], {
      connection: { can_write: false, selected_resources: [app] },
      credential: { ...account, reports_bucket: null },
    });
    const { capabilities, resources: found } = await check();
    // That the releases can be read does not show that an edit may be opened.
    expect(Object.keys(capabilities).sort()).toEqual(['reports.read', 'reviews.read', 'vitals.read']);
    expect(capabilities['reports.read']).toMatchObject({
      state: 'refused',
      reason: expect.stringContaining('Cloud Storage URI'),
    });
    expect(found).toEqual(resources);
    expect(played.asked.some(({ request }) => request.url.includes('/edits'))).toBe(false);
  });

  test('an API that is off in the project of the customer is theirs to switch on', async () => {
    const message =
      'Google Play Developer Reporting API has not been used in project 12 before or it is disabled.';
    const off = given.refusal(403, message, 'PERMISSION_DENIED', [{ reason: 'SERVICE_DISABLED' }]);
    const { reports, releases, reviews } = given.tried;
    const apps = { ...(given.appsPages[0] as Exchange), response: { status: 403, headers: {}, json: off } };
    const { check } = play([token, apps, reports, releases, reviews], {
      connection: { can_write: false, selected_resources: [app] },
    });
    const result = await check();
    expect(result.capabilities['vitals.read']).toMatchObject({
      state: 'refused',
      reason: expect.stringContaining(message),
    });
    expect(result.capabilities['reviews.read']).toEqual({ state: 'works' });
    expect(result.resources).toBeUndefined();
  });

  test('an app that was chosen and is gone is named', async () => {
    const { check } = play([token, ...given.appsPages, given.tried.reports], {
      connection: { selected_resources: ['dev.codonic.gone'] },
    });
    const { capabilities } = await check();
    expect(capabilities['listing.read']).toMatchObject({
      state: 'refused',
      reason: 'The service account no longer sees dev.codonic.gone',
    });
    expect(capabilities['reports.read']).toEqual({ state: 'works' });
  });

  test('tries every app that is read, and names the ones that lack a permission', async () => {
    const wave = given.triedOn('dev.codonic.wave');
    const nothing = given.refusal(404, 'Edit not found.', 'NOT_FOUND');
    const exchanges = [
      token,
      ...given.appsPages,
      given.tried.reports,
      given.tried.releases,
      { ...wave.releases, response: { status: 403, headers: {}, json: denied } },
      given.tried.reviews,
      wave.reviews,
      given.tried.listing(404, nothing),
      wave.listing(403, denied),
      given.tried.reply(404, nothing),
      wave.reply(403, denied),
    ];
    // Two that were chosen, and none, which means that all are read.
    for (const selected_resources of [[app, 'dev.codonic.wave'], []]) {
      const { check, played } = play(exchanges, { connection: { selected_resources } });
      const { capabilities } = await check();
      const refused = { state: 'refused', reason: expect.stringMatching(/^dev\.codonic\.wave: .*403/) };
      expect(capabilities).toMatchObject({
        'reviews.read': { state: 'works' },
        'listing.read': refused,
        'listing.write': refused,
        'reviews.reply': refused,
      });
      expect(JSON.stringify(capabilities)).not.toContain(app);
      expect(played.left()).toEqual([]);
    }
  });

  test('one app that is gone does not hide what is wrong with another', async () => {
    const { releases, reviews, reports } = given.tried;
    const { check, played } = play(
      [
        token,
        ...given.appsPages,
        reports,
        releases,
        { ...reviews, response: { status: 403, headers: {}, json: denied } },
      ],
      { connection: { can_write: false, selected_resources: ['dev.codonic.gone', app] } },
    );
    const { capabilities } = await check();
    expect(capabilities['reviews.read']).toMatchObject({
      state: 'refused',
      reason: expect.stringMatching(/no longer sees dev\.codonic\.gone\. dev\.codonic\.pad: .*403/),
    });
    expect(played.left()).toEqual([]);
  });

  test('calls no permission to write proven by an answer about what is not there', async () => {
    const { releases, reviews, reports, listing, reply: replying } = given.tried;
    const connection = { selected_resources: [app] };
    for (const [status, code] of [
      [404, 'NOT_FOUND'],
      [400, 'INVALID_ARGUMENT'],
    ] as const) {
      const answer = given.refusal(status, 'There is no such thing', code);
      const exchanges = [token, ...given.appsPages, reports, releases, reviews];
      const { check } = play([...exchanges, listing(status, answer), replying(status, answer)], {
        connection,
      });
      const { capabilities } = await check();
      expect(capabilities).not.toHaveProperty(['listing.write']);
      expect(capabilities).not.toHaveProperty(['reviews.reply']);
    }
  });

  test('an account that sees no app is told to be invited', async () => {
    const [first] = given.appsPages as [Exchange, Exchange];
    const none = { ...first, response: { status: 200, headers: {}, json: {} } };
    const { check, played } = play([token, none, given.tried.reports], {
      connection: { granted_resources: [] },
    });
    const refused = {
      state: 'refused',
      reason: 'The service account sees no app. Invite it in Users and permissions of Play Console',
    };
    expect(await check()).toMatchObject({
      resources: [],
      capabilities: {
        'vitals.read': refused,
        'reports.read': { state: 'works' },
        'listing.read': refused,
        'reviews.read': refused,
        'listing.write': refused,
        'reviews.reply': refused,
      },
    });
    expect(played.left()).toEqual([]);
  });

  test('goes on when the hour of the reviews of one app is spent, and says nothing of them', async () => {
    const wave = given.triedOn('dev.codonic.wave');
    const spent = { ...given.tried.reviews, response: { status: 429, headers: {}, json: given.reviewLimit } };
    const { check } = play(
      [
        token,
        ...given.appsPages,
        given.tried.reports,
        given.tried.releases,
        wave.releases,
        spent,
        wave.reviews,
      ],
      { connection: { can_write: false } },
    );
    const { capabilities } = await check();
    expect(capabilities).toMatchObject({ 'vitals.read': { state: 'works' } });
    expect(capabilities).not.toHaveProperty(['reviews.read']);
  });
});

describe('reading', () => {
  test('the hour of the reviews is spent: the wait is told and nothing is asked again', async () => {
    const [first] = given.reviewPages;
    const limited = {
      ...(first as Exchange),
      response: { status: 429, headers: { date: 'Tue, 12 Jan 2027 09:00:00 GMT' }, json: given.reviewLimit },
    };
    const { run, played } = play([token, limited]);
    const error = await run('reviews', { package_name: app }).catch((reason: unknown) => reason);
    expect(error).toMatchObject({
      kind: 'rate_limited',
      code: 'review_quota',
      message: `The reviews of ${app} may be read 200 times an hour, and that is used up`,
      retry_at: new Date('2027-01-12T10:00:00Z'),
    });
    // The host would pause every app, the reports and the listing for a quota that is the connection's.
    expect(isAboutConnection(error as ConnectorError)).toBe(false);
    expect(played.asked).toHaveLength(2);
  });

  test('a limit of all calls together is the connection’s, and passes within the minute', async () => {
    const [first, second] = given.reviewPages as [Exchange, Exchange];
    const message = 'Quota exceeded for quota metric "Queries" and limit "Queries per minute"';
    const limited = {
      ...first,
      response: { status: 429, headers: {}, json: given.refusal(429, message, 'RESOURCE_EXHAUSTED') },
    };
    const { run } = play([token, limited, first, second]);
    expect(await run('reviews', { package_name: app })).toMatchObject({ reviews: [janes, johns] });
    const error = await play([token, limited, limited, limited])
      .run('reviews', { package_name: app })
      .catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'rate_limited', status: 429 });
    expect(isAboutConnection(error as ConnectorError)).toBe(true);
  });

  test('more reviews than one read takes', async () => {
    const page = (at: number) =>
      call('GET', `${given.about}/reviews?maxResults=100${at === 1 ? '' : `&token=page-${at}`}`, null, {
        reviews: [given.answered],
        tokenPagination: { nextPageToken: `page-${at + 1}` },
      });
    const { run, played } = play([token, ...Array.from({ length: 21 }, (_, index) => page(index + 1))]);
    const { reviews, next_cursor } = (await run('reviews', { package_name: app })) as {
      reviews: unknown[];
      next_cursor: string;
    };
    expect([reviews.length, next_cursor]).toEqual([20, 'page-21']);
    expect(played.left()).toHaveLength(1);
  });

  test('more files, and more vitals, than one read takes', async () => {
    const files = Array.from({ length: 20 }, (_, index) =>
      call('GET', given.listUrl(given.performance, index === 0 ? '' : `&pageToken=page-${index + 1}`), null, {
        items: [given.object(`${given.performance}202701_country.csv`, String(index))],
        nextPageToken: `page-${index + 2}`,
      }),
    );
    const args = { package_name: app, kinds: ['store_performance'] };
    expect(await play([token, ...files]).run('report_files', args)).toMatchObject({ is_complete: false });

    const set = 'lmkRateMetricSet';
    const asked = {
      from: [2027, 1, 10] as [number, number, number],
      to: [2027, 1, 11] as [number, number, number],
      metrics: [
        'userPerceivedLmkRate',
        'userPerceivedLmkRate7dUserWeighted',
        'userPerceivedLmkRate28dUserWeighted',
        'distinctUsers',
      ],
    };
    const pages = Array.from({ length: 10 }, (_, index) =>
      given.vitalsQuery(set, index === 0 ? asked : { ...asked, page: `page-${index + 1}` }, {
        rows: [given.vitalsRow([2027, 1, 10], { userPerceivedLmkRate: '0.1' })],
        nextPageToken: `page-${index + 2}`,
      }),
    );
    const lmk = { package_name: app, set: 'low_memory_kill', from: '2027-01-10', to: '2027-01-10' };
    const answer = await play([token, given.freshness(set), ...pages]).run('vitals', lmk);
    expect(answer).toMatchObject({ is_complete: false });
    expect((answer as { rows: unknown[] }).rows).toHaveLength(10);
  });

  test('a file that Google writes anew between the two requests is there all the same', async () => {
    const path = `stats/ratings/ratings_${app}_202701_country.csv`;
    const lines = ['Date,Country,Daily Average Rating,Total Average Rating', '2027-01-04,US,4,4.16'];
    const args = { package_name: app, month: '2027-01' };
    const [content, about] = given.report(path, lines, '1');
    const gone = { ...content, response: { status: 404, headers: {}, text: 'No such object' } };
    const { run, played } = play([token, about, gone, ...given.report(path, lines, '2')]);
    expect(await run('ratings', args)).toMatchObject({ generation: '2', rows: [{ value: 'US' }] });
    expect(played.left()).toEqual([]);

    const always = play([token, about, gone, about, gone, about, gone]);
    await expect(always.run('ratings', args)).rejects.toMatchObject({
      kind: 'in_progress',
      code: 'file_changes',
      may_pass: true,
    });
  });

  test('goes on where an earlier read of the reviews stopped', async () => {
    const { run, played } = play([token, given.reviewPages[1] as Exchange]);
    expect(await run('reviews', { package_name: app, cursor: '12334566' })).toEqual({
      reviews: [johns],
      next_cursor: null,
    });
    expect(played.asked.at(-1)?.request.url).toContain('token=12334566');
  });

  test('every kind of file, from the first month', async () => {
    const { run } = play([token, ...given.filePages, given.reviewFiles]);
    const answer = await run('report_files', { package_name: app, kinds: ['store_performance', 'reviews'] });
    const { files } = answer as { files: { month: string; breakdown: string | null }[] };
    expect(files.map(({ month, breakdown }) => [month, breakdown])).toEqual([
      ['2026-11', 'country'],
      ['2027-01', 'country'],
      ['2027-01', 'traffic_source'],
      ['2026-12', null],
    ]);
  });

  test('a file by country, in UTF-8 and with the shorter name of its column', async () => {
    const [content, about] = given.report(`${given.performance}202701_country.csv`, []) as [
      Exchange,
      Exchange,
    ];
    const lines = ['Date,Country,Store listing acquisitions,Store listing visitors', '2027-01-04,US,3,20'];
    const plain = { ...content, response: { status: 200, headers: {}, text: lines.join('\r\n') } };
    const args = { package_name: app, month: '2027-01', breakdown: 'country' };
    expect(await play([token, plain, about]).run('store_performance', args)).toMatchObject({
      rows: [{ date: '2027-01-04', country: 'US', traffic_source: null, visitors: 20, acquisitions: 3 }],
    });
    const bad = (text: string) =>
      play([token, { ...plain, response: { ...plain.response, text } }, about]).run(
        'store_performance',
        args,
      );
    await expect(bad('Date,Country,Visits\n')).rejects.toMatchObject({
      kind: 'unexpected_answer',
      message: expect.stringContaining('Store listing visitors'),
    });
    await expect(bad(`${lines[0]}\n2027-01-04,US,3,many`)).rejects.toMatchObject({
      kind: 'unexpected_answer',
    });
    await expect(bad('')).rejects.toMatchObject({ kind: 'unexpected_answer' });
  });

  test('a file that is not there, and a connection without the bucket', async () => {
    const [, about] = given.report(`stats/ratings/ratings_${app}_202702_country.csv`, []) as [
      Exchange,
      Exchange,
    ];
    const none = { ...about, response: { status: 404, headers: {}, text: 'No such object' } };
    const args = { package_name: app, month: '2027-02' };
    await expect(play([token, none]).run('ratings', args)).rejects.toMatchObject({ kind: 'not_found' });
    const without = play([token], { credential: { ...account, reports_bucket: null } });
    await expect(without.run('ratings', args)).rejects.toMatchObject({ kind: 'forbidden' });
  });

  test('vitals by device, in two pages', async () => {
    const metrics = [50, 75, 90, 95, 99].map((part) => `anonRssAndSwapMemoryUsageP${part}`);
    const asked = {
      from: [2027, 1, 10],
      to: [2027, 1, 11],
      metrics: [...metrics, 'distinctUsers'],
    } as { from: [number, number, number]; to: [number, number, number]; metrics: string[] };
    const row = (device: string, value: string) =>
      given.vitalsRow([2027, 1, 10], { anonRssAndSwapMemoryUsageP90: value }, [
        { dimension: 'deviceModel', stringValue: device },
      ]);
    const set = 'anonRssAndSwapMemoryUsageMetricSet';
    const { run } = play([
      token,
      given.freshness(set),
      given.vitalsQuery(set, asked, { rows: [row('google/coral', '512')], nextPageToken: 'p2' }, [
        'deviceModel',
      ]),
      given.vitalsQuery(set, { ...asked, page: 'p2' }, { rows: [row('sony/xq', '640')] }, ['deviceModel']),
    ]);
    const args = {
      package_name: app,
      set: 'memory',
      from: '2027-01-10',
      to: '2027-01-10',
      by: 'device_model',
    };
    expect(await run('vitals', args)).toMatchObject({
      by: 'device_model',
      rows: [
        { value: 'google/coral', metrics: { p50: null, p90: 512 } },
        { value: 'sony/xq', metrics: { p90: 640 } },
      ],
    });
  });

  test('slow starts are always divided by the type of the start', async () => {
    const set = 'slowStartRateMetricSet';
    const metrics = ['slowStartRate', 'slowStartRate7dUserWeighted', 'slowStartRate28dUserWeighted'];
    const row = given.vitalsRow([2027, 1, 10], { slowStartRate28dUserWeighted: '0.05' }, [
      { dimension: 'startType', stringValue: 'COLD' },
      { dimension: 'versionCode', int64Value: '140' },
    ]);
    const { run } = play([
      token,
      given.freshness(set),
      given.vitalsQuery(
        set,
        { from: [2027, 1, 10], to: [2027, 1, 11], metrics: [...metrics, 'distinctUsers'] },
        { rows: [row] },
        ['startType', 'versionCode'],
      ),
    ]);
    const args = {
      package_name: app,
      set: 'slow_start',
      from: '2027-01-10',
      to: '2027-01-10',
      by: 'app_version',
    };
    expect(await run('vitals', args)).toMatchObject({
      rows: [{ start_type: 'COLD', value: '140', metrics: { slow_start_rate_28d: 0.05 } }],
    });
  });

  test('days that Google does not have yet are not asked for', async () => {
    const { run, played } = play([token, given.freshness('anrRateMetricSet')]);
    const args = { package_name: app, set: 'anr', from: '2027-01-11', to: '2027-01-12' };
    expect(await run('vitals', args)).toMatchObject({ available_to: '2027-01-10', rows: [] });
    expect(played.asked).toHaveLength(2);
  });

  test('gives the edit up when the reading fails halfway', async () => {
    const failing = { ...given.listings, response: { status: 404, headers: {}, json: {} } };
    const { run, played } = play([token, given.opened, given.details, failing, given.givenUp]);
    await expect(run('listing', { package_name: app })).rejects.toMatchObject({ kind: 'not_found' });
    expect(played.left()).toEqual([]);
  });
});

describe('a reply', () => {
  const args = { package_name: app, review_id: 'gp:AOqpTOE1', text };
  const withReply = (of: string) =>
    call('GET', given.reviewUrl('gp:AOqpTOE1'), null, {
      ...given.written,
      comments: [
        ...given.written.comments,
        { developerComment: { text: of, lastModified: { seconds: '1799744400' } } },
      ],
    });

  test('that is there already is not sent again', async () => {
    const { run, played } = play([token, withReply('Thank you,  Jane!')]);
    expect(await run('reply_to_review', args)).toMatchObject({ replied_at: '2027-01-12T09:00:00.000Z' });
    expect(played.asked).toHaveLength(2);
  });

  test('replaces only the one that it names', async () => {
    const other = withReply('Written in the console');
    await expect(play([token, other]).run('reply_to_review', args)).rejects.toMatchObject({
      kind: 'invalid',
      code: 'already_replied',
      happened: 'no',
    });
    const changed = play([token, other, reply(text)]);
    await expect(
      changed.run('reply_to_review', { ...args, replaces: 'Written in the console' }),
    ).resolves.toMatchObject({ text });
  });

  test('waits for the next day when the 2,000 of this app are spent, and the connection goes on', async () => {
    const sent = reply(text);
    const message = 'Quota exceeded for quota metric "Review replies" and limit "Review replies per day"';
    const limited = (headers: Record<string, string>): Exchange => ({
      ...sent,
      response: { status: 429, headers, json: given.refusal(429, message, 'RESOURCE_EXHAUSTED') },
    });
    const dates: Record<string, string>[] = [{ date: 'Tue, 12 Jan 2027 09:00:00 GMT' }, {}];
    for (const headers of dates) {
      const error = await play([token, janesReview, limited(headers)])
        .run('reply_to_review', args)
        .catch((reason: unknown) => reason);
      expect(error).toMatchObject({
        kind: 'rate_limited',
        code: 'review_quota',
        happened: 'no',
        retry_at: new Date('2027-01-13T08:00:00Z'),
      });
      expect(isAboutConnection(error as ConnectorError)).toBe(false);
    }
  });

  test('has at most 350 characters, and a review that is gone is not found', async () => {
    const { args: schema } = connector.writes.reply_to_review;
    expect(schema.safeParse({ ...args, text: '\u{1F58A}'.repeat(350) }).success).toBe(true);
    expect(schema.safeParse({ ...args, text: 'a'.repeat(351) }).success).toBe(false);
    const gone = { ...janesReview, response: { status: 404, headers: {}, json: {} } };
    await expect(play([token, gone]).run('reply_to_review', args)).rejects.toMatchObject({
      kind: 'not_found',
    });
  });
});

describe('a changed listing', () => {
  const args = { package_name: app, locale: 'en-US', fields: { short_description: newShort } };
  const refusedWith = (status: number, json: unknown): Exchange => ({
    ...given.committed,
    response: { status, headers: {}, json },
  });

  test('that says this already is not sent', async () => {
    const { run, played } = play([token, given.opened, given.listings, given.givenUp]);
    const same = { ...args, fields: { short_description: english.shortDescription } };
    expect(await run('change_listing', same)).toEqual({
      package_name: app,
      locale: 'en-US',
      outcome: 'already_there',
      changed: [],
      edit_id: null,
    });
    expect(played.left()).toEqual([]);
  });

  test.each([
    ['in_progress', 'CHANGES_ALREADY_IN_REVIEW', 400, given.inReview],
    [
      'in_progress',
      'edit_gone',
      400,
      given.refusal(
        400,
        'A change was made to the application outside of this Edit, please create a new edit.',
        'FAILED_PRECONDITION',
      ),
    ],
    [
      'invalid',
      'review_in_console',
      400,
      given.refusal(
        400,
        'Changes cannot be sent for review automatically. Please set the query parameter changesNotSentForReview to true.',
        'INVALID_ARGUMENT',
      ),
    ],
  ])('is %s with %s, and nothing of it is kept', async (kind, code, status, json) => {
    const { run, played } = play([
      token,
      given.opened,
      given.listings,
      patched,
      refusedWith(status, json),
      given.givenUp,
    ]);
    await expect(run('change_listing', args)).rejects.toMatchObject({ kind, code, happened: 'no' });
    expect(played.left()).toEqual([]);
  });

  test('is committed once, and nobody says how it ended when nobody knows', async () => {
    const { run, played } = play([token, given.opened, given.listings, patched, refusedWith(503, {})]);
    // An answer is kept with the key: the same key never sends it again, whatever the review said.
    expect(await run('change_listing', args)).toEqual({
      package_name: app,
      locale: 'en-US',
      outcome: 'unknown',
      changed: ['short_description'],
      edit_id: '1234',
    });
    expect(played.asked.filter(({ request }) => request.url === given.commitUrl)).toHaveLength(1);
    expect(played.left()).toEqual([]);
  });

  test('is not sent again after a try that stopped before it knew the end', async () => {
    const open_since = new Date('2027-01-12T08:00:00Z');
    // In review, rejected and never sent look the same: the edit shows what is live.
    const { run, played } = play([token, given.opened, given.listings, given.givenUp]);
    await expect(run('change_listing', args, { open_since })).rejects.toMatchObject({
      kind: 'unknown_outcome',
      happened: 'unknown',
    });
    expect(played.left()).toEqual([]);
    const live = { ...args, fields: { short_description: english.shortDescription } };
    const done = play([token, given.opened, given.listings, given.givenUp]);
    expect(await done.run('change_listing', live, { open_since })).toMatchObject({
      outcome: 'already_there',
    });
  });

  test('a failure before the commit has surely changed nothing', async () => {
    const down = (exchange: Exchange) => ({ ...exchange, response: { status: 503, headers: {} } });
    const icon = { kind: 'icon', files: [{ media_type: 'image/png', base64: picture }] };
    const withIcon = { package_name: app, locale: 'en-US', images: [icon] };
    const sent = given.uploaded('icon', 'uploadType=media', 9, 'icon-2');
    const begun = [token, given.opened, given.listings, given.imagesOf('icon', [])];
    const failed = play([...begun, down(sent), down(sent), down(sent), given.givenUp]);
    await expect(failed.run('change_listing', withIcon)).rejects.toMatchObject({
      kind: 'unavailable',
      happened: 'no',
    });
    expect(failed.arrived()).toBe(0);
    expect(failed.played.left()).toEqual([]);

    // The first one had arrived, so the second made two of it.
    const two = given.imagesOf('icon', [given.image('icon-1', 'f0'), given.image('icon-2', 'f0')]);
    const twice = play([...begun, down(sent), sent, two, given.givenUp]);
    await expect(twice.run('change_listing', withIcon)).rejects.toMatchObject({
      kind: 'in_progress',
      code: 'images_differ',
      happened: 'no',
    });
    expect(twice.arrived()).toBe(0);
    expect(twice.played.left()).toEqual([]);

    const one = given.imagesOf('icon', [given.image('icon-2', 'f0')]);
    const inReview = play([...begun, sent, one, refusedWith(400, given.inReview), given.givenUp]);
    await expect(inReview.run('change_listing', withIcon)).rejects.toMatchObject({
      kind: 'in_progress',
      happened: 'no',
    });
    // The host frees the key, so that it can be asked for when that review is over.
    expect(inReview.arrived()).toBe(0);
  });

  test('in a new language needs all three texts, and is then made', async () => {
    const french = { name: 'Pad', short_description: 'Des notes', full_description: 'Une page à vous.' };
    const some = play([token, given.opened, given.listings, given.givenUp]);
    await expect(
      some.run('change_listing', { ...args, locale: 'fr-FR', fields: { name: 'Pad' } }),
    ).rejects.toMatchObject({
      kind: 'invalid',
      message: 'A first listing in fr-FR needs short_description, full_description',
    });
    const body = { title: 'Pad', shortDescription: 'Des notes', fullDescription: 'Une page à vous.' };
    const made = call('PUT', `${given.edit}/listings/fr-FR`, body, { language: 'fr-FR', ...body });
    const all = play([token, given.opened, given.listings, made, given.committed]);
    expect(await all.run('change_listing', { ...args, locale: 'fr-FR', fields: french })).toMatchObject({
      outcome: 'sent_for_review',
      changed: ['name', 'short_description', 'full_description'],
    });
  });

  test('is refused before anything is sent when it breaks a limit', () => {
    const { args: schema } = connector.writes.change_listing;
    const image = { media_type: 'image/png', base64: picture };
    const accepts = (more: object) => schema.safeParse({ ...args, ...more }).success;
    expect(accepts({})).toBe(true);
    expect(accepts({ fields: {} })).toBe(false);
    expect(accepts({ fields: { name: 'a'.repeat(31) } })).toBe(false);
    expect(accepts({ fields: { short_description: 'a'.repeat(81) } })).toBe(false);
    expect(accepts({ fields: { full_description: 'a'.repeat(4001) } })).toBe(false);
    expect(accepts({ fields: { video_url: 'https://vimeo.com/1' } })).toBe(false);
    expect(accepts({ fields: { video_url: '' } })).toBe(true);
    expect(accepts({ images: [{ kind: 'icon', files: [image, image] }] })).toBe(false);
    expect(accepts({ images: [{ kind: 'phone_screenshots', files: Array(9).fill(image) }] })).toBe(false);
    expect(accepts({ package_name: '../other' })).toBe(false);
  });

  test('has no more images than can be sent in the time of one write', () => {
    const { args: schema } = connector.writes.change_listing;
    const kinds = ['phone', 'seven_inch', 'ten_inch', 'tv'].map((size) => `${size}_screenshots`);
    const problemOf = (sets: number, base64: string, each: number) =>
      schema.safeParse({
        ...args,
        images: kinds
          .slice(0, sets)
          .map((kind) => ({ kind, files: Array(each).fill({ media_type: 'image/png', base64 }) })),
      }).error?.issues[0]?.message;
    expect(problemOf(3, picture, 8)).toBeUndefined();
    expect(problemOf(4, picture, 8)).toBe('One change has at most 24 images');
    const large = 'A'.repeat(16 * 1024 * 1024);
    expect(problemOf(1, large, 5)).toBeUndefined();
    expect(problemOf(1, large, 6)).toBe('The images of one change have at most 60 MB together');
  });
});
