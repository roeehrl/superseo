/**
 * Who this machine is: three keys that are made here and never leave, and what the platform called it (24 section
 * 11). One proves the dial-in, one opens what is sealed to the machine, and one is what the keys of its profiles
 * are made of. They lie on a volume of their own, so that a copy of the data alone is of no use to anyone.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import {
  type KeyPair,
  newIdentityKey,
  newSealingKey,
  publicHalf,
  rawKeySchema,
} from '@superseo/browser-protocol';
import { z } from 'zod';
import { empty, writeWhole } from './files.ts';

const keySchema = z
  .base64()
  .transform((text) => new Uint8Array(Buffer.from(text, 'base64')))
  .refine((key) => key.length === 32, { error: 'A key has 32 bytes' });
const known = { id: idSchema, org_id: idSchema, label: z.string() };
const fileSchema = z.strictObject({
  version: z.literal(1),
  identity: keySchema,
  sealing: keySchema,
  profiles: keySchema,
  /** Null: the keys were made, and the platform has not taken them yet. */
  runner: z
    .strictObject({
      ...known,
      enrolled_at: timestampSchema,
      /** Whose passes it takes, as the platform named them when the code of the person was good. */
      pass_keys: z.array(z.strictObject({ id: z.string(), public_key: rawKeySchema })).min(1),
    })
    .nullable(),
});
export type EnrolledAs = NonNullable<z.output<typeof fileSchema>['runner']>;

export interface Identity {
  readonly identity: KeyPair;
  readonly sealing: KeyPair;
  /** 32 bytes that the keys of the profiles on this machine are made of. */
  readonly profiles: Uint8Array;
  readonly runner: EnrolledAs | null;
}

export class IdentityError extends Error {
  constructor(file: string) {
    super(
      `${file} cannot be read as the keys of a runner. Put it back from a backup, or enrol the machine again.`,
    );
    this.name = 'IdentityError';
  }
}

export function createIdentityStore(folder: string) {
  const file = join(folder, 'identity.json');
  const inBase64 = (key: Uint8Array) => Buffer.from(key).toString('base64');
  async function write(one: Identity): Promise<Identity> {
    const content: z.input<typeof fileSchema> = {
      version: 1,
      identity: inBase64(one.identity.private_key),
      sealing: inBase64(one.sealing.private_key),
      profiles: inBase64(one.profiles),
      runner: one.runner,
    };
    await writeWhole(file, `${JSON.stringify(content, null, 2)}\n`);
    return one;
  }
  function read(): Identity | null {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new IdentityError(file);
    }
    try {
      const { identity, sealing, profiles, runner } = fileSchema.parse(JSON.parse(text));
      const pair = (curve: 'ed25519' | 'x25519', private_key: Uint8Array) => ({
        private_key,
        public_key: publicHalf(curve, private_key),
      });
      return { identity: pair('ed25519', identity), sealing: pair('x25519', sealing), profiles, runner };
    } catch {
      // What was wrong with it would name a part of a key.
      throw new IdentityError(file);
    }
  }
  return {
    read,
    /** New keys, on the disk before anybody hears of them: a machine that lost them would be a stranger again. */
    make: () =>
      write({
        identity: newIdentityKey(),
        sealing: newSealingKey(),
        profiles: randomBytes(32),
        runner: null,
      }),
    enrolled: (one: Identity, runner: EnrolledAs) => write({ ...one, runner }),
    forget: () => empty(folder),
  };
}
export type IdentityStore = ReturnType<typeof createIdentityStore>;
