/**
 * What the platform asks of a broker: the cloud broker, or the one in a runner. One set for both (chapter 04
 * section 7.1). There is no message that carries a profile, runs a command, reads a file of the machine or
 * opens a shell (24 section 11), and a new one is never added for that.
 *
 * Each question may come twice with the same id, after a drop. The peer answers the second with what it
 * answered to the first, so nothing is done twice (peer.ts).
 */
import { browserReadStepSchema } from '@superseo/api-contract/ops/main/browser';
import { idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { recordingPieceBytes } from './constants.ts';
import { healthSchema, heldSessionSchema, releaseOfferSchema, roomFields } from './dial.ts';
import { liveInputSchema } from './live.ts';
import {
  type Asks,
  codeSourceSchema,
  handOffReasonSchema,
  nothing,
  ofSession,
  pictureSchema,
  vaultKindSchema,
} from './shared.ts';

const stepNumber = z.int().positive();

/** What the signed pass of a session says. The broker believes this and not the message around it. */
export const passClaimsSchema = z.object({
  /** Whom the pass is for: `runner:<id>` or `cloud`. */
  aud: z.string(),
  jti: idSchema,
  iat: z.number(),
  exp: z.number(),
  org_id: idSchema,
  session_id: idSchema,
  allow_list: z.array(z.string()).min(1),
  profile_id: idSchema.nullable(),
});
export type SessionPass = z.output<typeof passClaimsSchema>;

/** The profile that the session starts from. Its cookies are never in a message. */
export const profileToOpenSchema = z.strictObject({
  id: idSchema,
  account_id: idSchema,
  /** The revision that is copied. One that the broker has not yet is `0` with `exists` false. */
  revision: z.int().nonnegative(),
  /** False: it is made by the sign-in that this session is for. */
  exists: z.boolean(),
  signed_in_origins: z.array(z.string()),
  /**
   * The cloud alone: the name of the file on the broker's volume, and the key that opens it, sealed to the
   * broker (`openBox` with the purpose `profile_key` and the profile's id). A runner has a key of its own.
   */
  file: z.strictObject({ name: z.string(), sealed_key: z.base64() }).nullable(),
});

/** One file of a capture: the scene in one size and one language. */
export const captureTakeSchema = z.strictObject({
  file_id: idSchema,
  content_type: z.enum(['image/png', 'video/mp4']),
  /** The size of the file, in its own points. */
  width: z.int().positive(),
  height: z.int().positive(),
  /** How many points of the file are one point of the page, in each direction. */
  scale: z.int().positive(),
  /** The page is shown as on a phone or a tablet. */
  is_mobile: z.boolean(),
  /** The language that the page is asked in. Null: that of the browser. */
  language: z.string().max(35).nullable(),
});
export type CaptureTake = z.output<typeof captureTakeSchema>;

/**
 * The session records a scene of a capture plan (chapter 11 section 5.5). The scene is worked once for each take, in
 * their order, with a browser that knows nothing of the one before. The broker opens `address` for the first take, and
 * each next one begins when it is opened again.
 */
export const captureToMakeSchema = z.strictObject({
  address: z.string(),
  /** How many steps the script has. The first one is the page as it opens. */
  steps: z.int().positive(),
  /**
   * Null: the picture is the page as the scene leaves it. Otherwise it is a still from the middle of the scene: the
   * page of the `look` that names itself the still. Where none does, it is that of the look with the number of changes
   * of the page nearest to `after_steps`: so many steps of the script come after the opening and up to the still.
   */
  still: z.strictObject({ after_steps: z.int().nonnegative() }).nullable(),
  /** How long the scene takes. Null: as long as it does. */
  duration_seconds: z.int().positive().nullable(),
  takes: z.array(captureTakeSchema).min(1),
});
export type CaptureToMake = z.output<typeof captureToMakeSchema>;

export const sessionToOpenSchema = z.strictObject({
  ...ofSession,
  org_id: idSchema,
  /** Signed, good for 60 seconds and one use. `PassGate` of @superseo/api/secrets/broker checks it. */
  pass: z.string(),
  kind: z.enum(['open_web', 'signed_in', 'sign_in', 'keep_alive']),
  allow_list: z.array(z.string()).min(1),
  /** Hosts of the platform itself, which nothing opens whatever the list says. */
  platform_hosts: z.array(z.string()),
  profile: profileToOpenSchema.nullable(),
  /** The page to begin on. */
  start_at: z.string().nullable(),
  sign_in: z.strictObject({
    /** Off: an admin turned sign-in by the platform off, and every sign-in is a hand-off (D25). */
    by_platform: z.boolean(),
    code_source: codeSourceSchema,
    /** The cloud alone: the account's boxes. A runner has them in its own vault, by the same ids. */
    vault: z.array(
      z.strictObject({ id: idSchema, kind: vaultKindSchema, origin: z.string(), sealed: z.base64() }),
    ),
  }),
  recording_id: idSchema,
  /** The cloud alone. Left out where nothing is captured, so that a machine with an older program takes the rest. */
  capture: captureToMakeSchema.optional(),
  limits: z.strictObject({
    actions_most: z.int().positive(),
    working_ms: z.int().positive(),
    no_progress_ms: z.int().positive(),
  }),
});
export type SessionToOpen = z.output<typeof sessionToOpenSchema>;

/**
 * A step as the operation has it. A look may say that it is the still of a scene that is recorded. It is left out
 * everywhere else, so that a machine with an older program takes the look.
 */
const readStepSchema = z.union([
  z.strictObject({ kind: z.literal('look'), still: z.boolean().optional() }),
  browserReadStepSchema,
]);

/** Whose hands are on the keyboard. While it is not the agent's, no command runs and no secret is typed. */
export const handsSchema = z.enum(['agent', 'nobody', 'person']);
export type Hands = z.infer<typeof handsSchema>;

/** The three commands of an operation: `browser.read`, `browser.act` and `browser.frame_get`. */
export const commands = {
  /**
   * One step of a read, and the page after it as an accessibility tree with element identifiers. The broker
   * waits by itself until the page has settled, so there is no command to wait.
   */
  read: {
    args: z.strictObject({
      step: readStepSchema,
      rules: z.strictObject({
        hosts: z.array(z.string()),
        platform_hosts: z.array(z.string()),
        search_fields: z.array(z.string()),
        /**
         * The names of the controls that the rule of the place lets a read press on a page that asks about cookies
         * or privacy. The first that stands there is pressed, and nothing else of that page is.
         */
        consent_controls: z.array(z.string().min(1).max(200)).max(20).default([]),
        /** Addresses that no read opens, such as `/logout*` (`isClosedAddress`). */
        closed_addresses: z.array(z.string().min(1).max(500)).max(100).default([]),
        /** The broker answers the fault `limit` when the place has no room for a read yet. */
        reads_per_hour_most: z.int().positive().nullable(),
      }),
    }),
    answer: z.object({
      url: z.string(),
      title: z.string(),
      tree: z.string(),
      element_count: z.int().nonnegative(),
      is_cut: z.boolean(),
      tabs: z.int().positive(),
      wall: z.enum(['consent', 'sign_in', 'captcha', 'code', 'device_approval', 'passkey']).nullable(),
      step: stepNumber,
    }),
    waits_ms: 60_000,
  },
  /**
   * Fills the fields and presses the control, on this page and with these values alone. `once` is the key of
   * the write: a second command with the same key does nothing and answers what the first one did, so a write
   * whose answer was lost is never made twice.
   */
  act: {
    args: z.strictObject({
      once: z.string(),
      /**
       * A person looked and said that the write under this key was not sent. What the broker remembers of it is
       * set aside, and it is done once more.
       */
      again: z.boolean().default(false),
      address: z.string(),
      fields: z.array(z.strictObject({ name: z.string(), value: z.string() })),
      control: z.string().nullable(),
      /** Files for the page's own file fields, each fetched once from an address that lasts minutes. */
      files: z
        .array(
          z.strictObject({
            field: z.string(),
            name: z.string().max(200),
            content_type: z.string().max(200),
            size_bytes: z
              .int()
              .positive()
              .max(100 * 1024 * 1024),
            /** Of the released file, in hex. Null: the file store has none. */
            sha256: z
              .string()
              .regex(/^[0-9a-f]{64}$/)
              .nullable()
              .default(null),
            link: z.url(),
          }),
        )
        .max(20)
        .default([]),
      rules: z.strictObject({
        hosts: z.array(z.string()),
        platform_hosts: z.array(z.string()),
        may_write: z.boolean(),
      }),
    }),
    answer: z.discriminatedUnion('outcome', [
      z.object({
        outcome: z.literal('done'),
        /** The address of what was written, where the site gives one. */
        url: z.string().nullable(),
        step: stepNumber,
      }),
      /** The page asks for something that a person has to do or to decide. */
      z.object({
        outcome: z.literal('hand_off'),
        /** True: the control was pressed, and only the person can say whether it was sent. */
        was_pressed: z.boolean().default(false),
        reason: handOffReasonSchema,
        detail: z.string(),
        origin: z.string().nullable(),
      }),
    ]),
    waits_ms: 90_000,
  },
  /**
   * The page as it is now, as one picture of at most `bytes_most` bytes: the broker makes it smaller until it
   * fits. It answers the fault `state` while a person has the keyboard or a secret is being filled in,
   * whatever the row of the session says at that moment.
   */
  frame: {
    args: z.strictObject({ bytes_most: z.int().positive() }),
    answer: pictureSchema,
    waits_ms: 30_000,
  },
} as const satisfies Asks;
export type CommandName = keyof typeof commands;

const live = { live_id: idSchema, ...ofSession };

export const brokerAsks = {
  /** A sign of life, with what the machine holds. The time it takes is the runner's round trip. */
  beat: {
    args: z.strictObject({ at: timestampSchema }),
    answer: z.strictObject({ health: healthSchema, sessions: z.array(heldSessionSchema), ...roomFields }),
    waits_ms: 20_000,
  },
  /**
   * Keeps a place for a session that is about to be sent, for a minute. It is asked before the session leaves its
   * queue, because a session that has left it is never put back (21 section 14.1). Asked again, it says the same.
   */
  session_room: {
    args: z.strictObject(ofSession),
    answer: z.strictObject({ has_room: z.boolean(), ...roomFields }),
    waits_ms: 10_000,
  },
  /**
   * Checks the pass, makes the copy of the profile and starts the browser. The answer comes as soon as the pass
   * is accepted. That the browser is up is `session_running`, and that it is not is `session_failed`.
   */
  session_open: { args: sessionToOpenSchema, answer: nothing },
  read: {
    ...commands.read,
    args: commands.read.args.extend(ofSession),
  },
  act: { ...commands.act, args: commands.act.args.extend(ofSession) },
  frame: { ...commands.frame, args: commands.frame.args.extend(ofSession) },
  /** The input gate. It holds when it is answered: a step that was under way has ended. */
  session_hands: { args: z.strictObject({ ...ofSession, hands: handsSchema }), answer: nothing },
  /**
   * What the page shows of the sign-in, while the person who was asked for it still has the keyboard. It is asked
   * before a hand-back counts, so that a sign-in that was not finished is never taken for one.
   */
  sign_in_look: {
    args: z.strictObject(ofSession),
    answer: z.strictObject({
      /**
       * `signed_in`: nothing on the page asks for a sign-in. `unsure`: the page opens, and still offers one.
       * `asks`: what stands there is the sign-in, or another step of it.
       */
      shows: z.enum(['signed_in', 'unsure', 'asks']),
      wall: z.enum(['sign_in', 'captcha', 'code', 'device_approval', 'passkey']).nullable(),
      /** The same page was looked at before. Handing it back a second time is how a person says "it is done". */
      is_same_page: z.boolean(),
    }),
    waits_ms: 20_000,
  },
  /**
   * Ends the session: the profile is written back (`profile_save`), the recording is stored, and `closed` says
   * so. Answered at once, and asked again as long as the session is `closing`.
   */
  session_close: { args: z.strictObject({ ...ofSession, why: z.string() }), answer: nothing },
  /** Pictures go to this live view by `live_frame` until it is stopped or answers that nobody looks. */
  live_start: {
    args: z.strictObject({
      ...live,
      frames_per_second: z.int().min(1).max(5),
      width_most: z.int().positive(),
      quality: z.int().min(1).max(100),
    }),
    answer: nothing,
  },
  live_stop: { args: z.strictObject(live), answer: nothing },
  /** The person's hands. Refused with `state` unless the gate is at `person`. Kept and logged nowhere. */
  live_input: {
    args: z.strictObject({ ...ofSession, events: z.array(liveInputSchema).min(1).max(100) }),
    answer: nothing,
    waits_ms: 10_000,
  },
  /** A piece of a recording that lies on this runner. */
  recording_read: {
    args: z.strictObject({
      recording_id: idSchema,
      offset: z.int().nonnegative(),
      bytes_most: z.int().positive().max(recordingPieceBytes),
    }),
    answer: z.strictObject({
      base64: z.base64(),
      size_bytes: z.int().nonnegative(),
      content_type: z.string(),
      is_last: z.boolean(),
    }),
  },
  /** Runners alone. Puts the box into the machine's vault. The machine has it when this is answered. */
  vault_set: {
    args: z.strictObject({
      vault_entry_id: idSchema,
      account_id: idSchema,
      entry_kind: vaultKindSchema,
      origin: z.string(),
      sealed: z.base64(),
    }),
    answer: nothing,
  },
  vault_remove: { args: z.strictObject({ vault_entry_id: idSchema }), answer: nothing },
  /** Deletes the cookies. */
  profile_reset: { args: z.strictObject({ profile_id: idSchema }), answer: nothing },
  recording_delete: { args: z.strictObject({ recording_id: idSchema }), answer: nothing },
  /** Runners alone: a release to change to when no session runs. It checks the signature itself. */
  update: { args: releaseOfferSchema, answer: nothing },
  /** It ends its sessions with no write-back, deletes its key and is closed with the code `revoked`. */
  revoked: { args: nothing, answer: nothing, waits_ms: 5_000 },
} as const satisfies Asks;

export type BrokerAsks = typeof brokerAsks;
export type BrokerAskName = keyof BrokerAsks;

/**
 * What a runner is told outside a session, about what lies on its machine alone, as the operations name it.
 * Each may be told twice. A runner that was off when something was removed learns it from `forget` of its
 * next welcome.
 */
const toldOf = <const Kind extends 'vault_set' | 'vault_remove' | 'profile_reset' | 'recording_delete'>(
  kind: Kind,
) => ({ kind: z.literal(kind) });
export const runnerMessageSchema = z.discriminatedUnion('kind', [
  brokerAsks.vault_set.args.extend(toldOf('vault_set')),
  brokerAsks.vault_remove.args.extend(toldOf('vault_remove')),
  brokerAsks.profile_reset.args.extend(toldOf('profile_reset')),
  brokerAsks.recording_delete.args.extend(toldOf('recording_delete')),
]);
export type RunnerMessage = z.infer<typeof runnerMessageSchema>;
