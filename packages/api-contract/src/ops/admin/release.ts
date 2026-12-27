/** `release` of the admin registry: App releases and runner releases. Chapter 25 section 6, chapter 27 section 18. */
import { z } from 'zod';
import { runnerReleaseStateSchema } from '../../manifest/machines/runner_release.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { runnerVersionSchema } from './runner.ts';

export const releaseKindSchema = z.enum(['server', 'web', 'phone', 'runner']);
export type ReleaseKind = z.infer<typeof releaseKindSchema>;

/** The channels that a runner release is offered on. A pinned runner follows none. */
export const releaseChannelSchema = z.enum(['stable', 'early']);

const commitSchema = z.string().regex(/^[0-9a-f]{7,64}$/);
export const digestSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);

/* ------------------------------------------------------------------------ the signature of a runner release */

/**
 * What the owner signs on their own machine, with the Ed25519 key that is never on the server (24 sections 8 and
 * 11). `infra/runner/sign.sh` writes this text, the platform checks it before it offers the release, and the
 * runner checks it again before it installs. It names no channel: a release that goes from `early` to `stable`
 * is the same one, with the same signature.
 */
export const signedReleaseText = (release: {
  readonly version: string;
  /** Each image by its name, with its digest. */
  readonly images: Readonly<Record<string, string>>;
}): string =>
  [
    'superseo runner release 1',
    release.version,
    ...Object.entries(release.images)
      .map(([name, digest]) => `${name}=${digest}`)
      .sort(),
  ].join('\n');

/** What a release key signs to name the one that takes over from it. The key is its 32 bytes in base64. */
export const signedKeyText = (key: { readonly id: string; readonly public_key: string }): string =>
  ['superseo runner release key 1', key.id, key.public_key].join('\n');

const bytes = (length: number, what: string) =>
  z.base64().refine((text) => text.length === Math.ceil(length / 3) * 4 && !text.endsWith('==='), {
    error: `${what} has ${length} bytes, written in base64`,
  });
const signatureSchema = bytes(64, 'An Ed25519 signature');
export const releaseKeyIdSchema = z.string().regex(/^[0-9A-Za-z][0-9A-Za-z-]{0,39}$/);

const newKeySchema = z.strictObject({
  public_key: bytes(32, 'An Ed25519 public key'),
  /** By a key that the platform knows, over `signedKeyText`. Left out for the very first key. */
  signed_by: z.strictObject({ signing_key_id: releaseKeyIdSchema, signature: signatureSchema }).optional(),
});

/* ------------------------------------------------------------------------------------------------ releases */

export const releaseSchema = z.strictObject({
  id: idSchema,
  kind: releaseKindSchema,
  version: z.string(),
  commit_sha: z.string(),
  images: z.array(z.strictObject({ name: z.string(), digest: z.string() })),
  /** The migrations it ran. */
  migrations: z.array(z.string()),
  /** What it changed, in the words of whoever released it. */
  notes: z.string(),
  /** It put the images of an earlier release back. */
  is_rollback: z.boolean(),
  /**
   * `live`: the newest of its kind. `rolled_back`: the one after it put an earlier release back. A release of the
   * runner is `offered` or `withdrawn`.
   */
  standing: z.enum(['live', 'earlier', 'rolled_back', ...runnerReleaseStateSchema.options]),
  released_at: timestampSchema,
  released_by: z.string().nullable(),
  /** Null for a release of the servers or of an app. */
  runner: z
    .strictObject({
      channel: z.string(),
      signing_key_id: z.string().nullable(),
      /** How many enrolled runners run it. */
      runners: z.int().nonnegative(),
      withdrawn_at: timestampSchema.nullable(),
      withdrawn_by: z.string().nullable(),
    })
    .nullable(),
});

export default adminContracts('release', {
  'release.list': operation({
    input: z.strictObject({
      ...pageFields,
      kinds: z.array(releaseKindSchema).min(1).optional(),
      /** Only those from this moment on. */
      since: timestampSchema.optional(),
    }),
    output: pageOf(releaseSchema).extend({
      /** What runs now: the newest of each kind, and of the runner the newest that is offered on `stable`. */
      live: z.array(
        z.strictObject({
          id: idSchema,
          kind: releaseKindSchema,
          version: z.string(),
          released_at: timestampSchema,
        }),
      ),
    }),
    show: { result: { screen: 'AdminRecords', params: { part: 'releases' } } },
  }),

  'release.get': operation({
    input: z.strictObject({ release_id: idSchema }),
    output: releaseSchema.extend({
      /** Over the digest of a runner release, made off the server. */
      signature: z.string().nullable(),
      /** The release of the same kind that it took over from. For a runner release, on its channel. */
      previous: z
        .strictObject({
          id: idSchema,
          version: z.string(),
          commit_sha: z.string(),
          released_at: timestampSchema,
        })
        .nullable(),
    }),
    show: { result: { screen: 'AdminRecords', params: { part: 'releases' } } },
  }),

  'release.record': operation({
    /** A release of the runner is not recorded: it is offered, with its signature. */
    input: z
      .strictObject({
        kind: releaseKindSchema.exclude(['runner']),
        version: z.string().trim().min(1).max(100),
        commit_sha: commitSchema,
        /** Each image by its name, with its digest: `{ "app": "sha256:..." }`. */
        images: z.record(z.string().min(1).max(100), digestSchema).default({}),
        migrations: z.array(z.string().min(1).max(200)).max(1000).default([]),
        notes: z.string().trim().max(10_000).default(''),
        is_rollback: z.boolean().default(false),
        /**
         * For the servers: when the parity test passed on this commit (chapter 26 section 3). The screen Operations
         * shows it. Left out where whoever deploys does not know it.
         */
        parity_passed_at: timestampSchema.optional(),
      })
      .refine((input) => input.kind === 'server' || input.parity_passed_at === undefined, {
        path: ['parity_passed_at'],
        error: 'The parity test is of the servers',
      })
      .refine((input) => input.kind === 'phone' || Object.keys(input.images).length > 0, {
        path: ['images'],
        error: 'Name each image that was deployed, with its digest',
      }),
    output: releaseSchema,
    show: { result: { screen: 'AdminRecords', params: { part: 'releases' } } },
  }),

  'release.runner_publish': operation({
    input: z.strictObject({
      version: runnerVersionSchema,
      channel: releaseChannelSchema,
      commit_sha: commitSchema,
      /** Each image by its name, with its digest: `{ "container": "sha256:...", "vm": "sha256:..." }`. */
      images: z
        .record(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), digestSchema)
        .refine((images) => Object.keys(images).length > 0, { error: 'Name each image, with its digest' }),
      /** Over `signedReleaseText`. */
      signature: signatureSchema,
      signing_key_id: releaseKeyIdSchema,
      /** For the first release that a key signs: its public half. */
      new_key: newKeySchema.optional(),
      notes: z.string().trim().max(10_000).default(''),
    }),
    output: releaseSchema,
    show: { result: { screen: 'AdminRunners' } },
  }),

  'release.runner_withdraw': operation({
    input: z.strictObject({ release_id: idSchema, reason: typedReasonSchema.optional() }),
    output: releaseSchema,
    show: { result: { screen: 'AdminRunners' } },
  }),
});
