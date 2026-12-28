/**
 * The live view between a person's page and the main server: `GET /v1/browser-sessions/<id>/live`. A plain
 * GET with the person's session answers a pass, and the same address opened as a WebSocket with `?pass=` and
 * the subprotocol takes it, once. Chapter 24 section 10, chapter 01 section 8.
 */
import { idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { recordingPieceBytes } from './constants.ts';
import { pictureSchema } from './shared.ts';

/** A place on the picture, from 0 to 1 of its width and height, so that the size it is shown in is no matter. */
const share = z.number().min(0).max(1);
const point = { x: share, y: share };
const held = z
  .array(z.enum(['alt', 'control', 'meta', 'shift']))
  .max(4)
  .default([]);

/** One movement of the person's hands. It goes to the focused page and is kept nowhere. */
export const liveInputSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('move'), ...point }),
  z.strictObject({
    kind: z.literal('button'),
    is_down: z.boolean(),
    button: z.enum(['left', 'middle', 'right']),
    clicks: z.int().min(1).max(3).default(1),
    ...point,
    held,
  }),
  z.strictObject({ kind: z.literal('wheel'), ...point, dx: z.number(), dy: z.number() }),
  /** A key by its name of the browser standard: `Enter`, `a`, `ArrowDown`. */
  z.strictObject({ kind: z.literal('key'), is_down: z.boolean(), key: z.string().min(1).max(30), held }),
  /** What a phone's keyboard, a paste or the field for a code gives. It is typed as key presses. */
  z.strictObject({ kind: z.literal('text'), text: z.string().min(1).max(5000) }),
  /** The buttons beside the picture. */
  z.strictObject({ kind: z.literal('go'), to: z.enum(['back', 'forward', 'reload']) }),
  z.strictObject({ kind: z.literal('tab'), tab: z.int().positive() }),
]);
export type LiveInput = z.output<typeof liveInputSchema>;

/** `watch`: the session as it runs. `replay`: the recording, also one that lies on a runner. */
export const liveModeSchema = z.enum(['watch', 'replay']);
export type LiveMode = z.infer<typeof liveModeSchema>;

/** The answer of the plain GET, `?mode=watch` or `?mode=replay`. */
export const livePassSchema = z.strictObject({
  pass: z.string(),
  expires_at: timestampSchema,
  mode: liveModeSchema,
  subprotocol: z.string(),
});

/** What the server sends to the page. */
export const toViewerSchema = z.discriminatedUnion('t', [
  z.strictObject({
    t: z.literal('state'),
    session_state: z.string(),
    /** Whose hands are on the keyboard now. */
    hands: z.enum(['agent', 'nobody', 'person']),
    /** This page may send `input`. */
    may_type: z.boolean(),
    handoff_id: idSchema.nullable(),
  }),
  pictureSchema.extend({ t: z.literal('frame'), n: z.int().positive() }),
  /** No pictures come: another person has the keyboard, or the broker is away for the moment. */
  z.strictObject({ t: z.literal('blank'), why: z.enum(['person_types', 'away', 'secret']) }),
  /** Replay: what the pieces after it are. */
  z.strictObject({ t: z.literal('film'), content_type: z.string(), size_bytes: z.int().nonnegative() }),
  z.strictObject({
    t: z.literal('piece'),
    offset: z.int().nonnegative(),
    base64: z.base64(),
    is_last: z.boolean(),
  }),
  /** The input was not taken. */
  z.strictObject({ t: z.literal('not_taken'), why: z.string() }),
  z.strictObject({
    t: z.literal('ended'),
    why: z.enum(['session_over', 'not_allowed', 'time_over', 'not_kept', 'away', 'server_restarts']),
  }),
]);
export type ToViewer = z.output<typeof toViewerSchema>;

/** What the page sends. */
export const fromViewerSchema = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('input'), events: z.array(liveInputSchema).min(1).max(100) }),
  /** The picture with this number is on the screen: the next one may come. */
  z.strictObject({ t: z.literal('shown'), n: z.int().positive() }),
  /** Replay: the next piece. */
  z.strictObject({
    t: z.literal('more'),
    offset: z.int().nonnegative(),
    bytes_most: z.int().positive().max(recordingPieceBytes).default(recordingPieceBytes),
  }),
]);
export type FromViewer = z.output<typeof fromViewerSchema>;
