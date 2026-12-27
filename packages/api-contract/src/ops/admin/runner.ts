/** `runner` of the admin registry: Customers' runners: version and health only. Chapter 24 section 11, 18b section 5.6. */
import { z } from 'zod';
import { browserSessionStateSchema } from '../../manifest/machines/browser_session.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import {
  offPeriodSchema,
  onlinePercentSchema,
  runnerFields,
  runnerHealthSchema,
  updateChannelSchema,
} from '../main/runner.ts';

/** A version of a runner release, as the runner itself reports the one it runs: 0.9.4. */
export const runnerVersionSchema = z.string().regex(/^\d{1,9}\.\d{1,9}\.\d{1,9}(?:-[0-9A-Za-z.-]{1,30})?$/);

const count = z.int().nonnegative();
const sessionCountsSchema = z.strictObject({
  total: count,
  running: count,
  /** Held for a person. */
  held: count,
  finished: count,
  stopped: count,
  failed: count,
});

/** A runner as the platform's team sees it. Never which site or which account it works for. */
export const platformRunnerSchema = z.strictObject({
  ...runnerFields,
  org_id: idSchema,
  org_name: z.string(),
  /** Since when the platform gives it no work, and why. */
  refused: z.strictObject({ by: z.string().nullable(), at: timestampSchema, reason: z.string() }).nullable(),
  revoked_at: timestampSchema.nullable(),
  /** The sessions that started today, in UTC, and those from before that are still open. */
  sessions_today: sessionCountsSchema,
  /** What waits for it now. */
  sessions_waiting: count,
});

/** The rules that hold for every runner: the row `runner.policy` of `platform_settings`. */
export const runnerPolicySchema = z.strictObject({
  /** A runner on an older one gets no work until it updates. Null: no release is named. */
  oldest_release: runnerVersionSchema.nullable(),
  /** One that is further behind the newest release of its channel gets no work either. */
  most_releases_behind: z.int().min(0).max(100),
  most_days_behind: z.int().min(1).max(365),
  /** How long a release stays on the channel `early`, with no failed check, before it goes on `stable`. */
  early_days: z.int().min(0).max(90),
  /** Without a sign of life for this long, a runner counts as off. */
  offline_after_seconds: z.int().min(10).max(600),
  /** How long it is off before a session goes to the account's sign-in in the cloud. */
  cloud_after_minutes: z.int().min(1).max(1440),
  /** How long the pass of a session can be used, once. */
  pass_seconds: z.int().min(10).max(600),
});
export type RunnerPolicy = z.infer<typeof runnerPolicySchema>;

export const runnerPolicyShownSchema = runnerPolicySchema.extend({
  /** Null: they stand as the platform began with them. */
  changed: z.strictObject({ by: z.string().nullable(), at: timestampSchema }).nullable(),
});

/** What touches one organization names it, and is in that organization's access log. 24 section 12. */
const oneRunner = { org_id: idSchema, runner_id: idSchema };

const runnerRangeSchema = z.enum(['24h', '7d', '28d']);

/** Counts and times. The kind says whether it carried a sign-in, and not whose. */
const sessionSeenSchema = z.strictObject({
  session_id: idSchema,
  kind: z.enum(['open_web', 'signed_in', 'sign_in', 'keep_alive']),
  state: browserSessionStateSchema,
  started_at: timestampSchema,
  ended_at: timestampSchema.nullable(),
  length_seconds: count,
  /** How many bot checks it met. */
  bot_checks: count,
});

export default adminContracts('runner', {
  'runner.list': operation({
    input: z.strictObject({
      ...pageFields,
      org_id: idSchema.optional(),
      health: runnerHealthSchema.optional(),
      /** Words in its label or in the name of its organization. */
      q: z.string().trim().min(1).max(100).optional(),
    }),
    output: pageOf(platformRunnerSchema).extend({
      /** All that the caller may see, whatever the page and the filters. */
      counts: z.strictObject({
        enrolled: count,
        online: count,
        off: count,
        refused: count,
        revoked: count,
        /** On the newest release of its channel. */
        current: count,
        /** Enrolled, and given no work because its release is too old. */
        refused_for_age: count,
      }),
    }),
  }),

  'runner.get': operation({
    input: z.strictObject({
      /** Left out for a runner of the platform. One of an organization is named with it. */
      org_id: idSchema.optional(),
      runner_id: idSchema,
      range: runnerRangeSchema.default('7d'),
    }),
    output: platformRunnerSchema.extend({
      range: runnerRangeSchema,
      heartbeats: z.strictObject({
        from: timestampSchema,
        until: timestampSchema,
        online_percent: onlinePercentSchema,
        /** When it was off, the oldest first. In the rest of the time it was online. */
        off: z.array(offPeriodSchema),
      }),
      /** Those that started in the range or are still open, the newest first. At most 200 of them, and `sessions_in_range` counts them all. */
      sessions: z.array(sessionSeenSchema),
      sessions_in_range: sessionCountsSchema.extend({
        /** How many of them met a bot check. */
        challenged: count,
      }),
    }),
    show: { result: { screen: 'AdminRunners', params: { runner: 'input.runner_id', range: 'data.range' } } },
  }),

  'runner.policy_get': operation({ input: z.strictObject({}), output: runnerPolicyShownSchema }),

  'runner.policy_set': operation({
    /** A rule that is left out stays as it is. */
    input: runnerPolicySchema
      .partial()
      .extend({ reason: typedReasonSchema.optional() })
      .refine(({ reason: _, ...rules }) => Object.values(rules).some((rule) => rule !== undefined), {
        error: 'Name a rule to change',
      }),
    output: runnerPolicyShownSchema,
  }),

  'runner.channel_set': operation({
    input: z.strictObject({ ...oneRunner, update_channel: updateChannelSchema }),
    output: platformRunnerSchema,
    show: { result: { screen: 'AdminRunners', params: { runner: 'input.runner_id' } } },
  }),

  'runner.refuse': operation({
    input: z.strictObject({
      ...oneRunner,
      /** True gives it no work. False lifts that. */
      refused: z.boolean(),
      /** The organization reads it on its screen Accounts while the runner is refused. */
      reason: typedReasonSchema,
    }),
    output: platformRunnerSchema,
    show: { result: { screen: 'AdminRunners', params: { runner: 'input.runner_id' } } },
  }),
});
