/** `job` of the admin registry: Jobs, queues and schedules. Chapter 18b section 5.1, chapter 25 sections 2 and 9. */
import { z } from 'zod';
import { isJobKind, type JobKind, job, jobKindSchema } from '../../manifest/jobs.ts';
import { noticeChannels } from '../../manifest/notices.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';

/* ----------------------------------------------------------------------------------------------- queues */

interface QueueEntry {
  key: string;
  about: string;
  /** How long its oldest waiting job may wait, in minutes. Chapter 25 section 9. Null: the design sets none. */
  alert: { readonly warn_minutes: number; readonly page_minutes: number } | null;
}

/**
 * The queues of the screen AdminOperations, in its order. `other` has the kinds that none of the seven has: the
 * timers, the checks and the platform's own upkeep. They are how the platform's team looks at the worker's one
 * queue. The `queue` of the jobs manifest is another thing: what runs one at a time.
 */
export const jobQueues = [
  {
    key: 'runs',
    about: 'Agent runs, one job a step',
    alert: { warn_minutes: 5, page_minutes: 30 },
  },
  {
    key: 'sample',
    about: 'Search and AI answer samples',
    alert: { warn_minutes: 30, page_minutes: 360 },
  },
  {
    key: 'collect',
    about: 'Collectors and listeners, no model',
    alert: { warn_minutes: 30, page_minutes: 360 },
  },
  {
    key: 'mail',
    about: 'Mail sync and sorting, and everything that is sent',
    alert: { warn_minutes: 10, page_minutes: 60 },
  },
  {
    key: 'browser',
    about: 'Sessions on the broker and the runners',
    alert: { warn_minutes: 30, page_minutes: 120 },
  },
  {
    key: 'notify',
    about: 'Push, email and in-app notices',
    alert: { warn_minutes: 2, page_minutes: 10 },
  },
  { key: 'export', about: 'Exports, deletions and traces', alert: null },
  { key: 'other', about: 'Timers, checks and the platform’s own upkeep', alert: null },
] as const satisfies readonly QueueEntry[];

export const jobQueueSchema = z.enum(jobQueues.map(({ key }) => key));
export type JobQueueKey = z.infer<typeof jobQueueSchema>;

const areas: Readonly<Record<string, JobQueueKey>> = {
  run: 'runs',
  sample: 'sample',
  collect: 'collect',
  listen: 'collect',
  mail: 'mail',
  send: 'mail',
  browser: 'browser',
  notify: 'notify',
  data: 'export',
};

/** The queue in which a kind is counted. What reads a page through an account's browser is browser work. */
export function queueOfKind(kind: string): JobQueueKey {
  const queue = areas[kind.split('.', 1)[0] ?? ''] ?? 'other';
  const known = jobKindSchema.safeParse(kind);
  return queue === 'collect' && known.success && job(known.data).queue === 'browser_account'
    ? 'browser'
    : queue;
}

/** Jobs waiting in all queues together, and for how long, before it is an alert. The mockup AdminOperations. */
export const depthAlert = { waiting: 500, for_minutes: 15 } as const;

const count = z.int().nonnegative();
const noticeChannelSchema = z.enum(noticeChannels);
const alertSchema = z
  .strictObject({ warn_minutes: z.int().positive(), page_minutes: z.int().positive() })
  .nullable();
/** Which of its two lines the oldest waiting job has passed. */
const overSchema = z.enum(['warn', 'page']).nullable();

export const queueSchema = z.strictObject({
  queue: jobQueueSchema,
  about: z.string(),
  /** Due, and taken by nobody. */
  waiting: count,
  running: count,
  /** Failed, and waiting for their next try. */
  retrying: count,
  /** Failed for good. */
  failed: count,
  /** Due later. */
  scheduled: count,
  /** When the oldest of the waiting ones was due. */
  oldest_waiting_since: timestampSchema.nullable(),
  alert: alertSchema,
  over: overSchema,
});

/* ------------------------------------------------------------------------------------------------- jobs */

/** The queue's number of a job. It is a number of up to 18 digits, written as text. */
export const jobIdSchema = z.string().regex(/^[1-9]\d{0,17}$/);

export const jobStateSchema = z.enum(['waiting', 'scheduled', 'running', 'retrying', 'failed']);
export type JobState = z.infer<typeof jobStateSchema>;

/** The mark of `job.ack`. */
export const lookedAtSchema = z.strictObject({
  by: z.string().nullable(),
  at: timestampSchema,
  note: z.string(),
});

/** A job without what it was given: that can name a mailbox or a repository, so no answer has it. */
export const jobSchema = z.strictObject({
  id: jobIdSchema,
  kind: z.string(),
  queue: jobQueueSchema,
  /** Null: a job of the platform itself. */
  org_id: idSchema.nullable(),
  org_name: z.string().nullable(),
  state: jobStateSchema,
  tries: count,
  most_tries: count,
  /** What the last try failed with. */
  error: z.string().nullable(),
  queued_at: timestampSchema,
  /** When it is due, or for one that is tried again its next try. */
  due_at: timestampSchema,
  /** For one that runs. */
  started_at: timestampSchema.nullable(),
  looked_at: lookedAtSchema.nullable(),
});

/** A stop that neither push nor email brought to anybody. Never its text. */
export const unreachedNoticeSchema = z.strictObject({
  notification_id: idSchema,
  org_id: idSchema,
  org_name: z.string(),
  event: z.string(),
  at: timestampSchema,
  channels_failed: z.array(noticeChannelSchema),
  looked_at: lookedAtSchema.nullable(),
});

/** The notices of the last 24 hours, and what waits for somebody now. Chapter 25 section 9.1. */
const noticesSchema = z.strictObject({
  /** Told for the first time. */
  sent: z.strictObject({ stop: count, needs_you: count, fyi: count }),
  /** Told again because nobody had acted. A notice counts once for each time. */
  nudged: count,
  /** Stops that were passed on to the backup person, and to every owner. */
  to_backup: count,
  to_owners: count,
  /** Open now with nobody acting, whenever they were sent. One that somebody left until a date is in `snoozed`. */
  not_acted: z.array(
    z.strictObject({
      urgency: z.enum(['stop', 'needs_you']),
      open: count,
      oldest_at: timestampSchema.nullable(),
    }),
  ),
  snoozed: count,
});

const notifierSchema = z.strictObject({
  /** When the oldest notice was due that has not been sent. */
  oldest_unsent_since: timestampSchema.nullable(),
  /** The sends of the last 24 hours, by channel. */
  sends: z.array(z.strictObject({ channel: noticeChannelSchema, sent: count, failed: count })),
  notices: noticesSchema,
  /** Those that nobody has looked at first, and then those of the last 7 days that somebody has. */
  reached_nobody: z.array(unreachedNoticeSchema),
});

const jobRangeSchema = z.enum(['1h', '24h', '7d']);

/** The jobs that ended in the range. Null: no worker counted any in it, which is not the same as none. */
const endedSchema = z
  .strictObject({
    done: count,
    /** Gave up after the last try. */
    failed: count,
  })
  .nullable();

const depthSchema = z.strictObject({
  at: timestampSchema,
  waiting: count,
  running: count,
  failed: count,
  /** How long the oldest waiting job had waited then. */
  oldest_waited_seconds: count,
});

/* -------------------------------------------------------------------------------------------- schedules */

/** The kind that the queue's own clock starts each minute. Every other schedule hangs on it, so it is not set. */
export const minuteSchedule = { kind: 'sweep.timers', cron: '* * * * *' } as const satisfies {
  kind: JobKind;
  cron: string;
};

/**
 * When each job on the clock runs until `job.schedule_set` says otherwise: minute, hour, day of the month, month
 * and day of the week, in UTC. The jobs manifest says it in words. `for_each` is what one run queues a job for.
 * Null: one job for the platform. A kind whose time is stored on its own record, such as
 * `metric_sources.next_run_at`, is not here: the sweep queues it, and its record says when.
 */
export const clockSchedules = [
  { kind: 'worker.heartbeat', cron: '*/5 * * * *', for_each: null },
  { kind: 'audit.hash_day', cron: '20 0 * * *', for_each: null },
  { kind: 'db.create_partitions', cron: '40 0 * * *', for_each: null },
  { kind: 'retention.purge', cron: '10 2 * * *', for_each: null },
  { kind: 'metric.ops_snapshot', cron: '55 23 * * *', for_each: 'organization' },
  { kind: 'collect.search_status', cron: '15 4 * * *', for_each: null },
  { kind: 'billing.catalogue', cron: '25 4 * * *', for_each: null },
  { kind: 'billing.read', cron: '40 4 * * *', for_each: 'paying organization' },
  { kind: 'connector.health_check', cron: '*/10 * * * *', for_each: 'provider' },
  { kind: 'knowledge.embed', cron: '15 * * * *', for_each: 'knowledge item without an embedding' },
  { kind: 'playbook.watch', cron: '30 5 * * *', for_each: null },
  { kind: 'run.analyst_daily', cron: '30 4 * * *', for_each: 'product' },
  { kind: 'run.audit', cron: '0 3 * * *', for_each: 'surface whose audit is due' },
  { kind: 'research.scan', cron: '45 1 * * *', for_each: 'pair of product type and surface that is due' },
  { kind: 'research.verify', cron: '15 1 * * *', for_each: null },
  { kind: 'trial.run', cron: '0 2 1 * *', for_each: 'product' },
  { kind: 'collect.google_postmaster', cron: '5 5 * * *', for_each: 'mailbox' },
  { kind: 'mail.watch_renew', cron: '25 1 * * *', for_each: 'mailbox' },
  { kind: 'collect.site_crawl', cron: '35 2 * * *', for_each: 'site' },
  { kind: 'collect.store_reviews', cron: '10 */4 * * *', for_each: 'store listing' },
  { kind: 'collect.store_listing', cron: '50 4 * * *', for_each: 'store listing' },
  { kind: 'collect.store_ratings', cron: '55 4 * * *', for_each: 'store listing' },
  { kind: 'store.experiment_follow', cron: '0 5 * * *', for_each: 'open store experiment' },
  { kind: 'collect.github_activity', cron: '20 5 * * *', for_each: 'repository' },
  { kind: 'collect.community_profile', cron: '30 5 * * 1', for_each: 'repository' },
  { kind: 'collect.security_scorecard', cron: '35 5 * * 1', for_each: 'repository' },
  { kind: 'collect.list_pull_request', cron: '40 5 * * *', for_each: 'open pull request' },
  { kind: 'collect.venue_listing', cron: '25 5 * * *', for_each: 'entry of a product in a directory' },
  { kind: 'collect.account_activity', cron: '45 5 * * *', for_each: 'account' },
  { kind: 'collect.post_numbers', cron: '50 5 * * *', for_each: 'post of its own' },
  { kind: 'placement.read_replies', cron: '*/5 * * * *', for_each: 'post whose replies are due' },
  { kind: 'sample.web_search', cron: '15 6 * * *', for_each: 'web query that is due' },
  { kind: 'sample.store_search', cron: '15 6 * * 2,5', for_each: 'store search term' },
] as const satisfies readonly { kind: JobKind; cron: string; for_each: string | null }[];
export type ClockKind = (typeof clockSchedules)[number]['kind'];

const scheduleSchema = z.strictObject({
  kind: jobKindSchema,
  /** What a job of this kind does, and its schedule in the words of the design. */
  does: z.string(),
  runs: z.string(),
  for_each: z.string().nullable(),
  /** The time in force, in UTC, and the one it has when nobody sets another. */
  cron: z.string(),
  first_cron: z.string(),
  is_changed: z.boolean(),
  /** False: the clock itself, which everything else hangs on. */
  can_change: z.boolean(),
  /** When its jobs were last queued. Null: not yet. */
  last_run_at: timestampSchema.nullable(),
  next_run_at: timestampSchema.nullable(),
});

/**
 * A change of one organization's job or notice names the organization, and is in its access log (24 section 12).
 * A job of the platform itself belongs to none, and the field is left out.
 */
const aboutOrg = { org_id: idSchema.optional() };

/**
 * The kinds that close their record when they give up: the file says that it failed, or a person was asked
 * instead. The same job run again would find nothing to do and call itself done, so what starts the work anew is
 * asked for in its place. Each kind of the worker with a `gaveUp` is here or in `retriedAfterGivingUp`.
 */
const closedWhenFailed: { readonly [Kind in JobKind]?: string } = {
  'billing.apply':
    'The plan is as it was, and the owner sees why. An owner of the organization asks for the change again.',
  'collect.list_pull_request':
    'It is read again the next day. Where the pull request was gone for a whole day, its placement was closed.',
  'connection.end_access':
    'The credential was deleted, and a person was asked to end the access at the provider.',
  'data.export': 'Its file is marked as failed. Whoever asked for the export starts it again.',
  'data.trace_export': 'Whoever asked for the trace asks for it again.',
  'eval.run': 'Its evaluation run says why it failed. An admin starts another one.',
  'release.second_reader': 'A person of the organization was asked to decide on the item instead.',
  'sample.answer': 'Its run of the round is counted as failed. The next round asks again.',
  'sample.read_source':
    'Nobody knows whether the source names the product, and it says so. The next round looks again.',
  'send.approved': 'A person of the organization has the item now, with what is known of it.',
  'send.indexnow':
    'The placement says that the engines were not told of its page. They find it by themselves, only later.',
  'send.labels':
    'The task says that the labels were not set. A person of the organization asks for them again.',
  'send.pull_request':
    'The draft says that no pull request was opened. A person of the organization asks again.',
  'send.release_draft':
    'The draft says that it was not saved. A person of the organization asks for it again.',
  'trial.run': 'The trial says that it failed. A person of the organization starts another one.',
};

/** The kinds whose `gaveUp` tells somebody or sets a new time, and closes nothing: `job.retry` runs the work again. */
export const retriedAfterGivingUp: readonly JobKind[] = [
  'collect.account_activity',
  'collect.console_screen',
  'collect.post_numbers',
  'collect.search_status',
  'collect.site_crawl',
  'collect.store_listing',
  'collect.store_ratings',
  'collect.store_reviews',
  'collect.venue_listing',
  'data.delete',
  'listen.keyword_monitor',
  'listen.search',
  'mail.check_sending',
  'placement.check_live',
  'placement.read_replies',
  'research.scan',
  'research.verify',
  'research.watch',
  'run.analyst_reading',
  'send.sequence_message',
];

/** What starts the work of a job again that failed for good, where `job.retry` cannot. Null: `job.retry` can. */
export const insteadOfRetry = (kind: string): string | null =>
  isJobKind(kind) ? (closedWhenFailed[kind] ?? null) : null;

export default adminContracts('job', {
  'job.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: what failed and what is tried again. The counts of the queues have the rest. */
      state: jobStateSchema.optional(),
      queue: jobQueueSchema.optional(),
      kind: jobKindSchema.optional(),
      org_id: idSchema.optional(),
      /** Only jobs that were queued from this moment on. */
      since: timestampSchema.optional(),
    }),
    output: pageOf(jobSchema).extend({ queues: z.array(queueSchema), notifier: notifierSchema }),
    show: {
      result: {
        screen: 'AdminOperations',
        params: { queue: 'input.queue', state: 'input.state', org: 'input.org_id' },
      },
    },
  }),

  'job.stats': operation({
    input: z.strictObject({ range: jobRangeSchema.default('24h'), queue: jobQueueSchema.optional() }),
    output: z.strictObject({
      range: jobRangeSchema,
      from: timestampSchema,
      until: timestampSchema,
      /** Each point is the moment with the most waiting jobs in this many minutes. */
      point_minutes: z.int().positive(),
      /** All queues, whichever was asked for. A stretch in which no worker ran has no points. */
      total: z.strictObject({
        alert: z.strictObject({ waiting: count, for_minutes: count }),
        waiting: count,
        is_over: z.boolean(),
        ended: endedSchema,
        points: z.array(z.strictObject({ at: timestampSchema, waiting: count })),
      }),
      queues: z.array(queueSchema.extend({ ended: endedSchema, points: z.array(depthSchema) })),
    }),
    show: {
      result: { screen: 'AdminOperations', params: { range: 'data.range', queue: 'input.queue' } },
    },
  }),

  'job.get': operation({
    input: z.strictObject({ ...aboutOrg, job_id: jobIdSchema }),
    output: jobSchema.extend({
      /** What a job of this kind does. */
      does: z.string(),
      /** How its kind is tried again. Null: as every job is. */
      retry: z.string().nullable(),
      /** It failed for good, and `job.retry` could do nothing for it: what helps instead. */
      cannot_retry: z.string().nullable(),
    }),
  }),

  'job.retry': operation({
    input: z.strictObject({ ...aboutOrg, job_id: jobIdSchema }),
    output: jobSchema,
  }),

  'job.ack': operation({
    /** A job that failed for good, or a stop that reached nobody. */
    input: z
      .strictObject({
        ...aboutOrg,
        job_id: jobIdSchema.optional(),
        notification_id: idSchema.optional(),
        note: typedReasonSchema,
      })
      .refine((input) => (input.job_id === undefined) !== (input.notification_id === undefined), {
        path: ['job_id'],
        error: 'Name either the job or the notice',
      }),
    /** The one that was named, with its mark. The other is null. */
    output: z.strictObject({ job: jobSchema.nullable(), notice: unreachedNoticeSchema.nullable() }),
  }),

  'job.cancel': operation({
    input: z.strictObject({ ...aboutOrg, job_id: jobIdSchema, reason: typedReasonSchema.optional() }),
    output: z.strictObject({
      job_id: jobIdSchema,
      kind: z.string(),
      org_id: idSchema.nullable(),
      org_name: z.string().nullable(),
      /** What it was when it was cancelled. It is in no list any more. */
      was: jobStateSchema,
      cancelled_at: timestampSchema,
    }),
  }),

  'job.schedule_list': operation({
    input: z.strictObject({}),
    /** The one that runs next is the first. */
    output: z.strictObject({ schedules: z.array(scheduleSchema) }),
  }),

  'job.schedule_set': operation({
    input: z.strictObject({
      kind: z.enum(clockSchedules.map(({ kind }) => kind)),
      /** Minute, hour, day of the month, month and day of the week, in UTC. Null: its first time again. */
      cron: z.string().trim().min(9).max(200).nullable(),
    }),
    output: scheduleSchema,
  }),
});
