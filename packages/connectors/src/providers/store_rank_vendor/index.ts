/**
 * Where an app shows in the App Store's search for a term, in one storefront. Chapter 11 section 4.3: the App
 * Store has no public search page, so its readings are bought, twice a week for each term and storefront. A
 * reading is a sample, never a fact.
 *
 * A reading is ordered now and read up to 45 minutes later: that costs $0.0012 for each 100 results, and the
 * order is what is paid. Reading it is free for 30 days.
 *
 * The account is the platform's own, and there is no connection of a customer whose budget the host could
 * keep. A schedule of paid readings runs inside the product's budget (chapter 15 section 4.2), which the job
 * knows: it sets the money aside first and says how much in `most_micros`, and no order is sent above it.
 * What an order cost is in its answer, or in the error when nobody knows whether it was taken.
 *
 * https://docs.dataforseo.com/v3/app_data/apple/app_searches/task_post/ and the pages beside it
 * https://dataforseo.com/pricing/app-data/app-store
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, type PlatformApp, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { ask, basicOf, provider, readFailure, resultOf, unexpected } from './client.ts';

/** For each 100 results that are asked for. */
const pageMicros = 1_200;
const pageSize = 100;
const searches = 'app_data/apple/app_searches';
const capability = 'rankings.read';

const nothing = z.strictObject({});
const taskId = z.string().regex(/^[\w-]{1,64}$/);
/**
 * Comes back with the task, so that an order whose answer was lost is found and not paid again. It also says
 * whose a task is, in an account that all organizations share: an id that nobody can guess, such as the sample's.
 */
const reference = z.string().min(1).max(255);

const startSchema = z.strictObject({
  keyword: z.string().trim().min(1).max(700),
  /** Of the read `locations`. */
  location_code: z.int().positive(),
  /** Of the read `languages`, such as `en`. */
  language_code: z.string().regex(/^[a-z]{2,3}(?:[-_][A-Za-z]{2,4})?$/),
  /** How many results are read: by the hundred, because that is how they are paid. */
  depth: z.int().min(pageSize).max(700).multipleOf(pageSize).default(pageSize),
  reference,
  /** What was set aside for this order in the budget of the product. One that can cost more is not sent. */
  most_micros: z.int().nonnegative(),
});

/** An order of which nobody knows whether it was taken. It counts as paid until `find_reading` says otherwise. */
export type LostOrder = ConnectorError & { readonly cost_micros: number };

/** The vendor reads `%20` as a space and `+` as one too. */
const asTyped = (keyword: string) => keyword.replaceAll('%', '%25').replaceAll('+', '%2B');

async function startReading(context: ConnectorContext, args: z.infer<typeof startSchema>) {
  const { reference: tag, keyword, location_code, language_code, depth, most_micros } = args;
  const price = (depth / pageSize) * pageMicros;
  if (price > most_micros) {
    throw new ConnectorError(
      'budget_spent',
      `This reading of the App Store costs up to ${price} millionths of a dollar, and ${most_micros} are left for it`,
      { provider },
    );
  }
  try {
    const { id, cost } = await ask(context, `${searches}/task_post`, {
      json: [{ keyword: asTyped(keyword), location_code, language_code, depth, tag }],
      sends: 'order',
    });
    const cost_micros = Math.round(cost * 1_000_000);
    context.cost(cost_micros);
    return { task_id: id, cost_micros };
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.happened === 'no') throw error;
    // The host gives a cost back with an answer alone, so the error carries this one to the job.
    context.cost(price);
    throw Object.assign(error, { cost_micros: price }) satisfies LostOrder;
  }
}

const minute = 60_000;
/** Metadata is told of a month: the shortest one. */
const longestBack = 28 * 24 * 60 * minute;
/** The vendor's clock is not ours: an order that it dates a little earlier has to be found too. */
const clockMargin = 5 * minute;
/** The vendor's lists are updated with a delay that it does not state. Before this, missing proves nothing. */
const listedAfter = 10 * minute;
const mostListed = 1_000;
/** `2027-01-12 09:00:00 +00:00`, as the vendor writes a moment. */
const momentOf = (at: Date): string => `${at.toISOString().slice(0, 19).replace('T', ' ')} +00:00`;

export type FoundReading =
  | { readonly state: 'found'; readonly task_id: string; readonly cost_micros: number | null }
  /** It is not in the list, and may still come: ask again then, and do not order. */
  | { readonly state: 'too_early'; readonly ask_again_at: string }
  /** It was never taken, and may be ordered. */
  | { readonly state: 'not_ordered' };

/**
 * Looks through every task that was set since then, also those in the queue and those that were read. The
 * vendor's other list (`tasks_ready`) has neither, so an order would be missing there that was paid.
 */
async function findReading(
  context: ConnectorContext,
  { reference: wanted, since }: { reference: string; since: string },
): Promise<FoundReading> {
  const now = context.clock.now();
  const sent = Date.parse(since);
  const from = new Date(sent - clockMargin);
  if (sent > now.getTime() || now.getTime() - from.getTime() > longestBack) {
    throw new ConnectorError('invalid', 'since: the vendor tells the references of the last 28 days', {
      provider,
    });
  }
  const { items, next } = await readPages({
    most_pages: 10,
    async page(offset: number | null) {
      const task = await ask(context, 'app_data/id_list', {
        json: [
          {
            datetime_from: momentOf(from),
            datetime_to: momentOf(now),
            limit: mostListed,
            offset: offset ?? 0,
            sort: 'asc',
            include_metadata: true,
          },
        ],
        answers: [noResults],
        sends: 'question',
        keep: false,
      });
      const rows = resultOf(
        task,
        z.object({
          id: taskId,
          cost: z.number().nonnegative().nullish(),
          // Never null: a list with no references cannot say that ours is missing.
          metadata: z.object({ tag: z.string().nullish() }),
        }),
      );
      return {
        items: rows.filter(({ metadata }) => metadata.tag === wanted),
        next: rows.length < mostListed ? null : (offset ?? 0) + mostListed,
      };
    },
    enough: (found) => found.length > 0,
  });
  const [found] = items;
  if (found !== undefined) {
    // The list is kept for nobody. What the vendor says of this one order is, whatever became of it.
    await ask(context, `${searches}/task_get/advanced/${found.id}`, { answers: 'any' });
    const { id: task_id, cost } = found;
    return { state: 'found', task_id, cost_micros: cost == null ? null : Math.round(cost * 1_000_000) };
  }
  if (next !== null) {
    // An answer would say that it was never ordered.
    throw new ConnectorError('invalid', 'since: more was ordered since then than can be looked through', {
      provider,
    });
  }
  const sure = sent + listedAfter;
  return now.getTime() < sure
    ? { state: 'too_early', ask_again_at: new Date(sure).toISOString() }
    : { state: 'not_ordered' };
}

export type StoreReading =
  | { readonly state: 'waiting' }
  /** It will not be ready any more. Only a new order gives the answer. */
  | { readonly state: 'failed'; readonly reason: string }
  | {
      readonly state: 'ready';
      /** When the store was asked. Null when it had no result for the term. */
      readonly read_at: string | null;
      /** In the order of the store. An app that is not here is not among the first `depth`. */
      readonly apps: readonly {
        readonly position: number;
        /** The number in the app's address: `product_sources.store_item_id`. */
        readonly app_id: string;
        readonly name: string;
        readonly url: string | null;
      }[];
    };

/** Handed over, and in the queue. */
const waiting = [40601, 40602];
const noResults = 40102;
/** The store did not answer, or gave a part of the results: an app that is missing there proves nothing. */
const failed = [40101, 40103, 40106, 40107];

const readingSchema = z.object({
  /** `2027-01-12 08:41:22 +00:00` */
  datetime: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \+00:00$/),
  items: z
    .array(
      z.object({
        type: z.string(),
        rank_absolute: z.int().positive(),
        app_id: z.string().min(1),
        title: z.string(),
        url: z.string().nullable(),
      }),
    )
    .nullable(),
});

async function reading(
  context: ConnectorContext,
  { task_id, reference: ours }: { task_id: string; reference: string },
): Promise<StoreReading> {
  const task = await ask(context, `${searches}/task_get/advanced/${task_id}`, {
    answers: [...waiting, ...failed, noResults],
  });
  const { status_code: code } = task;
  const tag = task.data?.tag ?? null;
  if (tag !== null && tag !== ours) {
    throw new ConnectorError('not_found', 'The rank-tracking vendor has no such reading of this reference', {
      provider,
    });
  }
  // Created and not begun.
  if (waiting.includes(code) || code === 20100) return { state: 'waiting' };
  if (failed.includes(code)) return { state: 'failed', reason: task.status_message };
  if (tag === null) throw unexpected('tasks.0.data.tag (missing)');
  if (code === noResults) return { state: 'ready', read_at: null, apps: [] };
  const [found] = resultOf(task, readingSchema);
  if (found === undefined) throw unexpected('tasks.0.result.0 (missing)');
  return {
    state: 'ready',
    read_at: new Date(found.datetime.replace(' ', 'T').replace(' +00:00', 'Z')).toISOString(),
    apps: (found.items ?? [])
      // The one type that is documented. Another one, such as an advertisement, would be no place in the search.
      .filter(({ type }) => type === 'app_store_search_organic')
      .map(({ rank_absolute, app_id, title, url }) => ({
        position: rank_absolute,
        app_id,
        name: title,
        url,
      }))
      .sort((a, b) => a.position - b.position),
  };
}

async function account(context: ConnectorContext, basic?: string) {
  const [user] = resultOf(
    await ask(context, 'appendix/user_data', basic === undefined ? {} : { basic }),
    z.object({
      login: z.string().min(1),
      money: z.object({ total: z.number().optional(), balance: z.number() }),
    }),
  );
  if (user === undefined) throw unexpected('tasks.0.result.0 (missing)');
  return user;
}

const rankVendorApp: PlatformApp = {
  key: provider,
  hosts: ['api.dataforseo.com'],
  credential: {
    text: { says: '`login:password`', fits: /^[^:]+:.+$/s },
    parts: [
      { name: 'login', required: true },
      { name: 'password', required: true },
    ],
  },
  authorize: (context, { headers }) => headers.set('authorization', basicOf(context.app)),
  readError: readFailure,
  async check(context) {
    const { money } = await account(context);
    if (money.balance * 1_000_000 < pageMicros) {
      throw new ConnectorError('app_refused', 'The account has no money left for another reading', {
        provider,
      });
    }
    const { total = 0, balance } = money;
    if (total <= 0) return { quotas: [] };
    const used = Math.max(0, Math.round((total - balance) * 100) / 100);
    return {
      quotas: [{ name: 'Money', unit: 'dollars of what was paid in', used, limit: total, resets_at: null }],
    };
  },
};

export default defineConnector({
  provider,
  app: provider,
  platform_app: rankVendorApp,
  hosts: ['api.dataforseo.com'],
  capabilities: [capability],
  // The vendor takes 10,000 calls a minute, and 10 of the list behind `find_reading`, which it tells itself.
  // These keep one organization from holding up the others.
  limits: [
    { name: 'organization', scope: 'connection', amount: 120, per_ms: 60_000 },
    { name: 'app', scope: 'app', amount: 1_000, per_ms: 60_000 },
  ],
  credential_place: 'provider_apps',
  connect: {
    kind: 'key',
    fields: [
      { name: 'login', label: 'API login', secret: false, required: true },
      { name: 'password', label: 'API password', secret: true, required: true },
    ],
    /** Tries an account. It is kept as the platform's own (`connector.key_set`), and in no connection. */
    async accept(context, { values }) {
      let user: Awaited<ReturnType<typeof account>>;
      try {
        user = await account(context, basicOf(values));
      } catch (error) {
        if (error instanceof ConnectorError && error.kind === 'app_refused') {
          throw new ConnectorError('credential_refused', error.message, {
            provider,
            ...(error.code === null ? {} : { code: error.code }),
          });
        }
        throw error;
      }
      return {
        credential: null,
        expires_at: null,
        ends_at: null,
        external_id: user.login.toLowerCase(),
        external_name: user.login,
        scopes: [],
        can_write: false,
        resources: [],
      };
    },
  },
  authorize(context, { headers }) {
    headers.set('authorization', basicOf(context.app));
  },
  readError: readFailure,
  async check(context) {
    const { money } = await account(context);
    return {
      capabilities: {
        [capability]:
          money.balance * 1_000_000 >= pageMicros
            ? { state: 'works' }
            : { state: 'refused', reason: 'The account at the rank-tracking vendor has no money left' },
      },
      quota_used: null,
    };
  },
  reads: {
    /** Free. Every storefront that can be read. */
    locations: read({
      args: nothing,
      capability,
      async run(context) {
        const rows = resultOf(
          await ask(context, 'app_data/apple/locations'),
          z.object({
            location_code: z.int(),
            location_name: z.string(),
            country_iso_code: z.string(),
            location_type: z.string(),
          }),
        );
        return rows
          .filter(({ location_type }) => location_type === 'Country')
          .map(({ location_code, location_name: name, country_iso_code }) => ({
            location_code,
            name,
            country: country_iso_code.toLowerCase(),
          }));
      },
    }),
    /** Free. */
    languages: read({
      args: nothing,
      capability,
      async run(context) {
        const rows = resultOf(
          await ask(context, 'app_data/apple/languages'),
          z.object({ language_code: z.string().min(1), language_name: z.string() }),
        );
        return rows.map(({ language_code, language_name: name }) => ({ language_code, name }));
      },
    }),
    /**
     * Paid, and never sent twice. After an error with `happened: 'unknown'` ask `find_reading` before
     * ordering again: the error is a `LostOrder`, with what may have been spent.
     */
    start_reading: read({ args: startSchema, capability, run: startReading }),
    /** Free. What became of an order whose answer was lost. `since` is the moment before it was sent. */
    find_reading: read({
      args: z.strictObject({ reference, since: z.iso.datetime({ offset: true }) }),
      capability,
      run: findReading,
    }),
    /** Free, for 30 days. One that was ordered under another reference is `not_found`. */
    reading: read({
      args: z.strictObject({ task_id: taskId, reference }),
      capability,
      run: reading,
    }),
  },
  writes: {},
});
