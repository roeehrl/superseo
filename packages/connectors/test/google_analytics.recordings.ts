/** What Google Analytics answers, written from its documentation with values that were made up. */
import { written } from './google_search_console.recordings.ts';

export const recorded = written(
  'google_analytics',
  'https://developers.google.com/analytics/devguides and the discovery documents of the Data API and the Admin API',
);

const admin = 'https://analyticsadmin.googleapis.com/v1beta';
export const property = 'properties/1000';
export const reportUrl = `https://analyticsdata.googleapis.com/v1beta/${property}:runReport?prettyPrint=false`;

export type Call = Parameters<typeof recorded>[1];

const summary = (id: string, name: string, properties: [id: string, name: string, type?: string][]) => ({
  name: `accountSummaries/${id}`,
  account: `accounts/${id}`,
  displayName: name,
  propertySummaries: properties.map(([of, displayName, type = 'PROPERTY_TYPE_ORDINARY']) => ({
    property: `properties/${of}`,
    displayName,
    propertyType: type,
    parent: `accounts/${id}`,
  })),
});

export const accounts: Call[] = [
  [
    'GET',
    `${admin}/accountSummaries?pageSize=200`,
    null,
    {
      accountSummaries: [summary('900', 'Hopsesh', [['2000', 'Hopsesh', 'PROPERTY_TYPE_ROLLUP']])],
      nextPageToken: 'page-2',
    },
  ],
  [
    'GET',
    `${admin}/accountSummaries?pageSize=200&pageToken=page-2`,
    null,
    { accountSummaries: [summary('100', 'Codonic', [['1000', 'codonic.dev']])] },
  ],
];

/** The property alone. `serviceLevel` says how many tokens a day has. */
export const service = (serviceLevel = 'GOOGLE_ANALYTICS_STANDARD'): Call => [
  'GET',
  `${admin}/${property}`,
  null,
  {
    name: property,
    parent: 'accounts/100',
    account: 'accounts/100',
    displayName: 'codonic.dev',
    timeZone: 'Asia/Jerusalem',
    currencyCode: 'USD',
    serviceLevel,
    propertyType: 'PROPERTY_TYPE_ORDINARY',
    createTime: '2025-03-01T10:00:00.000Z',
  },
];

export const aboutProperty: Call[] = [
  service(),
  [
    'GET',
    `${admin}/${property}/dataRetentionSettings`,
    null,
    {
      name: `${property}/dataRetentionSettings`,
      eventDataRetention: 'FOURTEEN_MONTHS',
      userDataRetention: 'FOURTEEN_MONTHS',
      resetUserDataOnNewActivity: true,
    },
  ],
  [
    'GET',
    `${admin}/${property}/dataStreams?pageSize=200`,
    null,
    {
      dataStreams: [
        {
          name: `${property}/dataStreams/1`,
          type: 'WEB_DATA_STREAM',
          displayName: 'Site',
          webStreamData: { measurementId: 'G-1A2BCD345E', defaultUri: 'https://codonic.dev' },
        },
        {
          name: `${property}/dataStreams/2`,
          type: 'ANDROID_APP_DATA_STREAM',
          displayName: 'Pad',
          androidAppStreamData: { packageName: 'dev.codonic.pad' },
        },
      ],
    },
  ],
  [
    'GET',
    `${admin}/${property}/keyEvents?pageSize=200`,
    null,
    {
      keyEvents: [
        { name: `${property}/keyEvents/1`, eventName: 'sign_up', countingMethod: 'ONCE_PER_EVENT' },
        { name: `${property}/keyEvents/2`, eventName: 'demo_request', countingMethod: 'ONCE_PER_SESSION' },
      ],
    },
  ],
];

export interface Asked {
  readonly from: string;
  readonly to: string;
  readonly dimensions: readonly string[];
  readonly metrics: readonly string[];
  readonly limit?: number;
  readonly offset?: number;
  readonly filter?: unknown;
}

export const request = ({ from, to, dimensions, metrics, limit = 25_000, offset = 0, filter }: Asked) => ({
  dateRanges: [{ startDate: from, endDate: to }],
  dimensions: dimensions.map((name) => ({ name })),
  metrics: metrics.map((name) => ({ name })),
  ...(filter === undefined ? {} : { dimensionFilter: filter }),
  orderBys: dimensions.map((dimensionName) => ({ dimension: { dimensionName } })),
  limit: String(limit),
  offset: String(offset),
  returnPropertyQuota: true,
});

/** Its rows are texts, the numbers too: first the dimensions, then the metrics. */
export const answer = (
  { dimensions, metrics }: Pick<Asked, 'dimensions' | 'metrics'>,
  rows: readonly (readonly string[])[],
  more: Record<string, unknown> = {},
) => ({
  ...(dimensions.length === 0 ? {} : { dimensionHeaders: dimensions.map((name) => ({ name })) }),
  metricHeaders: metrics.map((name) => ({ name, type: 'TYPE_INTEGER' })),
  ...(rows.length === 0
    ? {}
    : {
        rows: rows.map((values) => ({
          ...(dimensions.length === 0
            ? {}
            : { dimensionValues: values.slice(0, dimensions.length).map((value) => ({ value })) }),
          metricValues: values.slice(dimensions.length).map((value) => ({ value })),
        })),
        rowCount: rows.length,
      }),
  metadata: { currencyCode: 'USD', timeZone: 'Asia/Jerusalem' },
  propertyQuota: {
    tokensPerDay: { consumed: 5, remaining: 150_000 },
    tokensPerHour: { consumed: 5, remaining: 39_000 },
    concurrentRequests: { remaining: 10 },
    serverErrorsPerProjectPerHour: { remaining: 10 },
    potentiallyThresholdedRequestsPerHour: { remaining: 120 },
    tokensPerProjectPerHour: { consumed: 5, remaining: 13_000 },
  },
  kind: 'analyticsData#runReport',
  ...more,
});

export const report = (
  asked: Asked,
  rows: readonly (readonly string[])[],
  more?: Record<string, unknown>,
): Call => ['POST', reportUrl, request(asked), answer(asked, rows, more)];
