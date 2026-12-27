import { isJobKind, job } from '@superseo/api-contract/manifest/jobs';
import { refuse } from '@superseo/api-contract/ops';
import contracts, {
  clockSchedules,
  depthAlert,
  insteadOfRetry,
  queueOfKind,
} from '@superseo/api-contract/ops/admin/job';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { nextRun, parseCron, tidyCron } from '../../domain/fleet/cron.ts';
import { isTooDeep, jobRanges, pointsOf, readSamples } from '../../domain/fleet/depths.ts';
import { readEnded } from '../../domain/fleet/ended.ts';
import {
  type JobRow,
  readJob,
  readJobs,
  readQueues,
  recordIdOfJob,
  showJobs,
} from '../../domain/fleet/jobs.ts';
import { orgNames } from '../../domain/fleet/names.ts';
import { findUnreached, readNotifier } from '../../domain/fleet/notifier.ts';
import { readChanged, readSchedules, schedulesKey, writeChanged } from '../../domain/fleet/schedules.ts';
import { holdSetting } from '../../domain/fleet/settings.ts';
import { readCursor, toPage } from '../../page.ts';

/** The place in a list of jobs is the number of the last one. */
function below(cursor: string | undefined): string | undefined {
  const id = readCursor(cursor)?.[1];
  if (id !== undefined && !/^\d{1,18}$/.test(id)) {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
  return id;
}

async function showJob(ctx: ReadContext, row: JobRow) {
  const [shown] = await showJobs(ctx, [row]);
  if (shown === undefined) throw refuse.notFound('job');
  return shown;
}

/** The job that a change is about, which names the organization of the job. */
async function findJob(
  ctx: ReadContext,
  input: { readonly org_id?: string | undefined; readonly job_id: string },
): Promise<JobRow> {
  const row = await readJob(ctx, input.job_id);
  mustName(input.org_id, row.org_id, 'job');
  return row;
}

/** The pipeline writes the organization's access log by what the input names, so the input has to name it. */
function mustName(named: string | undefined, orgId: string | null, what: string): void {
  if (named === undefined && orgId !== null) {
    throw refuse.invalid('org_id', `This ${what} belongs to an organization. Name it: ${orgId}.`);
  }
  if ((named ?? null) !== orgId) throw refuse.notFound(what);
}

const forget = (ctx: WriteContext, jobId: string) =>
  ctx.trx.deleteFrom('job_acks').where(sql<boolean>`job_id = ${jobId}::bigint`).execute();

const recordOf = (row: JobRow) => ({ kind: 'job', id: recordIdOfJob(row.id), name: row.kind }) as const;

/** The mark of a person on a failed job or on a notice. A second one takes the place of the first. */
async function mark(
  ctx: WriteContext,
  about: { readonly job_id: string } | { readonly notification_id: string },
  note: string,
): Promise<void> {
  const { identity_id } = ctx.who;
  if (identity_id === null) throw refuse.never({ text: 'A person of the platform looks at it.' });
  const seen = { note, acked_by: identity_id, acked_via_login_id: ctx.who.login_id, acked_at: ctx.now };
  await ctx.trx
    .insertInto('job_acks')
    .values({
      id: ctx.ids.next(),
      ...seen,
      ...('job_id' in about
        ? { job_id: Number(about.job_id), notification_id: null }
        : { job_id: null, notification_id: about.notification_id }),
    })
    .onConflict((conflict) =>
      conflict.column('job_id' in about ? 'job_id' : 'notification_id').doUpdateSet(seen),
    )
    .execute();
}

/** What waits, or waits to be tried again. A worker has a running one, and a failed one is over. */
function mustWait(row: JobRow): void {
  if (row.state === 'running') {
    throw refuse.state('running', 'A worker has it, and a job that runs is not stopped halfway.', 'job.get');
  }
  if (row.state === 'failed') {
    throw refuse.state('failed', 'It does not run again by itself. Mark it as looked at.', 'job.ack');
  }
}

export default adminRoutes(contracts, {
  'job.list': {
    async run(ctx, input) {
      const { queues, kinds } = await readQueues(ctx);
      const wanted = [...kinds.keys()].filter(
        (kind) =>
          (input.queue === undefined || queueOfKind(kind) === input.queue) &&
          (input.kind === undefined || kind === input.kind),
      );
      const rows = await readJobs(ctx, {
        states: input.state === undefined ? ['failed', 'retrying'] : [input.state],
        kinds: input.queue === undefined && input.kind === undefined ? undefined : wanted,
        org_id: input.org_id,
        since: input.since,
        below: below(input.cursor),
        limit: input.limit + 1,
      });
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.queued_at, row.id],
        (row) => row,
      );
      return {
        items: await showJobs(ctx, page.items),
        next_cursor: page.next_cursor,
        queues,
        notifier: await readNotifier(ctx),
      };
    },
  },

  'job.stats': {
    async run(ctx, input) {
      const { lasts, point_minutes } = jobRanges[input.range];
      const from = new Date(ctx.now.getTime() - lasts);
      const samples = await readSamples(ctx, from);
      const points = pointsOf(samples, point_minutes);
      const { queues } = await readQueues(ctx);
      const ended = await readEnded(ctx, from);
      const waiting = queues.reduce((sum, queue) => sum + queue.waiting, 0);
      return {
        range: input.range,
        from,
        until: ctx.now,
        point_minutes,
        total: {
          alert: depthAlert,
          waiting,
          is_over: isTooDeep(waiting, samples, ctx.now),
          ended: ended?.total ?? null,
          points: points.total,
        },
        queues: queues
          .filter(({ queue }) => input.queue === undefined || queue === input.queue)
          .map((queue) => ({
            ...queue,
            ended: ended?.queues.get(queue.queue) ?? null,
            points: points.queues.get(queue.queue) ?? [],
          })),
      };
    },
  },

  'job.get': {
    async run(ctx, input) {
      const row = await readJob(ctx, input.job_id);
      const known = isJobKind(row.kind) ? job(row.kind) : null;
      return {
        ...(await showJob(ctx, row)),
        does: known?.does ?? 'A kind of an earlier release, which no worker takes any more.',
        retry: known?.retry ?? null,
        cannot_retry: row.state === 'failed' ? insteadOfRetry(row.kind) : null,
      };
    },
  },

  'job.retry': {
    async run(ctx, input) {
      const row = await findJob(ctx, input);
      // A job of the platform works for every organization, and a scoped admin has only some.
      if (row.org_id === null) ctx.needRole('admin');
      const instead = row.state === 'failed' ? insteadOfRetry(row.kind) : null;
      if (instead !== null) {
        throw refuse.state('failed', `The same job would find nothing left to do. ${instead}`, 'job.ack');
      }
      if (row.state !== 'failed' && row.state !== 'retrying') {
        throw refuse.state(row.state, 'Only a job that failed is queued again.', 'job.get');
      }
      const { rows } = await sql<{ is_queued: boolean }>`
        select app.queue_retry(${row.id}::bigint) as is_queued`.execute(ctx.trx);
      if (rows[0]?.is_queued !== true) {
        // A worker took it, or it was cancelled, after it was read.
        throw refuse.state('running', 'A worker has just taken this job.', 'job.get');
      }
      // Somebody looked at the failure that is over now. The next one is new.
      await forget(ctx, row.id);
      ctx.record(recordOf(row));
      ctx.audit({
        details: { job_id: row.id, kind: row.kind, org_id: row.org_id, tries_before: row.attempts },
      });
      return showJob(ctx, await readJob(ctx, row.id));
    },
  },

  'job.ack': {
    async run(ctx, { org_id, job_id, notification_id, note }) {
      if (notification_id !== undefined) {
        const notice = await findUnreached(ctx, notification_id);
        mustName(org_id, String(notice.org_id), 'notice');
        await mark(ctx, { notification_id }, note);
        ctx.record({ kind: 'notification', id: notification_id, name: String(notice.event) });
        ctx.audit({ reason: note, details: { event: notice.event, org_id: notice.org_id } });
        return { job: null, notice: await findUnreached(ctx, notification_id) };
      }
      const row = await findJob(ctx, { org_id, job_id: job_id ?? '' });
      if (row.state !== 'failed') {
        throw refuse.state(row.state, 'Only a job that failed for good is marked as looked at.', 'job.get');
      }
      await mark(ctx, { job_id: row.id }, note);
      ctx.record(recordOf(row));
      ctx.audit({ reason: note, details: { job_id: row.id, kind: row.kind, org_id: row.org_id } });
      return { job: await showJob(ctx, row), notice: null };
    },
  },

  'job.cancel': {
    async would(ctx, input) {
      const row = await findJob(ctx, input);
      mustWait(row);
      const { org_name } = await showJob(ctx, row);
      const about = org_name === null ? 'of the platform' : `of ${org_name}`;
      const what = isJobKind(row.kind) ? ` It would do this: ${job(row.kind).does}` : '';
      return { what: `Takes the job ${row.kind} ${about} out of the queue for good.${what}` };
    },
    async run(ctx, input) {
      const row = await findJob(ctx, input);
      mustWait(row);
      const { rows } = await sql<{ is_gone: boolean }>`
        select app.queue_cancel(${row.id}::bigint) as is_gone`.execute(ctx.trx);
      if (rows[0]?.is_gone !== true) {
        throw refuse.state('running', 'A worker has just taken this job.', 'job.get');
      }
      await forget(ctx, row.id);
      ctx.record(recordOf(row));
      ctx.audit({
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        details: { job_id: row.id, kind: row.kind, org_id: row.org_id, state_before: row.state },
      });
      return {
        job_id: row.id,
        kind: row.kind,
        org_id: row.org_id,
        org_name: (await orgNames(ctx, [row.org_id])).get(row.org_id ?? '') ?? null,
        was: row.state,
        cancelled_at: ctx.now,
      };
    },
  },

  'job.schedule_list': {
    async run(ctx) {
      return { schedules: await readSchedules(ctx) };
    },
  },

  'job.schedule_set': {
    async run(ctx, { kind, cron }) {
      const first = clockSchedules.find((entry) => entry.kind === kind)?.cron ?? '';
      const wanted = cron === null ? first : tidyCron(cron);
      if (nextRun(parseCron(wanted), ctx.now) === null) {
        throw refuse.invalid('cron', `\`${wanted}\` names a day that no year has.`);
      }
      await holdSetting(ctx, schedulesKey);
      const before = (await readChanged(ctx.trx))[kind] ?? first;
      const shown = async () => {
        const schedule = (await readSchedules(ctx)).find((entry) => entry.kind === kind);
        if (schedule === undefined) throw new Error(`${kind} has no schedule`);
        return schedule;
      };
      if (before === wanted) {
        ctx.unchanged();
        return shown();
      }
      const id = await writeChanged(ctx, kind, wanted === first ? null : wanted);
      ctx.record({ kind: 'platform_setting', id, name: kind });
      ctx.audit({ details: { kind, cron_before: before, cron: wanted } });
      return shown();
    },
  },
});
