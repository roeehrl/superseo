/** `browser` of the main registry: Browser sessions, hand-offs, recordings, the vault */
import { z } from 'zod';
import {
  browserProfileStateSchema,
  browserSessionStateSchema,
  handoffStateSchema,
} from '../../manifest/machines/browser_session.ts';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { secret } from '../tags.ts';

/* ---------------------------------------------------------------------------- what the records share */

const placeSchema = z.enum(['cloud', 'runner']);
const runnerRefSchema = z.strictObject({
  id: idSchema,
  label: z.string(),
  /** Since when nothing was heard of it. Null: it is online, or was never seen. */
  offline_since: timestampSchema.nullable(),
});
/** The place where a sign-in lives, as a caller names it. */
const namedPlaceSchema = z.discriminatedUnion('place', [
  z.strictObject({ place: z.literal('cloud') }),
  z.strictObject({ place: z.literal('runner'), runner_id: idSchema }),
]);
const sessionKindSchema = z.enum(['open_web', 'signed_in', 'sign_in', 'keep_alive']);
const taskRefSchema = z.strictObject({ id: idSchema, title: z.string() });
const accountRefSchema = z.strictObject({ id: idSchema, handle: z.string(), label: z.string() });

/* ------------------------------------------------------------------------------------------ hand-offs */

const handoffReasonSchema = z.enum([
  'sign_in',
  'sms_code',
  'captcha',
  'device_approval',
  'passkey',
  'code_without_source',
  'code_refused',
  'outside_payload',
]);

/** One step that waits for a person. Nothing that a person types in it is in any record. */
export const handoffSchema = z.strictObject({
  id: idSchema,
  session_id: idSchema,
  reason: handoffReasonSchema,
  /** What the page asks for, in plain words. */
  detail: z.string(),
  origin: z.string().nullable(),
  state: handoffStateSchema,
  /** Which try of the task this is, and how many there are. After the last the task stays with a person. */
  try_number: z.int().positive(),
  tries_most: z.int().positive(),
  opened_at: timestampSchema,
  /** The session is held until then. */
  lapses_at: timestampSchema,
  reminded_at: z.array(timestampSchema),
  /** Who was asked to take it. Any member who may take it still can. */
  assigned_to: actorSchema.nullable(),
  assigned_by: actorSchema.nullable(),
  assigned_at: timestampSchema.nullable(),
  taken_by: actorSchema.nullable(),
  taken_at: timestampSchema.nullable(),
  ended_at: timestampSchema.nullable(),
});

/**
 * Whether a button was pressed whose end the page did not say. Then the person looks on the site and says it when
 * they hand the session back, for nothing is pressed a second time by itself (24 section 10). Left out where nothing
 * was looked up: in the answer to opening and closing a session.
 */
const asksWhetherSentSchema = z.boolean().optional();
/** A hand-off by itself, with the one question that may have to be answered. */
const handoffAskedSchema = handoffSchema.extend({ asks_whether_sent: asksWhetherSentSchema });

/** A hand-off in a list, with what the session was doing. */
const handoffRowSchema = handoffAskedSchema.extend({
  product_id: idSchema.nullable(),
  task: taskRefSchema.nullable(),
  account: accountRefSchema.nullable(),
  place: placeSchema.nullable(),
});

/* ----------------------------------------------------------------------------------------- recordings */

const recordingStateSchema = z.enum(['recording', 'stored', 'lost', 'deleted']);

const recordingRefSchema = z.strictObject({
  id: idSchema,
  state: recordingStateSchema,
  duration_ms: z.int().nonnegative().nullable(),
  /** By the days that the organization keeps recordings today. */
  kept_until: timestampSchema.nullable(),
});

/** The recording of one session. Its film is given by `browser.recording_get`, and never in a list. */
export const recordingSchema = recordingRefSchema.extend({
  session_id: idSchema,
  place: placeSchema,
  runner: runnerRefSchema.nullable(),
  size_bytes: z.int().nonnegative().nullable(),
  started_at: timestampSchema,
  ended_at: timestampSchema.nullable(),
  deleted_at: timestampSchema.nullable(),
  /** Null on a deleted one: its time had passed. */
  deleted_by: actorSchema.nullable(),
  /**
   * False: it was lost or deleted, or its time has passed. Nothing of it can be watched any more. The action log
   * of a lost one is still there.
   */
  is_kept: z.boolean(),
});

/** A recording with what its session was doing. */
const recordingRowSchema = recordingSchema.extend({
  kind: sessionKindSchema,
  goal: z.string(),
  product_id: idSchema.nullable(),
  task: taskRefSchema.nullable(),
  account: accountRefSchema.nullable(),
});

/* ------------------------------------------------------------------------------------------- sessions */

/**
 * One line of the action log. A fill from the vault says that an entry was filled in and a code says where it
 * came from: never a value and never a code. The name that the page gives an element is text from outside and
 * stands in the answer's `outside`.
 */
export const browserActionSchema = z.strictObject({
  /** Its number in the session, from 1. */
  n: z.int().positive(),
  at: timestampSchema,
  /** Whose hands: the agent, the broker or a person. */
  by: z.enum(['agent', 'broker', 'person']),
  what: z.enum([
    'open',
    'look',
    'scroll',
    'expand',
    'change_tab',
    'type',
    'press',
    'vault_fill',
    'code_from_authenticator',
    'code_from_mailbox',
    'handoff',
    'handed_back',
    'person_worked',
  ]),
  address: z.string().nullable(),
  outcome: z.enum(['done', 'blocked', 'failed']),
  /** Why it was blocked or failed. */
  reason: z.string().nullable(),
  cost_micros: microsSchema,
  /** The name of the frame that shows it, inside the recording that `browser.recording_get` gives. */
  frame: z.string().nullable(),
  /**
   * What was written, to the character, where the step belongs to an approved write (24 section 10). Null for
   * every other step: what a read typed, a fill from the vault, a code, and whatever a person did.
   */
  text: z.string().max(100_000).nullable().default(null),
});

/** A time that the recording does not have: a person had the keyboard, or a secret was filled in. */
const recordingGapSchema = z.strictObject({
  from: timestampSchema,
  until: timestampSchema.nullable(),
  why: z.enum(['person', 'vault_fill', 'code']),
});

/** A time in which the session was held for a person. */
const holdSchema = z.strictObject({
  handoff_id: idSchema,
  reason: handoffReasonSchema,
  state: handoffStateSchema,
  from: timestampSchema,
  taken_by: actorSchema.nullable(),
  taken_at: timestampSchema.nullable(),
  /** Null: it is still held. */
  until: timestampSchema.nullable(),
});

const recordingFullSchema = recordingRowSchema.extend({
  /** Empty when the recording was deleted or its time has passed. A crash loses the film, and not the log. */
  actions: z.array(browserActionSchema),
  /** Where there are no frames, and why. */
  gaps: z.array(recordingGapSchema),
  /** The times it was held, which the time line shows beside the steps. */
  holds: z.array(holdSchema),
  /** The frames by their place in the film. */
  frames: z.array(
    z.strictObject({
      frame: z.string(),
      /** The number of the step that it shows. */
      n: z.int().positive(),
      at: timestampSchema,
      offset_ms: z.int().nonnegative(),
    }),
  ),
  /**
   * The film, for a few minutes, once it is stored in the cloud. Null for one on a runner: that stays on the
   * machine, and the page plays it from there through the live view of its session.
   */
  link: z.url().nullable(),
  link_expires_at: timestampSchema.nullable(),
  content_type: z.string().nullable(),
});

/** A session in a list, on `Accounts` and in `account.get`. */
export const browserSessionSchema = z.strictObject({
  id: idSchema,
  kind: sessionKindSchema,
  state: browserSessionStateSchema,
  product_id: idSchema.nullable(),
  task: taskRefSchema.nullable(),
  account: accountRefSchema.nullable(),
  /** What it is to reach, stated as something that can be checked. */
  goal: z.string(),
  /** Null until the broker chose one by the account's `runs_on`. */
  place: placeSchema.nullable(),
  runner: runnerRefSchema.nullable(),
  /**
   * Since when the runner of the account was off. With the place `cloud`: why it runs there and not on the
   * runner (04 section 7.1). On one that is queued: the runner that it waits for.
   */
  runner_offline_since: timestampSchema.nullable(),
  /** What a queued session waits for. Null in any other state, and while it is next. */
  waits_for: z.enum(['account', 'runner', 'cloud_slot', 'switch', 'start_after']).nullable(),
  start_after: timestampSchema.nullable(),
  queued_at: timestampSchema,
  running_at: timestampSchema.nullable(),
  ended_at: timestampSchema.nullable(),
  /** How long it has run, or ran. */
  duration_ms: z.int().nonnegative().nullable(),
  ends_as: z.enum(['finished', 'stopped']).nullable(),
  end_reason: z.string().nullable(),
  /** The next session of the account has to begin with a sign-in. */
  needs_fresh_sign_in: z.boolean(),
  step_count: z.int().nonnegative(),
  /** How many steps went outside the allow-list and were stopped. */
  blocked_count: z.int().nonnegative(),
  cost_micros: microsSchema,
  recording: recordingRefSchema.nullable(),
  /** The hand-off that holds it, or the last one it had. */
  handoff: handoffSchema.nullable(),
});

export const browserSessionFullSchema = browserSessionSchema.extend({
  /** The hosts that it may open. The engine set them from the task, and nobody can widen them. */
  allow_list: z.array(z.string()),
  /** The approved item that it carries out. */
  approval_id: idSchema.nullable(),
  run_id: idSchema.nullable(),
  /** Where the account's sign-in codes come from. Null for a session with no account. */
  code_source: z.enum(['none', 'authenticator', 'mailbox_rule', 'both']).nullable(),
  /** The end of its working time. It does not run while the session is held. */
  deadline_at: timestampSchema.nullable(),
  last_progress_at: timestampSchema.nullable(),
  /** Who has the keyboard now. */
  hands: z.enum(['agent', 'person', 'nobody']),
  opened: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  /** Who stopped it. Null where the broker or a timer closed it. */
  closed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  challenge_count: z.int().nonnegative(),
  asks_whether_sent: asksWhetherSentSchema,
  codes_entered: z.strictObject({
    from_authenticator: z.int().nonnegative(),
    from_mailbox: z.int().nonnegative(),
  }),
  /** Empty after the recording was deleted, or its time has passed. */
  actions: z.array(browserActionSchema),
  gaps: z.array(recordingGapSchema),
});

/* ----------------------------------------------------------------------------- the vault and profiles */

const vaultKindSchema = z.enum(['password', 'totp_seed']);

/** What anybody may know of a secret in the vault. Nothing reads its value back. */
export const vaultEntrySchema = z.strictObject({
  id: idSchema,
  account_id: idSchema,
  kind: vaultKindSchema,
  label: z.string(),
  /** The one site it is typed into. */
  origin: z.string(),
  place: placeSchema,
  runner: runnerRefSchema.nullable(),
  set_by: actorSchema.nullable(),
  set_at: timestampSchema,
  last_used_at: timestampSchema.nullable(),
});

/**
 * What becomes of something that is on a runner's machine. `being_removed`: the machine is told once this change is
 * kept, and one that is off does it when it connects again. `out_of_reach`: the runner was revoked and is let in no
 * more, so what is left on that machine has to be deleted there by hand. Null: nothing of it was on a runner's
 * machine.
 */
export const onRunnerSchema = z.enum(['being_removed', 'out_of_reach']);

/** An account's sign-in in one place. It is never copied or moved to another. */
export const browserProfileSchema = z.strictObject({
  id: idSchema,
  account: accountRefSchema,
  place: placeSchema,
  runner: runnerRefSchema.nullable(),
  state: browserProfileStateSchema,
  /** Why it needs a sign-in. */
  state_reason: z.string().nullable(),
  state_at: timestampSchema,
  signed_in_origins: z.array(z.string()),
  signed_in_at: timestampSchema.nullable(),
  signed_in_by: actorSchema.nullable(),
  last_used_at: timestampSchema.nullable(),
  kept_alive_at: timestampSchema.nullable(),
  /** When the site is expected to end the sign-in, where it sets a date. */
  sign_in_ends_at: timestampSchema.nullable(),
  /** Where the account's sessions may run. */
  runs_on: z.enum(['runner_first', 'cloud_only', 'runner_only']),
  /** The session that uses it now. */
  session_id: idSchema.nullable(),
  /** Its sessions of the last 28 days, and what the site asked in them. */
  last_28_days: z.strictObject({
    sessions: z.int().nonnegative(),
    /** Sessions in which the site asked for something that only a person can do. */
    challenged: z.int().nonnegative(),
    /** Null while there was no session. */
    challenged_percent: z.number().min(0).max(100).nullable(),
    /** Sign-in codes that the broker entered, with no person. */
    codes_entered: z.int().nonnegative(),
  }),
  /** `runner_only`: the cloud is challenged so often that the account does better on a runner alone. */
  suggestion: z.enum(['runner_only']).nullable(),
});

/* ---------------------------------------------------------------------------------- reading and acting */

const elementSchema = z.string().min(1).max(200).describe('The identifier of an element in the tree');

/** What a read may do. It types and presses only in the search and filter fields that the place's rule names. */
export const browserReadStepSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('look') }),
  z.strictObject({ kind: z.literal('open'), address: z.url() }),
  z.strictObject({ kind: z.literal('follow_link'), element: elementSchema, address: z.url() }),
  z.strictObject({ kind: z.literal('scroll'), to: z.enum(['down', 'up', 'end', 'top']) }),
  z.strictObject({ kind: z.literal('expand'), element: elementSchema }),
  z.strictObject({ kind: z.literal('change_tab'), tab: z.int().positive() }),
  z.strictObject({
    kind: z.literal('type'),
    field: z.string().min(1).max(200),
    text: z.string().max(500),
  }),
  z.strictObject({ kind: z.literal('press'), field: z.string().min(1).max(200) }),
]);

const written = z.strictObject({
  /** The name or the label of the field, as the tree gives it. */
  name: z.string().trim().min(1).max(200),
  /** To the character what is typed. */
  value: z.string().max(100_000),
});

const actOutput = z.strictObject({
  /**
   * `done`: it stands on the site. `waits`: it was released and leaves later, in a session of its own.
   * `handoff`: the page asked for something else, and a person is asked.
   */
  state: z.enum(['done', 'waits', 'handoff']),
  session_id: idSchema.nullable(),
  approval_id: idSchema.nullable(),
  leaves_at: timestampSchema.nullable(),
  /** The address of what was written, where the site gives one. */
  url: z.string().nullable(),
  /** The number of the step in the action log. */
  step: z.int().positive().nullable(),
  handoff_id: idSchema.nullable(),
  placement_id: idSchema.nullable(),
});

export default mainContracts('browser', {
  'browser.session_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      account_id: idSchema.optional(),
      task_id: idSchema.optional(),
      runner_id: idSchema.optional(),
      /** As the tabs of `Accounts` have them. `stopped` has the failed ones too. */
      sessions: z.enum(['needs_you', 'running', 'finished', 'stopped']).optional(),
    }),
    output: pageOf(browserSessionSchema),
  }),
  'browser.session_get': operation({
    input: z.strictObject({ session_id: idSchema }),
    output: browserSessionFullSchema,
  }),
  'browser.session_open': operation({
    input: z.strictObject({
      product_id: idSchema.nullish(),
      /** The task that needs it. An account or a place that differs from the one it names is refused. */
      task_id: idSchema.nullish(),
      /** Left out: the account that the task or the approved item names. Null: the open web, with no sign-in. */
      account_id: idSchema.nullish(),
      /** Only where neither the task nor the approved item names a place. */
      venue_id: idSchema.nullish(),
      /** Stated as something that can be checked. Left out: the title of the task. */
      goal: z.string().trim().max(2000).optional(),
      /** The approved item that it carries out. Left out: the one that waits to leave for this task. */
      approval_id: idSchema.nullish(),
      /** Opens a sign-in of the account in this place, which a person does in the live view. */
      sign_in_at: namedPlaceSchema.optional(),
    }),
    output: browserSessionFullSchema,
  }),
  'browser.session_close': operation({
    input: z.strictObject({
      session_id: idSchema,
      /** An agent says it when the check of the goal passed. */
      goal_met: z.boolean().optional(),
      /** Why, in the caller's own words. */
      note: z.string().trim().max(1000).optional(),
    }),
    output: browserSessionFullSchema,
  }),
  'browser.search': operation({
    input: z.strictObject({
      query: z.string().trim().min(1).max(400),
      limit: z.int().min(1).max(20).default(10),
      /** The language of the results, such as `de`. */
      language: z
        .string()
        .regex(/^[a-z]{2,3}(-[A-Z]{2})?$/)
        .optional(),
      /** The country that is searched from, such as `DE`. */
      country: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .optional(),
    }),
    /** The title and the extract of each address are in the answer's `outside`, with the address as `source`. */
    output: z.strictObject({
      query: z.string(),
      results: z.array(z.strictObject({ position: z.int().positive(), url: z.string() })),
    }),
  }),
  'browser.fetch': operation({
    input: z.strictObject({
      url: z.url(),
      /** The text as it came, with its markup. Left out: what a reader of the page sees. */
      raw: z.boolean().default(false),
    }),
    /** The text itself is in the answer's `outside`, with `url` as its `source`. */
    output: z.strictObject({
      /** Where the redirects ended. */
      url: z.string(),
      asked_url: z.string(),
      status: z.int(),
      content_type: z.string(),
      bytes: z.int().nonnegative(),
      redirects: z.int().nonnegative(),
    }),
  }),
  'browser.read': operation({
    input: z.strictObject({
      session_id: idSchema,
      /** The short form of the step `open`. */
      url: z.url().optional(),
      /** Left out: a look at the page as it is. */
      step: browserReadStepSchema.optional(),
    }),
    /** The title and the tree are in the answer's `outside`, with `url` as their `source`. */
    output: z.strictObject({
      session_id: idSchema,
      url: z.string(),
      step: z.int().positive(),
      element_count: z.int().nonnegative(),
      /** The tree was too long and its end is missing. Scroll or expand to see more. */
      is_cut: z.boolean(),
      tabs: z.int().positive(),
      /** What stands in the way of the page. Each but `consent` is a hand-off. */
      wall: z.enum(['consent', 'sign_in', 'captcha', 'code', 'device_approval', 'passkey']).nullable(),
    }),
  }),
  'browser.act': operation({
    input: z.strictObject({
      session_id: idSchema,
      /** The page it is done on. The broker does it on no other. */
      address: z.url(),
      fields: z.array(written).max(100).default([]),
      /** The control to press when every field is filled, by its name in the tree. Null: nothing is pressed. */
      control: z.string().trim().min(1).max(200).nullable(),
      /** The version of the draft that is written. */
      draft_version_id: idSchema.optional(),
      /** Why, for the person who is asked. */
      note: z.string().trim().max(1000).optional(),
    }),
    output: actOutput,
  }),
  'browser.handoff_open': operation({
    input: z.strictObject({
      session_id: idSchema,
      reason: handoffReasonSchema,
      /** What the page asks for, in plain words. Never a code. */
      detail: z.string().trim().max(500).default(''),
      /** The page that asks. */
      address: z.url().optional(),
    }),
    output: handoffAskedSchema,
  }),
  'browser.handoff_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      account_id: idSchema.optional(),
      /** Only those that name the caller. */
      assigned_to_me: z.boolean().optional(),
    }),
    output: pageOf(handoffRowSchema),
  }),
  'browser.handoff_assign': operation({
    input: z.strictObject({ handoff_id: idSchema, membership_id: idSchema }),
    output: handoffAskedSchema,
  }),
  'browser.handoff_take': operation({
    input: z.strictObject({ handoff_id: idSchema }),
    output: handoffAskedSchema,
  }),
  'browser.handoff_return': operation({
    input: z.strictObject({
      handoff_id: idSchema,
      /** Needed where the hand-off `asks_whether_sent`: whether what was pressed stands on the site. */
      was_sent: z.boolean().optional(),
      /** The address that the site gave it, with `was_sent`. */
      url: z.url().max(2_000).optional(),
    }),
    output: handoffAskedSchema,
  }),
  'browser.frame_get': operation({
    input: z.strictObject({ session_id: idSchema }),
    output: z.strictObject({
      session_id: idSchema,
      /** The page that it shows. */
      url: z.string(),
      at: timestampSchema,
      width: z.int().positive(),
      height: z.int().positive(),
      content_type: z.enum(['image/jpeg', 'image/png', 'image/webp']),
      /** The picture itself. An agent that is connected gets a smaller one, which fits in its answer. */
      base64: z.base64(),
    }),
  }),
  'browser.recording_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      account_id: idSchema.optional(),
      session_id: idSchema.optional(),
      /** Leaves out those of which nothing can be watched any more. */
      only_kept: z.boolean().optional(),
    }),
    output: pageOf(recordingRowSchema),
  }),
  'browser.recording_get': operation({
    input: z.strictObject({ recording_id: idSchema }),
    output: recordingFullSchema,
  }),
  'browser.recording_delete': operation({
    input: z.strictObject({ recording_id: idSchema }),
    output: recordingRowSchema.extend({ on_runner: onRunnerSchema.nullable() }),
  }),
  'browser.vault_list': operation({
    input: z.strictObject({
      ...pageFields,
      account_id: idSchema.optional(),
      kind: vaultKindSchema.optional(),
      /** Asks for the key of this place too, which the page seals a new entry to. */
      seal_for: namedPlaceSchema.optional(),
    }),
    output: pageOf(vaultEntrySchema).extend({
      /** The public X25519 key of the place in `seal_for`, 32 bytes in base64, and its id. */
      seal_to: z.strictObject({ key_id: z.string(), public_key: z.base64() }).nullable(),
    }),
  }),
  'browser.vault_set': operation({
    input: z.strictObject({
      account_id: idSchema,
      kind: vaultKindSchema,
      label: z.string().trim().min(1).max(200),
      /** The one site it is typed into, such as `https://example.com`. */
      origin: z.url().max(300),
      /** The place that types it. An account with a sign-in in two places needs the secret in both. */
      at: namedPlaceSchema,
      /** The box that the page sealed to the key of that place, in base64. Never the value itself. */
      sealed: secret(z.base64().min(1).max(8000)),
    }),
    output: vaultEntrySchema,
  }),
  'browser.vault_remove': operation({
    input: z.strictObject({ vault_entry_id: idSchema }),
    output: z.strictObject({
      vault_entry_id: idSchema,
      account_id: idSchema,
      label: z.string(),
      on_runner: onRunnerSchema.nullable(),
    }),
  }),
  'browser.profile_list': operation({
    input: z.strictObject({
      ...pageFields,
      account_id: idSchema.optional(),
      runner_id: idSchema.optional(),
      place: placeSchema.optional(),
      state: browserProfileStateSchema.optional(),
    }),
    output: pageOf(browserProfileSchema),
  }),
  'browser.profile_reset': operation({
    input: z.strictObject({ profile_id: idSchema }),
    output: browserProfileSchema.extend({
      on_runner: onRunnerSchema.nullable(),
      /** The task under which a person signs in again. Null while no product could hold it. */
      task_id: idSchema.nullable(),
    }),
  }),
});
