/**
 * Google Analytics: how visits to the organization's own site arrived, and what they did. Chapter 15
 * sections 4.2, 7.2 and 9, chapter 10 section 4.4. It is only read: `analytics.readonly` is the one scope for
 * data.
 *
 * Days are those of the property's own time zone, which every report says. The AI Assistant channel is there
 * from 13 May 2026, and leaves out Google's own AI features.
 *
 * https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport
 * https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema
 * https://developers.google.com/analytics/devguides/config/admin/v1/rest
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, type GrantedResource, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { googleApp, googleDay } from '../google/app.ts';
import { readGoogleError } from '../google/errors.ts';
import { accountHost, createGoogle, type Opened, tokenHost, tried, withToken } from '../google/sign-in.ts';

const provider = 'google_analytics';
const dataApi = 'https://analyticsdata.googleapis.com/v1beta';
const adminApi = 'https://analyticsadmin.googleapis.com/v1beta';
const pageSize = 200;

// ------------------------------------------------------------------------------------------------ properties

const summariesSchema = z.object({
  accountSummaries: z
    .array(
      z.object({
        account: z.string().regex(/^accounts\/\d+$/),
        displayName: z.string().default(''),
        propertySummaries: z
          .array(
            z.object({
              property: z.string().regex(/^properties\/\d+$/),
              displayName: z.string().default(''),
              propertyType: z.string().optional(),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});
type Account = z.infer<typeof summariesSchema>['accountSummaries'][number];

async function readAccounts(context: ConnectorContext, token: string | null): Promise<Account[]> {
  const { items } = await readPages<Account, string>({
    provider: 'google_analytics',
    most_pages: 50,
    async page(from) {
      const { body } = await context.http.send({
        url: `${adminApi}/accountSummaries`,
        query: { pageSize, pageToken: from },
        ...withToken(token),
        answer: summariesSchema,
      });
      return { items: body.accountSummaries, next: body.nextPageToken || null };
    },
  });
  return items;
}

const kindOf = (type: string | undefined) =>
  type === 'PROPERTY_TYPE_SUBPROPERTY'
    ? 'subproperty'
    : type === 'PROPERTY_TYPE_ROLLUP'
      ? 'rollup'
      : 'property';

const propertiesOf = (accounts: readonly Account[]) =>
  accounts.flatMap(({ account, displayName, propertySummaries }) =>
    propertySummaries.map((found) => ({
      property: found.property,
      name: found.displayName,
      kind: kindOf(found.propertyType),
      account,
      account_name: displayName,
    })),
  );

const resourcesOf = (accounts: readonly Account[]): GrantedResource[] =>
  propertiesOf(accounts).map(({ property, name, kind, account_name }) => {
    const label = name === '' ? property : name;
    return {
      ref: property,
      name: account_name === '' || account_name === label ? label : `${label} (${account_name})`,
      kind,
    };
  });

const numberOf = (account: string) => BigInt(account.slice('accounts/'.length));

async function open(context: ConnectorContext, token: string): Promise<Opened> {
  const accounts = (await readAccounts(context, token))
    .filter(({ propertySummaries }) => propertySummaries.length > 0)
    // The oldest account has the lowest number, so one that is added later does not rename the connection.
    .sort((a, b) => (numberOf(a.account) < numberOf(b.account) ? -1 : 1));
  const [first] = accounts;
  if (first === undefined) {
    throw new ConnectorError('forbidden', 'This Google account has no property in Analytics', { provider });
  }
  const name = first.displayName === '' ? first.account : first.displayName;
  return {
    external_id: null,
    external_name: accounts.length === 1 ? name : `${name} and ${accounts.length - 1} more`,
    resources: resourcesOf(accounts),
  };
}

const google = createGoogle({ provider, scope: 'analytics.readonly', open, by_account: true });

/** The other way of chapter 09 section 4, for the internal phase: an account that was added as a viewer. */
export const { serviceAccount } = google;

const property = z.string().regex(/^properties\/\d+$/, 'A property is written properties/123');

const propertySchema = z.object({
  displayName: z.string().default(''),
  timeZone: z.string().default('UTC'),
  currencyCode: z.string().optional(),
  serviceLevel: z.string().optional(),
});
const retentionMonths: Readonly<Record<string, number>> = {
  TWO_MONTHS: 2,
  FOURTEEN_MONTHS: 14,
  TWENTY_SIX_MONTHS: 26,
  THIRTY_EIGHT_MONTHS: 38,
  FIFTY_MONTHS: 50,
};
const streamsSchema = z.object({
  dataStreams: z
    .array(
      z.object({
        type: z.string(),
        displayName: z.string().default(''),
        webStreamData: z
          .object({ measurementId: z.string().optional(), defaultUri: z.string().optional() })
          .optional(),
        androidAppStreamData: z.object({ packageName: z.string().optional() }).optional(),
        iosAppStreamData: z.object({ bundleId: z.string().optional() }).optional(),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});
const keyEventsSchema = z.object({
  keyEvents: z
    .array(z.object({ eventName: z.string().min(1), countingMethod: z.string().optional() }))
    .default([]),
  nextPageToken: z.string().optional(),
});

const aboutProperty = async (context: ConnectorContext, name: string) =>
  (await context.http.send({ url: `${adminApi}/${name}`, answer: propertySchema })).body;
const is360 = ({ serviceLevel }: { serviceLevel?: string | undefined }) =>
  serviceLevel === 'GOOGLE_ANALYTICS_360';

/** What a collector has to know before it reads: the day, how long the source keeps, and what is counted. */
async function readProperty(context: ConnectorContext, { property: name }: { property: string }) {
  const url = `${adminApi}/${name}`;
  const about = await aboutProperty(context, name);
  const { body: retention } = await context.http.send({
    url: `${url}/dataRetentionSettings`,
    answer: z.object({ eventDataRetention: z.string().default('') }),
  });
  const streams = await readPages<z.infer<typeof streamsSchema>['dataStreams'][number], string>({
    provider: 'google_analytics',
    most_pages: 10,
    async page(from) {
      const query = { pageSize, pageToken: from };
      const { body } = await context.http.send({ url: `${url}/dataStreams`, query, answer: streamsSchema });
      return { items: body.dataStreams, next: body.nextPageToken || null };
    },
  });
  const events = await readPages<z.infer<typeof keyEventsSchema>['keyEvents'][number], string>({
    provider: 'google_analytics',
    most_pages: 10,
    async page(from) {
      const query = { pageSize, pageToken: from };
      const { body } = await context.http.send({ url: `${url}/keyEvents`, query, answer: keyEventsSchema });
      return { items: body.keyEvents, next: body.nextPageToken || null };
    },
  });
  return {
    property: name,
    name: about.displayName,
    time_zone: about.timeZone,
    currency: about.currencyCode ?? null,
    is_360: is360(about),
    /** The property's own setting. Null: Google does not say. */
    keeps_months: retentionMonths[retention.eventDataRetention] ?? null,
    streams: streams.items.map((stream) => ({
      kind: stream.type === 'WEB_DATA_STREAM' ? 'web' : stream.type.startsWith('IOS') ? 'ios' : 'android',
      name: stream.displayName,
      /** The address of the site, the package or the bundle. */
      target:
        stream.webStreamData?.defaultUri ||
        stream.androidAppStreamData?.packageName ||
        stream.iosAppStreamData?.bundleId ||
        null,
      measurement_id: stream.webStreamData?.measurementId ?? null,
    })),
    key_events: events.items.map(({ eventName, countingMethod }) => ({
      event: eventName,
      once_per_session: countingMethod === 'ONCE_PER_SESSION',
    })),
  };
}

// --------------------------------------------------------------------------------------------------- reports

/**
 * Google gives up to 250,000 rows at once, and the client reads 50 MB of an answer. So a page has fewer rows
 * when they are wide: 250,000 values leave 200 bytes for each, and long addresses fit too.
 */
const valuesOfRequest = 250_000;
const mostRowsOfRequest = 25_000;
const mostPages = 40;
/** The tokens of a day, for a property of the free kind and for one of Analytics 360. */
const tokensOfDay = { standard: 200_000, of_360: 2_000_000 } as const;

/** Google holds back a part of what was asked for, such as the days that the property no longer keeps. */
const truncationSchema = z
  .object({
    dataTruncationType: z.string().default('DATA_TRUNCATION_TYPE_UNSPECIFIED'),
    dataTruncationMessage: z.string().optional(),
    dataTruncationDate: z.string().optional(),
    dataTruncationDateRanges: z
      .array(z.object({ startDate: z.string().optional(), endDate: z.string().optional() }))
      .default([]),
  })
  .transform((found) => ({
    /** Such as `property`, `date_range` and `data_driven_attribution`. */
    type: found.dataTruncationType.replace('DATA_TRUNCATION_TYPE_', '').toLowerCase(),
    /** Days before this one are not whole, or not there. */
    before: found.dataTruncationDate || null,
    ranges: found.dataTruncationDateRanges.map(({ startDate, endDate }) => ({
      from: startDate || null,
      to: endDate || null,
    })),
    message: found.dataTruncationMessage || null,
  }));

const header = z.object({ name: z.string() });
const quotaStatus = z.object({ consumed: z.int().default(0), remaining: z.int().default(0) });
const reportSchema = z
  .object({
    dimensionHeaders: z.array(header).optional(),
    metricHeaders: z.array(header).default([]),
    rows: z
      .array(
        z.object({
          dimensionValues: z.array(z.object({ value: z.string().default('') })).default([]),
          metricValues: z.array(z.object({ value: z.string() })),
        }),
      )
      .default([]),
    /** Left out when it is 0. */
    rowCount: z.int().nonnegative().optional(),
    metadata: z
      .object({
        timeZone: z.string().min(1).optional(),
        dataLossFromOtherRow: z.boolean().default(false),
        subjectToThresholding: z.boolean().default(false),
        samplingMetadatas: z.array(z.unknown()).default([]),
        dataTruncationReasons: z.array(truncationSchema).default([]),
      })
      .default({
        dataLossFromOtherRow: false,
        subjectToThresholding: false,
        samplingMetadatas: [],
        dataTruncationReasons: [],
      }),
    propertyQuota: z
      .object({
        tokensPerDay: quotaStatus.default({ consumed: 0, remaining: 0 }),
        tokensPerProjectPerHour: quotaStatus.default({ consumed: 0, remaining: 0 }),
      })
      .optional(),
  })
  .refine(({ rows, rowCount }) => rows.length === 0 || rowCount !== undefined, {
    error: 'Rows without their count',
    path: ['rowCount'],
  });

type FieldFilter = { readonly field: string; readonly any_of: readonly string[] };

interface Report {
  readonly property: string;
  readonly from: string;
  readonly to: string;
  readonly dimensions: readonly string[];
  readonly metrics: readonly string[];
  readonly filters: readonly FieldFilter[];
}

const filterOf = (filters: readonly FieldFilter[]) => {
  if (filters.length === 0) return {};
  const expressions = filters.map(({ field, any_of }) => ({
    filter: { fieldName: field, inListFilter: { values: any_of, caseSensitive: false } },
  }));
  return { dimensionFilter: { andGroup: { expressions } } };
};

const wrongAnswer = (what: string) =>
  new ConnectorError('unexpected_answer', `The answer of Google Analytics is not as expected: ${what}`, {
    provider,
  });

/**
 * A token quota belongs to one property. What is spent of a quota of the platform's own project comes with
 * the name of its metric, and that one is a failure of the connection.
 */
const isOfProperty = (error: unknown): error is ConnectorError =>
  error instanceof ConnectorError && error.kind === 'quota_spent' && error.code === 'RESOURCE_EXHAUSTED';

/**
 * One report, in pages. When the property's quota is used up, what was read is the answer, with the time to
 * go on: a failure would stop the reads of the connection's other properties, which have quotas of their own.
 */
async function run(context: ConnectorContext, report: Report, most_rows = mostRowsOfRequest) {
  const { dimensions, metrics } = report;
  const limit = Math.min(most_rows, Math.floor(valuesOfRequest / (dimensions.length + metrics.length)));
  let last: z.infer<typeof reportSchema> | undefined;
  let continue_at: Date | null = null;
  const { items, next } = await readPages<
    { dimensions: Record<string, string>; metrics: Record<string, number> },
    number
  >({
    provider: 'google_analytics',
    most_pages: most_rows === mostRowsOfRequest ? mostPages : 1,
    async page(from) {
      const offset = from ?? 0;
      const sent = context.http.send({
        method: 'POST',
        url: `${dataApi}/${report.property}:runReport`,
        // Google writes an answer with indents unless it is told not to, and is then twice as long.
        query: { prettyPrint: false },
        json: {
          dateRanges: [{ startDate: report.from, endDate: report.to }],
          dimensions: dimensions.map((name) => ({ name })),
          metrics: metrics.map((name) => ({ name })),
          ...filterOf(report.filters),
          // The pages of a report fit together only when its rows have one order.
          orderBys: dimensions.map((dimensionName) => ({ dimension: { dimensionName } })),
          limit: String(limit),
          offset: String(offset),
          returnPropertyQuota: true,
        },
        // It only asks.
        repeat: 'safe',
        answer: reportSchema,
      });
      const answered = await sent.catch((error: unknown) => {
        if (isOfProperty(error)) return error;
        throw error;
      });
      if (answered instanceof ConnectorError) {
        const quarter = 15 * 60_000;
        continue_at = answered.retry_at ?? new Date(context.clock.now().getTime() + quarter);
        return { items: [], next: null };
      }
      const { body } = answered;
      last = body;
      if (body.dimensionHeaders !== undefined) {
        const dimNames = body.dimensionHeaders.map(({ name }) => name);
        if (dimNames.join() !== dimensions.join()) {
          throw wrongAnswer('the columns in dimensionHeaders and metricHeaders are others');
        }
      }
      if (body.metricHeaders.length > 0 || body.rows.length > 0) {
        const metNames = body.metricHeaders.map(({ name }) => name);
        if (metNames.join() !== metrics.join()) {
          throw wrongAnswer('the columns in dimensionHeaders and metricHeaders are others');
        }
      }
      const rows = body.rows.map(({ dimensionValues, metricValues }) => ({
        dimensions: Object.fromEntries(
          dimensions.map((name, index) => [name, dimensionValues[index]?.value ?? '']),
        ),
        metrics: Object.fromEntries(
          metrics.map((name, index) => {
            const value = Number(metricValues[index]?.value ?? Number.NaN);
            if (!Number.isFinite(value)) throw wrongAnswer(`${name} is no number`);
            return [name, value];
          }),
        ),
      }));
      const read = offset + rows.length;
      return { items: rows, next: rows.length === 0 || read >= (body.rowCount ?? 0) ? null : read };
    },
  });
  const { metadata, propertyQuota } = last ?? {};
  const truncated = metadata?.dataTruncationReasons ?? [];
  return {
    rows: items,
    about: {
      /** Null only when the quota was spent before the first answer. */
      time_zone: metadata?.timeZone ?? null,
      /** False when one of the next three says that something is missing. */
      is_complete: next === null && continue_at === null && truncated.length === 0,
      /** There are more rows than one read takes: ask for fewer days. */
      is_cut_off: next !== null,
      /** What Google does not give, however few days are asked for. These days are missing, and not zero. */
      truncated,
      /**
       * The quota of this property is spent until then, and the rows are those before that. They come in the
       * order of the dimensions: where the day is the first, only the last day may lack rows.
       */
      continue_at: (continue_at as Date | null)?.toISOString() ?? null,
      /** Rare values were put together in rows that are called "(other)". */
      has_other_row: metadata?.dataLossFromOtherRow ?? false,
      /** Google held back small rows, so that nobody is recognized. */
      is_thresholded: metadata?.subjectToThresholding ?? false,
      is_sampled: (metadata?.samplingMetadatas ?? []).length > 0,
      quota:
        propertyQuota === undefined
          ? null
          : {
              tokens_left_today: propertyQuota.tokensPerDay.remaining,
              tokens_left_this_hour: propertyQuota.tokensPerProjectPerHour.remaining,
            },
    },
  };
}

const range = {
  property,
  /** Days of the property's own time zone, both included. */
  from: z.iso.date(),
  to: z.iso.date(),
};
const inOrder = ({ from, to }: { from: string; to: string }) => from <= to;
const wrongOrder = { error: 'It ends before it begins', path: ['to'] };

/** `hosts`: only visits to these, where one property counts the sites of several products. */
const visitsSchema = z
  .strictObject({ ...range, hosts: z.array(z.string().min(1)).min(1).optional() })
  .refine(inOrder, wrongOrder);
type Visits = z.infer<typeof visitsSchema>;

const field = z.string().regex(/^[A-Za-z][\w:]*$/);
const reportArgsSchema = z
  .strictObject({
    ...range,
    /** The API's own names. Google takes 9 dimensions and 10 metrics at most. */
    dimensions: z.array(field).max(9),
    metrics: z.array(field).min(1).max(10),
    filters: z
      .array(z.strictObject({ field, any_of: z.array(z.string()).min(1) }))
      .max(10)
      .default([]),
  })
  .refine(inOrder, wrongOrder);

const ofHosts = ({ hosts }: Visits): FieldFilter[] =>
  hosts === undefined ? [] : [{ field: 'hostName', any_of: hosts }];

/** `20270112` as a day. */
const dayOf = (written: string | undefined): string => {
  const [, year, month, day] = /^(\d{4})(\d{2})(\d{2})$/.exec(written ?? '') ?? [];
  if (day === undefined) throw wrongAnswer('date is no day');
  return `${year}-${month}-${day}`;
};

const given = (value: string | undefined) =>
  value === undefined || value === '' || value === '(not set)' ? null : value;

/** Google writes a value of its own here in parentheses, such as "(organic)" and "(ai-assistant)". */
const ofUtm = (value: string | undefined) => (/^\(.*\)$/.test(value ?? '') ? null : given(value));

/**
 * How a visit arrived: the last click before the session. The tag of a placement is its `utm_content`:
 * chapter 15 section 9.1.
 */
const ofSession = {
  channel: 'sessionDefaultChannelGroup',
  source: 'sessionSource',
  medium: 'sessionMedium',
  campaign: 'sessionManualCampaignName',
  tag: 'sessionManualAdContent',
} as const;
/**
 * What a key event is credited to, by the attribution model of the property. It may be an earlier visit than
 * the one the event happened in, and Google moves it for up to 12 days: chapter 15 sections 4.2 and 7.2.
 */
const ofKeyEvent = {
  channel: 'defaultChannelGroup',
  source: 'source',
  medium: 'medium',
  campaign: 'manualCampaignName',
  tag: 'manualAdContent',
} as const;

const arrivedBy = (values: Readonly<Record<string, string>>, names: typeof ofSession | typeof ofKeyEvent) => {
  const channel = values[names.channel] ?? '';
  return {
    channel,
    /** Chapter 26 section 11: the channel of the assistants is a number of its own. */
    is_assistant: channel === 'AI Assistant',
    is_organic_search: channel === 'Organic Search',
    source: given(values[names.source]),
    medium: given(values[names.medium]),
    campaign: ofUtm(values[names.campaign]),
    tag: ofUtm(values[names.tag]),
  };
};

async function totals(context: ConnectorContext, args: Visits) {
  const { rows, about } = await run(context, {
    ...args,
    dimensions: ['date'],
    metrics: ['sessions', 'engagedSessions', 'keyEvents'],
    filters: ofHosts(args),
  });
  return {
    ...about,
    days: rows.map(({ dimensions, metrics }) => ({
      date: dayOf(dimensions.date),
      sessions: metrics.sessions ?? 0,
      engaged_sessions: metrics.engagedSessions ?? 0,
      key_events: metrics.keyEvents ?? 0,
    })),
  };
}

async function sessions(context: ConnectorContext, args: Visits) {
  const { rows, about } = await run(context, {
    ...args,
    dimensions: ['date', ...Object.values(ofSession)],
    metrics: ['sessions', 'engagedSessions', 'keyEvents'],
    filters: ofHosts(args),
  });
  return {
    ...about,
    rows: rows.map(({ dimensions, metrics }) => ({
      date: dayOf(dimensions.date),
      ...arrivedBy(dimensions, ofSession),
      sessions: metrics.sessions ?? 0,
      engaged_sessions: metrics.engagedSessions ?? 0,
      key_events: metrics.keyEvents ?? 0,
    })),
  };
}

async function keyEvents(context: ConnectorContext, args: Visits) {
  const { rows, about } = await run(context, {
    ...args,
    dimensions: ['date', 'eventName', ...Object.values(ofKeyEvent)],
    metrics: ['keyEvents'],
    filters: ofHosts(args),
  });
  return {
    ...about,
    rows: rows.map(({ dimensions, metrics }) => ({
      date: dayOf(dimensions.date),
      event: dimensions.eventName ?? '',
      ...arrivedBy(dimensions, ofKeyEvent),
      key_events: metrics.keyEvents ?? 0,
    })),
  };
}

// ------------------------------------------------------------------------------------------------- connector

const yesterday = (now: Date) => new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);

export default defineConnector({
  provider,
  app: 'google',
  platform_app: googleApp,
  app_quotas: [googleDay('Analytics')],
  resources: { arg: 'property', none: ['properties'] },
  hosts: ['analyticsdata.googleapis.com', 'analyticsadmin.googleapis.com', accountHost, tokenHost],
  capabilities: ['reports.read', 'properties.read'],
  // Google counts what a report costs, and says so in every answer. Of the number of calls it says only that
  // 10 may run at once for a property, and that a project may ask its Admin API 1,200 times a minute.
  limits: [
    { name: 'calls', scope: 'connection', amount: 60, per_ms: 60_000, burst: 8 },
    { name: 'app', scope: 'app', amount: 1_200, per_ms: 60_000 },
  ],
  public_fields: ['client_email', 'private_key_id'],
  connect: google.connect,
  authorize: google.authorize,
  readError: readGoogleError,
  renew: google.renew,

  async check(context) {
    const accounts = await readAccounts(context, null);
    const resources = resourcesOf(accounts);
    const names = resources.map(({ ref }) => ref);
    const { connection } = context;
    const chosen = connection?.selected_resources ?? [];
    const gone = chosen.filter((ref) => !names.includes(ref));
    const [first] = chosen.length > 0 ? chosen : names;
    if (first === undefined || gone.length > 0) {
      const nameOf = (ref: string) =>
        connection?.granted_resources.find((resource) => resource.ref === ref)?.name ?? ref;
      const reason =
        first === undefined
          ? 'This Google account has no property in Analytics'
          : `This Google account cannot open ${gone.map(nameOf).join(', ')} in Analytics any more`;
      const refused = { state: 'refused', reason } as const;
      return {
        capabilities: { 'reports.read': refused, 'properties.read': refused },
        quota_used: null,
        resources,
      };
    }
    const day = yesterday(context.clock.now());
    const report = {
      property: first,
      from: day,
      to: day,
      dimensions: [],
      metrics: ['sessions'],
      filters: [],
    };
    let tokens: number | null = null;
    const properties = await tried(async () => {
      tokens = is360(await aboutProperty(context, first)) ? tokensOfDay.of_360 : tokensOfDay.standard;
    });
    let quota_used: number | null = null;
    const reports = await tried(async () => {
      const { quota, continue_at } = (await run(context, report, 1)).about;
      if (continue_at !== null) quota_used = 1;
      // What is left does not say of how much: 360 has ten times the tokens.
      else if (quota !== null && tokens !== null) {
        quota_used = Math.max(0, 1 - quota.tokens_left_today / tokens);
      }
    });
    return {
      capabilities: { 'reports.read': reports, 'properties.read': properties },
      quota_used,
      resources,
    };
  },

  reads: {
    properties: read({
      args: z.strictObject({}),
      capability: 'properties.read',
      run: async (context) => ({ properties: propertiesOf(await readAccounts(context, null)) }),
    }),
    property: read({ args: z.strictObject({ property }), capability: 'properties.read', run: readProperty }),
    totals: read({ args: visitsSchema, capability: 'reports.read', run: totals }),
    sessions: read({ args: visitsSchema, capability: 'reports.read', run: sessions }),
    key_events: read({ args: visitsSchema, capability: 'reports.read', run: keyEvents }),
    report: read({
      args: reportArgsSchema,
      capability: 'reports.read',
      async run(context, args) {
        const { rows, about } = await run(context, args);
        return { ...about, rows };
      },
    }),
  },
  writes: {},
});
