/**
 * What a broker asks of the platform, and what it reports. Everything is a question with an answer: a report
 * that got none is sent again after a reconnect, in the same order, and the platform bears each one twice. The
 * platform decides and the broker does: whether a secret may be used now, where a code comes from, whether a
 * profile is written back.
 */
import { idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { updateResultSchema } from './dial.ts';
import {
  type Asks,
  actionLineSchema,
  handOffReasonSchema,
  nothing,
  ofSession,
  pictureSchema,
} from './shared.ts';

export const apiAsks = {
  /** The browser is up and, for a signed-in session, signed in. */
  session_running: { args: z.strictObject(ofSession), answer: nothing },
  /** It could not start, or it crashed. The broker has nothing of it any more. */
  session_failed: {
    args: z.strictObject({
      ...ofSession,
      reason: z.enum(['pass_refused', 'profile_not_opened', 'browser_not_started', 'signed_out', 'crashed']),
      detail: z.string().max(1000),
      /** The profile is stale then: the next session begins with a sign-in by a person. */
      cookies_changed: z.boolean(),
    }),
    answer: nothing,
  },
  /**
   * One line of the action log. It is in the database when this is answered. Before the control of a write is
   * pressed, its line is sent with the outcome `failed` and the reason that its end is unknown, and sent again
   * with the same `n` when the end is known.
   */
  step: {
    args: z.strictObject({
      ...ofSession,
      line: actionLineSchema,
      /** The page changed or gave something new. Three minutes without it, and the session is closed. */
      is_progress: z.boolean(),
    }),
    answer: nothing,
  },
  /** A time that the recording does not have. The same `from` again gives it its end. */
  gap: {
    args: z.strictObject({
      ...ofSession,
      from: timestampSchema,
      until: timestampSchema.nullable(),
      why: z.enum(['person', 'vault_fill', 'code']),
    }),
    answer: nothing,
  },
  /** The page asks for a person. The gate stands at `nobody` from now on. */
  hand_off: {
    args: z.strictObject({
      ...ofSession,
      reason: handOffReasonSchema,
      /** What the page asks for, in plain words. Never a code. */
      detail: z.string().max(500),
      origin: z.string().nullable(),
    }),
    answer: z.strictObject({ handoff_id: idSchema }),
  },
  /**
   * Before an entry of the vault is opened: a password, or the authenticator secret that a code is made of. The
   * platform notes the use. The broker has checked the page's origin itself.
   */
  secret_use: {
    args: z.strictObject({ ...ofSession, vault_entry_id: idSchema, origin: z.string() }),
    answer: z.discriminatedUnion('may', [
      z.strictObject({ may: z.literal(true) }),
      z.strictObject({ may: z.literal(false), why: z.string() }),
    ]),
  },
  /**
   * The page asks for a one-time code. `wait`: the mail has not come. Ask again at `again_at` with the same
   * `asked_at`, which is a moment of this session and not older than ten minutes. A code that came by mail is
   * sealed to the broker (`mailed_code`, the session's id) and is typed into a page of `origin` alone: that of the
   * account's vault entry. The platform counts the codes it hands out, whatever `tries` says.
   */
  code_source: {
    args: z.strictObject({
      ...ofSession,
      origin: z.string(),
      asks_for: z.enum(['authenticator_code', 'mail_code', 'sms_code', 'unknown']),
      asked_at: timestampSchema,
      /** How many codes were typed and refused at this step. After two it is a hand-off. */
      tries: z.int().nonnegative(),
    }),
    answer: z.discriminatedUnion('from', [
      z.strictObject({ from: z.literal('authenticator'), vault_entry_id: idSchema }),
      z.strictObject({ from: z.literal('mailbox'), sealed_code: z.base64(), origin: z.string() }),
      z.strictObject({ from: z.literal('wait'), again_at: timestampSchema }),
      z.strictObject({ from: z.literal('nobody'), reason: handOffReasonSchema }),
    ]),
    waits_ms: 60_000,
  },
  /** A code was typed and the page took it. Never the code. */
  code_entered: {
    args: z.strictObject({
      ...ofSession,
      origin: z.string(),
      source: z.enum(['authenticator', 'mailbox_rule']),
      at: timestampSchema,
    }),
    answer: nothing,
  },
  /** The account is signed in on these sites, after the broker typed a password or found the cookies good. */
  signed_in: {
    args: z.strictObject({
      ...ofSession,
      origins: z.array(z.string()).max(50),
      /** When the site's own cookies say that the sign-in lapses. Null: it sets no date. */
      sign_in_ends_at: timestampSchema.nullable(),
    }),
    answer: nothing,
  },
  /** The broker ends it by itself. The platform makes it `closing` and asks `session_close`. */
  ending: {
    args: z.strictObject({
      ...ofSession,
      /** `challenge`: the site asked whether a person is there, at a visit that nobody waits for. */
      why: z.enum(['goal_met', 'no_progress', 'deadline', 'budget', 'challenge']),
      detail: z.string().max(1000).default(''),
    }),
    answer: nothing,
  },
  /**
   * Before the copy takes the place of the profile. Yes only while no other session has written since it was
   * copied, or when a sign-in was completed in this one. `revision` is the number of what is written.
   */
  profile_save: {
    args: z.strictObject({ ...ofSession, profile_id: idSchema, signed_in_here: z.boolean() }),
    answer: z.discriminatedUnion('may', [
      z.strictObject({ may: z.literal(true), revision: z.int().positive() }),
      z.strictObject({ may: z.literal(false), why: z.string() }),
    ]),
  },
  /** The cloud alone: where to put the film. A runner keeps its own. */
  recording_upload: {
    args: z.strictObject({
      ...ofSession,
      recording_id: idSchema,
      content_type: z.enum(['video/webm', 'video/mp4', 'application/zip']),
      size_bytes: z.int().positive(),
    }),
    answer: z.strictObject({ link: z.url(), expires_at: timestampSchema }),
  },
  /**
   * The cloud alone: a take of a capture is made. Where to put it, or why nobody wants it any more. `was_open`: the
   * session closes, and nothing but that ended the take. It counts only where the session ends as finished.
   */
  capture_upload: {
    args: z.strictObject({
      ...ofSession,
      file_id: idSchema,
      content_type: z.enum(['image/png', 'video/mp4']),
      size_bytes: z.int().positive(),
      was_open: z.boolean(),
    }),
    answer: z.discriminatedUnion('may', [
      z.strictObject({ may: z.literal(true), link: z.url(), expires_at: timestampSchema }),
      z.strictObject({ may: z.literal(false), why: z.string() }),
    ]),
  },
  /** The take lies in the file store. Said before `closed`, so that a file is ready before its session is over. */
  capture_stored: {
    args: z.strictObject({ ...ofSession, file_id: idSchema, size_bytes: z.int().positive() }),
    answer: nothing,
  },
  /** It is over: the profile is written back, or was refused, and the browser is gone. The lock is released. */
  closed: {
    args: z.strictObject({
      ...ofSession,
      /** The cookies changed and could not be written back. */
      profile_lost: z.boolean(),
      /** Null: there is no film. */
      recording: z
        .strictObject({
          recording_id: idSchema,
          content_type: z.string().max(100),
          size_bytes: z.int().nonnegative(),
          duration_ms: z.int().nonnegative(),
          ended_at: timestampSchema,
        })
        .nullable(),
    }),
    answer: nothing,
  },
  /** One picture of a live view. The next one is sent only when this is answered, so a slow line drops them. */
  live_frame: {
    args: pictureSchema.extend({ live_id: idSchema, ...ofSession, n: z.int().positive() }),
    answer: z.strictObject({ goes_on: z.boolean() }),
    waits_ms: 10_000,
  },
  /** A runner took a release, or went back. */
  updated: { args: updateResultSchema, answer: nothing },
} as const satisfies Asks;

export type ApiAsks = typeof apiAsks;
export type ApiAskName = keyof ApiAsks;
