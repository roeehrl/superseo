/**
 * The paid source of keyword data: volumes and related terms of Google Ads, by DataForSEO. Chapter 09
 * section 4. Bing's free methods are in the connector of Bing Webmaster Tools.
 *
 * It is used in its standard form, where a task is set now and read an hour or more later: that costs about
 * $0.06 for up to 1,000 keywords, and the form that answers at once costs half as much again. Setting the task
 * is what is paid. Reading it is free for 30 days.
 *
 * https://docs.dataforseo.com/v3/keywords_data/google_ads/search_volume/task_post/ and the pages beside it
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { basicOf, createDataForSeo, microsOf, noResults } from '../dataforseo/client.ts';

const provider = 'keyword_data';
const { ask, resultOf, findTasks, readError } = createDataForSeo({
  provider,
  name: 'the keyword data source',
});

/** https://dataforseo.com/pricing/keywords-data/google-ads */
const taskMicros = 60_000;

const functions = { volumes: 'search_volume', related: 'keywords_for_keywords' } as const;
type TaskKind = keyof typeof functions;
const kinds = z.enum(['volumes', 'related']);
const pathOf = (kind: TaskKind, step: string) => `keywords_data/google_ads/${functions[kind]}/${step}`;

const keyword = z.string().trim().min(1).max(80);
const taskFields = {
  /** Of the read `locations`. Left out: the whole world. */
  location_code: z.int().positive().optional(),
  /** Such as `en`. Left out: every language. */
  language_code: z
    .string()
    .regex(/^[a-z]{2}(?:[-_][A-Za-z]{2,4})?$/)
    .optional(),
  /** Comes back with the task. One whose answer was lost is found by it (`find_task`), and not paid again. */
  reference: z.string().min(1).max(255),
};

async function start(
  context: ConnectorContext,
  kind: TaskKind,
  { reference, ...task }: { reference: string; keywords: string[] },
): Promise<{ task_id: string; cost_micros: number }> {
  try {
    const { id, cost } = await ask(context, pathOf(kind, 'task_post'), {
      json: [{ ...task, tag: reference }],
    });
    const cost_micros = microsOf(cost);
    context.cost(cost_micros);
    return { task_id: id, cost_micros };
  } catch (error) {
    // Refused is not paid. One that nobody knows about stays counted.
    if (error instanceof ConnectorError && error.kind !== 'unexpected_answer' && error.happened === 'no') {
      context.cost(0);
    }
    throw error;
  }
}

const rowSchema = z.object({
  keyword: z.string(),
  /** Where Google read the keyword as another one, the numbers are of that. Volumes alone have it. */
  spell: z.string().nullish(),
  /** Searches a month, on average. */
  search_volume: z.int().nonnegative().nullable(),
  competition_index: z.int().min(0).max(100).nullable(),
  monthly_searches: z
    .array(
      z.object({
        year: z.int(),
        month: z.int().min(1).max(12),
        search_volume: z.int().nonnegative().nullable(),
      }),
    )
    .nullable(),
});

export type KeywordTask =
  | { readonly state: 'waiting' }
  /** It will not be ready any more. Only a new task gives the answer. */
  | { readonly state: 'failed'; readonly reason: string }
  | {
      readonly state: 'ready';
      readonly keywords: readonly {
        readonly keyword: string;
        readonly read_as: string | null;
        /** Null: Google has too little of it, or does not tell. That is not a volume of 0. */
        readonly volume: number | null;
        /** How many advertisers want it, from 0 to 100. */
        readonly competition_index: number | null;
        /** Oldest first. `month` is `2026-11`. */
        readonly months: readonly { readonly month: string; readonly volume: number | null }[];
      }[];
    };

/** Handed over, and in the queue. */
const waiting = [40601, 40602];
/** What stands behind it did not answer, or the task could not be done. */
const failed = [40101, 40103];

async function result(
  context: ConnectorContext,
  { kind, task_id }: { kind: TaskKind; task_id: string },
): Promise<KeywordTask> {
  const task = await ask(context, pathOf(kind, `task_get/${task_id}`), {
    answers: [...waiting, ...failed, noResults],
  });
  // Created and not begun.
  if (waiting.includes(task.status_code) || task.status_code === 20100) return { state: 'waiting' };
  if (failed.includes(task.status_code)) return { state: 'failed', reason: task.status_message };
  if (task.status_code === noResults) return { state: 'ready', keywords: [] };
  return {
    state: 'ready',
    keywords: resultOf(task, rowSchema).map((row) => ({
      keyword: row.keyword,
      read_as: row.spell ?? null,
      volume: row.search_volume,
      competition_index: row.competition_index,
      months: (row.monthly_searches ?? [])
        .map(({ year, month, search_volume }) => ({
          month: `${year}-${String(month).padStart(2, '0')}`,
          volume: search_volume,
        }))
        .sort((a, b) => (a.month < b.month ? -1 : 1)),
    })),
  };
}

const month = 30 * 24 * 60 * 60_000;

/**
 * Looks through every task that was set since then, whatever became of it: `ready_tasks` does not have one that
 * is still in the queue, which is where a task is for an hour or more after its answer was lost.
 */
async function findTask(
  context: ConnectorContext,
  { reference, since }: { reference: string; since: string },
): Promise<{ task_id: string; kind: TaskKind; cost_micros: number | null }[]> {
  const now = context.clock.now();
  const from = new Date(since);
  if (from >= now || now.getTime() - from.getTime() > month) {
    throw new ConnectorError('invalid', 'since: the source tells the references of the last 30 days', {
      provider,
    });
  }
  const { items, next } = await findTasks(context, 'keywords_data/id_list', {
    from,
    row: z.object({
      id: z.string().min(1),
      cost: z.number().nonnegative().nullish(),
      metadata: z.object({ function: z.string().nullish(), tag: z.string().nullish() }).nullable(),
    }),
    find({ id: task_id, cost, metadata }) {
      const kind = kinds.options.find((one) => functions[one] === metadata?.function);
      if (kind === undefined || metadata?.tag !== reference) return null;
      return { task_id, kind, cost_micros: cost == null ? null : microsOf(cost) };
    },
  });
  if (items.length === 0 && next !== null) {
    // An empty answer would say that it was never set.
    throw new ConnectorError('invalid', 'since: more tasks were set since then than can be looked through', {
      provider,
    });
  }
  return items;
}

async function account(context: ConnectorContext) {
  const [user] = resultOf(
    await ask(context, 'appendix/user_data'),
    z.object({ login: z.string().min(1), money: z.object({ balance: z.number() }) }),
  );
  if (user === undefined) {
    throw new ConnectorError('unexpected_answer', 'The keyword data source named no account', { provider });
  }
  return user;
}

const capability = 'keywords.read';

export default defineConnector({
  provider,
  hosts: ['api.dataforseo.com'],
  capabilities: [capability],
  // The smallest of its limits: the list of all tasks may be asked for 10 times a minute.
  limits: [{ name: 'calls', scope: 'connection', amount: 10, per_ms: 60_000 }],
  // A paid source waits for its budget: nothing is spent before a person set one (chapter 13 section 6).
  month_budget_micros: 0,
  public_fields: ['login'],
  connect: {
    kind: 'key',
    fields: [
      { name: 'login', label: 'API login', secret: false, required: true },
      { name: 'password', label: 'API password', secret: true, required: true },
    ],
    async accept(context, { values }) {
      const { login } = await account(context);
      return {
        credential: { login: values.login, password: values.password },
        expires_at: null,
        ends_at: null,
        external_id: login.toLowerCase(),
        external_name: login,
        scopes: [],
        can_write: false,
        resources: [],
      };
    },
  },
  authorize(context, { headers }) {
    const { login = '', password = '' } = context.credential;
    headers.set('authorization', basicOf({ login: String(login), password: String(password) }));
  },
  readError,
  async check(context) {
    const { money } = await account(context);
    return {
      capabilities: {
        [capability]:
          microsOf(money.balance) >= taskMicros
            ? { state: 'works' }
            : { state: 'refused', reason: 'The account at the keyword data source has no money left' },
      },
      quota_used: null,
    };
  },
  reads: {
    /**
     * Free. The code of a whole country or territory, for the two that start a task. Empty: the source has no
     * numbers for it, and a task without the code would be about the whole world.
     */
    locations: read({
      args: z.strictObject({
        country: z
          .string()
          .regex(/^[a-z]{2}$/i)
          .transform((given) => given.toLowerCase()),
      }),
      capability,
      async run(context, { country }) {
        const rows = resultOf(
          await ask(context, `keywords_data/google_ads/locations/${country}`),
          z.object({
            location_code: z.int(),
            location_name: z.string(),
            country_iso_code: z.string(),
            location_code_parent: z.int().nullable(),
          }),
        );
        return (
          rows
            // By its place and not its type: Hong Kong, Taiwan and Puerto Rico are each a `Region`.
            .filter(({ location_code_parent }) => location_code_parent === null)
            .map(({ location_code, location_name: name, country_iso_code }) => ({
              location_code,
              name,
              country: country_iso_code.toLowerCase(),
            }))
        );
      },
    }),
    start_volumes: read({
      args: z.strictObject({
        keywords: z
          .array(keyword.refine((words) => words.split(/\s+/).length <= 10, 'A keyword has up to 10 words'))
          .min(1)
          .max(1_000),
        ...taskFields,
      }),
      capability,
      cost_micros: () => taskMicros,
      run: (context, args) => start(context, 'volumes', args),
    }),
    start_related: read({
      args: z.strictObject({ keywords: z.array(keyword).min(1).max(20), ...taskFields }),
      capability,
      cost_micros: () => taskMicros,
      run: (context, args) => start(context, 'related', args),
    }),
    /** Free. The tasks of three days that are ready and were not read yet. */
    ready_tasks: read({
      args: z.strictObject({ kind: kinds }),
      capability,
      async run(context, { kind }) {
        const rows = resultOf(
          await ask(context, pathOf(kind, 'tasks_ready')),
          z.object({ id: z.string(), tag: z.string().nullish() }),
        );
        return rows.map(({ id: task_id, tag }) => ({ task_id, reference: tag ?? null }));
      },
    }),
    /**
     * Free. The tasks with this reference that were set since then, also those in the queue. Ask it after a
     * start whose outcome is unknown, before another one is paid.
     */
    find_task: read({
      args: z.strictObject({ reference: taskFields.reference, since: z.iso.datetime() }),
      capability,
      run: findTask,
    }),
    /** Free, for 30 days. */
    result: read({
      args: z.strictObject({ kind: kinds, task_id: z.string().regex(/^[\w-]{1,64}$/) }),
      capability,
      run: result,
    }),
    /** Live organic web search fallback when free SearXNG engines are temporarily blocked. */
    serp: read({
      args: z.strictObject({
        query: z.string().trim().min(1).max(400),
        limit: z.int().min(1).max(20).default(10),
        language: z.string().min(2).max(16).nullable().default(null),
        country: z
          .string()
          .regex(/^[A-Z]{2}$/)
          .nullable()
          .default(null),
      }),
      capability,
      cost_micros: () => 2_000,
      async run(context, { query, limit, language, country }) {
        const countryLocationCodes: Readonly<Record<string, number>> = {
          US: 2840,
          IL: 2376,
          GB: 2826,
          UK: 2826,
          DE: 2276,
          FR: 2250,
          CA: 2124,
          AU: 2036,
          NL: 2528,
          ES: 2724,
          IT: 2380,
          CH: 2756,
          SE: 2752,
          NO: 2578,
          DK: 2208,
          FI: 2246,
          PL: 2616,
          AT: 2040,
          BE: 2056,
          IE: 2372,
          PT: 2620,
          BR: 2076,
          MX: 2484,
          AR: 2032,
          IN: 2356,
          SG: 2702,
          JP: 2392,
          KR: 2410,
          NZ: 2554,
          ZA: 2710,
        };
        const locationCode =
          (country === null ? undefined : countryLocationCodes[country.toUpperCase()]) ?? 2840;
        const payload = {
          keyword: query,
          language_code: (language ?? 'en').slice(0, 2).toLowerCase(),
          location_code: locationCode,
          depth: Math.min(20, Math.max(10, limit)),
        };
        const { cost, result: items } = await ask(context, 'serp/google/organic/live/regular', {
          json: [payload],
          timeoutMs: 35_000,
        });
        context.cost(microsOf(cost));
        const organic = z
          .array(
            z.object({
              type: z.string().optional(),
              url: z.string().optional(),
              title: z.string().nullish(),
              description: z.string().nullish(),
            }),
          )
          .catch([])
          .parse(
            Array.isArray(items) && items.length > 0 && typeof items[0] === 'object' && items[0] !== null
              ? ((items[0] as { items?: unknown }).items ?? [])
              : [],
          );
        const results = organic
          .filter((item) => item.type === 'organic' && typeof item.url === 'string' && item.url !== '')
          .slice(0, limit)
          .map((item) => ({
            url: item.url ?? '',
            title: (item.title ?? '').trim(),
            extract: (item.description ?? '').trim(),
          }));
        return {
          results,
          next_cursor: null,
          language: payload.language_code,
          language_known: true,
          country,
          unanswered: [],
        };
      },
    }),
  },
  writes: {},
});
