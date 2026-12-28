/**
 * The vault of the machine (24 sections 8 and 10.1): passwords and authenticator secrets, each in the box that the
 * person's page sealed to this machine's key. The platform passed the box on and has kept only its label. A box is
 * opened at the moment of typing, and once when it comes, so that one that is of no use is refused while the person
 * still stands before the field.
 */
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { openBox, readAuthenticatorSecret, readSealingKey } from '@superseo/api/secrets/broker';
import { brokerAsks, FaultError, readSignIn } from '@superseo/browser-protocol';
import type { z } from 'zod';
import type { VaultEntry } from '../place/place.ts';
import { idsIn, writeWhole } from './files.ts';

const entrySchema = brokerAsks.vault_set.args;
type Kept = z.output<typeof entrySchema>;
const ending = '.box';

export function createVault(options: {
  readonly folder: string;
  readonly org_id: string;
  readonly sealing_key: Uint8Array;
}) {
  const { folder, org_id } = options;
  const pair = readSealingKey(options.sealing_key);
  const fileOf = (id: string) => join(folder, `${id}${ending}`);
  const open = async ({ account_id, entry_kind: kind, origin, sealed }: Kept) =>
    openBox(await pair, Buffer.from(sealed, 'base64'), { org_id, account_id, kind, origin });
  const read = (id: string): Kept | null => {
    try {
      return entrySchema.parse(JSON.parse(readFileSync(fileOf(id), 'utf8')));
    } catch {
      return null;
    }
  };
  const remove = (id: string) => rm(fileOf(id), { force: true });

  async function set(entry: Kept): Promise<Record<string, never>> {
    let value: string;
    try {
      value = await open(entry);
      if (entry.entry_kind === 'password') readSignIn(value);
    } catch {
      throw new FaultError('invalid', 'The secret does not open on this machine. Enter it again.');
    }
    if (entry.entry_kind === 'totp_seed') {
      try {
        readAuthenticatorSecret(value);
      } catch {
        throw new FaultError('invalid', 'This is not an authenticator secret. Copy it from the site again.');
      }
    }
    await writeWhole(fileOf(entry.vault_entry_id), `${JSON.stringify(entry)}\n`);
    return {};
  }
  return {
    ids: () => idsIn(folder, ending),
    set,
    remove,
    /** The entries of one account. Each is read again when it is opened: it may have been removed meanwhile. */
    of(account_id: string): VaultEntry[] {
      return idsIn(folder, ending).flatMap((id) => {
        const entry = read(id);
        if (entry === null || entry.account_id !== account_id) return [];
        return [
          {
            id,
            kind: entry.entry_kind,
            origin: entry.origin,
            async open() {
              const now = read(id);
              if (now === null) throw new Error('The entry was removed');
              return open(now);
            },
          },
        ];
      });
    },
  };
}
export type Vault = ReturnType<typeof createVault>;
