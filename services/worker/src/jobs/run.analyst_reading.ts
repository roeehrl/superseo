/**
 * The Analyst reads a closed block of a product, seven days after it closed. Chapter 15 sections 5, 12 and 18,
 * chapter 21 section 25. The sweep queues it on `readings.due_on`, and ../agent_reading_jobs/consumer.ts when a run
 * of the reading ends. On the day:
 *
 *   1  the row of the next block is made
 *   2  the screens that no API reads are read once more
 *   3  a source that is late holds the reading, at most seven days. Then it is made without the source, and says so
 *   4  one run reads the block, and one reads the block before once more
 *
 * When its run ends the reading is read, also where the Analyst had nothing to say. A run that failed or was stopped
 * is made again the next day. After two weeks of that a person is told, and it is tried once a week, so that no block
 * is left without its reading. The second reading of a block is tried again for as long, and is left out then.
 */
import { collectorOf } from '@superseo/api/domain/machines/finders';
import { raiseTask } from '@superseo/api/machines';
import { type CollectorKey, collector } from '@superseo/api-contract/manifest/collectors';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { blockDays, openBlocks, settleDays } from '../agent_reading_jobs/blocks.ts';
import { checksOf, testsOf } from '../agent_reading_jobs/seen.ts';
import { asSupervisor } from '../agent_reading_jobs/supervisor.ts';
import { closeTasks } from '../agent_reading_jobs/tasks.ts';
import { runOf, startInCall } from '../agent_runs/index.ts';
import { addDays, localTime } from '../api.ts';
import type { JobContext } from '../context.ts';
import { defineJob, type Later, later } from '../define.ts';

const kind = 'run.analyst_reading';
const minute = 60_000;
const day = 24 * 60 * minute;
/** A console that a person has to let us into is not waited for longer. Its source is late then. */
const screensMostMs = 24 * 60 * minute;
/** A run that fails is made again each day until so many days after the reading had to be made at the latest. */
const triesDays = 7;
/** And then once in so many days. */
const laterDays = 7;
const failedStates: ReadonlySet<string> = new Set(['failed', 'stopped', 'stopped_budget']);
/** Whom to ask why a block has no reading. */
const askKind = 'measure.repair';

const payloadSchema = z.object({ org_id: z.uuid(), product_id: z.uuid(), reading_id: z.uuid() });
type Payload = z.infer<typeof payloadSchema>;

interface Reading {
  readonly id: string;
  readonly block_start: string;
  readonly block_end: string;
  readonly due_on: string;
  readonly state: 'due' | 'read' | 'read_again';
  readonly run_id: string | null;
  readonly read_again_run_id: string | null;
  readonly product_state: string;
  readonly today: string;
}

async function readingOf(
  { trx, orgId, clock }: PortCall<Trx>,
  where: { readonly id: string } | { readonly product_id: string; readonly block_start: string },
): Promise<Reading | undefined> {
  const { rows } = await sql<Omit<Reading, 'today'> & { time_zone: string }>`
    select r.id, r.block_start::text, r.block_end::text, r.due_on::text, r.state, r.run_id, r.read_again_run_id,
      p.state as product_state, o.time_zone
    from readings r join products p on p.org_id = r.org_id and p.id = r.product_id
      join organizations o on o.id = r.org_id
    where r.org_id = ${orgId} and ${
      'id' in where
        ? sql`r.id = ${where.id}`
        : sql`r.product_id = ${where.product_id} and r.block_start = ${where.block_start}::date`
    }
    for update of r`.execute(trx);
  const [row] = rows;
  if (row === undefined) return undefined;
  return { ...row, today: localTime(clock.now(), row.time_zone).date };
}

const setReading = (
  { trx, orgId }: PortCall<Trx>,
  id: string,
  values: {
    due_on?: string;
    run_id?: string | null;
    read_again_run_id?: string | null;
    missing_metrics?: string[];
  },
) => trx.updateTable('readings').set(values).where('org_id', '=', orgId).where('id', '=', id).execute();

/** The day on which the block had settled, and the last one on which a late source is waited for. */
const settledOn = ({ block_end }: Reading): string => addDays(block_end, settleDays);
const latestOn = ({ block_end }: Reading): string => addDays(block_end, 2 * settleDays);
const lastDailyTry = (reading: Reading): string => addDays(latestOn(reading), triesDays);

/** The reading could not be made today. */
async function makeLater(call: PortCall<Trx>, product_id: string, reading: Reading): Promise<void> {
  const { id, today, block_start, block_end } = reading;
  const isLong = today >= lastDailyTry(reading);
  await setReading(call, id, { run_id: null, due_on: addDays(today, isLong ? laterDays : 1) });
  if (!isLong) return;
  await raiseTask(call, {
    product_id,
    kind: askKind,
    title: `The numbers of ${block_start} to ${block_end} could not be read`,
    reason:
      'The Analyst could not finish this reading, day after day. Look at its last runs and at the budget for agents. It is tried once a week until it is read.',
    record: { kind: 'reading', id },
  });
}

/** What the Analyst is given: the block, and what was looked at in it that is no number. */
async function briefFor(call: PortCall<Trx>, product_id: string, reading: Reading) {
  const window = { from: reading.block_start, to: reading.block_end };
  return {
    reading_id: reading.id,
    window,
    checks: await checksOf(call, product_id, window),
    tests: await testsOf(call, product_id, window),
  };
}

/**
 * The numbers of a screen come once a week, and on a reading day (04 section 5). Each source is asked once for a
 * reading. True: one of them is being read.
 */
async function readScreens(ctx: JobContext, { org_id, product_id }: Payload, reading: Reading) {
  const sources = await ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ id: string; state: string | null; created_at: Date | null }>`
      select s.id, c.state, c.created_at from metric_sources s left join lateral (
        select state, created_at from collector_runs c where c.org_id = s.org_id and c.metric_source_id = s.id
          and c.created_at >= ${settledOn(reading)}::date order by c.created_at desc limit 1) c on true
      where s.org_id = ${org_id} and s.product_id = ${product_id} and s.source = 'console_screen' and s.is_on
        and s.settings ->> 'account_id' is not null
      order by s.id`.execute(trx);
    return rows;
  });
  let waits = false;
  for (const { id, state, created_at } of sources) {
    if (created_at === null) {
      const answer = await ctx.routes.asSystem(
        { org_id, kind: ctx.kind, key: `${kind}:${reading.id}:${id}` },
        'metric.collect',
        { metric_source_id: id },
      );
      if (answer.status === 'ok') waits = true;
      else
        ctx.log.info({ metric_source_id: id, answer: answer.status }, 'A screen is not read for the reading');
    } else if (state === 'queued' || state === 'running') {
      waits ||= ctx.clock.now().getTime() - created_at.getTime() < screensMostMs;
    }
  }
  return waits;
}

/** The metrics of the sources whose last good read does not reach over the end of the block. */
async function missingMetrics(
  { trx, orgId }: PortCall<Trx>,
  product_id: string,
  { block_end }: Reading,
): Promise<string[]> {
  const { rows } = await sql<{ source: string }>`
    select distinct s.source from metric_sources s
    where s.org_id = ${orgId} and s.product_id = ${product_id} and s.is_on
      and (s.last_ok_at is null or s.last_ok_at < ${addDays(block_end, 1)}::date)`.execute(trx);
  const metrics = rows.flatMap(({ source }) => {
    const key = collectorOf(source);
    return key === null ? [] : collector(key as CollectorKey).stores.metrics;
  });
  return [...new Set<string>(metrics)].sort();
}

/** Starts a run in the transaction that notes it on the reading. A refusal undoes both. */
async function start(
  ctx: JobContext,
  { org_id, product_id }: Payload,
  work: (begin: (brief: object, key: string) => Promise<string>, call: PortCall<Trx>) => Promise<void>,
): Promise<{ readonly waits: Later } | { readonly refused: string } | null> {
  try {
    await ctx.inOrg(org_id, (call) =>
      work(async (brief, key) => {
        const asked = { agent_type: 'analyst', brief, product_id, trigger: 'schedule', key } as const;
        return (await startInCall(call, ctx.agents, asked)).run_id;
      }, call),
    );
    return null;
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    if (error.refusal.reason !== 'switch') return { refused: error.message };
    return { waits: later(new Date(ctx.clock.now().getTime() + 10 * minute), error.message) };
  }
}

/**
 * Once the reading of a block is begun, the block before is read once more, for what moved behind its insights
 * (15 section 5). `block_start` is that of the block to read again. A day has one try.
 */
async function readAgain(ctx: JobContext, payload: Payload, block_start: string): Promise<Later | null> {
  const { product_id } = payload;
  const nextDay = (because: string) => later(new Date(ctx.clock.now().getTime() + day), because);
  let isTried = false;
  const answer = await start(ctx, payload, async (begin, call) => {
    const reading = await readingOf(call, { product_id, block_start });
    if (reading?.state !== 'read' || reading.read_again_run_id !== null) return;
    const next = await readingOf(call, { product_id, block_start: addDays(block_start, blockDays) });
    if (next === undefined || (next.state === 'due' && next.run_id === null)) return;
    if (next.today > lastDailyTry(next)) return;
    const key = `${kind}:${reading.id}:again:${reading.today}`;
    if ((await runOf(call, key)) !== null) {
      isTried = true;
      return;
    }
    const run_id = await begin(
      {
        ...(await briefFor(call, product_id, reading)),
        question:
          'This block was read four weeks ago, and its sources may have revised it since. Which values behind its insights moved outside what the insight said? Say it for each of them, and nothing where none moved.',
      },
      key,
    );
    await setReading(call, reading.id, { read_again_run_id: run_id });
  });
  if (isTried) return nextDay('The block before is read again tomorrow');
  if (answer === null) return null;
  if ('waits' in answer) return answer.waits;
  ctx.log.info(
    { product_id, block_start, because: answer.refused },
    'The block before waits for the next day',
  );
  return nextDay(answer.refused);
}

/** Makes the reading that is due. */
async function make(ctx: JobContext, payload: Payload, reading: Reading): Promise<Later | null> {
  const { org_id, product_id, reading_id } = payload;
  const move = () =>
    ctx.inOrg(org_id, (call) => setReading(call, reading_id, { due_on: addDays(reading.today, 1) }));
  if (['registered', 'archived'].includes(reading.product_state)) {
    await move();
    return null;
  }
  if (await readScreens(ctx, payload, reading)) {
    return later(new Date(ctx.clock.now().getTime() + minute), 'The screens are read for the reading');
  }
  const missing_metrics = await ctx.inOrg(org_id, (call) => missingMetrics(call, product_id, reading));
  if (missing_metrics.length > 0 && reading.today < latestOn(reading)) {
    ctx.log.info({ reading_id, missing_metrics }, 'A late source holds the reading');
    await move();
    return null;
  }
  const answer = await start(ctx, payload, async (begin, call) => {
    const now = await readingOf(call, { id: reading_id });
    if (now?.state !== 'due' || now.run_id !== null) return;
    const run_id = await begin(await briefFor(call, product_id, now), `${kind}:${reading_id}:${now.today}`);
    await setReading(call, reading_id, { run_id, missing_metrics });
  });
  if (answer === null) return readAgain(ctx, payload, addDays(reading.block_start, -blockDays));
  if ('waits' in answer) return answer.waits;
  ctx.log.warn({ reading_id, because: answer.refused }, 'The reading waits for a later day');
  await ctx.inOrg(org_id, (call) => makeLater(call, product_id, reading));
  return null;
}

/** Starts the Planner after a 28-day reading closes so the plan responds to fresh numbers (08 §2). */
async function startPlannerAfterReading(
  ctx: JobContext,
  { org_id, product_id, reading_id }: Payload,
  reading: Reading,
): Promise<void> {
  if (['registered', 'archived'].includes(reading.product_state)) return;
  const key = `${kind}:${reading_id}:planner`;
  try {
    await ctx.inOrg(org_id, async (call) => {
      if ((await runOf(call, key)) !== null) return;
      const open = await call.trx
        .selectFrom('runs')
        .select('id')
        .where('org_id', '=', org_id)
        .where('product_id', '=', product_id)
        .where('agent_type', '=', 'planner')
        .where('state', 'in', ['queued', 'running', 'waiting'])
        .limit(1)
        .executeTakeFirst();
      if (open !== undefined) return;
      await startInCall(call, ctx.agents, {
        agent_type: 'planner',
        brief: {
          reading_id,
          window: { from: reading.block_start, to: reading.block_end },
          reason: 'A 28-day reading closed.',
        },
        product_id,
        trigger: 'schedule',
        key,
      });
    });
  } catch (error) {
    if (error instanceof RefusedError) {
      ctx.log.info(
        { reading_id, product_id, because: error.message },
        'The Planner was not started after closing the reading',
      );
      return;
    }
    throw error;
  }
}

/** Its run has ended: what the Analyst said is saved by then, and the reading says that it was read. */
async function close(ctx: JobContext, payload: Payload): Promise<void> {
  const { org_id, product_id, reading_id } = payload;
  let closedFirst: Reading | null = null;
  await ctx.inOrg(org_id, async (call) => {
    const reading = await readingOf(call, { id: reading_id });
    if (reading === undefined) return;
    // An insight that its run saved has marked it before this.
    if (reading.state !== 'due') await closeTasks(call, { kind: 'reading', id: reading_id }, [askKind]);
    if (reading.state === 'read_again') return;
    const isFirst = reading.state === 'due';
    const run_id = isFirst ? reading.run_id : reading.read_again_run_id;
    if (run_id === null) return;
    const run = await call.trx
      .selectFrom('runs')
      .select('state')
      .where('org_id', '=', org_id)
      .where('id', '=', run_id)
      .executeTakeFirstOrThrow();
    if (run.state === 'done') {
      // The machine gives this change to the supervisor, who saves the insights of a run that has any.
      await ctx.ports.machines.transition(asSupervisor(call, 'insight.save', { product_id, run_id }), {
        table: 'readings',
        id: reading_id,
        from: [reading.state],
        to: isFirst ? 'read' : 'read_again',
      });
      if (isFirst) {
        await closeTasks(call, { kind: 'reading', id: reading_id }, [askKind]);
        closedFirst = reading;
      }
    } else if (failedStates.has(run.state)) {
      ctx.log.warn({ reading_id, run_id, run: run.state }, 'A block could not be read');
      if (isFirst) await makeLater(call, product_id, reading);
      else await setReading(call, reading_id, { read_again_run_id: null });
    }
  });
  if (closedFirst !== null) await startPlannerAfterReading(ctx, payload, closedFirst);
}

export default defineJob({
  kind,
  payload: payloadSchema,
  async run(ctx, payload) {
    const { org_id, product_id, reading_id } = payload;
    const reading = await ctx.inOrg(org_id, (call) => readingOf(call, { id: reading_id }));
    if (reading === undefined) return undefined;
    if (reading.state === 'due' && reading.run_id === null) {
      if (reading.due_on > reading.today) return undefined;
      await ctx.inOrg(org_id, (call) =>
        openBlocks(call, ctx.ports.machines, product_id, reading.block_start),
      );
      return (await make(ctx, payload, reading)) ?? undefined;
    }
    await close(ctx, payload);
    // Its own second reading, where that failed before, and the one of the block before it.
    const own = await readAgain(ctx, payload, reading.block_start);
    const before = await readAgain(ctx, payload, addDays(reading.block_start, -blockDays));
    return own === null || (before !== null && before.later < own.later) ? (before ?? undefined) : own;
  },
  /** The sweep finds a reading that is due every minute, so one that fails for good is looked at once a day. */
  async gaveUp(ctx, { org_id, product_id, reading_id }) {
    await ctx.inOrg(org_id, async (call) => {
      const reading = await readingOf(call, { id: reading_id });
      if (reading?.state !== 'due' || reading.run_id !== null || reading.due_on > reading.today) return;
      await makeLater(call, product_id, reading);
    });
  },
});
