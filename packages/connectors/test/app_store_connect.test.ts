import { generateKeyPairSync, verify } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts, Credential } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import { ConnectorError } from '../src/core/errors.ts';
import { isAboutConnection } from '../src/core/health.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/app_store_connect/index.ts';
import {
  app,
  appsList,
  failed,
  get,
  item,
  library,
  list,
  lookup,
  many,
  otherApp,
  quota,
  recording,
  remove,
  reportRequest,
  requestsOf,
  segment,
  send,
  shown,
  to,
} from './app_store_connect.recordings.ts';

const pair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const readPair = pair();
const writePair = pair();
const pem = ({ privateKey }: ReturnType<typeof pair>) =>
  privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().trim();

const readOnly = {
  issuer_id: '57246542-96fe-1a63-e053-0824d011072a',
  key_id: '2X9R4HXF34',
  private_key: pem(readPair),
};
const credential = { ...readOnly, write_key_id: '7Q2M8KTD55', write_private_key: pem(writePair) };

// ------------------------------------------------------------------------------------------- the recordings

const reviewItem = (id: string, createdDate: string, response?: string) =>
  item(
    'customerReviews',
    id,
    {
      rating: 2,
      title: 'Loses my drawing',
      body: 'It closed twice while I was exporting.',
      reviewerNickname: 'inkling',
      createdDate,
      territory: 'USA',
    },
    { response: response === undefined ? { links: {} } : to('customerReviewResponses', response) },
  );
const responseItem = (id: string, responseBody: string, state = 'PUBLISHED') =>
  item('customerReviewResponses', id, {
    responseBody,
    lastModifiedDate: '2027-01-11T02:00:00-08:00',
    state,
  });
const reviewAnswer = (id: string, written_at: string, reply: unknown = null) => ({
  id,
  stars: 2,
  title: 'Loses my drawing',
  body: 'It closed twice while I was exporting.',
  author: 'inkling',
  written_at,
  territory: 'USA',
  reply,
});
const reply = 'Thank you. Version 2.4 saves before it exports.';
const replyAnswer = { id: 'answer-1', body: reply, changed_at: '2027-01-11T10:00:00.000Z', is_public: true };
const reviewsQuery = { sort: '-createdDate', include: 'response' };

const infoType = 'appInfos';
const infoLinks = (...texts: string[]) => ({
  appInfoLocalizations: many('appInfoLocalizations', ...texts),
  primaryCategory: to('appCategories', 'GRAPHICS_AND_DESIGN'),
  secondaryCategory: { data: null },
});
const infoText = (id: string, locale: string, name: string, subtitle: string) =>
  item('appInfoLocalizations', id, {
    locale,
    name,
    subtitle,
    privacyPolicyUrl: 'https://pad.example/privacy',
  });
const infos = (nextState = 'PREPARE_FOR_SUBMISSION') =>
  list(
    `/v1/apps/${app}/appInfos`,
    { include: 'appInfoLocalizations', 'limit[appInfoLocalizations]': 50 },
    [
      item(infoType, 'info-live', { state: 'READY_FOR_DISTRIBUTION' }, infoLinks('info-live-en')),
      item(infoType, 'info-next', { state: nextState }, infoLinks('info-next-en')),
    ],
    {
      included: [
        infoText('info-live-en', 'en-US', 'Pad', 'Draw anywhere'),
        infoText('info-next-en', 'en-US', 'Pad: Sketch', 'Draw anywhere'),
      ],
    },
  );
const versionItem = (id: string, versionString: string, appVersionState: string, createdDate: string) =>
  item('appStoreVersions', id, { platform: 'IOS', versionString, appVersionState, createdDate });
const liveVersion = versionItem('version-live', '2.3', 'READY_FOR_DISTRIBUTION', '2026-11-02T01:00:00-08:00');
const oldVersion = versionItem(
  'version-old',
  '2.2',
  'REPLACED_WITH_NEW_VERSION',
  '2026-09-02T01:00:00-08:00',
);
const nextVersion = (state = 'PREPARE_FOR_SUBMISSION') =>
  versionItem('version-next', '2.4', state, '2027-01-05T01:00:00-08:00');
const versions = (...items: unknown[]) =>
  list(`/v1/apps/${app}/appStoreVersions`, { 'filter[platform]': 'IOS' }, items);
const versionText = (id: string, more: object = {}, locale = 'en-US') =>
  item('appStoreVersionLocalizations', id, {
    locale,
    description: 'Pad is a place to draw.',
    keywords: 'draw,sketch',
    promotionalText: 'New brushes in January',
    whatsNew: 'Brushes.',
    marketingUrl: null,
    supportUrl: 'https://pad.example/help',
    ...more,
  });
const texts = (version: string, ...items: unknown[]) =>
  list(`/v1/appStoreVersions/${version}/appStoreVersionLocalizations`, {}, items);
const localizationPath = '/v1/appStoreVersionLocalizations';

const group = 'IPHONE_DYNAMIC_ISLAND_LARGE_PROFILE';
const placement = (id: string, asset: string, type = 'APP_SCREENSHOT') =>
  item(
    'appAssetLibraryPlacements',
    id,
    {
      mediaType: 'IMAGE',
      placementType: type,
      placementGroup: group,
      state: 'PARENT_PREPARE_FOR_SUBMISSION',
    },
    { image: to('appAssetLibraryImages', asset) },
  );
const image = (id: string) =>
  item('appAssetLibraryImages', id, {
    fileName: `${id}.png`,
    state: 'PREPARE_FOR_SUBMISSION',
    imageAsset: { templateUrl: `https://files.example/${id}/{w}x{h}bb.{f}`, width: 1320, height: 2868 },
  });
const placementQuery = { sort: 'placementGroupPosition', include: 'image,video' };
const placed = (localization: string, ids: [string, string][], query = {}) =>
  list(
    `${localizationPath}/${localization}/placements`,
    { ...placementQuery, ...query },
    ids.map(([id, asset]) => placement(id, asset)),
    { included: ids.map(([, asset]) => image(asset)) },
  );
const shownPlacement = (id: string, asset: string) => ({
  placement_id: id,
  type: 'APP_SCREENSHOT',
  group,
  asset_id: asset,
  file_name: `${asset}.png`,
  url: `https://files.example/${asset}/1320x2868bb.png`,
  width: 1320,
  height: 2868,
  state: 'PARENT_PREPARE_FOR_SUBMISSION',
  problems: [],
});
const localeAnswer = {
  locale: 'en-US',
  subtitle: 'Draw anywhere',
  privacy_policy_url: 'https://pad.example/privacy',
  description: 'Pad is a place to draw.',
  keywords: 'draw,sketch',
  promotional_text: 'New brushes in January',
  whats_new: 'Brushes.',
  marketing_url: null,
  support_url: 'https://pad.example/help',
};

const discoveryHead = [
  'Date',
  'App Name',
  'App Apple Identifier',
  'Event',
  'Page Type',
  'Page Title',
  'Source Type',
  'Source Info',
  'Campaign',
  'Engagement Type',
  'Device',
  'Platform Version',
  'Territory',
  'Counts',
  'Unique Counts',
];
const discoveryRow = (event: string, device: string, counts: [number, number], campaign = '') => [
  '2027-01-09',
  'Pad',
  app,
  event,
  'Product page',
  'Default',
  'Web referrer',
  'pad.example',
  campaign,
  '',
  device,
  'iOS 20.1',
  'US',
  ...counts,
];
const discoveryParts = [
  segment('part-1', [
    discoveryHead,
    discoveryRow('Impression', 'iPhone', [40, 31]),
    discoveryRow('Impression', 'iPad', [12, 9]),
  ]),
  segment('part-2', [
    discoveryHead,
    discoveryRow('Impression', 'iPhone', [5, 5]),
    discoveryRow('Page view', 'iPhone', [11, 10], 'january'),
  ]),
] as const;
const origin = {
  source: 'Web referrer',
  source_info: 'pad.example',
  campaign: null as string | null,
  page_type: 'Product page',
  page_title: 'Default',
  territory: 'US',
};
const segments = (file: string, ...records: unknown[]) =>
  list(`/v1/analyticsReportInstances/${file}/segments`, {}, records);

const experimentType = 'appStoreVersionExperiments';
const treatmentType = 'appStoreVersionExperimentTreatments';
const treatmentLocaleType = 'appStoreVersionExperimentTreatmentLocalizations';
const experimentItem = (id: string, more: object = {}, links?: object) =>
  item(
    experimentType,
    id,
    {
      name: 'First screenshots',
      platform: 'IOS',
      trafficProportion: 50,
      state: 'PREPARE_FOR_SUBMISSION',
      reviewRequired: true,
      startDate: null,
      endDate: null,
      ...more,
    },
    links,
  );
const experimentsPath = `/v1/apps/${app}/appStoreVersionExperimentsV2`;
const treatmentsPath = `/v2/${experimentType}/experiment-1/${treatmentType}`;
const treatmentLocalesPath = `/v1/${treatmentType}/treatment-1/${treatmentLocaleType}`;
const running = { state: 'APPROVED', startDate: '2027-01-12T01:00:00-08:00' };

const pageType = 'appCustomProductPages';
const pageVersionType = 'appCustomProductPageVersions';
const pageLocaleType = 'appCustomProductPageLocalizations';
const pageUrl = `https://apps.apple.com/us/app/pad/id${app}?ppid=45812c9b-c296-43d3-c6a0-c5a02f74bf6e`;
const pages = (...ids: string[]) =>
  list(
    `/v1/apps/${app}/${pageType}`,
    { include: pageVersionType, [`limit[${pageVersionType}]`]: 50 },
    ids.map((id) =>
      item(
        pageType,
        id,
        { name: 'Artists', url: pageUrl, visible: true },
        { [pageVersionType]: many(pageVersionType, 'page-version-1') },
      ),
    ),
    {
      included: ids.map(() =>
        item(pageVersionType, 'page-version-1', {
          version: '1',
          state: 'PREPARE_FOR_SUBMISSION',
          deepLink: 'https://pad.example/new',
        }),
      ),
    },
  );
const pageLocales = () =>
  list(`/v1/${pageVersionType}/page-version-1/${pageLocaleType}`, {}, [
    item(pageLocaleType, 'page-locale-1', { locale: 'en-US', promotionalText: 'Draw with a finger' }),
  ]);
const keywordsPath = `/v1/${pageLocaleType}/page-locale-1/relationships/searchKeywords`;
const pageKeywords = (...keywords: string[]) => list(keywordsPath, {}, many('appKeywords', ...keywords).data);
const addKeywords = (...keywords: string[]) => ({
  request: {
    method: 'POST',
    url: `https://api.appstoreconnect.apple.com${keywordsPath}`,
    body: many('appKeywords', ...keywords),
  },
  response: { status: 204, headers: {} },
});
const inline = (name: string) => `\${${name}}`;
const pageArgs = {
  app_id: app,
  name: 'Artists',
  deep_link: 'https://pad.example/new',
  localizations: [{ locale: 'en-US', promotional_text: 'Draw with a finger', keyword_ids: ['keyword-1'] }],
};
const pageAnswer = {
  page_id: 'page-1',
  version_id: 'page-version-1',
  url: pageUrl,
  localizations: [{ locale: 'en-US', id: 'page-locale-1' }],
};

const schedule = {
  territories: ['USA', 'CAN'],
  publishStart: '2027-01-20T00:00:00Z',
  eventStart: '2027-02-01T00:00:00Z',
  eventEnd: '2027-02-14T00:00:00Z',
};
const eventAttributes = {
  referenceName: 'February drawing challenge',
  badge: 'CHALLENGE',
  deepLink: 'https://pad.example/challenge',
  purchaseRequirement: 'NO_COST_ASSOCIATED',
  primaryLocale: 'en-US',
  priority: 'NORMAL',
  purpose: 'APPROPRIATE_FOR_ALL_USERS',
};
const eventWords = {
  name: 'Fourteen Days of Ink',
  shortDescription: 'One drawing a day',
  longDescription: 'Draw one small thing a day, and share it.',
};
const eventsQuery = { include: 'localizations', 'limit[localizations]': 50 };
const eventWith = (state: string, more: object, words: object, ...locales: string[]) =>
  list(
    `/v1/apps/${app}/appEvents`,
    eventsQuery,
    [
      item(
        'appEvents',
        'event-1',
        { ...eventAttributes, eventState: state, territorySchedules: [schedule], ...more },
        { localizations: many('appEventLocalizations', ...locales) },
      ),
    ],
    {
      included: locales.map((id) =>
        item('appEventLocalizations', id, { locale: 'en-US', ...eventWords, ...words }),
      ),
    },
  );
const eventList = (state: string, ...locales: string[]) => eventWith(state, {}, {}, ...locales);
const eventArgs = {
  app_id: app,
  name: 'February drawing challenge',
  badge: 'CHALLENGE',
  deep_link: 'https://pad.example/challenge',
  primary_locale: 'en-US',
  purpose: 'APPROPRIATE_FOR_ALL_USERS',
  schedules: [
    {
      territories: ['USA', 'CAN'],
      shown_from: '2027-01-20T00:00:00Z',
      starts_at: '2027-02-01T00:00:00Z',
      ends_at: '2027-02-14T00:00:00Z',
    },
  ],
  localizations: [
    {
      locale: 'en-US',
      name: eventWords.name,
      short: eventWords.shortDescription,
      long: eventWords.longDescription,
    },
  ],
};

const nominationAttributes = {
  name: 'Pad 2.4',
  type: 'APP_ENHANCEMENTS',
  description: 'Pad saves every stroke, also without a connection.',
  publishStartDate: '2027-02-10T00:00:00Z',
};
const nominationsList = (states: string, ...ids: string[]) =>
  list(
    '/v1/nominations',
    { 'filter[relatedApps]': app, 'filter[state]': states },
    ids.map((id) =>
      item('nominations', id, {
        ...nominationAttributes,
        state: 'SUBMITTED',
        submittedDate: '2027-01-12T01:00:00-08:00',
      }),
    ),
  );

const submissionItem = (id: string, state: string, submittedDate: string | null = null) =>
  item('reviewSubmissions', id, { platform: 'IOS', state, submittedDate });
const submissionsList = (query: object, ...items: unknown[]) =>
  list('/v1/reviewSubmissions', { 'filter[app]': app, ...query }, items);
const itemsQuery = {
  include: 'appCustomProductPageVersion,appStoreVersionExperimentV2,appEvent,appStoreVersion',
};
const submissionItems = (submission: string, ...items: unknown[]) =>
  list(`/v1/reviewSubmissions/${submission}/items`, itemsQuery, items);
const held = (id: string, state: string, links: object) =>
  item('reviewSubmissionItems', id, { state }, links);
const drafts = { 'filter[platform]': 'IOS', 'filter[state]': 'READY_FOR_REVIEW' };
const sent = {
  'filter[platform]': 'IOS',
  'filter[state]': 'WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES,CANCELING,COMPLETING,COMPLETE',
};
const submitArgs = {
  app_id: app,
  items: [
    { kind: 'custom_page', id: 'page-version-1' },
    { kind: 'event', id: 'event-1' },
  ],
};
const addItem = (links: object, id: string) =>
  send(
    'POST',
    '/v1/reviewSubmissionItems',
    {
      data: {
        type: 'reviewSubmissionItems',
        relationships: { reviewSubmission: to('reviewSubmissions', 'submission-1'), ...links },
      },
    },
    { type: 'reviewSubmissionItems', id },
  );
const submitSubmission = send(
  'PATCH',
  '/v1/reviewSubmissions/submission-1',
  { data: { type: 'reviewSubmissions', id: 'submission-1', attributes: { submitted: true } } },
  { type: 'reviewSubmissions', id: 'submission-1' },
);

const referenceName = 'first.png (placement-1)';
const inLibrary = (...items: unknown[]) =>
  list('/v1/appAssetLibraries/library-1/images', { 'filter[referenceName]': referenceName }, items);
const picture = Buffer.from('twelve bytes');
const part = (offset: number, length: number) => ({
  method: 'PUT',
  url: `https://store-032.blobstore.apple.com/itmspod12-assets/upload?part=${offset}`,
  offset,
  length,
  requestHeaders: [{ name: 'Content-Type', value: 'image/png' }],
});
const assetItem = (state: string, more: object = {}) =>
  item('appAssetLibraryImages', 'asset-1', { state, referenceName, ...more });
const uploading = assetItem('AWAITING_UPLOAD', { uploadOperations: [part(0, 8), part(8, 4)] });
const put = (offset: number, length: number, status = 200) => ({
  request: { method: 'PUT', url: part(offset, length).url, body: `[${length} bytes]` },
  response: { status, headers: {} },
});
const assetPath = '/v1/appAssetLibraryImages/asset-1';
const parts = [
  { offset: 0, length: 8 },
  { offset: 8, length: 4 },
];
const uploadArgs = {
  app_id: app,
  kind: 'image',
  use: 'listing',
  file_name: 'first.png',
  content: picture.toString('base64'),
};
const createAsset = send(
  'POST',
  '/v1/appAssetLibraryImages',
  {
    data: {
      type: 'appAssetLibraryImages',
      attributes: {
        category: 'APP_SCREENSHOTS_AND_PREVIEWS',
        fileName: 'first.png',
        fileSize: 12,
        referenceName,
      },
      relationships: { assetLibrary: to('appAssetLibraries', 'library-1') },
    },
  },
  uploading,
);
const finishAsset = send(
  'PATCH',
  '/v1/appAssetLibraryImages/asset-1',
  { data: { type: 'appAssetLibraryImages', id: 'asset-1', attributes: { uploaded: true } } },
  { type: 'appAssetLibraryImages', id: 'asset-1' },
);

const row = { 'filter[placementType]': 'APP_SCREENSHOT', 'filter[placementGroup]': group };
const placeArgs = {
  place: 'version',
  localization_id: 'text-next-en',
  type: 'APP_SCREENSHOT',
  group,
  asset_ids: ['asset-new', 'asset-kept'],
};

const createExperimentArgs = {
  app_id: app,
  name: 'First screenshots',
  share_percent: 50,
  variant: { name: 'Hands on glass' },
  locales: ['en-US'],
};
const createdExperiment = {
  experiment_id: 'experiment-1',
  treatment_id: 'treatment-1',
  localizations: [{ locale: 'en-US', id: 'treatment-locale-1' }],
};
const experimentRef = { type: experimentType, id: 'experiment-1' };

const updateArgs = {
  app_id: app,
  locale: 'en-US',
  subtitle: 'Draw without a pen',
  keywords: 'draw,finger',
};
const infoPatch = send(
  'PATCH',
  '/v1/appInfoLocalizations/info-next-en',
  {
    data: {
      type: 'appInfoLocalizations',
      id: 'info-next-en',
      attributes: { subtitle: 'Draw without a pen' },
    },
  },
  infoText('info-next-en', 'en-US', 'Pad: Sketch', 'Draw without a pen'),
);
const textPatch = (id: string, attributes: object) =>
  send(
    'PATCH',
    `${localizationPath}/${id}`,
    { data: { type: 'appStoreVersionLocalizations', id, attributes } },
    versionText(id, attributes),
  );

const probes = (requests = [reportRequest('request-1', false)]) => [
  appsList(),
  requestsOf(app, ...requests),
  get(`/v1/apps/${app}/customerReviews`, { sort: '-createdDate', limit: 1 }, []),
  get(`/v1/apps/${app}/appInfos`, { limit: 1 }, [{ type: infoType, id: 'info-live' }], {
    headers: quota(2800),
  }),
  library(),
  lookup('US', [shown]),
];
const tryKey = () => get('/v1/apps', { limit: 1 }, [{ type: 'apps', id: app }]);
const reads = ['apps.read', 'reports.read', 'reviews.read', 'listing.read', 'assets.read', 'ratings.read'];
const changes = connector.capabilities.filter((name) => !reads.includes(name));

// ------------------------------------------------------------------------------------------------ the suite

/**
 * The suite takes every 403 for a right that is missing. The public listing knows no rights and says with it
 * that it was asked too often, which the tests of the reviews below look at. So the suite, and nothing else,
 * is told of that one refusal in the words it expects.
 */
const { ratings } = connector.reads;
const forSuite = {
  ...connector,
  reads: {
    ...connector.reads,
    ratings: {
      ...ratings,
      run: (...given: Parameters<typeof ratings.run>) =>
        ratings.run(...given).catch((error: unknown) => {
          const isPace =
            error instanceof ConnectorError && error.kind === 'rate_limited' && error.status === null;
          throw isPace ? new ConnectorError('forbidden', error.message, { provider: error.provider }) : error;
        }),
    },
  },
};

describeConnector(forSuite, {
  credential,
  check: {
    recording: recording('a check with both keys', ...probes(), tryKey()),
    works: [...reads, ...changes],
  },
  connect: {
    given: { ...readOnly, write_key_id: '', write_private_key: '' },
    recording: recording('the apps of a team', appsList()),
    grant: {
      credential: readOnly,
      external_id: readOnly.issuer_id,
      external_name: 'Pad and 1 more',
      can_write: false,
      resources: [
        { ref: app, name: 'Pad', kind: 'app' },
        { ref: otherApp, name: 'Sketch', kind: 'app' },
      ],
    },
  },
  reads: {
    apps: {
      args: {},
      recording: recording('the apps of a team', appsList()),
      answer: {
        apps: [
          { id: app, name: 'Pad', bundle_id: 'example.shop.pad', sku: 'PAD', primary_locale: 'en-US' },
          {
            id: otherApp,
            name: 'Sketch',
            bundle_id: 'example.shop.sketch',
            sku: 'SKETCH',
            primary_locale: 'en-US',
          },
        ],
      },
      needs: ['data', 'data.0.id', 'data.0.attributes.name', 'data.1.attributes.bundleId'],
    },
    listing: {
      args: { app_id: app },
      recording: recording(
        'a live version and the next one',
        infos(),
        texts('version-live', versionText('text-live-en')),
        placed('text-live-en', [['placement-live', 'asset-live']]),
        texts('version-next', versionText('text-next-en', { whatsNew: null })),
        placed('text-next-en', []),
        versions(nextVersion('METADATA_REJECTED'), liveVersion, oldVersion),
      ),
      answer: {
        live: {
          version_id: 'version-live',
          version: '2.3',
          state: 'READY_FOR_DISTRIBUTION',
          created_at: '2026-11-02T09:00:00.000Z',
          categories: ['GRAPHICS_AND_DESIGN'],
          locales: [
            {
              ...localeAnswer,
              name: 'Pad',
              localization_id: 'text-live-en',
              media: [shownPlacement('placement-live', 'asset-live')],
            },
          ],
        },
        next: {
          version_id: 'version-next',
          version: '2.4',
          state: 'METADATA_REJECTED',
          created_at: '2027-01-05T09:00:00.000Z',
          categories: ['GRAPHICS_AND_DESIGN'],
          locales: [
            {
              ...localeAnswer,
              name: 'Pad: Sketch',
              whats_new: null,
              localization_id: 'text-next-en',
              media: [],
            },
          ],
        },
        media_refused: null,
      },
      needs: ['data.0.attributes.versionString', 'data.0.attributes.appVersionState'],
    },
    report_files: {
      args: { app_id: app, report: 'discovery', detail: 'detailed', from: '2027-01-08' },
      recording: recording(
        'the files of one report on two pages',
        requestsOf(app, reportRequest('request-old', true), reportRequest('request-1', false)),
        list(
          '/v1/analyticsReportRequests/request-1/reports',
          { 'filter[name]': 'App Store Discovery and Engagement Detailed' },
          [
            item('analyticsReports', 'report-1', {
              name: 'App Store Discovery and Engagement Detailed',
              category: 'APP_STORE_ENGAGEMENT',
            }),
          ],
        ),
        list(
          '/v1/analyticsReports/report-1/instances',
          { 'filter[granularity]': 'DAILY' },
          [
            item('analyticsReportInstances', 'file-3', {
              granularity: 'DAILY',
              processingDate: '2027-01-11',
            }),
            item('analyticsReportInstances', 'file-2', {
              granularity: 'DAILY',
              processingDate: '2027-01-10',
            }),
          ],
          { next: 'Mg.AMf' },
        ),
        list(
          '/v1/analyticsReports/report-1/instances',
          { 'filter[granularity]': 'DAILY', cursor: 'Mg.AMf' },
          [
            item('analyticsReportInstances', 'file-1', {
              granularity: 'DAILY',
              processingDate: '2027-01-07',
            }),
          ],
        ),
      ),
      answer: {
        request: { id: 'request-1', stopped: false },
        files: [
          { id: 'file-2', made_on: '2027-01-10' },
          { id: 'file-3', made_on: '2027-01-11' },
        ],
      },
      needs: ['data', 'data.0.id', 'data.0.attributes.processingDate'],
    },
    report: {
      args: { report: 'discovery', file_id: 'file-3' },
      recording: recording(
        'a file in two parts',
        discoveryParts[0].answer,
        discoveryParts[1].answer,
        segments('file-3', discoveryParts[0].record, discoveryParts[1].record),
      ),
      answer: {
        report: 'discovery',
        rows: [
          { date: '2027-01-09', event: 'impression', engagement: null, ...origin, count: 57, devices: 45 },
          {
            date: '2027-01-09',
            event: 'page_view',
            engagement: null,
            ...origin,
            campaign: 'january',
            count: 11,
            devices: 10,
          },
        ],
      },
      needs: ['data', 'data.0.attributes.url', 'data.1.attributes.checksum'],
    },
    reviews: {
      args: { app_id: app },
      recording: recording(
        'two pages of reviews',
        list(
          `/v1/apps/${app}/customerReviews`,
          reviewsQuery,
          [reviewItem('review-2', '2027-01-10T04:00:00-08:00', 'answer-1')],
          { included: [responseItem('answer-1', reply)], next: 'AQ.AI6' },
        ),
        list(`/v1/apps/${app}/customerReviews`, { ...reviewsQuery, cursor: 'AQ.AI6' }, [
          reviewItem('review-1', '2027-01-08T04:00:00-08:00'),
        ]),
      ),
      answer: {
        reviews: [
          reviewAnswer('review-2', '2027-01-10T12:00:00.000Z', replyAnswer),
          reviewAnswer('review-1', '2027-01-08T12:00:00.000Z'),
        ],
        next_cursor: null,
      },
      needs: [
        'data',
        'data.0.attributes.rating',
        'data.0.attributes.createdDate',
        'data.0.attributes.territory',
      ],
    },
    review: {
      args: { review_id: 'review-2' },
      recording: recording(
        'one review with a reply that waits',
        get(
          '/v1/customerReviews/review-2',
          { include: 'response' },
          reviewItem('review-2', '2027-01-10T04:00:00-08:00', 'answer-1'),
          { included: [responseItem('answer-1', reply, 'PENDING_PUBLISH')] },
        ),
      ),
      answer: reviewAnswer('review-2', '2027-01-10T12:00:00.000Z', { ...replyAnswer, is_public: false }),
      needs: ['data.id', 'data.attributes.rating', 'data.relationships'],
    },
    ratings: {
      args: { app_id: app, territories: ['US', 'CU', 'DE'] },
      recording: recording(
        'a territory with ratings, one without the app, and one without ratings',
        lookup('CU', []),
        lookup('DE', [
          {
            version: '2.3',
            averageUserRating: 0,
            userRatingCount: 0,
            averageUserRatingForCurrentVersion: 0,
            userRatingCountForCurrentVersion: 0,
          },
        ]),
        lookup('US', [shown]),
      ),
      answer: {
        ratings: [
          {
            territory: 'US',
            is_listed: true,
            rating: 4.6,
            count: 212,
            version: '2.3',
            version_rating: 4.7,
            version_count: 31,
          },
          {
            territory: 'CU',
            is_listed: false,
            rating: null,
            count: null,
            version: null,
            version_rating: null,
            version_count: null,
          },
          {
            territory: 'DE',
            is_listed: true,
            rating: null,
            count: 0,
            version: '2.3',
            version_rating: 0,
            version_count: 0,
          },
        ],
      },
      needs: ['results', 'results.0.averageUserRating', 'results.0.userRatingCount'],
    },
    asset: {
      args: { asset_id: 'asset-1', kind: 'image' },
      recording: recording(
        'a picture with alpha',
        get(
          '/v1/appAssetLibraryImages/asset-1',
          {},
          assetItem('FAILED', {
            stateDetails: [
              { code: 'IMAGE_ALPHA_NOT_ALLOWED', description: 'The image has an alpha channel.' },
            ],
          }),
        ),
      ),
      answer: {
        asset_id: 'asset-1',
        state: 'FAILED',
        is_ready: false,
        problems: ['The image has an alpha channel.'],
      },
      needs: ['data.attributes.state'],
    },
    asset_specs: {
      args: {},
      recording: recording(
        'the sizes of one screen',
        get('/v1/appAssetLibraryRefData', {}, [
          item('appAssetLibraryRefData', 'ref-data', {
            imageSpecs: [
              {
                specId: 'IPHONE_69_PORTRAIT',
                shortName: '6.9"',
                dimensions: { minWidth: 1320, maxWidth: 1320, minHeight: 2868, maxHeight: 2868 },
                aspectRatio: '110:239',
                compatiblePlacementTypes: ['APP_SCREENSHOT'],
                alphaAllowed: false,
                fileExtensions: ['png', 'jpg'],
                maxFileSize: 10_485_760,
              },
            ],
            videoSpecs: [
              {
                specId: 'IPHONE_PREVIEW',
                dimensions: { minWidth: 886, maxWidth: 886, minHeight: 1920, maxHeight: 1920 },
                compatiblePlacementTypes: ['APP_PREVIEW'],
                duration: { min: 'PT15S', max: 'PT30S' },
                audioRequired: false,
                fileExtensions: ['mp4'],
                maxFileSize: 524_288_000,
              },
            ],
            placementTypes: [
              {
                placementTypeId: 'APP_SCREENSHOT',
                specMappings: [{ placementGroupId: group, specs: ['IPHONE_69_PORTRAIT'] }],
              },
              {
                placementTypeId: 'EVENT_CARD_ASSET',
                acceptsAssetCategories: ['CREATIVE_ASSETS'],
                specMappings: [{ placementGroupId: 'ANY_PROFILE', specs: ['EVENT_CARD'] }],
              },
            ],
            placementProfileGroups: [
              {
                placementProfileGroupId: group,
                platform: 'IPHONE_APP_STORE',
                displayClassId: 'IPHONE_DYNAMIC_ISLAND_LARGE_DISPLAY',
              },
              { placementProfileGroupId: 'ANY_PROFILE', platform: 'ANY', displayClassId: 'DEFAULT' },
            ],
          }),
        ]),
      ),
      answer: {
        images: [
          {
            id: 'IPHONE_69_PORTRAIT',
            width: [1320, 1320],
            height: [2868, 2868],
            types: ['APP_SCREENSHOT'],
            extensions: ['png', 'jpg'],
            most_bytes: 10_485_760,
            may_be_transparent: false,
          },
        ],
        videos: [
          {
            id: 'IPHONE_PREVIEW',
            width: [886, 886],
            height: [1920, 1920],
            types: ['APP_PREVIEW'],
            extensions: ['mp4'],
            most_bytes: 524_288_000,
            shortest: 'PT15S',
            longest: 'PT30S',
            needs_sound: false,
          },
        ],
        groups: [
          {
            type: 'APP_SCREENSHOT',
            group,
            platform: 'IPHONE_APP_STORE',
            display_class: 'IPHONE_DYNAMIC_ISLAND_LARGE_DISPLAY',
            specs: ['IPHONE_69_PORTRAIT'],
          },
          {
            type: 'EVENT_CARD_ASSET',
            group: 'ANY_PROFILE',
            platform: 'ANY',
            display_class: 'DEFAULT',
            specs: ['EVENT_CARD'],
          },
        ],
      },
      needs: ['data.0.attributes.imageSpecs', 'data.0.attributes.imageSpecs.0.dimensions'],
    },
    experiments: {
      args: { app_id: app },
      recording: recording(
        'an experiment that runs',
        list(
          experimentsPath,
          { include: treatmentType, [`limit[${treatmentType}]`]: 50 },
          [experimentItem('experiment-1', running, { [treatmentType]: many(treatmentType, 'treatment-1') })],
          { included: [item(treatmentType, 'treatment-1', { name: 'Hands on glass', appIconName: null })] },
        ),
      ),
      answer: {
        experiments: [
          {
            id: 'experiment-1',
            name: 'First screenshots',
            platform: 'IOS',
            share_percent: 50,
            state: 'APPROVED',
            needs_review: true,
            started_at: '2027-01-12T09:00:00.000Z',
            ended_at: null,
            treatments: [{ id: 'treatment-1', name: 'Hands on glass', icon_name: null, applied_at: null }],
          },
        ],
      },
      needs: ['data.0.attributes.state', 'data.0.attributes.trafficProportion'],
    },
    custom_pages: {
      args: { app_id: app },
      recording: recording('one custom page', pages('page-1')),
      answer: {
        pages: [
          {
            id: 'page-1',
            name: 'Artists',
            url: pageUrl,
            is_visible: true,
            versions: [
              {
                id: 'page-version-1',
                version: '1',
                state: 'PREPARE_FOR_SUBMISSION',
                deep_link: 'https://pad.example/new',
              },
            ],
          },
        ],
      },
      needs: ['data.0.attributes.name', 'data.0.relationships'],
    },
    search_keywords: {
      args: { app_id: app, locale: 'en-US' },
      recording: recording(
        'the keywords of an app',
        list(`/v1/apps/${app}/searchKeywords`, { 'filter[platform]': 'IOS', 'filter[locale]': 'en-US' }, [
          { type: 'appKeywords', id: 'keyword-1' },
          { type: 'appKeywords', id: 'keyword-2' },
        ]),
      ),
      answer: { keyword_ids: ['keyword-1', 'keyword-2'] },
      needs: ['data', 'data.0.id'],
    },
    events: {
      args: { app_id: app },
      recording: recording('one event', eventList('PUBLISHED', 'event-locale-1')),
      answer: {
        events: [
          {
            id: 'event-1',
            name: 'February drawing challenge',
            state: 'PUBLISHED',
            badge: 'CHALLENGE',
            deep_link: 'https://pad.example/challenge',
            purchase_requirement: 'NO_COST_ASSOCIATED',
            primary_locale: 'en-US',
            priority: 'NORMAL',
            purpose: 'APPROPRIATE_FOR_ALL_USERS',
            schedules: [
              {
                territories: ['USA', 'CAN'],
                shown_from: '2027-01-20T00:00:00.000Z',
                starts_at: '2027-02-01T00:00:00.000Z',
                ends_at: '2027-02-14T00:00:00.000Z',
              },
            ],
            localizations: [
              {
                id: 'event-locale-1',
                locale: 'en-US',
                name: eventWords.name,
                short: eventWords.shortDescription,
                long: eventWords.longDescription,
              },
            ],
          },
        ],
      },
      needs: ['data.0.attributes.referenceName', 'data.0.attributes.eventState'],
    },
    nominations: {
      args: { app_id: app },
      recording: recording('one nomination', nominationsList('DRAFT,SUBMITTED,ARCHIVED', 'nomination-1')),
      answer: {
        nominations: [
          {
            id: 'nomination-1',
            name: 'Pad 2.4',
            type: 'APP_ENHANCEMENTS',
            description: 'Pad saves every stroke, also without a connection.',
            state: 'SUBMITTED',
            submitted_at: '2027-01-12T09:00:00.000Z',
            release_from: '2027-02-10T00:00:00.000Z',
            release_to: null,
          },
        ],
      },
      needs: ['data.0.attributes.name', 'data.0.attributes.state', 'data.0.attributes.publishStartDate'],
    },
    submissions: {
      args: { app_id: app },
      recording: recording(
        'a page that was rejected',
        submissionsList({}, submissionItem('submission-1', 'UNRESOLVED_ISSUES', '2027-01-11T01:00:00-08:00')),
        submissionItems(
          'submission-1',
          held('item-1', 'REJECTED', {
            appCustomProductPageVersion: to(pageVersionType, 'page-version-1'),
          }),
          held('item-2', 'APPROVED', { appStoreVersion: to('appStoreVersions', 'version-next') }),
        ),
      ),
      answer: {
        submissions: [
          {
            id: 'submission-1',
            platform: 'IOS',
            state: 'UNRESOLVED_ISSUES',
            submitted_at: '2027-01-11T09:00:00.000Z',
            items: [
              { id: 'item-1', state: 'REJECTED', kind: 'custom_page', subject_id: 'page-version-1' },
              { id: 'item-2', state: 'APPROVED', kind: 'version', subject_id: 'version-next' },
            ],
          },
        ],
      },
      needs: ['data', 'data.0.attributes.state', 'data.0.relationships'],
    },
  },
  writes: {
    reply_to_review: {
      args: { review_id: 'review-2', body: reply },
      recording: recording(
        'a reply',
        send(
          'POST',
          '/v1/customerReviewResponses',
          {
            data: {
              type: 'customerReviewResponses',
              attributes: { responseBody: reply },
              relationships: { review: to('customerReviews', 'review-2') },
            },
          },
          responseItem('answer-1', reply, 'PENDING_PUBLISH'),
        ),
      ),
      answer: { reply_id: 'answer-1' },
      found: recording(
        'the reply is there',
        get('/v1/customerReviews/review-2/response', {}, responseItem('answer-1', reply)),
      ),
      not_found: recording(
        'an older reply is there',
        get('/v1/customerReviews/review-2/response', {}, responseItem('answer-1', 'Thank you.')),
      ),
    },
    update_listing: {
      args: updateArgs,
      recording: recording(
        'two fields of the version that is open',
        versions(nextVersion(), liveVersion),
        texts('version-next', versionText('text-next-en')),
        infos(),
        infoPatch,
        textPatch('text-next-en', { keywords: 'draw,finger' }),
      ),
      answer: { version_id: 'version-next', version: '2.4' },
      found: recording(
        'both hold it',
        versions(nextVersion(), liveVersion),
        texts('version-next', versionText('text-next-en', { keywords: 'draw,finger' })),
        list(
          `/v1/apps/${app}/appInfos`,
          { include: 'appInfoLocalizations', 'limit[appInfoLocalizations]': 50 },
          [item(infoType, 'info-next', { state: 'PREPARE_FOR_SUBMISSION' }, infoLinks('info-next-en'))],
          { included: [infoText('info-next-en', 'en-US', 'Pad: Sketch', 'Draw without a pen')] },
        ),
      ),
      not_found: recording(
        'one of them does not',
        versions(nextVersion(), liveVersion),
        texts('version-next', versionText('text-next-en', { keywords: 'draw,finger' })),
        infos(),
      ),
    },
    update_promotional_text: {
      args: { app_id: app, locale: 'en-US', text: 'Two new inks' },
      recording: recording(
        'the text of now and of the next version',
        versions(nextVersion(), liveVersion),
        texts('version-live', versionText('text-live-en')),
        texts('version-next', versionText('text-next-en')),
        textPatch('text-live-en', { promotionalText: 'Two new inks' }),
        textPatch('text-next-en', { promotionalText: 'Two new inks' }),
      ),
      answer: { localization_ids: ['text-live-en', 'text-next-en'] },
      found: recording(
        'both hold it',
        versions(nextVersion(), liveVersion),
        texts('version-live', versionText('text-live-en', { promotionalText: 'Two new inks' })),
        texts('version-next', versionText('text-next-en', { promotionalText: 'Two new inks' })),
      ),
      not_found: recording(
        'neither does',
        versions(liveVersion),
        texts('version-live', versionText('text-live-en')),
      ),
    },
    upload_asset: {
      args: uploadArgs,
      recording: recording(
        'a file in two parts',
        library(),
        inLibrary(),
        createAsset,
        put(0, 8),
        put(8, 4),
        finishAsset,
      ),
      answer: { asset_id: 'asset-1' },
      found: recording('it is in the library', library(), inLibrary(assetItem('UPLOAD_COMPLETE'))),
      not_found: recording('it was begun and not finished', library(), inLibrary(uploading)),
    },
    reserve_asset: {
      args: { app_id: app, kind: 'image', use: 'listing', file_name: 'first.png', file_bytes: 12 },
      recording: recording('a record that names the parts', library(), createAsset),
      answer: { asset_id: 'asset-1', parts },
      found: recording('it was made', library(), inLibrary(uploading)),
      not_found: recording('it was not made', library(), inLibrary()),
    },
    upload_asset_part: {
      args: {
        asset_id: 'asset-1',
        kind: 'image',
        offset: 8,
        content: picture.subarray(8).toString('base64'),
      },
      recording: recording('the second part', get(assetPath, {}, uploading), put(8, 4)),
      answer: { asset_id: 'asset-1', offset: 8 },
      found: recording('the end was said', get(assetPath, {}, assetItem('UPLOAD_COMPLETE'))),
      not_found: recording('Apple waits for the file', get(assetPath, {}, uploading)),
    },
    finish_asset: {
      args: { asset_id: 'asset-1', kind: 'image' },
      recording: recording('the end is said', finishAsset),
      answer: { asset_id: 'asset-1' },
      found: recording('Apple reads the file', get(assetPath, {}, assetItem('UPLOAD_COMPLETE'))),
      not_found: recording('Apple waits for the file', get(assetPath, {}, uploading)),
    },
    place_assets: {
      args: placeArgs,
      recording: recording(
        'one goes, one stays and one comes first',
        placed(
          'text-next-en',
          [
            ['placement-gone', 'asset-gone'],
            ['placement-kept', 'asset-kept'],
          ],
          row,
        ),
        remove('/v1/appAssetLibraryPlacements/placement-gone'),
        send(
          'POST',
          '/v1/appAssetLibraryPlacements',
          {
            data: {
              type: 'appAssetLibraryPlacements',
              attributes: { placementType: 'APP_SCREENSHOT', placementGroup: group },
              relationships: {
                image: to('appAssetLibraryImages', 'asset-new'),
                appStoreVersionLocalization: to('appStoreVersionLocalizations', 'text-next-en'),
              },
            },
          },
          { type: 'appAssetLibraryPlacements', id: 'placement-new' },
        ),
        send(
          'POST',
          '/v1/appAssetLibraryPlacementOrderingRequests',
          {
            data: {
              type: 'appAssetLibraryPlacementOrderingRequests',
              attributes: { placementGroup: group },
              relationships: {
                orderedPlacements: many('appAssetLibraryPlacements', 'placement-new', 'placement-kept'),
                appStoreVersionLocalization: to('appStoreVersionLocalizations', 'text-next-en'),
              },
            },
          },
          { type: 'appAssetLibraryPlacementOrderingRequests', id: 'order-1' },
        ),
      ),
      answer: { placement_ids: ['placement-new', 'placement-kept'] },
      found: recording(
        'the row is as it should be',
        placed(
          'text-next-en',
          [
            ['placement-new', 'asset-new'],
            ['placement-kept', 'asset-kept'],
          ],
          row,
        ),
      ),
      not_found: recording(
        'the order is another one',
        placed(
          'text-next-en',
          [
            ['placement-kept', 'asset-kept'],
            ['placement-new', 'asset-new'],
          ],
          row,
        ),
      ),
    },
    create_experiment: {
      args: createExperimentArgs,
      recording: recording(
        'an experiment with one variant',
        list(experimentsPath, {}, [experimentItem('experiment-0', { name: 'Another', state: 'STOPPED' })]),
        send(
          'POST',
          `/v2/${experimentType}`,
          {
            data: {
              type: experimentType,
              attributes: { name: 'First screenshots', platform: 'IOS', trafficProportion: 50 },
              relationships: { app: to('apps', app) },
            },
          },
          experimentItem('experiment-1'),
        ),
        send(
          'POST',
          `/v1/${treatmentType}`,
          {
            data: {
              type: treatmentType,
              attributes: { name: 'Hands on glass' },
              relationships: { appStoreVersionExperimentV2: { data: experimentRef } },
            },
          },
          { type: treatmentType, id: 'treatment-1' },
        ),
        send(
          'POST',
          `/v1/${treatmentLocaleType}`,
          {
            data: {
              type: treatmentLocaleType,
              attributes: { locale: 'en-US' },
              relationships: { appStoreVersionExperimentTreatment: to(treatmentType, 'treatment-1') },
            },
          },
          { type: treatmentLocaleType, id: 'treatment-locale-1' },
        ),
      ),
      answer: createdExperiment,
      found: recording(
        'the whole is there',
        list(experimentsPath, {}, [experimentItem('experiment-1')]),
        list(treatmentsPath, {}, [item(treatmentType, 'treatment-1', { name: 'Hands on glass' })]),
        list(treatmentLocalesPath, {}, [
          item(treatmentLocaleType, 'treatment-locale-1', { locale: 'en-US' }),
        ]),
      ),
      not_found: recording(
        'its variant is missing',
        list(experimentsPath, {}, [experimentItem('experiment-1')]),
        list(treatmentsPath, {}, []),
      ),
    },
    start_experiment: {
      args: { experiment_id: 'experiment-1' },
      recording: recording(
        'an approved experiment is started',
        send(
          'PATCH',
          `/v2/${experimentType}/experiment-1`,
          { data: { ...experimentRef, attributes: { started: true } } },
          experimentItem('experiment-1', running),
        ),
      ),
      answer: {
        experiment_id: 'experiment-1',
        state: 'APPROVED',
        started_at: '2027-01-12T09:00:00.000Z',
        ended_at: null,
      },
      found: recording(
        'it runs',
        get(`/v2/${experimentType}/experiment-1`, {}, experimentItem('experiment-1', running)),
      ),
      not_found: recording(
        'it does not run',
        get(`/v2/${experimentType}/experiment-1`, {}, experimentItem('experiment-1', { state: 'APPROVED' })),
      ),
    },
    stop_experiment: {
      args: { experiment_id: 'experiment-1' },
      recording: recording(
        'a running experiment is stopped',
        send(
          'PATCH',
          `/v2/${experimentType}/experiment-1`,
          { data: { ...experimentRef, attributes: { started: false } } },
          experimentItem('experiment-1', {
            ...running,
            state: 'STOPPED',
            endDate: '2027-01-12T01:00:00-08:00',
          }),
        ),
      ),
      answer: {
        experiment_id: 'experiment-1',
        state: 'STOPPED',
        started_at: '2027-01-12T09:00:00.000Z',
        ended_at: '2027-01-12T09:00:00.000Z',
      },
      found: recording(
        'it is stopped',
        get(
          `/v2/${experimentType}/experiment-1`,
          {},
          experimentItem('experiment-1', {
            ...running,
            state: 'STOPPED',
            endDate: '2027-01-12T01:00:00-08:00',
          }),
        ),
      ),
      not_found: recording(
        'it still runs',
        get(`/v2/${experimentType}/experiment-1`, {}, experimentItem('experiment-1', running)),
      ),
    },
    create_custom_page: {
      args: pageArgs,
      recording: recording(
        'a page with one language and one keyword',
        pages(),
        send(
          'POST',
          `/v1/${pageType}`,
          {
            data: {
              type: pageType,
              attributes: { name: 'Artists' },
              relationships: {
                app: to('apps', app),
                [pageVersionType]: many(pageVersionType, inline('version')),
              },
            },
            included: [
              {
                type: pageVersionType,
                id: inline('version'),
                attributes: { deepLink: 'https://pad.example/new' },
                relationships: { [pageLocaleType]: many(pageLocaleType, inline('language-0')) },
              },
              {
                type: pageLocaleType,
                id: inline('language-0'),
                attributes: { locale: 'en-US', promotionalText: 'Draw with a finger' },
              },
            ],
          },
          { type: pageType, id: 'page-1' },
        ),
        pages('page-1'),
        pageLocales(),
        pageKeywords(),
        addKeywords('keyword-1'),
      ),
      answer: pageAnswer,
      found: recording('the page is there', pages('page-1'), pageLocales(), pageKeywords('keyword-1')),
      not_found: recording('the page has no keyword yet', pages('page-1'), pageLocales(), pageKeywords()),
    },
    show_custom_page: {
      args: { page_id: 'page-1', is_visible: false },
      recording: recording(
        'a page is hidden',
        send(
          'PATCH',
          `/v1/${pageType}/page-1`,
          { data: { type: pageType, id: 'page-1', attributes: { visible: false } } },
          { type: pageType, id: 'page-1' },
        ),
      ),
      answer: { page_id: 'page-1', is_visible: false },
      found: recording(
        'it is hidden',
        get(`/v1/${pageType}/page-1`, {}, item(pageType, 'page-1', { visible: false })),
      ),
      not_found: recording(
        'it is shown',
        get(`/v1/${pageType}/page-1`, {}, item(pageType, 'page-1', { visible: true })),
      ),
    },
    create_event: {
      args: eventArgs,
      recording: recording(
        'an event in one language',
        list(`/v1/apps/${app}/appEvents`, eventsQuery, []),
        send(
          'POST',
          '/v1/appEvents',
          {
            data: {
              type: 'appEvents',
              attributes: {
                ...eventAttributes,
                territorySchedules: [schedule],
              },
              relationships: { app: to('apps', app) },
            },
          },
          { type: 'appEvents', id: 'event-1' },
        ),
        send(
          'POST',
          '/v1/appEventLocalizations',
          {
            data: {
              type: 'appEventLocalizations',
              attributes: { locale: 'en-US', ...eventWords },
              relationships: { appEvent: to('appEvents', 'event-1') },
            },
          },
          { type: 'appEventLocalizations', id: 'event-locale-1' },
        ),
      ),
      answer: { event_id: 'event-1', localizations: [{ locale: 'en-US', id: 'event-locale-1' }] },
      found: recording('the event is there', eventList('DRAFT', 'event-locale-1')),
      not_found: recording('it has no text yet', eventList('DRAFT')),
    },
    nominate: {
      args: {
        app_id: app,
        name: 'Pad 2.4',
        type: 'APP_ENHANCEMENTS',
        description: 'Pad saves every stroke, also without a connection.',
        release_from: '2027-02-10T00:00:00Z',
        device_families: ['IPHONE', 'IPAD'],
        locales: ['en-US'],
        event_ids: ['event-1'],
      },
      recording: recording(
        'a nomination',
        send(
          'POST',
          '/v1/nominations',
          {
            data: {
              type: 'nominations',
              attributes: {
                ...nominationAttributes,
                submitted: true,
                deviceFamilies: ['IPHONE', 'IPAD'],
                locales: ['en-US'],
                hasInAppEvents: true,
                launchInSelectMarketsFirst: false,
                preOrderEnabled: false,
              },
              relationships: {
                relatedApps: many('apps', app),
                inAppEvents: many('appEvents', 'event-1'),
              },
            },
          },
          { type: 'nominations', id: 'nomination-1' },
        ),
      ),
      answer: { nomination_id: 'nomination-1' },
      found: recording('it was sent', nominationsList('SUBMITTED', 'nomination-1')),
      not_found: recording('it was not', nominationsList('SUBMITTED')),
    },
    submit_for_review: {
      args: submitArgs,
      recording: recording(
        'a page and an event go to review',
        submissionsList(drafts),
        send(
          'POST',
          '/v1/reviewSubmissions',
          {
            data: {
              type: 'reviewSubmissions',
              attributes: { platform: 'IOS' },
              relationships: { app: to('apps', app) },
            },
          },
          { type: 'reviewSubmissions', id: 'submission-1' },
        ),
        addItem({ appCustomProductPageVersion: to(pageVersionType, 'page-version-1') }, 'item-1'),
        addItem({ appEvent: to('appEvents', 'event-1') }, 'item-2'),
        submitSubmission,
      ),
      answer: { submission_id: 'submission-1' },
      found: recording(
        'they are in review',
        submissionsList(sent, submissionItem('submission-1', 'IN_REVIEW', '2027-01-12T01:00:00-08:00')),
        submissionItems(
          'submission-1',
          held('item-1', 'READY_FOR_REVIEW', {
            appCustomProductPageVersion: to(pageVersionType, 'page-version-1'),
          }),
          held('item-2', 'READY_FOR_REVIEW', { appEvent: to('appEvents', 'event-1') }),
        ),
      ),
      not_found: recording('nothing was sent', submissionsList(sent)),
    },
  },
});

// ------------------------------------------------------------------------------------------ what it does more

const facts: ConnectionFacts = {
  id: 'a0000000-0000-4000-8000-000000000001',
  host: '',
  external_id: readOnly.issuer_id,
  external_name: 'Pad',
  scopes: [],
  can_write: true,
  granted_resources: [],
  selected_resources: [app],
};

function setUp(
  given: Recording | typeof globalThis.fetch,
  of: { credential?: Credential; connection?: Partial<ConnectionFacts> } = {},
) {
  const played = typeof given === 'function' ? null : replay(given);
  const clock = createTestClock();
  const { context, redactor } = createContext(
    {
      fetch: played?.fetch ?? (given as typeof globalThis.fetch),
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: facts.id, connection: { ...facts, ...of.connection }, credential: of.credential ?? credential },
  );
  type Operation = { args: { parse(value: unknown): unknown } };
  const all = { ...connector.reads, ...connector.writes } as unknown as Record<
    string,
    Operation & { run(c: typeof context, args: unknown, write: { key: string }): Promise<unknown> }
  >;
  const run = (name: string, args: unknown): Promise<unknown> => {
    const operation = all[name];
    if (operation === undefined) throw new Error(`There is no ${name}`);
    return drive(clock, operation.run(context, operation.args.parse(args), { key: 'placement-1' }));
  };
  /** What the host asks when nobody knows how the first try ended. */
  const find = (
    name: keyof typeof connector.writes,
    args: unknown,
    since = clock.now(),
  ): Promise<unknown> => {
    const operation = connector.writes[name] as unknown as Operation & {
      find(c: typeof context, args: unknown, write: { key: string; since: Date }): Promise<unknown>;
    };
    return drive(clock, operation.find(context, operation.args.parse(args), { key: 'placement-1', since }));
  };
  return { context, clock, redactor, played, run, find };
}
const failure = async (work: Promise<unknown>): Promise<ConnectorError> =>
  work.then(
    () => {
      throw new Error('It did not fail');
    },
    (error: ConnectorError) => error,
  );
const claims = (headers: Headers | undefined) => {
  const token = headers?.get('authorization')?.replace('Bearer ', '') ?? '';
  const [head = '', body = '', signature = ''] = token.split('.');
  const read = (text: string) => JSON.parse(Buffer.from(text, 'base64url').toString());
  return { head: read(head), body: read(body), signed: `${head}.${body}`, signature };
};

describe('the token', () => {
  test('is signed with the key of the team, lives less than 20 minutes and is used again', async () => {
    const { run, played } = setUp(recording('twice', appsList(), appsList()));
    await run('apps', {});
    await run('apps', {});
    const [first, second] = played?.asked ?? [];
    const { head, body, signed, signature } = claims(first?.headers);
    expect(head).toEqual({ alg: 'ES256', typ: 'JWT', kid: readOnly.key_id });
    expect(body).toMatchObject({ iss: readOnly.issuer_id, aud: 'appstoreconnect-v1' });
    expect(body.iat).toBe(Date.parse('2027-01-12T09:00:00Z') / 1000);
    expect(body.exp - body.iat).toBeLessThan(1200);
    const isGood = verify(
      'sha256',
      Buffer.from(signed),
      { key: readPair.publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    );
    expect(isGood).toBe(true);
    expect(second?.headers.get('authorization')).toBe(first?.headers.get('authorization'));
  });

  test('is made anew before it ends', async () => {
    const { run, played, clock } = setUp(recording('twice', appsList(), appsList()));
    await run('apps', {});
    await clock.advance(18.5 * 60_000);
    await run('apps', {});
    const [first, second] = played?.asked ?? [];
    expect(second?.headers.get('authorization')).not.toBe(first?.headers.get('authorization'));
  });

  test('of the second key is used for changes, and that of the first for reading', async () => {
    const { reply_to_review } = connector.writes;
    expect(reply_to_review.capability).toBe('reviews.reply');
    const { run, played } = setUp(
      recording(
        'a reply',
        send(
          'POST',
          '/v1/customerReviewResponses',
          {
            data: {
              type: 'customerReviewResponses',
              attributes: { responseBody: reply },
              relationships: { review: to('customerReviews', 'review-2') },
            },
          },
          responseItem('answer-1', reply),
        ),
        appsList(),
      ),
    );
    await run('reply_to_review', { review_id: 'review-2', body: reply });
    await run('apps', {});
    expect(played?.asked.map(({ headers }) => claims(headers).head.kid)).toEqual([
      credential.write_key_id,
      readOnly.key_id,
    ]);
  });

  test('is not made for a change when there is no second key', async () => {
    const { run, played } = setUp(recording('nothing'), { credential: readOnly });
    const error = await failure(run('reply_to_review', { review_id: 'review-2', body: reply }));
    expect(error).toMatchObject({ kind: 'forbidden', happened: 'no' });
    expect(error.message).toContain('App Manager');
    expect(played?.asked).toEqual([]);
  });

  test.each([
    ['no key at all', 'a text that is no key'],
    [
      'another kind of key',
      generateKeyPairSync('rsa', { modulusLength: 2048 })
        .privateKey.export({ type: 'pkcs8', format: 'pem' })
        .toString(),
    ],
  ])('of %s is refused before anything is sent, and the key is not repeated', async (_, private_key) => {
    const { run, played } = setUp(recording('nothing'), { credential: { ...readOnly, private_key } });
    const error = await failure(run('apps', {}));
    expect(error.kind).toBe('credential_refused');
    expect(`${error.stack}`).not.toContain(private_key);
    expect(played?.asked).toEqual([]);
  });
});

describe('connecting', () => {
  const accept = (exchanges: Recording, values: Record<string, string>, can_write: boolean) => {
    const set = setUp(exchanges, { credential: values });
    const { connect } = connector;
    return { ...set, grant: drive(set.clock, connect.accept(set.context, { values, can_write })) };
  };

  test('keeps the second key when the connection may change things, after it was tried', async () => {
    const { grant, played } = accept(recording('both keys', appsList(), tryKey()), credential, true);
    expect(await grant).toMatchObject({ can_write: true, credential: { ...credential } });
    expect(claims(played?.asked[1]?.headers).head.kid).toBe(credential.write_key_id);
  });

  test('does not keep it otherwise', async () => {
    const { grant } = accept(recording('one key', appsList()), credential, false);
    expect((await grant).credential).toEqual(readOnly);
  });

  test('asks for the second key before it may change anything, and for both halves of a key', async () => {
    const none = await failure(accept(recording('one key', appsList()), readOnly, true).grant);
    expect(none).toMatchObject({ kind: 'invalid' });
    expect(none.message).toContain('App Manager');
    const half = { ...readOnly, write_key_id: '7Q2M8KTD55' };
    expect((await failure(accept(recording('nothing'), half, true).grant)).message).toContain('both');
  });

  test('refuses a key that sees no app', async () => {
    const { grant } = accept(recording('no app', list('/v1/apps', { sort: 'name' }, [])), readOnly, false);
    expect(await failure(grant)).toMatchObject({ kind: 'invalid' });
  });

  test('starts the reports with a key of an Admin, where they do not run, and does not keep the key', async () => {
    const adminPair = pair();
    const values = { ...readOnly, admin_key_id: 'ADMIN00001', admin_private_key: pem(adminPair) };
    const { grant, played } = accept(
      recording(
        'one app has them',
        appsList(),
        requestsOf(app, reportRequest('request-1', false)),
        requestsOf(otherApp),
        send(
          'POST',
          '/v1/analyticsReportRequests',
          {
            data: {
              type: 'analyticsReportRequests',
              attributes: { accessType: 'ONGOING' },
              relationships: { app: to('apps', otherApp) },
            },
          },
          reportRequest('request-2', false),
        ),
      ),
      values,
      false,
    );
    expect((await grant).credential).toEqual(readOnly);
    expect(played?.left()).toEqual([]);
    expect(played?.asked.map(({ headers }) => claims(headers).head.kid)).toEqual([
      readOnly.key_id,
      'ADMIN00001',
      'ADMIN00001',
      'ADMIN00001',
    ]);
  });
});

describe('a key that is to start the reports', () => {
  test('and has not the role Admin is refused, and the connection is told why', async () => {
    const values = { ...readOnly, admin_key_id: 'ADMIN00001', admin_private_key: pem(pair()) };
    const list = requestsOf(app);
    const { context, clock } = setUp(
      recording('a key of the role App Manager', appsList(), list, {
        request: {
          method: 'POST',
          url: 'https://api.appstoreconnect.apple.com/v1/analyticsReportRequests',
          body: {
            data: {
              type: 'analyticsReportRequests',
              attributes: { accessType: 'ONGOING' },
              relationships: { app: to('apps', app) },
            },
          },
        },
        response: { status: 403, headers: {}, json: { errors: [{ code: 'FORBIDDEN_ERROR' }] } },
      }),
      { credential: values },
    );
    const error = await failure(
      drive(clock, connector.connect.accept(context, { values, can_write: false })),
    );
    expect(error.kind).toBe('invalid');
    expect(error.message).toContain('role Admin');
  });
});

describe('the check', () => {
  const check = (given: Recording, of: Parameters<typeof setUp>[1] = {}) => {
    const { context, clock } = setUp(given, of);
    return drive(clock, connector.check(context));
  };

  test('says how much of the hour is used, and nothing of changes when it may only read', async () => {
    const result = await check(recording('a key for reading', ...probes()), {
      credential: readOnly,
      connection: { can_write: false },
    });
    expect(result.quota_used).toBeCloseTo(0.2);
    expect(Object.keys(result.capabilities).sort()).toEqual([...reads].sort());
    expect(result.resources).toHaveLength(2);
  });

  test.each([
    ['were never started', [], 'never started'],
    ['were stopped', [reportRequest('request-1', true)], 'Apple stopped'],
  ])('tells that the reports %s', async (_, requests, word) => {
    const { capabilities } = await check(recording('no reports', ...probes(requests as never), tryKey()));
    expect(capabilities['reports.read']).toMatchObject({ state: 'refused' });
    expect(JSON.stringify(capabilities['reports.read'])).toContain(word);
    expect(JSON.stringify(capabilities['reports.read'])).toContain(
      'Connect again and give a key of the role',
    );
    // No key that a connection keeps can start them.
    expect(Object.keys(capabilities)).not.toContain('reports.request');
    expect(capabilities['reviews.read']).toEqual({ state: 'works' });
  });

  test('explains Access to Reports when analyticsReportRequests returns 403', async () => {
    const [apps, , reviews, info, files, rating] = probes();
    const refusal = failed(
      `/v1/apps/${app}/analyticsReportRequests?filter%5BaccessType%5D=ONGOING&limit=200`,
      403,
      {
        code: 'FORBIDDEN_ERROR',
        title: 'This request is forbidden for security reasons',
        detail: 'The API key in use does not allow this request',
      },
    );
    const { capabilities } = await check(
      recording(
        'no report permission',
        ...[apps, refusal, reviews, info, files, rating].flatMap((one) => one ?? []),
        tryKey(),
      ),
    );
    expect(capabilities['reports.read']).toMatchObject({
      state: 'refused',
      reason: expect.stringContaining('Additional Permissions -> Access to Reports (Sales and Reports)'),
    });
  });

  test('tells which part the role of the key leaves out, in the words of Apple', async () => {
    const [apps, requests, , info, files, rating] = probes();
    const detail = 'The API key in use does not allow this request';
    const refusal = failed(`/v1/apps/${app}/customerReviews?sort=-createdDate&limit=1`, 403, {
      code: 'FORBIDDEN_ERROR',
      title: 'This request is forbidden for security reasons',
      detail,
    });
    const { capabilities } = await check(
      recording(
        'no reviews',
        ...[apps, requests, refusal, info, files, rating].flatMap((one) => one ?? []),
        tryKey(),
      ),
    );
    expect(capabilities['reviews.read']).toMatchObject({
      state: 'refused',
      reason: expect.stringContaining(detail),
    });
    expect(capabilities['listing.read']).toEqual({ state: 'works' });
  });

  test('keeps the reading when only the second key was revoked', async () => {
    const refusal = failed('/v1/apps?limit=1', 401, {
      code: 'NOT_AUTHORIZED',
      title: 'Authentication credentials are missing or invalid.',
    });
    const { capabilities } = await check(recording('a revoked key', ...probes(), refusal));
    expect(capabilities['apps.read']).toEqual({ state: 'works' });
    for (const name of changes) expect(capabilities[name]).toMatchObject({ state: 'refused' });
  });
});

describe('the public listing in the check', () => {
  const [last] = probes().slice(-1);
  test.each([
    ['asked too often', 403],
    ['down', 503],
  ])('that is %s takes no right away and leaves the rest of the check', async (_, status) => {
    const refusal = {
      request: last?.request ?? { method: 'GET', url: '' },
      response: { status, headers: {} },
    };
    const tries = status === 503 ? [refusal, refusal, refusal] : [refusal];
    const { context, clock } = setUp(
      recording('no ratings now', ...probes().slice(0, -1), ...tries, tryKey()),
    );
    const { capabilities } = await drive(clock, connector.check(context));
    expect(Object.keys(capabilities)).not.toContain('ratings.read');
    expect(capabilities['reviews.read']).toEqual({ state: 'works' });
  });
});

describe('a key that may not read the asset library', () => {
  const refusal = (path: string) =>
    failed(path, 403, { code: 'FORBIDDEN_ERROR', detail: 'The API key in use does not allow this request' });
  const placements = `${localizationPath}/text-live-en/placements?sort=placementGroupPosition&include=image,video&limit=200`;

  test('is named by the check, with the role that Apple asks for', async () => {
    const exchanges = probes().map((one, index) =>
      index === 4 ? refusal(`/v1/apps/${app}/assetLibrary`) : one,
    );
    const { context, clock } = setUp(recording('no library', ...exchanges), {
      credential: readOnly,
      connection: { can_write: false },
    });
    const { capabilities } = await drive(clock, connector.check(context));
    expect(capabilities['assets.read']).toMatchObject({
      state: 'refused',
      reason: expect.stringContaining('App Manager'),
    });
    expect(capabilities['listing.read']).toEqual({ state: 'works' });
  });

  test('still reads the texts, and asks for the pictures once', async () => {
    const { run, played } = setUp(
      recording(
        'texts alone',
        infos(),
        versions(nextVersion(), liveVersion),
        texts('version-live', versionText('text-live-en'), versionText('text-live-de', {}, 'de-DE')),
        refusal(placements),
        texts('version-next', versionText('text-next-en')),
      ),
      { credential: readOnly },
    );
    const answer = await run('listing', { app_id: app });
    expect(answer).toMatchObject({
      live: { locales: [{ description: 'Pad is a place to draw.', media: null }, { media: null }] },
      next: { locales: [{ media: null }] },
      media_refused: expect.stringContaining('does not allow this request'),
    });
    expect(played?.left()).toEqual([]);
  });

  test('is not used where the connection has the one for changes', async () => {
    const { run, played } = setUp(recording('one file', get(assetPath, {}, assetItem('COMPLETE'))));
    await run('asset', { asset_id: 'asset-1', kind: 'image' });
    expect(claims(played?.asked[0]?.headers).head.kid).toBe(credential.write_key_id);
  });
});

describe('what goes wrong', () => {
  test('is told in the words of Apple, with its code and the place', async () => {
    const { run } = setUp((async () =>
      Response.json(
        {
          errors: [
            {
              status: '409',
              code: 'ENTITY_ERROR.ATTRIBUTE.INVALID',
              title: 'The provided entity includes an attribute with an invalid value',
              detail: 'The subtitle is too long',
              source: { pointer: '/data/attributes/subtitle' },
            },
          ],
        },
        { status: 409 },
      )) as unknown as typeof globalThis.fetch);
    const error = await failure(run('apps', {}));
    expect(error).toMatchObject({ kind: 'invalid', code: 'ENTITY_ERROR.ATTRIBUTE.INVALID', status: 409 });
    expect(error.message).toContain('The subtitle is too long (/data/attributes/subtitle)');
  });

  test('an hour that is used up is not asked again at once', async () => {
    let asked = 0;
    const { run } = setUp((async () => {
      asked += 1;
      return Response.json(
        { errors: [{ status: '429', code: 'RATE_LIMIT_EXCEEDED', title: 'Rate limit' }] },
        { status: 429, headers: { ...quota(0), date: 'Tue, 12 Jan 2027 09:00:00 GMT' } },
      );
    }) as unknown as typeof globalThis.fetch);
    const error = await failure(run('apps', {}));
    expect(error).toMatchObject({ kind: 'rate_limited', code: 'RATE_LIMIT_EXCEEDED' });
    expect(error.retry_at?.toISOString()).toBe('2027-01-12T09:10:00.000Z');
    expect(asked).toBe(1);
  });

  test('the token goes to no other address, whatever a page says is next', async () => {
    const page = appsList();
    const json = page.response.json as { links: Record<string, string> };
    json.links.next = 'https://elsewhere.example/v1/apps?cursor=NEXT';
    const { run, played } = setUp(
      recording('a strange link', page, list('/v1/apps', { sort: 'name', cursor: 'NEXT' }, [])),
    );
    await run('apps', {});
    expect(played?.asked.map(({ request }) => new URL(request.url).host)).toEqual([
      'api.appstoreconnect.apple.com',
      'api.appstoreconnect.apple.com',
    ]);
  });
});

describe('the reports', () => {
  test('that were never started have no files', async () => {
    const { run } = setUp(recording('none', requestsOf(app)));
    expect(await run('report_files', { app_id: app, report: 'sessions', detail: 'standard' })).toEqual({
      request: null,
      files: [],
    });
  });

  test('are fetched without the token, and once more when the address has ended', async () => {
    const first = segment('part-1', [discoveryHead, discoveryRow('Tap', 'iPhone', [3, 3])]);
    const { run, played } = setUp(
      recording(
        'an address that has ended',
        segments('file-3', first.record),
        first.ended,
        get('/v1/analyticsReportSegments/part-1', {}, first.record),
        first.answer,
      ),
    );
    expect(await run('report', { report: 'discovery', file_id: 'file-3' })).toMatchObject({
      rows: [{ event: 'tap', count: 3 }],
    });
    const files = played?.asked.filter(({ request }) => request.url.includes('amazonaws.com')) ?? [];
    expect(files).toHaveLength(2);
    for (const { headers } of files) expect(headers.has('authorization')).toBe(false);
  });

  test('an address that never works says nothing against the key', async () => {
    const first = segment('part-1', [discoveryHead]);
    const { run } = setUp(
      recording(
        'refused twice',
        segments('file-3', first.record),
        first.ended,
        get('/v1/analyticsReportSegments/part-1', {}, first.record),
        first.ended,
      ),
    );
    const error = await failure(run('report', { report: 'discovery', file_id: 'file-3' }));
    expect(error.kind).toBe('unavailable');
  });

  test.each([
    ['another checksum', segment('part-1', [discoveryHead], '0'.repeat(32)), 'checksum'],
    [
      'no column for the event',
      segment('part-1', [discoveryHead.filter((name) => name !== 'Event')]),
      'event',
    ],
    [
      'a number that is none',
      segment('part-1', [discoveryHead, discoveryRow('Tap', 'iPhone', ['' as never, 1])]),
      'counts',
    ],
    ['a row that is cut off', segment('part-1', [discoveryHead, ['2027-01-09', 'Pad']]), 'cut off'],
  ])('a file with %s is refused and not half counted', async (_, broken, word) => {
    const { run } = setUp(recording('a broken file', segments('file-3', broken.record), broken.answer));
    const error = await failure(run('report', { report: 'discovery', file_id: 'file-3' }));
    expect(error.kind).toBe('unexpected_answer');
    expect(error.message).toContain(word);
  });

  test('of downloads tell the first ones from the others, and columns may stand anywhere', async () => {
    const head = ['Counts', 'New Column', 'Territory', 'Source Type', 'Download Type', 'Device', 'Date'];
    const file = segment('part-1', [
      head,
      [7, 'x', 'DE', 'App Store search', 'First-time Download', 'iPhone', '2027-01-10'],
      [2, 'x', 'DE', 'App Store search', 'First-time download', 'iPad', '2027-01-10'],
      [30, 'x', 'DE', 'App Store search', 'Auto-update', 'iPhone', '2027-01-10'],
    ]);
    const { run } = setUp(recording('downloads', segments('file-9', file.record), file.answer));
    const nothing = { source_info: null, campaign: null, page_type: null, page_title: null };
    const from = { source: 'App Store search', ...nothing, territory: 'DE' };
    expect(await run('report', { report: 'downloads', file_id: 'file-9' })).toEqual({
      report: 'downloads',
      rows: [
        { date: '2027-01-10', kind: 'first_time_download', ...from, count: 9 },
        { date: '2027-01-10', kind: 'auto_update', ...from, count: 30 },
      ],
    });
  });

  test('of downloads give the first ones of each campaign link, by its token', async () => {
    const head = ['Date', 'Download Type', 'Source Type', 'Campaign', 'Territory', 'Counts'];
    const first = (campaign: string, count: number) => [
      '2027-01-10',
      'First-time download',
      'Web referrer',
      campaign,
      'US',
      count,
    ];
    const file = segment('part-1', [head, first('ss-bluesky', 4), first('', 11), first('ss-bluesky', 2)]);
    const { run } = setUp(recording('downloads', segments('file-9', file.record), file.answer));
    // The app is told where a person chose some of them: Apple's id of a file says nothing of it.
    const answer = await run('report', { app_id: app, report: 'downloads', file_id: 'file-9' });
    expect(answer).toMatchObject({
      rows: [
        { kind: 'first_time_download', campaign: 'ss-bluesky', count: 6 },
        { kind: 'first_time_download', campaign: null, count: 11 },
      ],
    });
  });

  test('of use keep the day of the download, from which "kept after 7 days" is counted', async () => {
    const head = [
      'Date',
      'Source Type',
      'Territory',
      'App Download Date',
      'Sessions',
      'Total Session Duration',
      'Unique Devices',
    ];
    const file = segment('part-1', [
      head,
      ['2027-01-10', 'App Store browse', 'US', '2027-01-03', 9, 640, 6],
      ['2027-01-10', 'App Store browse', 'US', '', 20, 3000, 12],
    ]);
    const { run } = setUp(recording('sessions', segments('file-9', file.record), file.answer));
    expect(await run('report', { report: 'sessions', file_id: 'file-9' })).toMatchObject({
      rows: [
        { date: '2027-01-10', downloaded_on: '2027-01-03', sessions: 9, seconds: 640, devices: 6 },
        { date: '2027-01-10', downloaded_on: null, sessions: 20, seconds: 3000, devices: 12 },
      ],
    });
  });
});

describe('the reviews', () => {
  const path = `/v1/apps/${app}/customerReviews`;
  const page = (ids: [string, string][], next?: string, cursor?: string) =>
    list(
      path,
      { ...reviewsQuery, ...(cursor === undefined ? {} : { cursor }) },
      ids.map(([id, at]) => reviewItem(id, at)),
      next === undefined ? {} : { next },
    );

  test('are read back to a moment, and no further', async () => {
    const { run, played } = setUp(
      recording(
        'the second page is not asked for',
        page(
          [
            ['review-3', '2027-01-11T00:00:00Z'],
            ['review-2', '2027-01-05T00:00:00Z'],
          ],
          'MORE',
        ),
      ),
    );
    const answer = await run('reviews', { app_id: app, since: '2027-01-10T00:00:00Z' });
    expect(answer).toMatchObject({ reviews: [{ id: 'review-3' }], next_cursor: null });
    expect(played?.left()).toEqual([]);
  });

  test('go on where an earlier read stopped', async () => {
    const { run } = setUp(
      recording(
        'one page at a time',
        page([['review-3', '2027-01-11T00:00:00Z']], 'MORE'),
        page([['review-2', '2027-01-05T00:00:00Z']], undefined, 'MORE'),
      ),
    );
    const first = await run('reviews', { app_id: app, most_pages: 1 });
    expect(first).toMatchObject({ reviews: [{ id: 'review-3' }], next_cursor: 'MORE' });
    const second = await run('reviews', { app_id: app, most_pages: 1, cursor: 'MORE' });
    expect(second).toMatchObject({ reviews: [{ id: 'review-2' }], next_cursor: null });
  });

  test('of one version are asked of that version', async () => {
    const { run } = setUp(
      recording('one version', list('/v1/appStoreVersions/version-live/customerReviews', reviewsQuery, [])),
    );
    const answer = await run('reviews', { app_id: app, version_id: 'version-live' });
    expect(answer).toEqual({ reviews: [], next_cursor: null });
  });

  test.each([
    ['first', 0, '2027-01-12T09:01:00.000Z'],
    ['second', 1, '2027-01-12T09:01:03.000Z'],
  ])('the public listing that refuses the %s call is asked again later', async (_, good, retryAt) => {
    let asked = 0;
    const { run } = setUp((async () => {
      asked += 1;
      return asked <= good ? Response.json({ results: [shown] }) : new Response('', { status: 403 });
    }) as unknown as typeof globalThis.fetch);
    const error = await failure(run('ratings', { app_id: app, territories: ['US', 'DE'] }));
    expect(error.kind).toBe('rate_limited');
    expect(error.retry_at?.toISOString()).toBe(retryAt);
    // It is no lost right, and no reason to slow the calls that have a key.
    expect(isAboutConnection(error)).toBe(false);
  });

  test('the public listing is asked no more than 20 times in a minute', async () => {
    const at: number[] = [];
    const { run, clock } = setUp((async () => {
      at.push(clock.now().getTime());
      return Response.json({ results: [shown] });
    }) as unknown as typeof globalThis.fetch);
    const territories = Array.from({ length: 20 }, (_, index) => `A${String.fromCharCode(65 + index)}`);
    await run('ratings', { app_id: app, territories });
    expect(at).toHaveLength(20);
    for (const [index, moment] of at.slice(1).entries()) {
      expect(moment - (at[index] ?? 0)).toBeGreaterThanOrEqual(3_000);
    }
  });
});

describe('a change of the listing', () => {
  test('opens the next version when none is open, and adds a language', async () => {
    const attributes = { locale: 'de-DE', description: 'Pad ist ein Ort zum Zeichnen.' };
    const { run, played } = setUp(
      recording(
        'a new version and a new language',
        versions(liveVersion),
        send(
          'POST',
          '/v1/appStoreVersions',
          {
            data: {
              type: 'appStoreVersions',
              attributes: { platform: 'IOS', versionString: '2.4' },
              relationships: { app: to('apps', app) },
            },
          },
          nextVersion(),
        ),
        texts('version-next', versionText('text-next-en')),
        infos(),
        send(
          'POST',
          '/v1/appInfoLocalizations',
          {
            data: {
              type: 'appInfoLocalizations',
              attributes: { locale: 'de-DE', name: 'Pad' },
              relationships: { appInfo: to(infoType, 'info-next') },
            },
          },
          infoText('info-next-de', 'de-DE', 'Pad', ''),
        ),
        send(
          'POST',
          localizationPath,
          {
            data: {
              type: 'appStoreVersionLocalizations',
              attributes,
              relationships: { appStoreVersion: to('appStoreVersions', 'version-next') },
            },
          },
          versionText('text-next-de', attributes, 'de-DE'),
        ),
      ),
    );
    const answer = await run('update_listing', {
      app_id: app,
      locale: 'de-DE',
      new_version: '2.4',
      name: 'Pad',
      description: attributes.description,
    });
    expect(answer).toEqual({ version_id: 'version-next', version: '2.4' });
    expect(played?.left()).toEqual([]);
  });

  test('is refused while the version is with Apple, and without a number for a new one', async () => {
    const waiting = setUp(recording('in review', versions(nextVersion('IN_REVIEW'), liveVersion)));
    const inReview = await failure(waiting.run('update_listing', updateArgs));
    expect(inReview).toMatchObject({ kind: 'invalid', happened: 'no' });
    expect(inReview.message).toContain('IN_REVIEW');
    const none = setUp(recording('none open', versions(liveVersion)));
    expect((await failure(none.run('update_listing', updateArgs))).message).toContain('no version');
  });

  test('sends only what is different', async () => {
    const { run, played } = setUp(
      recording(
        'one of two is there already',
        versions(nextVersion(), liveVersion),
        texts('version-next', versionText('text-next-en', { keywords: 'draw,finger' })),
        infos(),
        infoPatch,
      ),
    );
    await run('update_listing', updateArgs);
    expect(played?.left()).toEqual([]);
  });

  test.each([
    { subtitle: 'x'.repeat(31) },
    { name: 'P' },
    { keywords: 'k'.repeat(101) },
    { keywords: 'draw\nsketch' },
    { description: 'd'.repeat(4001) },
    {},
  ])('is refused by its arguments: %o', (fields) => {
    const { args } = connector.writes.update_listing;
    expect(args.safeParse({ app_id: app, locale: 'en-US', ...fields }).success).toBe(false);
  });

  test('the promotional text needs a live listing in its language', async () => {
    const { run } = setUp(
      recording('no German', versions(liveVersion), texts('version-live', versionText('text-live-en'))),
    );
    const args = { app_id: app, locale: 'de-DE', text: 'Neu' };
    expect(await failure(run('update_promotional_text', args))).toMatchObject({ kind: 'invalid' });
  });
});

describe('pictures', () => {
  test('are brought without the token, in the parts that Apple names', async () => {
    const { run, played } = setUp(
      recording('two parts', library(), inLibrary(), createAsset, put(0, 8), put(8, 4), finishAsset),
    );
    await run('upload_asset', uploadArgs);
    const parts = played?.asked.filter(({ request }) => request.method === 'PUT') ?? [];
    expect(parts).toHaveLength(2);
    for (const { headers } of parts) {
      expect(headers.has('authorization')).toBe(false);
      expect(headers.get('content-type')).toBe('image/png');
    }
  });

  test('that were begun are finished, and those that are there are not brought again', async () => {
    const begun = setUp(
      recording('begun', library(), inLibrary(uploading), put(0, 8), put(8, 4), finishAsset),
    );
    expect(await begun.run('upload_asset', uploadArgs)).toEqual({ asset_id: 'asset-1' });
    expect(begun.played?.left()).toEqual([]);
    const there = setUp(recording('there', library(), inLibrary(assetItem('PREPARE_FOR_SUBMISSION'))));
    expect(await there.run('upload_asset', uploadArgs)).toEqual({ asset_id: 'asset-1' });
  });

  test('a name with a comma is found again, and another file with a name like it is not', async () => {
    const args = { ...uploadArgs, file_name: 'a,b.png' };
    const search = (reference: string, ...items: unknown[]) =>
      list('/v1/appAssetLibraries/library-1/images', { 'filter[referenceName]': reference }, items);
    const ours = 'a_b.png (placement-1)';
    const asset = (name: string) => assetItem('UPLOAD_COMPLETE', { referenceName: name });
    const there = setUp(recording('ours', library(), search(ours, asset(ours))));
    expect(await there.find('upload_asset', args)).toEqual({ asset_id: 'asset-1' });
    const other = setUp(recording('not ours', library(), search(ours, asset(`x ${ours}`))));
    expect(await other.find('upload_asset', args)).toBeNull();
  });

  test('go up several parts at a time, so that a slow file is there before the write has to end', async () => {
    const count = 12;
    const bytes = Buffer.alloc(count * 8, 'x');
    const operations = Array.from({ length: count }, (_, index) => part(index * 8, 8));
    let now = 0;
    let most = 0;
    const { run, clock } = setUp((async (input: string, init?: RequestInit) => {
      const { method = 'GET' } = init ?? {};
      if (method === 'PUT') {
        now += 1;
        most = Math.max(most, now);
        await clock.wait(20_000);
        now -= 1;
        return new Response(null, { status: 200 });
      }
      if (input.includes('/assetLibrary')) {
        return Response.json({ data: { type: 'appAssetLibraries', id: 'library-1' } });
      }
      if (method === 'GET') return Response.json({ data: [] });
      return Response.json({ data: assetItem('AWAITING_UPLOAD', { uploadOperations: operations }) });
    }) as typeof globalThis.fetch);
    const began = clock.now().getTime();
    await run('upload_asset', { ...uploadArgs, content: bytes.toString('base64') });
    expect(most).toBe(4);
    expect(clock.now().getTime() - began).toBeLessThan(100_000);
  });

  test('that are too large for one write are sent to the writes for parts', () => {
    const { args } = connector.writes.upload_asset;
    const content = 'A'.repeat(140 * 1024 * 1024);
    const parsed = args.safeParse({ ...uploadArgs, content });
    expect(parsed.error?.issues[0]?.message).toContain('reserve_asset');
  });

  test('a part of another size, or after the end, is refused before it is sent', async () => {
    const given = { asset_id: 'asset-1', kind: 'image', offset: 8, content: picture.toString('base64') };
    const wrongSize = setUp(recording('another size', get(assetPath, {}, uploading)));
    expect(await failure(wrongSize.run('upload_asset_part', given))).toMatchObject({ kind: 'invalid' });
    const over = setUp(recording('the end was said', get(assetPath, {}, assetItem('UPLOAD_COMPLETE'))));
    expect(await failure(over.run('upload_asset_part', given))).toMatchObject({ kind: 'invalid' });
  });

  test.each([
    ['the group of the reference data', 'ANY_PROFILE'],
    ['no group', null],
  ])('of an event are placed with %s, and never put in order', async (_, eventGroup) => {
    const withGroup = eventGroup === null ? {} : { placementGroup: eventGroup };
    const { run, played } = setUp(
      recording(
        'an event card',
        list(
          '/v1/appEventLocalizations/event-locale-1/placements',
          {
            ...placementQuery,
            'filter[placementType]': 'EVENT_CARD_ASSET',
            ...(eventGroup === null ? {} : { 'filter[placementGroup]': eventGroup }),
          },
          [],
        ),
        send(
          'POST',
          '/v1/appAssetLibraryPlacements',
          {
            data: {
              type: 'appAssetLibraryPlacements',
              attributes: { placementType: 'EVENT_CARD_ASSET', ...withGroup },
              relationships: {
                image: to('appAssetLibraryImages', 'asset-card'),
                appEventLocalization: to('appEventLocalizations', 'event-locale-1'),
              },
            },
          },
          { type: 'appAssetLibraryPlacements', id: 'placement-card' },
        ),
      ),
    );
    const args = {
      place: 'event',
      localization_id: 'event-locale-1',
      type: 'EVENT_CARD_ASSET',
      group: eventGroup,
      asset_ids: ['asset-card'],
    };
    expect(await run('place_assets', args)).toEqual({ placement_ids: ['placement-card'] });
    expect(played?.left()).toEqual([]);
  });

  test('a part that is not taken is no fault of the key', async () => {
    const { run } = setUp(recording('refused', library(), inLibrary(uploading), put(0, 8, 403), put(8, 4)));
    const error = await failure(run('upload_asset', uploadArgs));
    expect(error).toMatchObject({ kind: 'unavailable', happened: 'unknown' });
  });

  test.each([
    ['four previews', { type: 'APP_PREVIEW', kind: 'video', asset_ids: ['a', 'b', 'c', 'd'] }],
    ['an image as a preview', { type: 'APP_PREVIEW' }],
    ['the same twice', { asset_ids: ['a', 'a'] }],
    ['a screenshot on an event', { place: 'event' }],
    ['a page without its screen', { group: null }],
    ['two pictures of an event', { place: 'event', type: 'EVENT_CARD_ASSET' }],
    ['eleven screenshots', { asset_ids: Array.from({ length: 11 }, (_, index) => `asset-${index}`) }],
  ])('are refused: %s', (_, change) => {
    const { args } = connector.writes.place_assets;
    expect(args.safeParse(placeArgs).success).toBe(true);
    expect(args.safeParse({ ...placeArgs, ...change }).success).toBe(false);
  });
});

describe('what is made in steps', () => {
  test('an experiment that broke off is finished and not made twice', async () => {
    const { run, played } = setUp(
      recording(
        'only the language is missing',
        list(experimentsPath, {}, [experimentItem('experiment-1')]),
        list(treatmentsPath, {}, [item(treatmentType, 'treatment-1', { name: 'Hands on glass' })]),
        list(treatmentLocalesPath, {}, []),
        send(
          'POST',
          `/v1/${treatmentLocaleType}`,
          {
            data: {
              type: treatmentLocaleType,
              attributes: { locale: 'en-US' },
              relationships: { appStoreVersionExperimentTreatment: to(treatmentType, 'treatment-1') },
            },
          },
          { type: treatmentLocaleType, id: 'treatment-locale-1' },
        ),
      ),
    );
    expect(await run('create_experiment', createExperimentArgs)).toEqual(createdExperiment);
    expect(played?.left()).toEqual([]);
  });

  test.each([
    ['share', { trafficProportion: 10 }, null],
    ['platform', { platform: 'MAC_OS' }, null],
    ['state', { state: 'COMPLETED' }, null],
    ['icon', {}, 'OldIcon'],
  ])('an experiment with another %s is not the approved one', async (_, more, appIconName) => {
    const there = () =>
      recording(
        'an experiment with this name',
        list(experimentsPath, {}, [experimentItem('experiment-1', more)]),
        list(treatmentsPath, {}, [
          item(treatmentType, 'treatment-1', { name: 'Hands on glass', appIconName }),
        ]),
        list(treatmentLocalesPath, {}, [
          item(treatmentLocaleType, 'treatment-locale-1', { locale: 'en-US' }),
        ]),
      );
    expect(await setUp(there()).find('create_experiment', createExperimentArgs)).toBeNull();
    const { run, played } = setUp(there());
    expect(await failure(run('create_experiment', createExperimentArgs))).toMatchObject({ kind: 'invalid' });
    expect(played?.asked.every(({ request }) => request.method === 'GET')).toBe(true);
  });

  test('an experiment with the icon of the arguments is found, and one with a second variant is not', async () => {
    const args = { ...createExperimentArgs, variant: { name: 'Hands on glass', icon_name: 'NewIcon' } };
    const there = (...names: string[]) =>
      recording(
        'an experiment',
        list(experimentsPath, {}, [experimentItem('experiment-1')]),
        list(
          treatmentsPath,
          {},
          names.map((name, index) =>
            item(treatmentType, `treatment-${index + 1}`, { name, appIconName: 'NewIcon' }),
          ),
        ),
        list(treatmentLocalesPath, {}, [
          item(treatmentLocaleType, 'treatment-locale-1', { locale: 'en-US' }),
        ]),
      );
    expect(await setUp(there('Hands on glass')).find('create_experiment', args)).toEqual(createdExperiment);
    expect(await setUp(there('Hands on glass', 'Another')).find('create_experiment', args)).toBeNull();
  });

  const german = { locale: 'de-DE' };
  test.each([
    ['territories', { territorySchedules: [{ ...schedule, territories: ['FRA'] }] }, {}],
    ['first day shown', { territorySchedules: [{ ...schedule, publishStart: '2027-01-22T00:00:00Z' }] }, {}],
    ['start', { territorySchedules: [{ ...schedule, eventStart: '2027-02-02T00:00:00Z' }] }, {}],
    ['end', { territorySchedules: [{ ...schedule, eventEnd: '2027-02-15T00:00:00Z' }] }, {}],
    ['badge', { badge: 'PREMIERE' }, {}],
    ['address', { deepLink: 'https://pad.example/other' }, {}],
    ['purchase', { purchaseRequirement: 'SUBSCRIPTION' }, {}],
    ['primary language', { primaryLocale: 'de-DE' }, {}],
    ['priority', { priority: 'HIGH' }, {}],
    ['purpose', { purpose: 'BRING_BACK_LAPSED_USERS' }, {}],
    ['language with words', {}, german],
  ])('an event with another %s is not the approved one', async (_, more, words) => {
    const there = () => recording('a draft', eventWith('DRAFT', more, words, 'event-locale-1'));
    expect(await setUp(there()).find('create_event', eventArgs)).toBeNull();
    const { run, played } = setUp(there());
    expect(await failure(run('create_event', eventArgs))).toMatchObject({ kind: 'invalid' });
    expect(played?.asked).toHaveLength(1);
  });

  test('an event is the same with its territories in another order', async () => {
    const territorySchedules = [{ ...schedule, territories: ['CAN', 'USA'] }];
    const there = recording('a draft', eventWith('DRAFT', { territorySchedules }, {}, 'event-locale-1'));
    expect(await setUp(there).find('create_event', eventArgs)).toMatchObject({ event_id: 'event-1' });
  });

  test.each([
    ['name', { name: 'Other name' }],
    ['short text', { shortDescription: 'old' }],
    ['long text', { longDescription: 'old' }],
  ])('an event with an old %s is not done, and gets the new one', async (_, words) => {
    const there = () => eventWith('DRAFT', {}, words, 'event-locale-1');
    expect(await setUp(recording('old', there())).find('create_event', eventArgs)).toBeNull();
    const type = 'appEventLocalizations';
    const patch = send(
      'PATCH',
      `/v1/${type}/event-locale-1`,
      { data: { type, id: 'event-locale-1', attributes: eventWords } },
      { type, id: 'event-locale-1' },
    );
    const { run, played } = setUp(recording('mended', there(), patch));
    expect(await run('create_event', eventArgs)).toMatchObject({ event_id: 'event-1' });
    expect(played?.left()).toEqual([]);
  });

  test('a page with more than 50 keywords is read to its end, and gets only those that are missing', async () => {
    const ids = Array.from({ length: 100 }, (_, index) => `keyword-${index}`);
    const args = { ...pageArgs, localizations: [{ ...pageArgs.localizations[0], keyword_ids: ids }] };
    const keywords = (from: number, to: number, more: object = {}, next?: string) =>
      list(
        keywordsPath,
        { ...more },
        many('appKeywords', ...ids.slice(from, to)).data,
        next === undefined ? {} : { next },
      );
    const whole = recording(
      'two pages of keywords',
      pages('page-1'),
      pageLocales(),
      keywords(0, 60, {}, 'MORE'),
      keywords(60, 100, { cursor: 'MORE' }),
    );
    expect(await setUp(whole).find('create_custom_page', args)).toEqual(pageAnswer);
    const { run, played } = setUp(
      recording(
        '40 are missing',
        pages('page-1'),
        pageLocales(),
        keywords(0, 60),
        addKeywords(...ids.slice(60)),
      ),
    );
    expect(await run('create_custom_page', args)).toEqual(pageAnswer);
    expect(played?.left()).toEqual([]);
  });

  test('a nomination of an earlier time is not taken for the one that was just sent', async () => {
    const { args } = connector.writes.nominate;
    const given = args.parse({
      app_id: app,
      name: 'Pad 2.4',
      type: 'APP_ENHANCEMENTS',
      description: nominationAttributes.description,
      release_from: '2027-02-10T00:00:00Z',
      device_families: ['IPHONE'],
      locales: ['en-US'],
    });
    const there = () => recording('one nomination', nominationsList('SUBMITTED', 'nomination-1'));
    expect(await setUp(there()).find('nominate', given)).toEqual({ nomination_id: 'nomination-1' });
    const later = new Date('2027-01-12T09:10:00Z');
    expect(await setUp(there()).find('nominate', given, later)).toBeNull();
  });

  test('something of a person with the same name is left alone', async () => {
    const other = setUp(
      recording(
        'another experiment',
        list(experimentsPath, {}, [experimentItem('experiment-1', { trafficProportion: 30 })]),
        list(treatmentsPath, {}, []),
      ),
    );
    expect(await failure(other.run('create_experiment', createExperimentArgs))).toMatchObject({
      kind: 'invalid',
    });
    const page = setUp(recording('another page', pages('page-1'), pageLocales()));
    const args = { ...pageArgs, deep_link: 'https://pad.example/other' };
    expect(await failure(page.run('create_custom_page', args))).toMatchObject({ kind: 'invalid' });
    const event = setUp(recording('an event that is out', eventList('PUBLISHED', 'event-locale-1')));
    expect(await failure(event.run('create_event', eventArgs))).toMatchObject({ kind: 'invalid' });
  });

  test.each([
    ['32 days', { ends_at: '2027-03-05T00:00:00Z' }],
    ['shown 15 days before', { shown_from: '2027-01-17T00:00:00Z' }],
    ['an end before its start', { ends_at: '2027-01-31T00:00:00Z' }],
  ])('an event is refused with %s', (_, change) => {
    const { args } = connector.writes.create_event;
    expect(args.safeParse(eventArgs).success).toBe(true);
    const schedules = [{ ...eventArgs.schedules[0], ...change }];
    expect(args.safeParse({ ...eventArgs, schedules }).success).toBe(false);
  });
});

describe('the review of Apple', () => {
  test('is never asked for a version of the app', () => {
    const { args } = connector.writes.submit_for_review;
    const items = [{ kind: 'version', id: 'version-next' }];
    expect(args.safeParse({ app_id: app, items }).success).toBe(false);
  });

  const inIt = (submission: string, state = 'READY_FOR_REVIEW') =>
    submissionItems(
      submission,
      held('item-1', state, { appCustomProductPageVersion: to(pageVersionType, 'page-version-1') }),
      held('item-2', state, { appEvent: to('appEvents', 'event-1') }),
    );
  const older = Array.from({ length: 12 }, (_, index) =>
    submissionItem(`old-${index}`, 'COMPLETE', `2026-12-${10 + index}T00:00:00Z`),
  );

  test('is read newest first, whatever the order and the number of the submissions', async () => {
    const newest = submissionItem('submission-1', 'UNRESOLVED_ISSUES', '2027-01-11T00:00:00Z');
    const { run } = setUp(
      recording(
        'thirteen on two pages',
        list('/v1/reviewSubmissions', { 'filter[app]': app }, older, { next: 'MORE' }),
        submissionsList({ cursor: 'MORE' }, newest),
        inIt('submission-1', 'REJECTED'),
        submissionItems('old-11'),
      ),
    );
    expect(await run('submissions', { app_id: app, most: 2 })).toMatchObject({
      submissions: [{ id: 'submission-1' }, { id: 'old-11' }],
    });
  });

  test.each(['WAITING_FOR_REVIEW', 'UNRESOLVED_ISSUES', 'CANCELING'])(
    'is not asked twice: what was just sent is found behind the older ones when it is %s',
    async (state) => {
      const ours = submissionItem('submission-1', state, '2027-01-12T09:00:01Z');
      const { find, played } = setUp(
        recording(
          'ours is the last',
          submissionsList(sent, ...older, ours),
          inIt('submission-1', 'REJECTED'),
        ),
      );
      expect(await find('submit_for_review', submitArgs)).toEqual({ submission_id: 'submission-1' });
      expect(played?.left()).toEqual([]);
    },
  );

  test('of an earlier time is not taken for the one that was just asked for', async () => {
    const before = submissionItem('submission-0', 'COMPLETE', '2027-01-11T00:00:00Z');
    const { find } = setUp(recording('an older one', submissionsList(sent, before)));
    expect(await find('submit_for_review', submitArgs)).toBeNull();
  });

  test('is not asked with a submission that holds something of a person', async () => {
    const { run, played } = setUp(
      recording(
        'a version is prepared',
        submissionsList(drafts, submissionItem('submission-0', 'READY_FOR_REVIEW')),
        submissionItems(
          'submission-0',
          held('item-0', 'READY_FOR_REVIEW', { appStoreVersion: to('appStoreVersions', 'version-next') }),
        ),
      ),
    );
    const error = await failure(run('submit_for_review', submitArgs));
    expect(error).toMatchObject({ kind: 'invalid', happened: 'no' });
    expect(played?.asked.every(({ request }) => request.method === 'GET')).toBe(true);
  });

  test('goes on with our own submission that was not sent', async () => {
    const { run, played } = setUp(
      recording(
        'one of two is in it',
        submissionsList(drafts, submissionItem('submission-1', 'READY_FOR_REVIEW')),
        submissionItems(
          'submission-1',
          held('item-1', 'READY_FOR_REVIEW', {
            appCustomProductPageVersion: to(pageVersionType, 'page-version-1'),
          }),
        ),
        addItem({ appEvent: to('appEvents', 'event-1') }, 'item-2'),
        submitSubmission,
      ),
    );
    expect(await run('submit_for_review', submitArgs)).toEqual({ submission_id: 'submission-1' });
    expect(played?.left()).toEqual([]);
  });
});
