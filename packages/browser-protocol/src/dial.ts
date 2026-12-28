/**
 * The dial-in of a runner and of the cloud broker. The machine opens the socket, always outwards, and the
 * server speaks first (chapter 24 section 11):
 *
 *   server   challenge  { v, nonce, at }
 *   machine  enroll     once, with the one-time code that was typed on it: a runner alone
 *            hello      at every later dial-in
 *   server   welcome    from here on both sides ask and answer (peer.ts)
 *            refused    and the socket is closed with a code of `closeCodes`
 *
 * `enroll` and `hello` carry their body as text and a signature over that text and the challenge. So a
 * recording of one dial-in opens no second one, and what the machine says of itself cannot be changed on the way.
 */
import { idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { type Dialer, protocolVersion } from './constants.ts';
import { isSignedBy, type KeyPair, rawKeySchema, signText } from './keys.ts';
import { passKeySchema } from './pass-keys.ts';

/** Numbers and short words about the machine: free memory, load, sessions. Never a path, a name or a page. */
export const healthSchema = z
  .record(z.string().regex(/^[a-z0-9_]{1,40}$/), z.union([z.number(), z.boolean(), z.string().max(100)]))
  .refine((health) => Object.keys(health).length <= 30, { error: 'At most 30 values' });
export type MachineHealth = z.infer<typeof healthSchema>;

/**
 * Why a release does not run on the machine. The first two mean that somebody offered one that the owner of the
 * release keys did not sign (24 section 16, "A false runner release").
 */
export const updateReasonSchema = z.enum([
  'bad_signature',
  'unknown_key',
  /** It is no release at all, or names no image for this machine. */
  'malformed',
  'older',
  'not_fetched',
  'did_not_start',
]);
export type UpdateReason = z.output<typeof updateReasonSchema>;

/** The last time it took a new release, or tried to (25 section 6). */
export const updateResultSchema = z.strictObject({
  version: z.string().max(50),
  at: timestampSchema,
  /** False: the release before it runs, and `reason` says why. */
  stayed: z.boolean(),
  took_seconds: z.int().nonnegative(),
  back_to: z.string().max(50).nullable(),
  /** Null: it stayed, or an updater that is older than this field did not say. */
  reason: updateReasonSchema.nullable().default(null),
});
export type UpdateResult = z.output<typeof updateResultSchema>;

/**
 * How many sessions the place takes at once, and whether it takes any: one that is told to stop finishes those it
 * has and begins none. The platform places by both, so that a session waits in its queue and not at the door.
 */
export const roomFields = {
  /** Null: a machine that did not say. */
  sessions_most: z.int().positive().nullable().default(null),
  is_draining: z.boolean().default(false),
};

/** What runs on the machine, as its own check of the release found it. */
export const aboutSchema = z.strictObject({
  image_kind: z.enum(['container', 'vm']),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,30})?$/),
  release_digest: z.string().max(200).nullable(),
  release_key_id: z.string().max(200).nullable(),
  signature_ok: z.boolean().nullable(),
  installed_at: timestampSchema.nullable(),
  last_update: updateResultSchema.nullable().default(null),
  health: healthSchema.default({}),
  ...roomFields,
});
export type MachineAbout = z.output<typeof aboutSchema>;

/** A session that the machine still has, or that ended while nobody listened. */
export const heldSessionSchema = z.strictObject({
  session_id: idSchema,
  org_id: idSchema,
  /** `crashed`: the browser is gone, and the profile was not written back. */
  state: z.enum(['live', 'crashed']),
  /** The site may have changed the sign-in since the profile was copied, and that is lost with a crash. */
  cookies_changed: z.boolean(),
});
export type HeldSession = z.output<typeof heldSessionSchema>;

/** What lies on the machine. The server answers with what it has to delete. */
export const holdsSchema = z.strictObject({
  profile_ids: z.array(idSchema).max(10_000).default([]),
  vault_entry_ids: z.array(idSchema).max(10_000).default([]),
  recording_ids: z.array(idSchema).max(50_000).default([]),
});
export type Holds = z.output<typeof holdsSchema>;

const identity = {
  v: z.literal(protocolVersion),
  public_key: rawKeySchema,
  sealing_key: rawKeySchema,
  about: aboutSchema,
};
export const enrollBodySchema = z.strictObject({
  kind: z.literal('enroll'),
  ...identity,
  /** As the person typed it. The server reads small letters and spaces too. */
  code: z.string().min(8).max(40),
});
export const helloBodySchema = z.strictObject({
  kind: z.literal('hello'),
  ...identity,
  sessions: z.array(heldSessionSchema).max(100).default([]),
  holds: holdsSchema.default({ profile_ids: [], vault_entry_ids: [], recording_ids: [] }),
});
export const dialBodySchema = z.discriminatedUnion('kind', [enrollBodySchema, helloBodySchema]);
export type DialBody = z.output<typeof dialBodySchema>;

export const challengeSchema = z.strictObject({
  t: z.literal('challenge'),
  v: z.int().positive(),
  nonce: z.string().min(20),
  at: timestampSchema,
});
export const dialInSchema = z.strictObject({
  t: z.literal('dial_in'),
  /** The JSON text of a `DialBody`, byte for byte as it was signed. */
  body: z.string(),
  proof: z.base64(),
});

/** What the machine deletes now: it was removed, or reset, while the machine was off. */
export const forgetSchema = holdsSchema;

export const releaseOfferSchema = z.strictObject({
  version: z.string(),
  /** By the name of the part, such as `runner`: the digest that the signature is over. */
  images: z.record(z.string(), z.string()),
  signature: z.string(),
  signing_key_id: z.string(),
});
export type ReleaseOffer = z.output<typeof releaseOfferSchema>;

export const welcomeSchema = z.strictObject({
  t: z.literal('welcome'),
  v: z.literal(protocolVersion),
  /** Null for the cloud broker, which serves every organization. */
  runner: z.strictObject({ id: idSchema, org_id: idSchema, label: z.string() }).nullable(),
  /** The public keys that the passes of sessions are signed with today. The machine trusts none by this alone. */
  pass_keys: z.array(passKeySchema),
  forget: forgetSchema,
  /** Sessions that the platform has ended meanwhile. They are closed, with their profile written back. */
  close_sessions: z.array(idSchema),
  /** The release to change to, by the runner's channel. Null: it has it, or it is pinned. */
  update: releaseOfferSchema.nullable(),
  now: timestampSchema,
});
export type Welcome = z.output<typeof welcomeSchema>;

export const refusedSchema = z.strictObject({
  t: z.literal('refused'),
  reason: z.enum([
    'version',
    'malformed',
    'bad_proof',
    'code_unknown',
    'code_expired',
    /** The plan of the organization has room for no more runners. */
    'no_room',
    'key_taken',
    'unknown_key',
    /** The key that opens secrets is not the one that was enrolled. A new one is a new enrolment. */
    'sealing_key_changed',
    'revoked',
    'not_configured',
  ]),
  /** For the person at the machine. */
  detail: z.string(),
});
export type DialRefused = z.output<typeof refusedSchema>;

const signedText = (dialer: Dialer, nonce: string, body: string) =>
  `superseo browser dial-in ${protocolVersion}\n${dialer}\n${nonce}\n${body}`;

/** The machine's answer to the challenge. */
export function dialIn(
  dialer: Dialer,
  nonce: string,
  key: Pick<KeyPair, 'private_key'>,
  body: z.input<typeof dialBodySchema>,
): string {
  const text = JSON.stringify(dialBodySchema.parse(body));
  const message: z.input<typeof dialInSchema> = {
    t: 'dial_in',
    body: text,
    proof: signText(key.private_key, signedText(dialer, nonce, text)),
  };
  return JSON.stringify(message);
}

/** What the machine said, when it was signed with the key that it names, for this challenge and this path. */
export function readDialIn(
  dialer: Dialer,
  nonce: string,
  text: string,
): { ok: true; body: DialBody } | { ok: false; reason: DialRefused['reason']; detail: string } {
  let sent: z.output<typeof dialInSchema>;
  let said: unknown;
  try {
    sent = dialInSchema.parse(JSON.parse(text));
    said = JSON.parse(sent.body);
  } catch {
    return { ok: false, reason: 'malformed', detail: 'This is no dial-in of a runner.' };
  }
  const version = z.object({ v: z.unknown() }).safeParse(said);
  if (version.success && version.data.v !== protocolVersion) {
    return {
      ok: false,
      reason: 'version',
      detail: `The platform speaks version ${protocolVersion} of the protocol. Update this program.`,
    };
  }
  const body = dialBodySchema.safeParse(said);
  if (!body.success) {
    const at = body.error.issues[0]?.path.join('.') ?? '';
    return { ok: false, reason: 'malformed', detail: `The dial-in is wrong at ${at || 'its beginning'}.` };
  }
  const key = Buffer.from(body.data.public_key, 'base64');
  if (!isSignedBy(key, signedText(dialer, nonce, sent.body), sent.proof)) {
    return { ok: false, reason: 'bad_proof', detail: 'The signature does not fit the key.' };
  }
  return { ok: true, body: body.data };
}
