/**
 * A person's machine as the place of a broker (24 section 11). The profiles, the vault and the films are files here,
 * and none of them ever is in a message. The platform names them by their ids alone.
 */
import { hkdfSync } from 'node:crypto';
import { statfsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { type MachineAbout, openBox, type PinnedPassKey, type Welcome } from '@superseo/browser-protocol';
import type { Log } from '../log.ts';
import type { Measured, Place } from '../place/place.ts';
import { idsIn } from './files.ts';
import type { EnrolledAs, Identity } from './identity.ts';
import type { Recordings } from './recordings.ts';
import { sitesIn } from './sites.ts';
import type { PlatformClock, Watch } from './time.ts';
import type { Updates } from './updates.ts';
import type { Vault } from './vault.ts';

const ending = '.profile';
const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

export interface RunnerPlaceParts {
  readonly identity: Identity;
  readonly runner: EnrolledAs;
  readonly about: Omit<MachineAbout, Measured | 'last_update'>;
  /** The volume, and the folder with the person's list of sites. */
  readonly data: string;
  readonly config: string;
  readonly vault: Vault;
  readonly recordings: Recordings;
  readonly updates: Updates;
  readonly time: PlatformClock;
  readonly watch: Watch;
  readonly log: Log;
  /** Resolves when no session runs. */
  readonly quiet: () => Promise<void>;
  /** The platform took the dial-in: what it calls this machine now, and how far the clock jumped. */
  readonly onWelcome: (runner: NonNullable<Welcome['runner']>, jumped_ms: number) => void;
  readonly onPassKeys: (keys: readonly PinnedPassKey[]) => void;
  /** Deletes the keys and everything they open. */
  readonly wipe: () => Promise<void>;
}

export function createRunnerPlace(parts: RunnerPlaceParts): Place {
  const { identity, runner, vault, recordings, updates, time, log } = parts;
  const { sealing } = identity;
  const profiles = join(parts.data, 'profiles');
  const fileOf = (id: string) => join(profiles, `${id}${ending}`);
  const removeProfile = (id: string) => rm(fileOf(id), { force: true });

  async function forget({ profile_ids, vault_entry_ids, recording_ids }: Welcome['forget']): Promise<void> {
    await Promise.all([
      ...profile_ids.map(removeProfile),
      ...vault_entry_ids.map(vault.remove),
      ...recording_ids.map(recordings.remove),
    ]);
    const count = profile_ids.length + vault_entry_ids.length + recording_ids.length;
    if (count > 0) log.info({ count }, 'Deleted what the platform removed while this machine was off');
  }
  const freeOnDisk = () => {
    try {
      const { bavail, bsize } = statfsSync(parts.data);
      return bavail * bsize;
    } catch {
      return 0;
    }
  };

  return {
    dialer: 'runner',
    identity: identity.identity,
    sealing_key: sealing.public_key,
    pass_keys: runner.pass_keys,
    passKeysChanged: parts.onPassKeys,
    about: () => ({ ...parts.about, last_update: updates.about() }),
    // Counts and numbers. Which sites these are is for the person at the machine alone.
    health() {
      const { hosts, wrong } = sitesIn(parts.config);
      return {
        sites: hosts.length,
        ...(wrong.length > 0 ? { sites_not_read: wrong.length } : {}),
        profiles: idsIn(profiles, ending).length,
        recordings_mb: mb(recordings.totalBytes()),
        disk_free_mb: mb(freeOnDisk()),
        clock_off_seconds: time.offSeconds,
        ...(updates.waiting === null ? {} : { update_waiting: updates.waiting }),
        ...parts.watch.health(),
      };
    },
    holds: () => ({
      profile_ids: idsIn(profiles, ending),
      vault_entry_ids: vault.ids(),
      recording_ids: recordings.ids(),
    }),
    audience: () => `runner:${runner.id}`,
    sites: () => sitesIn(parts.config).hosts,
    welcomed(welcome) {
      const jumped = time.set(new Date(welcome.now));
      void forget(welcome.forget).catch((error: unknown) =>
        log.error({ error }, 'Something was not deleted'),
      );
      // An offer that is refused is on the log and in the next report. Nobody waits for an answer here.
      if (welcome.update !== null) void updates.take(welcome.update, parts.quiet).catch(() => {});
      if (welcome.runner !== null) parts.onWelcome(welcome.runner, jumped);
    },
    profile({ profile }) {
      if (profile === null) return null;
      const { id } = profile;
      return {
        path: fileOf(id),
        // A copy each time: whoever asked for it wipes it.
        key: () => new Uint8Array(hkdfSync('sha256', identity.profiles, id, 'superseo runner profile 1', 32)),
      };
    },
    vault: ({ profile }) => (profile === null ? [] : vault.of(profile.account_id)),
    mailedCode: (sealed, session_id) =>
      openBox([sealing.private_key], sealed, { purpose: 'mailed_code', id: session_id }).toString('utf8'),
    keepFilm: (film) => recordings.keep(film),
    own: {
      recording_read: recordings.read,
      vault_set: vault.set,
      async vault_remove({ vault_entry_id }) {
        await vault.remove(vault_entry_id);
        return {};
      },
      async profile_reset({ profile_id }) {
        await removeProfile(profile_id);
        return {};
      },
      async recording_delete({ recording_id }) {
        await recordings.remove(recording_id);
        return {};
      },
      async update(offer) {
        await updates.take(offer, parts.quiet);
        return {};
      },
      async revoked() {
        await parts.wipe();
        return {};
      },
    },
  };
}
