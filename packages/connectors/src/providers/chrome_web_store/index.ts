/**
 * The Chrome Web Store: what its own API says of an extension. Chapter 11 sections 4.1 to 4.5, chapter 15
 * section 4.2. It is only read, with `chromewebstore.readonly` as the one scope, and in version 2 alone.
 *
 * The API writes neither listing text nor replies, so both go by hand. It has no method for the text of a
 * listing or for the store search either: the open-web browser reads the public page and the results.
 *
 * Every address of the API names the publisher, and no method lists the publishers of an account or their
 * items: an extension is known only because a person named it. So a connection is to one extension. The
 * person gives its address in the Developer Dashboard, which is kept as the `host` of the connection:
 * `<publisher id>/<item id>`. A second extension, also of the same publisher, is a connection of its own.
 *
 * https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items
 * https://chromewebstore.googleapis.com/$discovery/rest?version=v2
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { googleApp, googleDay } from '../google/app.ts';
import {
  createGoogle,
  type Opened,
  readGoogleError,
  tokenHost,
  tried,
  withToken,
} from '../google_search_console/google.ts';

const provider = 'chrome_web_store';
const api = 'https://chromewebstore.googleapis.com/v2';

// --------------------------------------------------------------------------------------- publisher and item

const dashboardAddress =
  /(?:^|\/)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/(?:items\/)?([a-p]{32})(?=$|[/?#])/;

/**
 * Of `https://chrome.google.com/webstore/devconsole/<publisher id>/<item id>/edit`, of the API's own
 * `publishers/<publisher id>/items/<item id>`, or of the two ids with a slash between them.
 */
export function readDashboardAddress(typed: string): string | null {
  const found = dashboardAddress.exec(typed.trim().toLowerCase());
  return found === null ? null : `${found[1]}/${found[2]}`;
}

function connected({ host }: ConnectorContext): { publisher: string; item: string } {
  const [publisher = '', item = ''] = host.split('/');
  if (publisher === '' || item === '') {
    throw new ConnectorError('not_connected', 'The connection does not say which publisher it reads', {
      provider,
    });
  }
  return { publisher, item };
}

/** What the connection says that it was given is all that it reads. */
function nameOfItem(context: ConnectorContext, asked: string): string {
  const { publisher, item } = connected(context);
  if (asked !== item) {
    throw new ConnectorError(
      'invalid',
      `This connection is to the extension ${item}. Connect the other one with its own address in the Developer Dashboard`,
      { provider },
    );
  }
  return `publishers/${publisher}/items/${item}`;
}

const itemId = z.string().regex(/^[a-p]{32}$/, 'The id of an extension is 32 letters from a to p');

/** A number of 64 bits, which Google sends as text. One of 0 is left out of an answer by its JSON format. */
const count = z
  .string()
  .regex(/^\d+$/)
  .default('0')
  .transform((digits) => Number(digits));

// --------------------------------------------------------------------------------------------------- status

const itemStates = {
  ITEM_STATE_UNSPECIFIED: 'unknown',
  PENDING_REVIEW: 'pending_review',
  STAGED: 'staged',
  PUBLISHED: 'published',
  PUBLISHED_TO_TESTERS: 'published_to_testers',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
} as const;
type ItemState = keyof typeof itemStates;

const revisionSchema = z
  .object({
    state: z.enum(Object.keys(itemStates) as [ItemState, ...ItemState[]]).transform((key) => itemStates[key]),
    distributionChannels: z
      .array(z.object({ crxVersion: z.string().optional(), deployPercentage: z.int().default(0) }))
      .default([]),
  })
  .transform(({ state, distributionChannels }) => ({
    state,
    packages: distributionChannels.map(({ crxVersion, deployPercentage }) => ({
      version: crxVersion ?? null,
      deploy_percentage: deployPercentage,
    })),
  }));

const statusSchema = z.object({
  itemId: z.string().min(1),
  publishedItemRevisionStatus: revisionSchema.optional(),
  submittedItemRevisionStatus: revisionSchema.optional(),
  takenDown: z.boolean().default(false),
  warned: z.boolean().default(false),
});

async function readStatus(context: ConnectorContext, item_id: string, token: string | null = null) {
  const { body } = await context.http.send({
    url: `${api}/${nameOfItem(context, item_id)}:fetchStatus`,
    ...withToken(token),
    answer: statusSchema,
  });
  return {
    item_id: body.itemId,
    /** What the store shows now. Null: it was never published. */
    published: body.publishedItemRevisionStatus ?? null,
    /** What was sent in since then. Null: nothing. */
    submitted: body.submittedItemRevisionStatus ?? null,
    is_taken_down: body.takenDown,
    is_warned: body.warned,
  };
}
export type ItemStatus = Awaited<ReturnType<typeof readStatus>>;

async function open(context: ConnectorContext, token: string): Promise<Opened> {
  const { item } = connected(context);
  try {
    await readStatus(context, item, token);
  } catch (error) {
    if (error instanceof ConnectorError && ['forbidden', 'not_found', 'invalid'].includes(error.kind)) {
      throw new ConnectorError(
        'forbidden',
        'This Google account cannot open that extension. Sign in with the account of its publisher, and check the address in the Developer Dashboard',
        { provider, ...(error.status === null ? {} : { status: error.status }) },
      );
    }
    throw error;
  }
  return {
    external_id: item,
    external_name: `Extension ${item}`,
    resources: [{ ref: item, name: `Extension ${item}`, kind: 'extension' }],
  };
}

const google = createGoogle({ provider, scope: 'chromewebstore.readonly', open });

// -------------------------------------------------------------------------------------------------- metrics

const metricNames = {
  impressions: 'impressions',
  page_views: 'page-views',
  installs: 'installs',
  uninstalls: 'uninstalls',
  /** Active on that day. This is not `cws.users`. */
  users: 'users',
  installs_7d: 'installs-7d',
  /** Active in the 7 days up to that day: `cws.users`, the weekly users. */
  users_7d: 'users-7d',
} as const;
type Metric = keyof typeof metricNames;
const metricSchema = z.enum(Object.keys(metricNames) as [Metric, ...Metric[]]);
const metricOfName = new Map<string, Metric>(
  (Object.entries(metricNames) as [Metric, string][]).map(([key, name]) => [name, key]),
);

const dimensionNames = {
  install_source: 'install-source',
  install_type: 'install-type',
  utm_source: 'utm-source',
  utm_medium: 'utm-medium',
  utm_campaign: 'utm-campaign',
  utm_content: 'utm-content',
  utm_term: 'utm-term',
  country: 'country',
  language: 'language',
  os: 'os',
  app_version: 'app-version',
  enabled: 'enabled',
} as const;
type Dimension = keyof typeof dimensionNames;

/**
 * The documentation does not say in which zone the store counts a day, and the answer does not either. A
 * number is stored with a zone, so this is the one of Google's other reports, and it is marked as assumed.
 */
const timeZone = { time_zone: 'America/Los_Angeles', time_zone_is_assumed: true } as const;
const rowsOfPage = 1_000;
const mostPages = 100;

const day = z.iso.date();
const metricsSchema = z
  .strictObject({
    item_id: itemId,
    from: day,
    to: day,
    /** Left out: the five of the metric catalog, where `cws.users` is the weekly users. */
    metrics: z
      .array(metricSchema)
      .min(1)
      .refine((given) => new Set(given).size === given.length, 'A metric is there twice')
      .default(['impressions', 'page_views', 'installs', 'uninstalls', 'users_7d']),
    /** The API takes one at a time. Left out: the totals of each day. */
    dimension: z.enum(Object.keys(dimensionNames) as [Dimension, ...Dimension[]]).optional(),
  })
  .refine(({ from, to }) => from <= to, { error: 'It ends before it begins', path: ['to'] });
type MetricsAsked = z.infer<typeof metricsSchema>;

export interface MetricRow {
  readonly date: string;
  /** The value of the dimension, as the store writes it. Null for a total. */
  readonly dimension_value: string | null;
  readonly metric: Metric;
  readonly value: number;
  /** Only where the store counts people beside the events. */
  readonly unique_users: number | null;
}

const twoDigits = (part: number) => String(part).padStart(2, '0');
const dateSchema = z
  .object({ year: z.int().min(1), month: z.int().min(1).max(12), day: z.int().min(1).max(31) })
  .transform((date) => `${date.year}-${twoDigits(date.month)}-${twoDigits(date.day)}`);

const metricRowsSchema = (dimensions: number) =>
  z.object({
    metricRows: z
      .array(
        z.object({
          date: dateSchema,
          dimensionValues:
            dimensions === 0 ? z.array(z.string()).default([]) : z.array(z.string()).length(dimensions),
          metricValues: z.array(
            z.object({
              metric: z.string().refine((name) => metricOfName.has(name), 'Not a metric that was asked for'),
              value: count,
              uniqueUserCount: z.string().regex(/^\d+$/).transform(Number).optional(),
            }),
          ),
        }),
      )
      .default([]),
    nextPageToken: z.string().optional(),
  });

const datePart = (name: string, date: string) => {
  const [year, month, dayOfMonth] = date.split('-').map(Number);
  return {
    [`timeSpec.${name}.year`]: year,
    [`timeSpec.${name}.month`]: month,
    [`timeSpec.${name}.day`]: dayOfMonth,
  };
};

async function askMetrics(context: ConnectorContext, asked: MetricsAsked, metrics: readonly Metric[]) {
  const { item_id, from, to, dimension } = asked;
  const { items, next } = await readPages<MetricRow, string>({
    most_pages: mostPages,
    async page(token) {
      const { body } = await context.http.send({
        url: `${api}/${nameOfItem(context, item_id)}:queryMetrics`,
        query: {
          metrics: metrics.map((metric) => metricNames[metric]),
          dimensions: dimension === undefined ? null : dimensionNames[dimension],
          ...datePart('firstDate', from),
          ...datePart('lastDate', to),
          pageSize: rowsOfPage,
          pageToken: token,
        },
        answer: metricRowsSchema(dimension === undefined ? 0 : 1),
      });
      return {
        items: body.metricRows.flatMap(({ date, dimensionValues, metricValues }) =>
          metricValues.map(({ metric, value, uniqueUserCount }) => ({
            date,
            dimension_value: dimensionValues[0] ?? null,
            metric: metricOfName.get(metric) as Metric,
            value,
            unique_users: uniqueUserCount ?? null,
          })),
        ),
        next: body.nextPageToken === undefined || body.nextPageToken === '' ? null : body.nextPageToken,
      };
    },
  });
  return { rows: items, cut_off: next !== null };
}

const isInvalid = (error: unknown) => error instanceof ConnectorError && error.kind === 'invalid';

/**
 * The reference does not say which metric can be split by which dimension, and one that cannot be would
 * refuse the others along with it. So after a refusal each metric is asked for by itself.
 */
async function metrics(context: ConnectorContext, asked: MetricsAsked) {
  const about = { ...timeZone, dimension: asked.dimension ?? null };
  try {
    const found = await askMetrics(context, asked, asked.metrics);
    return { ...about, ...found, not_available: [] as Metric[] };
  } catch (error) {
    if (!isInvalid(error) || asked.metrics.length === 1) throw error;
    const rows: MetricRow[] = [];
    const not_available: Metric[] = [];
    let cut_off = false;
    for (const metric of asked.metrics) {
      try {
        const found = await askMetrics(context, asked, [metric]);
        rows.push(...found.rows);
        cut_off ||= found.cut_off;
      } catch (one) {
        if (!isInvalid(one)) throw one;
        not_available.push(metric);
      }
    }
    if (not_available.length === asked.metrics.length) throw error;
    return { ...about, rows, cut_off, not_available };
  }
}

// ------------------------------------------------------------------------------------- reviews and ratings

const reviewsOfPage = 200;

const reviewsSchema = z.strictObject({
  item_id: itemId,
  /** Only what was written from then on. Left out: all, which is how a review that was changed is seen. */
  since: z.iso
    .datetime({ offset: true })
    .transform((given) => new Date(given))
    .optional(),
  /** `next` of an earlier answer. */
  page: z.string().min(1).optional(),
});

const reviewSchema = z.object({
  name: z.string().regex(/^reviews\/.+$/),
  rating: z.int().min(1).max(5),
  comment: z.string().default(''),
  createTime: z.iso.datetime({ offset: true }),
});

/**
 * The newest first. The store gives neither a language, nor a version, nor the reply that is shown, nor when
 * a review was changed. The name of its author is in the raw answer, and nothing here needs it.
 */
async function reviews(context: ConnectorContext, { item_id, since, page }: z.infer<typeof reviewsSchema>) {
  const isOld = ({ createTime }: z.infer<typeof reviewSchema>) =>
    since !== undefined && new Date(createTime) < since;
  const { items, next } = await readPages<z.infer<typeof reviewSchema>, string>({
    from: page ?? null,
    most_pages: 25,
    enough: (found) => found.some(isOld),
    async page(token) {
      const { body } = await context.http.send({
        url: `${api}/${nameOfItem(context, item_id)}:fetchReviews`,
        query: { orderBy: 'create_time desc', pageSize: reviewsOfPage, pageToken: token },
        answer: z.object({
          reviews: z.array(reviewSchema).default([]),
          nextPageToken: z.string().optional(),
        }),
      });
      return {
        items: body.reviews,
        next: body.nextPageToken === undefined || body.nextPageToken === '' ? null : body.nextPageToken,
      };
    },
  });
  return {
    reviews: items
      .filter((review) => !isOld(review))
      .map(({ name, rating, comment, createTime }) => ({
        external_review_id: name.slice('reviews/'.length),
        stars: rating,
        body: comment,
        written_at: new Date(createTime).toISOString(),
      })),
    next,
  };
}

const ratingSchema = z.object({
  name: z.string().min(1),
  rating: z.number().min(0).max(5).optional(),
  ratingCount: count,
  nonEmptyReviewCount: count,
  oneStarRatingCount: count,
  twoStarRatingCount: count,
  threeStarRatingCount: count,
  fourStarRatingCount: count,
  fiveStarRatingCount: count,
});

async function ratingSummary(context: ConnectorContext, item_id: string) {
  const { body } = await context.http.send({
    url: `${api}/${nameOfItem(context, item_id)}/ratingSummary`,
    answer: ratingSchema,
  });
  return {
    /** From 1 to 5, as the store shows it. Null while nobody rated it: that is no rating of 0. */
    rating: body.ratingCount === 0 || body.rating === undefined ? null : body.rating,
    ratings: body.ratingCount,
    with_text: body.nonEmptyReviewCount,
    by_stars: {
      '1': body.oneStarRatingCount,
      '2': body.twoStarRatingCount,
      '3': body.threeStarRatingCount,
      '4': body.fourStarRatingCount,
      '5': body.fiveStarRatingCount,
    },
  };
}

const aboutItem = z.strictObject({ item_id: itemId });

export default defineConnector({
  provider,
  app: 'google',
  platform_app: googleApp,
  app_quotas: [googleDay('Chrome Web Store')],
  resources: { arg: 'item_id', none: [] },
  hosts: ['chromewebstore.googleapis.com', tokenHost],
  readHost: readDashboardAddress,
  capabilities: ['status.read', 'metrics.read', 'reviews.read'],
  // The documentation states no quota. A day of one extension is about ten calls, so this is a pace that
  // nobody waits for, and that keeps one organization from taking what the platform's app shares.
  limits: [
    { name: 'connection', scope: 'connection', amount: 60, per_ms: 60_000 },
    { name: 'app', scope: 'app', amount: 300, per_ms: 60_000 },
  ],
  connect: google.connect,
  authorize: google.authorize,
  readError: readGoogleError,
  renew: google.renew,
  async check(context) {
    const { item } = connected(context);
    const yesterday = new Date(context.clock.now().getTime() - 86_400_000).toISOString().slice(0, 10);
    const status = await tried(() => readStatus(context, item));
    const numbers = await tried(() =>
      askMetrics(context, { item_id: item, from: yesterday, to: yesterday, metrics: ['installs'] }, [
        'installs',
      ]),
    );
    const opinions = await tried(() => ratingSummary(context, item));
    return {
      capabilities: { 'status.read': status, 'metrics.read': numbers, 'reviews.read': opinions },
      quota_used: null,
    };
  },
  reads: {
    status: read({
      args: aboutItem,
      capability: 'status.read',
      run: (context, { item_id }) => readStatus(context, item_id),
    }),
    metrics: read({ args: metricsSchema, capability: 'metrics.read', run: metrics }),
    reviews: read({ args: reviewsSchema, capability: 'reviews.read', run: reviews }),
    rating_summary: read({
      args: aboutItem,
      capability: 'reviews.read',
      run: (context, { item_id }) => ratingSummary(context, item_id),
    }),
  },
  writes: {},
});
