/**
 * The jobs of the worker's queue. `app.queue_rows` of `@superseo/db/queue` gives them without what each was
 * given, so no answer can hold it. Chapter 25 section 2, chapter 18b section 5.1.
 */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import {
  type JobQueueKey,
  type JobState,
  jobQueues,
  type jobSchema,
  queueOfKind,
  type queueSchema,
} from '@superseo/api-contract/ops/admin/job';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { mayKnow, orgNames, staffNames } from './names.ts';

export type JobShown = Wire<z.output<typeof jobSchema>>;
export type QueueShown = Wire<z.output<typeof queueSchema>>;

export interface JobRow {
  readonly id: string;
  readonly kind: string;
  readonly org_id: string | null;
  readonly state: JobState;
  readonly attempts: number;
  readonly max_attempts: number;
  readonly last_error: string | null;
  readonly run_at: Date;
  readonly queued_at: Date;
  readonly started_at: Date | null;
}

const columns = sql`q.id::text as id, q.kind, q.org_id, q.state, q.attempts, q.max_attempts, q.last_error,
  q.run_at, q.queued_at, q.started_at`;

/** A scoped admin sees the jobs of the scope, and those of the platform itself. */
const inScope = ({ scopeOrgIds }: ReadContext): RawBuilder<boolean> =>
  scopeOrgIds === null
    ? sql<boolean>`true`
    : sql<boolean>`(q.org_id is null or q.org_id = any (${[...scopeOrgIds]}::uuid[]))`;

/**
 * Events and audit rows name a record by a uuid, and a job has a number. This is the number written as one, so
 * that the row leads back to the job: 123 is 00000000-0000-4000-8000-000000000123.
 */
export const recordIdOfJob = (id: string): string => `00000000-0000-4000-8000-${id.padStart(12, '0')}`;

export async function readJob(ctx: ReadContext, id: string): Promise<JobRow> {
  const { rows } = await sql<JobRow>`
    select ${columns} from app.queue_rows() q where q.id = ${id}::bigint`.execute(ctx.trx);
  const [row] = rows;
  if (row === undefined || !mayKnow(ctx, row.org_id)) throw refuse.notFound('job');
  return row;
}

export interface JobFilter {
  readonly states: readonly JobState[];
  readonly kinds?: readonly string[] | undefined;
  readonly org_id?: string | undefined;
  readonly since?: string | undefined;
  /** Only jobs with a smaller number: the list has the newest first. */
  readonly below?: string | undefined;
  readonly limit: number;
}

export async function readJobs(ctx: ReadContext, filter: JobFilter): Promise<JobRow[]> {
  const { states, kinds, org_id, since, below } = filter;
  const { rows } = await sql<JobRow>`
    select ${columns} from app.queue_rows() q
    where ${inScope(ctx)} and q.state = any (${[...states]}::text[])
      and (${kinds === undefined} or q.kind = any (${[...(kinds ?? [])]}::text[]))
      and (${org_id ?? null}::uuid is null or q.org_id = ${org_id ?? null}::uuid)
      and (${since ?? null}::timestamptz is null or q.queued_at >= ${since ?? null}::timestamptz)
      and (${below ?? null}::bigint is null or q.id < ${below ?? null}::bigint)
    order by q.id desc limit ${filter.limit}`.execute(ctx.trx);
  return rows;
}

export async function showJobs(ctx: ReadContext, rows: readonly JobRow[]): Promise<JobShown[]> {
  if (rows.length === 0) return [];
  const orgs = await orgNames(
    ctx,
    rows.map(({ org_id }) => org_id),
  );
  const acks = await ctx.trx
    .selectFrom('job_acks')
    .select(['job_id', 'note', 'acked_by', 'acked_at'])
    .where(sql<boolean>`job_id = any (${rows.map(({ id }) => id)}::bigint[])`)
    .execute();
  const staff = await staffNames(
    ctx,
    acks.map(({ acked_by }) => acked_by),
  );
  const byJob = new Map(acks.map((ack) => [String(ack.job_id), ack]));
  return rows.map((row) => {
    const ack = byJob.get(row.id);
    return {
      id: row.id,
      kind: row.kind,
      queue: queueOfKind(row.kind),
      org_id: row.org_id,
      org_name: orgs.get(row.org_id ?? '') ?? null,
      state: row.state,
      tries: row.attempts,
      most_tries: row.max_attempts,
      error: row.last_error,
      queued_at: row.queued_at,
      due_at: row.run_at,
      started_at: row.started_at,
      looked_at:
        ack === undefined ? null : { by: staff.get(ack.acked_by) ?? null, at: ack.acked_at, note: ack.note },
    };
  });
}

/* ---------------------------------------------------------------------------------------------- queues */

const minute = 60_000;

/**
 * Each queue with its jobs by state, over all organizations: the depth is the platform's own and names nobody.
 * `kinds` are the kinds that have a job now.
 */
export async function readQueues(
  ctx: ReadContext,
): Promise<{ queues: QueueShown[]; kinds: ReadonlyMap<string, JobQueueKey> }> {
  const { rows } = await sql<{ kind: string; state: JobState; count: number; oldest: Date }>`
    select q.kind, q.state, count(*)::integer as count, min(q.run_at) as oldest
    from app.queue_rows() q group by q.kind, q.state`.execute(ctx.trx);
  const kinds = new Map(rows.map(({ kind }) => [kind, queueOfKind(kind)]));
  const queues = jobQueues.map(({ key, about, alert }): QueueShown => {
    const own = rows.filter(({ kind }) => kinds.get(kind) === key);
    const count = (wanted: JobState) =>
      own.reduce((sum, row) => sum + (row.state === wanted ? row.count : 0), 0);
    const due = own.filter(({ state }) => state === 'waiting').map(({ oldest }) => oldest.getTime());
    const oldest = due.length === 0 ? null : Math.min(...due);
    const waited = oldest === null ? 0 : (ctx.now.getTime() - oldest) / minute;
    return {
      queue: key,
      about,
      waiting: count('waiting'),
      running: count('running'),
      retrying: count('retrying'),
      failed: count('failed'),
      scheduled: count('scheduled'),
      oldest_waiting_since: oldest === null ? null : new Date(oldest),
      alert,
      over:
        alert === null || waited < alert.warn_minutes ? null : waited < alert.page_minutes ? 'warn' : 'page',
    };
  });
  return { queues, kinds };
}
