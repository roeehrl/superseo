/**
 * Which keys a machine believes the passes of its sessions by. A runner has them from its enrolment and the cloud
 * broker from its configuration, and never from the line alone: whoever answers the line could name a key of
 * their own (24 section 11, "Each session"). When the platform changes its key, the one before it is valid for a
 * while too (24 section 8), and vouches for the new one with a signature.
 */
import { z } from 'zod';
import { isSignedBy, rawKeySchema, signText } from './keys.ts';

export const passKeySchema = z.strictObject({
  id: z.string(),
  public_key: rawKeySchema,
  /** The signatures of the other valid keys over this one, `passKeyText`. */
  vouched_by: z
    .array(z.strictObject({ public_key: rawKeySchema, signature: z.base64() }))
    .max(5)
    .default([]),
});
export type OfferedPassKey = z.output<typeof passKeySchema>;
export type PinnedPassKey = Pick<OfferedPassKey, 'id' | 'public_key'>;

/** What the key before it signs. The platform signs it with the private half of each other key that is valid. */
export const passKeyText = (publicKey: string): string => `superseo pass key 1\n${publicKey}`;

/** `vouched_by` of one key, by the private halves of the others. */
export const vouchFor = (
  publicKey: string,
  others: readonly { readonly public_key: string; readonly private_key: Uint8Array }[],
): OfferedPassKey['vouched_by'] =>
  others.map(({ public_key, private_key }) => ({
    public_key,
    signature: signText(private_key, passKeyText(publicKey)),
  }));

/**
 * What the machine trusts from now on, and what it was offered and does not. Keys that the platform no longer
 * names are dropped, but never the last ones: an offer in which nothing is known changes nothing.
 */
export function trustPassKeys(
  pinned: readonly PinnedPassKey[],
  offered: readonly OfferedPassKey[],
): { readonly trusted: readonly PinnedPassKey[]; readonly unknown: readonly PinnedPassKey[] } {
  const known = new Set(pinned.map(({ public_key }) => public_key));
  const isKnown = ({ public_key, vouched_by }: OfferedPassKey) =>
    known.has(public_key) ||
    vouched_by.some(
      (by) =>
        known.has(by.public_key) &&
        isSignedBy(Buffer.from(by.public_key, 'base64'), passKeyText(public_key), by.signature),
    );
  const plain = ({ id, public_key }: OfferedPassKey) => ({ id, public_key });
  const trusted = offered.filter(isKnown).map(plain);
  const unknown = offered.filter((key) => !isKnown(key)).map(plain);
  return { trusted: trusted.length > 0 ? trusted : pinned, unknown };
}
