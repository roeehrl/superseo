/**
 * Connections, their secrets, runners, the browser and the platform's own credentials at providers.
 * Chapter 27 section 16.
 *
 * No ciphertext, key or sealed box here opens: a test that has to read a secret back writes it through the
 * secrets port.
 */
import { randomUUID } from 'node:crypto';
import type {
  BrowserProfiles,
  BrowserSessions,
  ConnectionSecrets,
  Connections,
  Handoffs,
  OrgKeys,
  ProviderApps,
  ProviderKeys,
  Recordings,
  Runners,
  VaultEntries,
} from '@superseo/db';
import type { Build, Given } from './build.ts';
import { hashOfToken } from './tenancy.ts';

const minute = 60_000;
const day = 24 * 60 * minute;

const sealed = (what: string, n: number): Buffer => Buffer.from(`${what}-${n}`);

/** A consent that was begun and is not finished. A later state has been connected. */
export function buildConnection(build: Build, values: Given<Connections, 'org_id'>) {
  const { state = 'connecting', credential_kind = 'oauth' } = values;
  return build.row('connections', {
    provider: 'github',
    kind: 'source',
    credential_kind,
    credential_place:
      credential_kind === 'none'
        ? 'none'
        : credential_kind === 'app_installation'
          ? 'provider_apps'
          : 'connection_secrets',
    ...(state === 'connecting' ? { consent_expires_at: build.at(10 * minute) } : {}),
    ...(state !== 'connecting' && state !== 'removed' ? { connected_at: build.at() } : {}),
    ...(state === 'degraded' ? { state_reason: 'The provider answers slowly' } : {}),
    ...(state === 'lost' ? { state_reason: 'The provider refused the token' } : {}),
    ...(state === 'paused' ? { paused_at: build.at() } : {}),
    ...(state === 'removed' ? { removed_at: build.at() } : {}),
    ...values,
  });
}

/**
 * The credential a connection was connected with, in its `read` slot. A secret of another use is given
 * `used_for` and `connection_id: null`, and a member's own has `slot: 'member'` and the `membership_id`.
 */
export function buildConnectionSecret(
  build: Build,
  values: Given<ConnectionSecrets, 'org_id' | 'connection_id'>,
) {
  const used_for = values.used_for ?? 'connection';
  return build.row('connection_secrets', {
    id: randomUUID(),
    slot: used_for === 'connection' ? 'read' : null,
    ciphertext: sealed('connection-secret', build.next()),
    ...values,
  });
}

/** The organization's one data key. */
export const buildOrgKey = (build: Build, values: Given<OrgKeys, 'org_id'>) =>
  build.row('org_keys', {
    wrapped_key: sealed('org-key', build.next()),
    master_key_id: 'test-master-key',
    ...values,
  });

/** A machine whose one-time code was made and not used yet. */
export function buildRunner(build: Build, values: Given<Runners, 'org_id'>) {
  const n = build.next();
  const { state = 'enrolling' } = values;
  return build.row('runners', {
    label: `Runner ${n}`,
    ...(state === 'enrolling'
      ? { enroll_code_hash: hashOfToken(`enroll-code-${n}`), enroll_expires_at: build.at(10 * minute) }
      : {}),
    ...(state === 'enrolled' ? { public_key: sealed('runner-key', n), enrolled_at: build.at() } : {}),
    ...(state === 'revoked' ? { revoked_at: build.at() } : {}),
    ...(values.refused_at ? { refused_reason: 'Refused by the platform team' } : {}),
    ...values,
  });
}

/** A profile whose first sign-in is under way. It is in the cloud unless a `runner_id` is given. */
export function buildBrowserProfile(build: Build, values: Given<BrowserProfiles, 'org_id' | 'account_id'>) {
  const n = build.next();
  const place = values.place ?? (values.runner_id ? 'runner' : 'cloud');
  return build.row('browser_profiles', {
    place,
    ...(values.state === 'ready' ? { signed_in_at: build.at() } : {}),
    ...(values.state === 'ready' && place === 'cloud'
      ? { file_key: `profiles/${n}`, wrapped_key: sealed('profile-key', n) }
      : {}),
    ...values,
  });
}

/**
 * A queued session on the open web. With an `account_id` it is a signed-in one. A session that has started,
 * and a sign-in, are in the cloud unless a `runner_id` is given.
 */
export function buildBrowserSession(build: Build, values: Given<BrowserSessions, 'org_id'>) {
  const kind = values.kind ?? (values.account_id ? 'signed_in' : 'open_web');
  const { state = 'queued' } = values;
  const placed =
    kind === 'sign_in' ||
    Boolean(values.runner_id) ||
    !(state === 'queued' || state === 'stopped' || state === 'failed');
  const started = state === 'running' || state === 'handoff' || state === 'closing';
  const ended = state === 'finished' || state === 'stopped' || state === 'failed';
  return build.row('browser_sessions', {
    kind,
    allow_list: ['https://site.example'],
    ...(placed ? { place: values.runner_id ? 'runner' : 'cloud' } : {}),
    ...(state === 'starting' || started ? { starting_at: build.at() } : {}),
    ...(started ? { running_at: build.at(), deadline_at: build.at(15 * minute) } : {}),
    ...(state === 'closing' ? { closing_at: build.at(), ends_as: 'finished', end_reason: 'goal_met' } : {}),
    ...(ended ? { ended_at: build.at() } : {}),
    ...(state === 'finished' ? { end_reason: 'goal_met' } : {}),
    ...(state === 'stopped' ? { end_reason: 'person_stopped' } : {}),
    ...(state === 'failed' ? { end_reason: 'crashed' } : {}),
    ...values,
  });
}

/** A password of an account, sealed for the cloud. With a `runner_id` the row is the label only. */
export function buildVaultEntry(build: Build, values: Given<VaultEntries, 'org_id' | 'account_id'>) {
  const n = build.next();
  const place = values.place ?? (values.runner_id ? 'runner' : 'cloud');
  return build.row('vault_entries', {
    place,
    kind: 'password',
    label: `Sign-in ${n}`,
    origin: `https://site-${n}.example`,
    sealed_to_key_id: 'test-broker-key',
    sealed_value: place === 'cloud' ? sealed('vault-box', n) : null,
    ...values,
  });
}

/** A recording that is being made, in the cloud unless a `runner_id` is given. */
export function buildRecording(build: Build, values: Given<Recordings, 'org_id' | 'session_id'>) {
  const n = build.next();
  const { state = 'recording' } = values;
  return build.row('recordings', {
    place: values.runner_id ? 'runner' : 'cloud',
    ...(state !== 'recording' ? { ended_at: build.at() } : {}),
    ...(state === 'stored' ? { file_key: `recordings/${n}`, kept_until: build.at(30 * day) } : {}),
    ...(state === 'deleted' ? { deleted_at: build.at() } : {}),
    ...values,
  });
}

/** An open hand-off for a sign-in. It lapses after 60 minutes, and its first reminder is due after 5. */
export function buildHandoff(build: Build, values: Given<Handoffs, 'org_id' | 'session_id'>) {
  const { state = 'open' } = values;
  return build.row('handoffs', {
    reason: 'sign_in',
    opened_at: build.at(),
    lapses_at: build.at(60 * minute),
    ...(state === 'open' ? { next_reminder_at: build.at(5 * minute) } : {}),
    ...(state === 'taken' || state === 'returned' ? { taken_at: build.at() } : {}),
    ...(state === 'returned' || state === 'lapsed' || state === 'cancelled' ? { ended_at: build.at() } : {}),
    ...values,
  });
}

/** The platform's app at a provider, with no credential set. */
export function buildProviderApp(build: Build, values: Given<ProviderApps> = {}) {
  const n = build.next();
  return build.row('provider_apps', { provider: `provider_${n}`, name: `Provider ${n}`, ...values });
}

/** The key of a model provider. `provider` is the `key` of its row in `ai_providers`, which has one key. */
export function buildProviderKey(build: Build, values: Given<ProviderKeys, 'provider'>) {
  const n = build.next();
  return build.row('provider_keys', {
    id: randomUUID(),
    ciphertext: sealed('provider-key', n),
    wrapped_key: sealed('provider-key-data-key', n),
    master_key_id: 'test-master-key',
    ...values,
  });
}
