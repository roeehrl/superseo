/** Shapes that the messages of both directions share. */
import { browserActionSchema } from '@superseo/api-contract/ops/main/browser';
import { idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';

export const nothing = z.strictObject({});
export const ofSession = { session_id: idSchema };

/** One question and its answer. `waits_ms`: how long the asker waits. Left out: `timing.answer_ms`. */
export interface Ask {
  readonly args: z.ZodType;
  readonly answer: z.ZodType;
  readonly waits_ms?: number;
}
export type Asks = Readonly<Record<string, Ask>>;

/** Why a question was not answered with what it asks for. */
export const faultSchema = z.strictObject({
  code: z.enum([
    /** The one who was asked has no such session, or it is over. */
    'no_session',
    /** Not in this state: a person has the keyboard, a secret is being filled in. */
    'state',
    /** The place has no room yet, or the session has used up its actions. */
    'limit',
    /** Outside the allow-list or the approved payload. Nothing was done. */
    'blocked',
    /** The pass, or a site outside the runner's own list. */
    'pass_refused',
    /** The profile's file is gone or does not open. */
    'profile_not_opened',
    'browser_not_started',
    /** The page did not answer. Nothing says whether the step was done. */
    'page_dead',
    /** The message is none of the protocol. */
    'invalid',
    'failed',
  ]),
  /** In plain words, for the one who reads the refusal. Never a secret and never text of a page. */
  message: z.string().max(1000),
  retry_at: timestampSchema.nullable().default(null),
});
export type Fault = z.output<typeof faultSchema>;

/** Throw it in a handler, and the other side gets it as its answer. */
export class FaultError extends Error {
  readonly fault: Fault;

  constructor(code: Fault['code'], message: string, retryAt: Date | null = null) {
    super(message);
    this.name = 'FaultError';
    this.fault = { code, message, retry_at: retryAt?.toISOString() ?? null };
  }
}

/**
 * One line of the action log, as the broker writes it. `n` counts from 1 in the session. The same `n` sent
 * again takes the place of the line before it: that is how a line written before a write learns its end.
 */
export const actionLineSchema = browserActionSchema.omit({ cost_micros: true }).extend({
  /** The name of the element as the page gives it. Null for a step with none, and for every secret. */
  element: z.string().max(500).nullable().default(null),
  /** The key of the write that it did, so that the same one is never done again. */
  once: z.string().nullable().default(null),
});
export type SentActionLine = z.output<typeof actionLineSchema>;

/** One picture of the page. */
export const pictureSchema = z.strictObject({
  url: z.string(),
  at: timestampSchema,
  width: z.int().positive(),
  height: z.int().positive(),
  content_type: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  base64: z.base64(),
});
export type Picture = z.output<typeof pictureSchema>;

export const handOffReasonSchema = z.enum([
  'sign_in',
  'sms_code',
  'captcha',
  'device_approval',
  'passkey',
  'code_without_source',
  'code_refused',
  'outside_payload',
]);
export type HandOffReason = z.infer<typeof handOffReasonSchema>;

export const vaultKindSchema = z.enum(['password', 'totp_seed']);
export const codeSourceSchema = z.enum(['none', 'authenticator', 'mailbox_rule', 'both']);
