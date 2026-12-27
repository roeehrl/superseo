/**
 * The public halves of the keys that sign the releases of the runner. Chapter 24 sections 8 and 11: the private
 * key is on a hardware token of the platform's owner and never on a server, so what is kept here can only check.
 * There are two at most, the one in use and the one that takes over from it, as in the image of a runner.
 */
import { createHash } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import { releaseKeyIdSchema, signedKeyText } from '@superseo/api-contract/ops/admin/release';
import { isSignedBy } from '@superseo/browser-protocol';
import { json, type Trx } from '@superseo/db';
import { z } from 'zod';
import type { WriteContext } from '../../context.ts';
import { readSetting, writeSetting } from './settings.ts';

export const releaseKeysKey = 'runner.release_keys';
const kept = 2;

const keySchema = z.strictObject({
  id: releaseKeyIdSchema,
  public_key: z.base64(),
  added_at: z.iso.datetime(),
  /** The key that vouched for it. Null: the first one. */
  signed_by: z.string().nullable(),
});
const keysSchema = z.strictObject({ keys: z.array(keySchema).max(kept) });
export type ReleaseKey = z.output<typeof keySchema>;

const raw = (key: { readonly public_key: string }) => Buffer.from(key.public_key, 'base64');

export const keyFingerprint = (key: { readonly public_key: string }): string =>
  `sha256:${createHash('sha256').update(raw(key)).digest('hex')}`;

/** The keys that a release may be signed with, the newest first. */
export async function readReleaseKeys(trx: Trx): Promise<ReleaseKey[]> {
  return keysSchema.parse((await readSetting(trx, releaseKeysKey))?.value ?? { keys: [] }).keys;
}

export const writeReleaseKeys = (ctx: WriteContext, keys: readonly ReleaseKey[]): Promise<string> =>
  writeSetting(ctx, releaseKeysKey, json({ keys: keys.map((key) => ({ ...key })) }));

export interface NewKey {
  readonly public_key: string;
  readonly signed_by?: { readonly signing_key_id: string; readonly signature: string } | undefined;
}

/** The keys with a new one before them. The first of all is taken as it comes, and every later one is vouched for. */
export function withNewKey(known: readonly ReleaseKey[], id: string, given: NewKey, now: Date): ReleaseKey[] {
  const same = known.find((key) => key.id === id);
  if (same !== undefined) {
    if (same.public_key === given.public_key) return [...known];
    throw refuse.invalid('signing_key_id', `The key ${id} is known with another public half.`);
  }
  const added = { id, public_key: given.public_key, added_at: now.toISOString() };
  if (known.length === 0) return [{ ...added, signed_by: null }];
  const voucher = known.find((key) => key.id === given.signed_by?.signing_key_id);
  if (given.signed_by === undefined || voucher === undefined) {
    throw refuse.guardrail(
      'signature',
      `The key ${id} is new. Sign it with one that is known: ${known.map((key) => key.id).join(' or ')}.`,
    );
  }
  if (
    !isSignedBy(raw(voucher), signedKeyText({ id, public_key: given.public_key }), given.signed_by.signature)
  ) {
    throw refuse.guardrail('signature', `The signature of ${voucher.id} over the new key does not check.`);
  }
  return [{ ...added, signed_by: voucher.id }, ...known].slice(0, kept);
}

/** A release whose signature does not check is not offered. */
export function checkSignature(
  keys: readonly ReleaseKey[],
  signed: { readonly signing_key_id: string; readonly signature: string; readonly text: string },
): ReleaseKey {
  const key = keys.find(({ id }) => id === signed.signing_key_id);
  if (key === undefined) {
    throw refuse.guardrail(
      'signature',
      keys.length === 0
        ? 'No signing key is known yet. Give the public half of this one as `new_key`.'
        : `The key ${signed.signing_key_id} is not known. Known: ${keys.map(({ id }) => id).join(', ')}.`,
    );
  }
  if (!isSignedBy(raw(key), signed.text, signed.signature)) {
    throw refuse.guardrail(
      'signature',
      `The signature does not check with the key ${key.id} for this version and these images.`,
    );
  }
  return key;
}
