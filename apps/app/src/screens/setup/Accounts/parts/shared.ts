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

const networkOrigins: Readonly<Record<string, string>> = {
  reddit: 'https://www.reddit.com',
  hacker_news: 'https://news.ycombinator.com',
  product_hunt: 'https://www.producthunt.com',
  alternativeto: 'https://alternativeto.net',
  macupdate: 'https://www.macupdate.com',
  github: 'https://github.com',
  linkedin: 'https://www.linkedin.com',
  x: 'https://x.com',
  youtube: 'https://accounts.google.com',
  google_play: 'https://accounts.google.com',
  google_search_console: 'https://accounts.google.com',
  google_analytics: 'https://accounts.google.com',
  threads: 'https://www.threads.net',
  tiktok: 'https://www.tiktok.com',
  instagram: 'https://www.instagram.com',
  bluesky: 'https://bsky.app',
  dev_to: 'https://dev.to',
};

/** Returns the default HTTPS sign-in origin for a known venue network, or empty string when unknown. */
export function defaultOriginForNetwork(network: string): string {
  return networkOrigins[network] ?? '';
}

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

export const waitsForWords = {
  account: 'accounts.sessions.waits.account',
  runner: 'accounts.sessions.waits.runner',
  cloud_slot: 'accounts.sessions.waits.cloud_slot',
  switch: 'accounts.sessions.waits.switch',
  start_after: 'accounts.sessions.waits.start_after',
} as const satisfies Record<NonNullable<BrowserSessionRow['waits_for']>, string>;

export const handoffReasonWords = {
  sign_in: 'accounts.handoff_reason.sign_in',
  sms_code: 'accounts.handoff_reason.sms_code',
  captcha: 'accounts.handoff_reason.captcha',
  device_approval: 'accounts.handoff_reason.device_approval',
  passkey: 'accounts.handoff_reason.passkey',
  code_without_source: 'accounts.handoff_reason.code_without_source',
  code_refused: 'accounts.handoff_reason.code_refused',
} as const satisfies Record<AccountFull['codes_28_days']['handoffs'][number]['reason'], string>;

export const actionWhatWords = {
  open: 'accounts.action_what.open',
  look: 'accounts.action_what.look',
  scroll: 'accounts.action_what.scroll',
  expand: 'accounts.action_what.expand',
  change_tab: 'accounts.action_what.change_tab',
  type: 'accounts.action_what.type',
  press: 'accounts.action_what.press',
  vault_fill: 'accounts.action_what.vault_fill',
  code_from_authenticator: 'accounts.action_what.code_from_authenticator',
  code_from_mailbox: 'accounts.action_what.code_from_mailbox',
  handoff: 'accounts.action_what.handoff',
  handed_back: 'accounts.action_what.handed_back',
  person_worked: 'accounts.action_what.person_worked',
} as const satisfies Record<RecordingFull['actions'][number]['what'], string>;

export const actionOutcomeWords = {
  done: 'accounts.action_outcome.done',
  blocked: 'accounts.action_outcome.blocked',
  failed: 'accounts.action_outcome.failed',
} as const satisfies Record<RecordingFull['actions'][number]['outcome'], string>;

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
