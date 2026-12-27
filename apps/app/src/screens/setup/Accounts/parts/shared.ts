/** Shared types and label lookup tables for Accounts. Chapter 18b section 3.2. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type Account = DataOf<'main', 'account.list'>['items'][number];
export type AccountFull = DataOf<'main', 'account.get'>;
export type BrowserSessionRow = DataOf<'main', 'browser.session_list'>['items'][number];
export type BrowserSessionFull = DataOf<'main', 'browser.session_get'>;
export type RecordingRow = DataOf<'main', 'browser.recording_list'>['items'][number];
export type RecordingFull = DataOf<'main', 'browser.recording_get'>;
export type ProfileRow = DataOf<'main', 'browser.profile_list'>['items'][number];
export type VaultEntry = DataOf<'main', 'browser.vault_list'>['items'][number];
export type RunnerRow = DataOf<'main', 'runner.list'>['items'][number];
export type RunnerFull = DataOf<'main', 'runner.get'>;

export const runsOnOptions = ['runner_first', 'cloud_only', 'runner_only'] as const;
export const codeSourceOptions = ['none', 'authenticator', 'mailbox_rule', 'both'] as const;
export const seenOptions = ['warning', 'hold', 'restriction', 'verification', 'all_well'] as const;
export const vaultKindOptions = ['password', 'totp_seed'] as const;

export const runsOnWords = {
  runner_first: 'accounts.runs_on.runner_first',
  cloud_only: 'accounts.runs_on.cloud_only',
  runner_only: 'accounts.runs_on.runner_only',
} as const satisfies Record<Account['runs_on'], string>;

export const codeSourceWords = {
  none: 'accounts.code_source.none',
  authenticator: 'accounts.code_source.authenticator',
  mailbox_rule: 'accounts.code_source.mailbox_rule',
  both: 'accounts.code_source.both',
} as const satisfies Record<Account['code_source'], string>;

export const seenWords = {
  warning: 'accounts.account.seen.warning',
  hold: 'accounts.account.seen.hold',
  restriction: 'accounts.account.seen.restriction',
  verification: 'accounts.account.seen.verification',
  all_well: 'accounts.account.seen.all_well',
} as const satisfies Record<(typeof seenOptions)[number], string>;

export const vaultKindWords = {
  password: 'accounts.vault_kind.password',
  totp_seed: 'accounts.vault_kind.totp_seed',
} as const satisfies Record<VaultEntry['kind'], string>;

export const standingColor = {
  good: 'fair',
  new: 'sea',
  limited: 'watch',
  restricted: 'foul',
  unknown: 'plain',
} as const satisfies Record<Account['standing'], State>;

export const sessionColor = {
  queued: 'plain',
  starting: 'sea',
  running: 'sea',
  handoff: 'magenta',
  closing: 'watch',
  finished: 'fair',
  stopped: 'plain',
  failed: 'foul',
} as const satisfies Record<BrowserSessionRow['state'], State>;

export const profileColor = {
  signing_in: 'sea',
  ready: 'fair',
  needs_sign_in: 'watch',
} as const satisfies Record<ProfileRow['state'], State>;

export const runnerColor = {
  enrolling: 'sea',
  online: 'fair',
  off: 'watch',
  refused: 'foul',
  revoked: 'plain',
} as const satisfies Record<RunnerRow['health'], State>;

export const recordingStateWords = {
  recording: 'accounts.recordings.state.recording',
  stored: 'accounts.recordings.state.stored',
  lost: 'accounts.recordings.state.lost',
  deleted: 'accounts.recordings.state.deleted',
} as const satisfies Record<RecordingRow['state'], string>;

export const sessionFilterWords = {
  all: 'accounts.sessions.filter.all',
  needs_you: 'accounts.sessions.filter.needs_you',
  running: 'accounts.sessions.filter.running',
  finished: 'accounts.sessions.filter.finished',
  stopped: 'accounts.sessions.filter.stopped',
} as const;

export const accountRefresh = [
  'account.list',
  'account.get',
  'browser.profile_list',
  'browser.session_list',
  'browser.vault_list',
  'runner.list',
  'runner.get',
] as const;

export const placeLabel = (
  place: 'cloud' | 'runner' | null,
  runner: { readonly label: string } | null,
  cloudWord: string,
  runnerWord: string,
): string => {
  if (place === 'runner') return runner?.label ?? runnerWord;
  if (place === 'cloud') return cloudWord;
  return '';
};
