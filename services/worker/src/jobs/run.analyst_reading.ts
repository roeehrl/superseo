/**
 * The Analyst reads a closed block of a product, seven days after it closed. Chapter 15 sections 5, 12 and 18,
 * chapter 21 section 25. The sweep queues it on `readings.due_on`, and ../agent_reading_jobs/consumer.ts when a run
 * of the reading ends. On the day:
 *
 *   1  the row of the block that has begun meanwhile is made
 *   2  the screens that no API reads are read once more
 *   3  a source that is late holds the reading, at most seven days. Then it is made without the source, and says so
 *   4  one run reads the block, and one reads the block before once more
 *
 * When its run ends the reading is read, also where the Analyst had nothing to say. A run that failed is made again
 * on a later day.
 */
import { collectorOf } from '@superseo/api/domain/machines/finders';
import { type CollectorKey, collector } from '@superseo/api-contract/manifest/collectors';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { blockDays, openBlocks, settleDays } from '../agent_reading_jobs/blocks.ts';
import { asSupervisor } from '../agent_reading_jobs/supervisor.ts';
import { startInCall } from '../agent_runs/index.ts';
import { addDays, localTime } from '../api.ts';
import type { JobContext } from '../context.ts';
import { defineJob, type Later, later } from '../define.ts';

const kind = 'run.analyst_reading';
const minute = 60_000;
/** A console that a person has to let us into is not waited for longer. Its source is late then. */
const screensMostMs = 24 * 60 * minute;
/** A run that fails is made again each day until so many days after the reading had to be made at the latest. */
const triesDays = 7;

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
  values: { due_on?: string; run_id?: string | null; read_again_run_id?: string; missing_metrics?: string[] },
) => trx.updateTable('readings').set(values).where('org_id', '=', orgId).where('id', '=', id).execute();

/** The day on which the block had settled, and the last one on which a late source is waited for. */
const settledOn = ({ block_end }: Reading): string => addDays(block_end, settleDays);
const latestOn = ({ block_end }: Reading): string => addDays(block_end, 2 * settleDays);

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
    where s.org_id = ${orgId} and s.product_id = ${product_id} and s.is_on and s.state <> 'ok'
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

/** At a reading the block before is read once more, for what moved behind its insights (15 section 5). */
async function readBefore(
  ctx: JobContext,
  payload: Payload,
  { block_start }: Reading,
): Promise<Later | null> {
  const before = { product_id: payload.product_id, block_start: addDays(block_start, -blockDays) };
  const answer = await start(ctx, payload, async (begin, call) => {
    const reading = await readingOf(call, before);
    if (reading?.state !== 'read' || reading.read_again_run_id !== null) return;
    const run_id = await begin(
      {
        reading_id: reading.id,
        window: { from: reading.block_start, to: reading.block_end },
        question:
          'This block was read four weeks ago, and its sources may have revised it since. Which values behind its insights moved outside what the insight said? Say it for each of them, and nothing where none moved.',
      },
      `${kind}:${reading.id}:again`,
    );
    await setReading(call, reading.id, { read_again_run_id: run_id });
  });
  if (answer === null) return null;
  if ('waits' in answer) return answer.waits;
  ctx.log.info({ ...before, because: answer.refused }, 'The block before is not read again');
  return null;
}

/** Makes the reading that is due. */
async function make(ctx: JobContext, payload: Payload, reading: Reading): Promise<Later | null> {
  const { org_id, product_id, reading_id } = payload;
  const tomorrow = addDays(reading.today, 1);
  const move = () => ctx.inOrg(org_id, (call) => setReading(call, reading_id, { due_on: tomorrow }));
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
    const run_id = await begin(
      { reading_id, window: { from: now.block_start, to: now.block_end } },
      `${kind}:${reading_id}:${now.today}`,
    );
    await setReading(call, reading_id, { run_id, missing_metrics });
  });
  if (answer === null) return readBefore(ctx, payload, reading);
  if ('waits' in answer) return answer.waits;
  ctx.log.warn({ reading_id, because: answer.refused }, 'The reading waits for the next day');
  await move();
  return null;
}

/** Its run has ended: what the Analyst said is saved by then, and the reading says that it was read. */
async function close(ctx: JobContext, { org_id, product_id, reading_id }: Payload): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const reading = await readingOf(call, { id: reading_id });
    if (reading === undefined || reading.state === 'read_again') return;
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
    } else if (isFirst && ['failed', 'stopped_budget'].includes(run.state)) {
      if (reading.today >= addDays(latestOn(reading), triesDays)) {
        ctx.log.error({ reading_id, run_id, run: run.state }, 'The block could not be read');
        return;
      }
      await setReading(call, reading_id, { run_id: null, due_on: addDays(reading.today, 1) });
    }
  });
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
    if (reading.read_again_run_id !== null) return undefined;
    return (await readBefore(ctx, payload, reading)) ?? undefined;
  },
  /** The sweep finds a reading that is due every minute, so one that fails for good is looked at once a day. */
  async gaveUp(ctx, { org_id, reading_id }) {
    await ctx.inOrg(org_id, async (call) => {
      const reading = await readingOf(call, { id: reading_id });
      if (reading?.state !== 'due' || reading.run_id !== null || reading.due_on > reading.today) return;
      await setReading(call, reading_id, { due_on: addDays(reading.today, 1) });
    });
  },
});
