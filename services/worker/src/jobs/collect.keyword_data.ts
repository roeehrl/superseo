/**
 * Volumes of queries, or the terms near them, that a person asked and paid for. Chapter 09 section 4, chapter 15
 * section 4.2. `metric.collect_paid` writes what to ask into the source, inside the budget, and starts one run.
 *
 * The paid source works on a task for an hour or more. So the run starts it, waits, and comes back for the result. A
 * task is paid when it starts: its reference is written down before that, and a run that does not know what became of
 * a start looks for the reference first. Bing's own methods are free and answer at once.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { addDays } from '../api.ts';
import { type CollectorRun, collectNumbers, UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { type AnyJob, GiveUpError, type Later, later } from '../define.ts';
import { openRunOf, putQueries, putSettings } from '../search_numbers_jobs/rows.ts';

const kind = 'collect.keyword_data';
const minute = 60_000;
/** A result takes one to three hours. */
const looksEach = 15 * minute;
/** The source takes a moment until its list has a task that was just set. */
const listedAfter = 5 * minute;
/** The source keeps its tasks for 30 days, and does not say that one is lost. */
const waitsAtMost = 3 * 24 * 60 * minute;
/** Terms that are near can be tens of thousands. The most searched ones are candidates. */
const mostCandidates = 1_000;

const requestShape = z.object({
  kind: z.enum(['volumes', 'related']),
  queries: z.array(z.string()).min(1),
  country: z.string().nullable(),
  language: z.string().nullable(),
});
type Request = z.infer<typeof requestShape>;
const taskShape = z.object({
  reference: z.string(),
  /** Before it was started for the first time. */
  since: z.iso.datetime(),
  started_at: z.iso.datetime(),
  /** Null: it was about to start, and nobody has seen it yet. */
  task_id: z.string().nullable(),
  cost_micros: z.number(),
  /** The run that shows the cost. */
  cost_run_id: z.string().nullable(),
});
type Task = z.infer<typeof taskShape>;
const settingsShape = z.object({ request: requestShape, task: taskShape.optional() });

const startedShape = z.object({ task_id: z.string(), cost_micros: z.number() });
const foundShape = z.array(
  z.object({
    task_id: z.string(),
    kind: z.enum(['volumes', 'related']),
    cost_micros: z.number().nullable(),
  }),
);
const locationsShape = z.array(z.object({ location_code: z.number() }));
const resultShape = z.discriminatedUnion('state', [
  z.object({ state: z.literal('waiting') }),
  z.object({ state: z.literal('failed'), reason: z.string() }),
  z.object({
    state: z.literal('ready'),
    keywords: z.array(z.object({ keyword: z.string(), volume: z.number().nullable() })),
  }),
]);

interface Candidate {
  readonly keyword: string;
  /** Null: the source has too little of it. That is not a volume of 0. */
  readonly volume: number | null;
}

const keepTask = ({ ctx, org_id, source }: CollectorRun, task: Task) =>
  ctx.inOrg(org_id, (call) => putSettings(call, source.id, { task }));

/** The language alone. Chinese alone is written two ways. */
const languageOf = (language: string): string =>
  language.startsWith('zh') ? language : (language.split('-')[0] ?? language);

async function start(run: CollectorRun, request: Request, known: Task | undefined): Promise<Task> {
  const { ctx } = run;
  const { country, language, queries } = request;
  let place = {};
  if (country !== null) {
    const [found] = await run.ask('locations', { country }, locationsShape);
    // Without its code the task would be about the whole world, and paid all the same.
    if (found === undefined) {
      throw new GiveUpError(`The keyword data source has no numbers for the country ${country}`);
    }
    place = { location_code: found.location_code };
  }
  const now = ctx.clock.now();
  const task: Task = {
    reference: ctx.ids.next(),
    // From a minute ago, so that a clock that is a little ahead of ours hides nothing.
    since: new Date(now.getTime() - minute).toISOString(),
    task_id: null,
    cost_micros: 0,
    cost_run_id: null,
    ...known,
    started_at: now.toISOString(),
  };
  await keepTask(run, task);
  const started = await run.ask(
    request.kind === 'volumes' ? 'start_volumes' : 'start_related',
    {
      keywords: queries,
      reference: task.reference,
      ...place,
      ...(language === null ? {} : { language_code: languageOf(language) }),
    },
    startedShape,
  );
  const made = { ...task, ...started };
  await keepTask(run, made);
  return made;
}

/** The task of this request: the one that runs, the one whose start was not answered, or a new one. */
async function taskOf(run: CollectorRun, { request, task }: z.infer<typeof settingsShape>) {
  if (task === undefined) return start(run, request, undefined);
  if (task.task_id !== null) return task;
  const listed = new Date(new Date(task.started_at).getTime() + listedAfter);
  if (listed > run.ctx.clock.now()) return later(listed, 'Whether the paid task began is not known yet');
  const found = await run.ask('find_task', { reference: task.reference, since: task.since }, foundShape);
  const ours = found.find((one) => one.kind === request.kind);
  if (ours === undefined) return start(run, request, task);
  const known = { ...task, task_id: ours.task_id, cost_micros: ours.cost_micros ?? task.cost_micros };
  await keepTask(run, known);
  return known;
}

async function readPaid(run: CollectorRun, settings: z.infer<typeof settingsShape>) {
  const task = await taskOf(run, settings);
  if ('later' in task) return task;
  const now = run.ctx.clock.now().getTime();
  const next = later(new Date(now + looksEach), 'The keyword data source still works on it');
  if (settings.task?.task_id == null && task.task_id !== null) return next;
  const result = await run.ask('result', { kind: settings.request.kind, task_id: task.task_id }, resultShape);
  if (result.state === 'ready') return result.keywords;
  if (result.state === 'failed') {
    // Another task is another payment, and a person says yes to each.
    throw new GiveUpError(`The keyword data source could not do it: ${result.reason}`);
  }
  if (now - new Date(task.since).getTime() > waitsAtMost) {
    throw new GiveUpError('The keyword data source did not answer in three days');
  }
  return next;
}

const weeksShape = z.array(
  z.object({ keyword: z.string(), weeks: z.array(z.object({ date: z.string(), impressions: z.number() })) }),
);
const nearShape = z.array(z.object({ keyword: z.string(), impressions: z.number() }));

/** Bing asks for one country and a language of it. Where nobody chose, that is English in the United States. */
async function readBing(run: CollectorRun, request: Request): Promise<Candidate[]> {
  const country = request.country ?? 'us';
  const language = request.language ?? 'en';
  const market = {
    country,
    language: language.includes('-') ? language : `${language}-${country.toUpperCase()}`,
  };
  const found: Candidate[] = [];
  if (request.kind === 'volumes') {
    const most = 100;
    for (let at = 0; at < request.queries.length; at += most) {
      const keywords = request.queries.slice(at, at + most);
      const read = await run.ask('keyword_volumes', { keywords, ...market }, weeksShape);
      for (const { keyword, weeks } of read) {
        // A month is about the last four weeks.
        const last = [...weeks].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-4);
        const volume = last.reduce((sum, { impressions }) => sum + impressions, 0);
        found.push({ keyword, volume: last.length === 0 ? null : volume });
      }
    }
    return found;
  }
  const { to } = run.days;
  for (const keyword of request.queries) {
    const args = { keyword, ...market, from: addDays(to, -30), to };
    for (const near of await run.ask('related_keywords', args, nearShape)) {
      found.push({ keyword: near.keyword, volume: near.impressions });
    }
  }
  return found;
}

/** The most searched first, each once. Those with no volume are candidates too, and go last. */
const candidatesOf = (keywords: readonly Candidate[]): string[] => {
  const sorted = [...keywords].sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
  const texts = sorted.map(({ keyword }) => keyword.trim().toLowerCase());
  return [...new Set(texts)].filter((text) => text !== '').slice(0, mostCandidates);
};

const reading = collectNumbers<readonly Candidate[]>({
  kind,
  async read(run) {
    const settings = settingsShape.safeParse(run.source.settings);
    if (!settings.success) throw new UnreadableError('The source does not say which queries to ask for');
    return run.connection?.provider === 'bing_webmaster'
      ? readBing(run, settings.data.request)
      : readPaid(run, settings.data);
  },
  // A volume is a number of a query and none of the product, and chapter 27 gives `search_queries` no field for it.
  // So it orders the candidates here, and stays in the raw file of the run alone.
  points: () => [],
  also: (call, keywords, { product_id }) =>
    putQueries(call, product_id, 'keyword_data', candidatesOf(keywords)),
});

const payloadShape = z.object({ org_id: z.uuid(), metric_source_id: z.uuid() });

/** The run that ends shows what its task cost, which an earlier pass of it paid. It is counted once. */
async function showCost(call: PortCall<Trx>, sourceId: string): Promise<void> {
  const { trx, orgId } = call;
  if (orgId === null || (await openRunOf(call, sourceId)) !== null) return;
  const source = await trx
    .selectFrom('metric_sources')
    .select('settings')
    .where('org_id', '=', orgId)
    .where('id', '=', sourceId)
    .forUpdate()
    .executeTakeFirst();
  const { task } = settingsShape.safeParse(source?.settings).data ?? {};
  if (task === undefined || task.cost_micros === 0 || task.cost_run_id !== null) return;
  const run = await trx
    .selectFrom('collector_runs')
    .select(['id', 'state'])
    .where('org_id', '=', orgId)
    .where('metric_source_id', '=', sourceId)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (run === undefined || (run.state !== 'ok' && run.state !== 'failed')) return;
  await trx
    .updateTable('collector_runs')
    .set({ cost_micros: String(task.cost_micros) as never })
    .where('org_id', '=', orgId)
    .where('id', '=', run.id)
    .execute();
  await putSettings(call, sourceId, { task: { ...task, cost_run_id: run.id } });
}

export default {
  ...reading,
  async run(ctx: JobContext, payload: never): Promise<Later | undefined> {
    const { org_id, metric_source_id } = payloadShape.parse(payload);
    try {
      return (await reading.run(ctx, payload)) ?? undefined;
    } finally {
      await ctx.inOrg(org_id, (call) => showCost(call, metric_source_id));
    }
  },
} satisfies AnyJob;
