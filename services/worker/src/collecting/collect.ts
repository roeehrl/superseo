/**
 * The run of a collector from its start to its end. Chapter 15 sections 3, 4.1 and 6, chapter 04 section 5,
 * chapter 21 section 25 row 14. A collector says what it asks of the provider and how the answer becomes values,
 * and nothing else:
 *
 *   export default collectNumbers({
 *     kind: 'collect.github_traffic',
 *     read: (run) => run.ask('repository_traffic', { repository: run.source.target }, trafficShape),
 *     points: (traffic, run) => [...],
 *   });
 *
 * The run is a row of `collector_runs`, and its raw answer is kept before anything reads it. The credential, the
 * pace and the state of the connection are the host's (packages/connectors/src/core/host.ts).
 */
import { type CollectorKey, collector } from '@superseo/api-contract/manifest/collectors';
import { type FileStore, orgFileKey, type PortCall } from '@superseo/api-contract/ports';
import { ConnectorError, isConnectorError } from '@superseo/connectors';
import type { CollectorRuns, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import {
  addDays,
  type ConnectionFacts,
  connectionsOf,
  isUsable,
  localTime,
  needsConnection,
  nextRun,
  type SourceRecord,
  scheduleOf,
  timeZoneOf,
} from '../api.ts';
import type { JobContext } from '../context.ts';
import { type AnyJob, defineJob, GiveUpError, type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { annotate } from './marks.ts';
import { type Point, writePoints } from './points.ts';
import { repaired } from './repair.ts';

const payloadSchema = z.object({
  org_id: z.uuid(),
  metric_source_id: z.uuid(),
  /** For a source that is read with an account's session. */
  account_id: z.uuid().optional(),
});
type Payload = z.infer<typeof payloadSchema>;

/** One run, as `read` and `points` see it. */
export interface CollectorRun {
  readonly ctx: JobContext;
  readonly org_id: string;
  readonly product_id: string;
  /** The row of `metric_sources`: `target` is the property, the app, the repository or the package. */
  readonly source: SourceRecord;
  readonly connection: ConnectionFacts | null;
  /** The row of `product_sources` that the target is named by, where the product has one. */
  readonly product_source: { readonly id: string; readonly store: string | null } | null;
  readonly account_id: string | null;
  /**
   * The days to read, both included, in the zone of the source. `from` is null on the first good run: everything
   * that the source still has. Later it goes back over what the source may revise, and over every day since the
   * last good run.
   */
  readonly days: { readonly from: string | null; readonly to: string };
  /**
   * One read of the provider, through the source's connection. The answer is held against `shape`, and the raw
   * one is on the run whatever comes of it. `provider` is for a source that is read with no connection.
   */
  ask<Answer>(method: string, args: unknown, shape: z.ZodType<Answer>, provider?: string): Promise<Answer>;
  /** What was read in another way, as on a screen. The file is in the store already, under `raw`. */
  keep(raw: { readonly key: string; readonly bytes: number }): void;
}

export interface Collector<Answer> {
  readonly kind: CollectorKey;
  /** The zone of the source's days, or how to find it. Left out: UTC. */
  readonly zone?: string | ((source: SourceRecord) => string);
  /** Asks, outside every transaction. `later(...)` waits, and the run with it. */
  read(run: CollectorRun): Promise<Answer | Later>;
  /** The values in the answer. A day that the source left out is left out. */
  points(answer: Answer, run: CollectorRun): readonly Point[];
  /** What the answer says beside the numbers. In the transaction that ends the run, after the values. */
  also?(call: PortCall<Trx>, answer: Answer, run: CollectorRun): Promise<void>;
  /** True when the collector manages its own `measure.repair` tasks and the frame must not close them. */
  readonly keeps_repair?: true;
}

/** The provider answered, and nothing can be made of it. */
export class UnreadableError extends Error {
  override name = 'UnreadableError';
}

const isLater = (value: unknown): value is Later =>
  typeof value === 'object' && value !== null && 'later' in value && 'because' in value;

/** After these no other try can work before somebody acts: the connection says so by itself. */
const lost: ReadonlySet<string> = new Set([
  'credential_refused',
  'app_refused',
  'forbidden',
  'not_connected',
  'connection_lost',
  'paused',
  'read_only',
  'connector_off',
  'budget_spent',
]);
/** A provider that takes calls again only after this is read by the next day's run. */
const waitsAtMost = 24 * 3_600_000;

/** The sentence that people read. What the platform itself broke is in the log alone. */
const plain = (error: unknown): string =>
  error instanceof ConnectorError || error instanceof UnreadableError || error instanceof GiveUpError
    ? error.message
    : 'The answer could not be worked on';

type Run = Selectable<CollectorRuns>;

const openRun = (call: PortCall<Trx>, sourceId: string) =>
  call.trx
    .selectFrom('collector_runs')
    .selectAll()
    .where('org_id', '=', call.orgId)
    .where('metric_source_id', '=', sourceId)
    .where('state', 'in', ['queued', 'running'])
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();

const lockSource = (call: PortCall<Trx>, id: string): Promise<SourceRecord | undefined> =>
  call.trx
    .selectFrom('metric_sources')
    .selectAll()
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();

const setRun = (call: PortCall<Trx>, id: string, values: Partial<Run>) =>
  call.trx
    .updateTable('collector_runs')
    .set(values)
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .execute();

const setSource = (call: PortCall<Trx>, id: string, values: Partial<SourceRecord>) =>
  call.trx
    .updateTable('metric_sources')
    .set(values as never)
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .execute();

/** Why a source is not read now, or null. Nothing of it is a failure. */
async function whyNot(
  call: PortCall<Trx>,
  source: SourceRecord,
  connection: ConnectionFacts | null,
): Promise<string | null> {
  if (!source.is_on) return 'The source was turned off';
  if (source.is_paid && source.paid_confirmed_at === null) return 'Its cost was not confirmed';
  if (connection === null ? needsConnection(source.source) : !isUsable(connection.state)) {
    return 'Its provider is not connected';
  }
  const { state } = await call.trx
    .selectFrom('products')
    .select('state')
    .where('org_id', '=', call.orgId)
    .where('id', '=', source.product_id)
    .executeTakeFirstOrThrow();
  return state === 'archived' ? 'The product is archived' : null;
}

const productSourceOf = async (call: PortCall<Trx>, { product_id, target }: SourceRecord) =>
  (await call.trx
    .selectFrom('product_sources')
    .select(['id', 'store'])
    .where('org_id', '=', call.orgId)
    .where('product_id', '=', product_id)
    .where('removed_at', 'is', null)
    .where((eb) =>
      eb.or([
        eb(eb.fn<string>('lower', ['repository']), '=', target.toLowerCase()),
        eb('store_item_id', '=', target),
        eb(eb.fn<string>('rtrim', ['url', eb.val('/')]), '=', target.replace(/\/+$/, '')),
      ]),
    )
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst()) ?? null;

interface Begun {
  readonly run: Run;
  readonly source: SourceRecord;
  readonly connection: ConnectionFacts | null;
  readonly product_source: CollectorRun['product_source'];
}

/** Takes over the run that waits, or makes one. Null: there is nothing to read. */
function begin(ctx: JobContext, payload: Payload): Promise<Begun | null> {
  return ctx.inOrg(payload.org_id, async (call): Promise<Begun | null> => {
    const source = await lockSource(call, payload.metric_source_id);
    if (source === undefined) return null;
    const context = contextFor(call, ctx);
    const connection =
      source.connection_id === null
        ? null
        : ((await connectionsOf(context, [source.connection_id])).get(source.connection_id) ?? null);
    const now = call.clock.now();
    const schedule = scheduleOf(source);
    // Before the read: the sweep queues a source again for as long as its moment has passed.
    await setSource(call, source.id, {
      next_run_at: schedule === null ? null : nextRun(schedule, now, await timeZoneOf(context)),
    });

    const open = await openRun(call, source.id);
    const reason = await whyNot(call, source, connection);
    if (reason !== null) {
      if (open !== undefined) await setRun(call, open.id, { state: 'failed', ended_at: now, error: reason });
      return null;
    }
    const values = { state: 'running', attempt: ctx.attempt, started_at: now } as const;
    let run: Run;
    if (open === undefined) {
      // Carry the requester over from the last failed run of this source, whatever the attempt number.
      const last = await call.trx
        .selectFrom('collector_runs')
        .select(['state', 'requested_by', 'requested_via_login_id'])
        .where('org_id', '=', call.orgId)
        .where('metric_source_id', '=', source.id)
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst();
      const before =
        last?.state === 'failed'
          ? { requested_by: last.requested_by, requested_via_login_id: last.requested_via_login_id }
          : undefined;
      run = await call.trx
        .insertInto('collector_runs')
        .values({
          id: call.ids.next(),
          org_id: payload.org_id,
          product_id: source.product_id,
          metric_source_id: source.id,
          ...values,
          ...before,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    } else {
      run = { ...open, ...values };
      await setRun(call, open.id, values);
    }
    return { run, source, connection, product_source: await productSourceOf(call, source) };
  });
}

const partsSchema = z.object({ parts: z.array(z.string()) }).loose();

/**
 * A run has one raw file: an index of the answers in their order. A run that asked more than once gets one index
 * over all of them, so that what removes the file after its time removes every part.
 */
async function joinRaw(files: FileStore, runKey: string, keys: readonly string[]): Promise<string | null> {
  if (keys.length < 2) return keys[0] ?? null;
  const indexes = await Promise.all(
    keys.map(async (key) => {
      const file = await files.get(key);
      if (file === null) throw new Error('A raw answer that was just written is gone');
      const parts: Uint8Array[] = [];
      for await (const part of file.body) parts.push(part);
      return partsSchema.parse(JSON.parse(Buffer.concat(parts).toString('utf8')));
    }),
  );
  const index = { ...indexes[0], parts: indexes.flatMap(({ parts }) => parts) };
  await files.put({
    key: runKey,
    body: Buffer.from(JSON.stringify(index)),
    content_type: 'application/json',
  });
  for (const key of keys) {
    if (key !== runKey) await files.remove(key);
  }
  return runKey;
}

/** The days that the source forgot before anybody read them. Chapter 15 section 18. */
async function markLost(
  call: PortCall<Trx>,
  source: SourceRecord,
  kind: string,
  today: string,
  zone: string,
) {
  const { last_ok_at, expires_after_days } = source;
  if (last_ok_at === null || expires_after_days === null) return;
  // The last day that was read was not over then, so its number was not final.
  const from = localTime(last_ok_at, zone).date;
  const to = addDays(today, -expires_after_days);
  if (from > to) return;
  await annotate(call, {
    product_id: source.product_id,
    kind: 'gap',
    subject: source.source,
    starts_on: from,
    ends_on: to,
    source: kind,
    note: `Nothing was read for ${expires_after_days} days, and the source keeps no more`,
  });
}

/** The job of a kind that reads one source of numbers. */
export function collectNumbers<Answer>(definition: Collector<Answer>): AnyJob {
  const { kind } = definition;
  const entry = collector(kind);
  const zoneOf = (source: SourceRecord): string =>
    typeof definition.zone === 'function' ? definition.zone(source) : (definition.zone ?? 'UTC');

  async function run(ctx: JobContext, payload: Payload): Promise<Later | undefined> {
    const begun = await begin(ctx, payload);
    if (begun === null) return undefined;
    const { source, connection } = begun;
    const zone = zoneOf(source);
    const today = localTime(ctx.now, zone).date;
    const rawKeys: string[] = begun.run.raw_file_key === null ? [] : [begun.run.raw_file_key];
    let bytes = Number(begun.run.raw_file_bytes ?? 0);
    let cost = Number(begun.run.cost_micros ?? 0);
    const keep: CollectorRun['keep'] = (raw) => {
      rawKeys.push(raw.key);
      bytes += raw.bytes;
    };
    const at: CollectorRun = {
      ctx,
      org_id: payload.org_id,
      product_id: source.product_id,
      source,
      connection,
      product_source: begun.product_source,
      account_id: payload.account_id ?? null,
      days: { from: firstDay(source, today, zone, entry.rereads_days), to: today },
      keep,
      async ask(method, args, shape, provider = connection?.provider ?? entry.providers[0] ?? '') {
        const { answer, cost_micros } = await ctx.ports.connectors.host.read(payload.org_id, {
          provider,
          connection_id: connection?.id ?? null,
          method,
          args,
          keep_raw: true,
          onRaw: keep,
          signal: ctx.signal,
        });
        cost += cost_micros;
        const read = shape.safeParse(answer);
        if (read.success) return read.data;
        const where = read.error.issues[0]?.path.join('.') ?? '';
        throw new UnreadableError(`The answer has another form than expected${where && `, at ${where}`}`);
      },
    };
    const rawOfRun = () =>
      joinRaw(
        ctx.ports.files,
        orgFileKey(payload.org_id, 'raw', `${entry.providers[0]}/${begun.run.id}-${ctx.attempt}/index.json`),
        rawKeys,
      );

    let raw: string | null = null;
    try {
      const answer = await definition.read(at);
      if (isLater(answer)) return await wait(answer);
      raw = await rawOfRun();
      const points = definition.points(answer, at);
      await ctx.inOrg(payload.org_id, async (call) => {
        const held = await lockSource(call, source.id);
        // It was removed while the provider answered, and its runs with it.
        if (held === undefined) return;
        await writePoints(
          call,
          {
            product_id: source.product_id,
            kind,
            provider: connection?.provider,
            time_zone: zone,
            run: { id: begun.run.id, raw_file_key: raw },
          },
          points,
        );
        await definition.also?.(call, answer, at);
        await markLost(call, source, kind, today, zone);
        const days = points.map(({ day }) => day).sort();
        const now = call.clock.now();
        await setRun(call, begun.run.id, {
          state: 'ok',
          ended_at: now,
          covered_from: days[0] ?? null,
          covered_to: days.at(-1) ?? null,
          rows_read: points.length,
          raw_file_key: raw,
          raw_file_bytes: raw === null ? null : (bytes as never),
          cost_micros: cost as never,
          error: null,
        });
        if (held.state === 'ok') await setSource(call, source.id, { last_ok_at: now, state_reason: null });
        else {
          await ctx.ports.machines.transition(call, {
            table: 'metric_sources',
            id: source.id,
            to: 'ok',
            set: { state_reason: null },
          });
          if (!definition.keeps_repair) await repaired(call, { source });
        }
      });
      return undefined;
    } catch (error) {
      if (ctx.signal.aborted || isConnectorError(error, 'cancelled')) {
        await pauseOpen();
        throw error;
      }
      if (isConnectorError(error) && !lost.has(error.kind)) {
        const isLimited = error.kind === 'rate_limited' || error.kind === 'quota_spent';
        if (error.retry_at !== null) {
          if (error.retry_at.getTime() - ctx.now.getTime() <= waitsAtMost) {
            return await wait(later(error.retry_at, error.message));
          }
        } else if (isLimited) {
          return await wait(later(new Date(ctx.now.getTime() + 10 * 60_000), error.message));
        }
      }
      raw ??= await rawOfRun();
      await fail(ctx, payload, plain(error), { raw, bytes, cost });
      const isOver = isConnectorError(error) && (lost.has(error.kind) || error.retry_at !== null);
      throw isOver ? new GiveUpError(error.message) : error;
    }

    async function pauseOpen(): Promise<void> {
      const saved = await rawOfRun();
      await ctx.inOrg(payload.org_id, (call) =>
        setRun(call, begun?.run.id ?? '', {
          state: 'queued',
          started_at: null,
          raw_file_key: saved,
          raw_file_bytes: saved === null ? null : (bytes as never),
          cost_micros: cost as never,
        }),
      );
    }

    async function wait(until: Later): Promise<Later> {
      await pauseOpen();
      return until;
    }
  }

  return defineJob<Payload>({
    kind,
    payload: payloadSchema,
    run,
    async gaveUp(ctx, payload, error) {
      // The run is closed already, but for a failure that came before or after it.
      const reason = plain(error);
      await fail(ctx, payload, reason, { raw: null, bytes: 0, cost: 0 });
      if (entry.at_risk_after_days === 1) {
        await ctx.inOrg(payload.org_id, async (call) => {
          const source = await lockSource(call, payload.metric_source_id);
          if (source === undefined || (source.state !== 'ok' && source.state !== 'late')) return;
          await ctx.ports.machines.transition(call, {
            table: 'metric_sources',
            id: source.id,
            from: ['ok', 'late'],
            to: 'at_risk',
            event: 'metric_source.at_risk',
            set: { state_reason: reason },
          });
        });
      }
      if (entry.expires_after_days === null) return;
      ctx.log.error(
        {
          alert: 'collector_missed_day',
          level_of_alert: 'warn',
          org_id: payload.org_id,
          metric_source_id: payload.metric_source_id,
          expires_after_days: entry.expires_after_days,
        },
        'A source that forgets was not read today',
      );
    },
  });
}

/** The first day to read. Null: all that the source has. */
function firstDay(
  source: SourceRecord,
  today: string,
  zone: string,
  rereads: number | 'all_kept' | null,
): string | null {
  if (source.last_ok_at === null || rereads === 'all_kept') return null;
  const window = rereads ?? 1;
  const again = addDays(today, 1 - window);
  const read = addDays(localTime(source.last_ok_at, zone).date, 1 - window);
  // biome-ignore lint/complexity/useMathMinMax: YYYY-MM-DD strings, Math.min returns NaN
  return read < again ? read : again;
}

/** The run failed, and no good one followed yet. */
function fail(
  ctx: JobContext,
  payload: Payload,
  error: string,
  { raw, bytes, cost }: { raw: string | null; bytes: number; cost: number },
): Promise<void> {
  return ctx.inOrg(payload.org_id, async (call) => {
    const source = await lockSource(call, payload.metric_source_id);
    const run = source === undefined ? undefined : await openRun(call, source.id);
    if (source === undefined || run === undefined) return;
    await setRun(call, run.id, {
      state: 'failed',
      ended_at: call.clock.now(),
      error,
      raw_file_key: raw,
      raw_file_bytes: raw === null ? null : (bytes as never),
      cost_micros: cost as never,
    });
    if (source.state === 'ok') {
      await ctx.ports.machines.transition(call, {
        table: 'metric_sources',
        id: source.id,
        to: 'late',
        set: { state_reason: error },
      });
    } else if (source.state === 'late') await setSource(call, source.id, { state_reason: error });
  });
}
