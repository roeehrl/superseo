/**
 * The cloud's place (24 section 8): the profiles are encrypted files on a volume that no other container mounts.
 * The key of each comes with the session, sealed to this broker, and so do the entries of the vault. Films go to
 * the platform's file store.
 */
import { readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { openBox as openVaultBox, readSealingKey } from '@superseo/api/secrets/broker';
import { FaultError, type KeyPair, openBox, type PinnedPassKey } from '@superseo/browser-protocol';
import type { Log } from '../log.ts';
import type { Place } from './place.ts';

const profileNames = /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/;
const ending = '.profile';
/** The protocol takes no more at once. The next dial-in goes on where this one ended. */
const holdsMost = 10_000;

export function createCloudPlace(options: {
  readonly identity: KeyPair;
  readonly sealing: KeyPair;
  /** From BROKER_PASS_KEYS. */
  readonly pass_keys: readonly PinnedPassKey[];
  /** The mount of the volume `profiles`. */
  readonly profiles: string;
  readonly release: string;
  readonly log: Log;
}): Place {
  const { identity, sealing, pass_keys, profiles, release, log } = options;
  const opening = readSealingKey(sealing.private_key);
  const notHere = () => {
    throw new FaultError('state', 'The cloud broker keeps no vault, no recording and no release of its own');
  };
  let toldFrom = 0;
  /** The profiles on the volume, as `<organization>/<profile>`. */
  function stored(): string[] {
    let names: string[];
    try {
      names = readdirSync(profiles, { recursive: true, encoding: 'utf8' });
    } catch {
      return [];
    }
    return names
      .filter((name) => name.endsWith(ending))
      .map((name) => name.slice(0, -ending.length))
      .filter((name) => profileNames.test(name));
  }
  const idOf = (name: string) => name.slice(name.indexOf('/') + 1);
  async function remove(ids: readonly string[]): Promise<void> {
    const gone = stored().filter((name) => ids.includes(idOf(name)));
    await Promise.all(gone.map((name) => rm(join(profiles, `${name}${ending}`), { force: true })));
    if (gone.length > 0) log.info({ count: gone.length }, 'Deleted profiles that the platform has reset');
  }
  return {
    dialer: 'broker',
    identity,
    sealing_key: sealing.public_key,
    pass_keys,
    about: () => ({
      image_kind: 'container',
      // A release has the name of its build. A program that is started by hand has none.
      version: /^\d+\.\d+\.\d+/.test(release) ? release : '0.0.0',
      release_digest: null,
      release_key_id: null,
      signature_ok: null,
      installed_at: null,
      last_update: null,
    }),
    holds() {
      const all = stored().map(idOf);
      const profile_ids = all.slice(toldFrom, toldFrom + holdsMost);
      toldFrom = toldFrom + holdsMost < all.length ? toldFrom + holdsMost : 0;
      return { profile_ids, vault_entry_ids: [], recording_ids: [] };
    },
    audience: () => 'cloud',
    sites: () => null,
    welcomed({ forget }) {
      void remove(forget.profile_ids).catch((error: unknown) =>
        log.error({ error }, 'A profile that was reset was not deleted'),
      );
    },
    profile({ profile }) {
      if (profile === null) return null;
      const { id, file } = profile;
      if (file === null || !profileNames.test(file.name)) {
        throw new FaultError('profile_not_opened', 'The profile has no file in the cloud');
      }
      return {
        path: join(profiles, `${file.name}${ending}`),
        key: () => openBox([sealing.private_key], file.sealed_key, { purpose: 'profile_key', id }),
      };
    },
    vault: ({ org_id, profile, sign_in }) =>
      profile === null
        ? []
        : sign_in.vault.map(({ id, kind, origin, sealed }) => ({
            id,
            kind,
            origin,
            open: async () =>
              openVaultBox(await opening, Buffer.from(sealed, 'base64'), {
                org_id,
                account_id: profile.account_id,
                kind,
                origin,
              }),
          })),
    mailedCode: (sealed, session_id) =>
      openBox([sealing.private_key], sealed, { purpose: 'mailed_code', id: session_id }).toString('utf8'),
    keepFilm: (_film, upload) => upload(),
    own: {
      recording_read: notHere,
      vault_set: notHere,
      vault_remove: notHere,
      async profile_reset({ profile_id }) {
        await remove([profile_id]);
        return {};
      },
      recording_delete: notHere,
      update: notHere,
      revoked: () => ({}),
    },
  };
}
