/**
 * `runner` of the main registry: Runners on the customer's machines. Chapter 24 section 11.
 *
 * What a runner is, for the organization and for the platform, starts here: the admin group `runner` builds its
 * records from the same parts. The platform holds labels and health, and never what is on the machine (D47).
 */
import { z } from 'zod';
import {
  browserProfileStateSchema,
  browserSessionStateSchema,
} from '../../manifest/machines/browser_session.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { shownOnce } from '../tags.ts';

/* ------------------------------------------------------------------------------------ what a runner is */

export const runnerStateSchema = z.enum(['enrolling', 'enrolled', 'revoked']);

/**
 * How it stands, in one word. `enrolling`: its code was made and nobody has used it. `off`: enrolled, and asleep
 * or switched off. `refused`: the platform gives it no work. `revoked`: its key is refused for good.
 */
export const runnerHealthSchema = z.enum(['enrolling', 'online', 'off', 'refused', 'revoked']);
export type RunnerHealth = z.infer<typeof runnerHealthSchema>;

export const updateChannelSchema = z.enum(['stable', 'early', 'pinned']);
export type UpdateChannel = z.infer<typeof updateChannelSchema>;

/** Why a runner gets no work. An enrolled one that is off gets work: it waits until the machine is back. */
export const noWorkSchema = z.strictObject({
  reason: z.enum(['enrolling', 'revoked', 'refused', 'too_old', 'behind']),
  text: z.string(),
});
export type NoWork = z.infer<typeof noWorkSchema>;

/** `runners.last_update`: the last release it tried to install, as the runner reports it. */
export const lastUpdateSchema = z.strictObject({
  version: z.string(),
  at: timestampSchema,
  /** False: its check failed, and the runner went back to the release before. */
  stayed: z.boolean(),
  took_seconds: z.number().nonnegative().nullable(),
  /** The release it went back to. */
  back_to: z.string().nullable(),
});

/** A stretch in which nothing was heard of it. `runners.offline_periods` holds those that are over. */
export const offPeriodSchema = z.strictObject({
  from: timestampSchema,
  /** Null: it is still off. */
  until: timestampSchema.nullable(),
});

/** What the organization and the platform both see. */
export const runnerFields = {
  id: idSchema,
  label: z.string(),
  health: runnerHealthSchema,
  gets_work: z.boolean(),
  no_work: noWorkSchema.nullable(),
  image_kind: z.enum(['container', 'vm']).nullable(),
  version: z.string().nullable(),
  /** The newest release that its channel offers. Null: it offers none. */
  newest_version: z.string().nullable(),
  /** Null while either of the two is unknown. */
  is_current: z.boolean().nullable(),
  update_channel: updateChannelSchema,
  /** The signed release it runs, and what its own check of the signature said. */
  release: z.strictObject({
    digest: z.string().nullable(),
    signing_key_id: z.string().nullable(),
    signature_ok: z.boolean().nullable(),
    released_at: timestampSchema.nullable(),
    installed_at: timestampSchema.nullable(),
  }),
  last_update: lastUpdateSchema.nullable(),
  last_seen_at: timestampSchema.nullable(),
  online_since: timestampSchema.nullable(),
  offline_since: timestampSchema.nullable(),
  round_trip_ms: z.int().nonnegative().nullable(),
  /** What it reports of itself, by name. Numbers and short words about its health. */
  reported: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  /** Of the public half of its key, which is all of the key that the platform has. */
  key_fingerprint: z.string().nullable(),
  enrolled_at: timestampSchema.nullable(),
};

/** A share of a stretch of time, from 0 to 100. Null: it was not enrolled in that time. */
export const onlinePercentSchema = z.number().min(0).max(100).nullable();

const actSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

export const runnerSchema = z.strictObject({
  ...runnerFields,
  /** Who made the code that enrolled it, and when the machine used it. */
  enrolled: actSchema.nullable(),
  /** While it is enrolling: until when the code can be used. */
  code_expires_at: timestampSchema.nullable(),
  revoked: actSchema.nullable(),
  online_percent_7d: onlinePercentSchema,
  /** What stays on the machine, as counts. */
  holds: z.strictObject({
    profiles: z.int().nonnegative(),
    vault_entries: z.int().nonnegative(),
    recordings: z.int().nonnegative(),
  }),
  /** Sessions that it runs or holds now, and those that wait for it. */
  sessions_live: z.int().nonnegative(),
  sessions_waiting: z.int().nonnegative(),
});

/** An account with a sign-in on the machine. */
const heldAccountSchema = z.strictObject({
  account_id: idSchema,
  handle: z.string(),
  label: z.string(),
  profile_id: idSchema,
  state: browserProfileStateSchema,
  signed_in_at: timestampSchema.nullable(),
  last_used_at: timestampSchema.nullable(),
  /** When the site is expected to end the sign-in, where it sets a date. */
  sign_in_ends_at: timestampSchema.nullable(),
  /** Its sessions of the last 28 days, and how many of them met a bot check. */
  sessions_28d: z.int().nonnegative(),
  challenged_28d: z.int().nonnegative(),
});

const queuedSessionSchema = z.strictObject({
  session_id: idSchema,
  kind: z.enum(['open_web', 'signed_in', 'sign_in', 'keep_alive']),
  state: browserSessionStateSchema,
  account: z.strictObject({ id: idSchema, handle: z.string() }).nullable(),
  task: z.strictObject({ id: idSchema, title: z.string() }).nullable(),
  product_id: idSchema.nullable(),
  queued_at: timestampSchema,
  started_at: timestampSchema.nullable(),
});

const runnerIdSchema = z.strictObject({ runner_id: idSchema });
/** What the runner is called, such as "Mac mini, office". */
const labelSchema = z.string().trim().min(1).max(100);

export default mainContracts('runner', {
  'runner.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: the enrolled ones, and those whose code can still be used. */
      states: z.array(runnerStateSchema).min(1).optional(),
    }),
    output: pageOf(runnerSchema),
  }),

  'runner.get': operation({
    input: runnerIdSchema,
    output: runnerSchema.extend({
      accounts: z.array(heldAccountSchema),
      /** What it runs or holds first, and then what waits for it, the oldest first. */
      queue: z.array(queuedSessionSchema),
      /** When it was off in the last 7 days, the oldest first. */
      off_7d: z.array(offPeriodSchema),
    }),
    show: { result: { screen: 'Accounts', params: { runner: 'input.runner_id' } } },
  }),

  'runner.enroll_start': operation({
    input: z.strictObject({ label: labelSchema }),
    output: z.strictObject({
      runner: runnerSchema,
      /** Typed on the machine, once. */
      code: shownOnce(z.string()),
      expires_at: timestampSchema,
    }),
    show: { result: { screen: 'Accounts', params: { runner: 'data.runner.id' } } },
  }),

  'runner.update': operation({
    input: runnerIdSchema.extend({ label: labelSchema }),
    output: runnerSchema,
    show: { result: { screen: 'Accounts', params: { runner: 'input.runner_id' } } },
  }),

  'runner.revoke': operation({
    input: runnerIdSchema,
    output: z.strictObject({
      runner: runnerSchema,
      /** The accounts that had a sign-in on it. Each needs a fresh one wherever it is to work next. */
      signed_out: z.array(
        z.strictObject({
          account_id: idSchema,
          handle: z.string(),
          /** It is still signed in at another place where it may run. If not, a task asks a person to sign in. */
          signed_in_elsewhere: z.boolean(),
        }),
      ),
      /** The sessions that were on it, and the sign-ins that waited for it. */
      sessions_ended: z.int().nonnegative(),
      /** What was recorded on the machine and stayed there. Nobody can reach it any more. */
      recordings_lost: z.int().nonnegative(),
    }),
    show: { result: { screen: 'Accounts', params: { runner: 'input.runner_id' } } },
  }),
});
