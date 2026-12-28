/** Shared types, range calculation, and label tables for AdminRecords. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type RecordsRange = '24h' | '7d' | '28d' | 'all';
export type RecordsPart = 'audit' | 'logins' | 'requests' | 'viewas' | 'releases';
export type RecordsEffect = 'all' | 'WRITE' | 'DANGER';
export type RecordsServer = 'all' | 'main' | 'admin';

export type AuditList = DataOf<'admin', 'audit.list'>;
export type AuditRow = AuditList['items'][number];
export type SecurityEvent = DataOf<'admin', 'audit.security_list'>['items'][number];
export type LoginList = DataOf<'admin', 'audit.login_list'>;
export type PlatformLogin = LoginList['items'][number];
export type ReleaseList = DataOf<'admin', 'release.list'>;
export type ReleaseItem = ReleaseList['items'][number];
export type AdminRequest = DataOf<'admin', 'approval.list'>['items'][number];

export const rangeWords = {
  '24h': 'adminRecords.range.24h',
  '7d': 'adminRecords.range.7d',
  '28d': 'adminRecords.range.28d',
  all: 'adminRecords.range.all',
} as const satisfies Record<RecordsRange, string>;

export const partWords = {
  audit: 'adminRecords.part.audit',
  logins: 'adminRecords.part.logins',
  requests: 'adminRecords.part.requests',
  viewas: 'adminRecords.part.viewas',
  releases: 'adminRecords.part.releases',
} as const satisfies Record<RecordsPart, string>;

export const effectWords = {
  all: 'adminRecords.effect.all',
  WRITE: 'adminRecords.effect.WRITE',
  DANGER: 'adminRecords.effect.DANGER',
} as const satisfies Record<RecordsEffect, string>;

export const rowEffectWords = {
  READ: 'adminRecords.effect.READ',
  WRITE: 'adminRecords.effect.WRITE',
  DANGER: 'adminRecords.effect.DANGER',
} as const satisfies Record<NonNullable<AuditRow['effect']>, string>;

export const serverWords = {
  all: 'adminRecords.server.all',
  main: 'adminRecords.server.main',
  admin: 'adminRecords.server.admin',
} as const satisfies Record<RecordsServer, string>;

export const loginStateWords = {
  active: 'adminRecords.logins.state_active',
  expired: 'adminRecords.logins.state_expired',
  ended: 'adminRecords.logins.state_ended',
} as const satisfies Record<PlatformLogin['state'], string>;

export const loginLevelWords = {
  read_only: 'adminRecords.logins.level_read_only',
  operate: 'adminRecords.logins.level_operate',
  administer: 'adminRecords.logins.level_administer',
} as const satisfies Record<PlatformLogin['level'], string>;

export const outcomeWords = {
  ok: 'adminRecords.audit.outcome_ok',
  released: 'adminRecords.audit.outcome_released',
  pending_approval: 'adminRecords.audit.outcome_waiting',
  needs_confirm: 'adminRecords.audit.outcome_needs_confirm',
  refused: 'adminRecords.audit.outcome_refused',
  failed: 'adminRecords.audit.outcome_failed',
} as const satisfies Record<AuditRow['outcome'], string>;

export const releaseKindWords = {
  server: 'adminRecords.releases.kind_server',
  web: 'adminRecords.releases.kind_web',
  phone: 'adminRecords.releases.kind_phone',
  runner: 'adminRecords.releases.kind_runner',
} as const satisfies Record<ReleaseItem['kind'], string>;

export const releaseStandingWords = {
  live: 'adminRecords.releases.standing_live',
  earlier: 'adminRecords.releases.standing_earlier',
  rolled_back: 'adminRecords.releases.standing_rolled_back',
  offered: 'adminRecords.releases.standing_offered',
  withdrawn: 'adminRecords.releases.standing_withdrawn',
} as const satisfies Record<ReleaseItem['standing'], string>;

export const releaseStandingState = {
  live: 'fair',
  earlier: 'plain',
  rolled_back: 'watch',
  offered: 'sea',
  withdrawn: 'foul',
} as const satisfies Record<ReleaseItem['standing'], State>;

export const securityKindWords = {
  refresh_token_reuse: 'adminRecords.security.kind_refresh_token_reuse',
  approval_hash_mismatch: 'adminRecords.security.kind_approval_hash_mismatch',
  policy_refusal: 'adminRecords.security.kind_policy_refusal',
  runner_pass_refused: 'adminRecords.security.kind_runner_pass_refused',
  possible_injection: 'adminRecords.security.kind_possible_injection',
  standing_release_invalid: 'adminRecords.security.kind_standing_release_invalid',
  failed_sign_ins: 'adminRecords.security.kind_failed_sign_ins',
  runner_new_address: 'adminRecords.security.kind_runner_new_address',
  runner_two_connections: 'adminRecords.security.kind_runner_two_connections',
  runner_key_changed: 'adminRecords.security.kind_runner_key_changed',
  runner_release_refused: 'adminRecords.security.kind_runner_release_refused',
  admin_name_public: 'adminRecords.security.kind_admin_name_public',
  secret_in_log: 'adminRecords.security.kind_secret_in_log',
} as const satisfies Record<SecurityEvent['kind'], string>;

export const requestStateWords = {
  pending: 'adminRecords.requests.state_pending',
  approved: 'adminRecords.requests.state_approved',
  rejected: 'adminRecords.requests.state_rejected',
  expired: 'adminRecords.requests.state_expired',
  used: 'adminRecords.requests.state_used',
} as const satisfies Record<AdminRequest['state'], string>;

const hoursOf = { '24h': 24, '7d': 24 * 7, '28d': 24 * 28 } as const;

export function rangeBounds(range: RecordsRange, now: Date): { from?: string; to?: string } {
  if (range === 'all') return {};
  const from = new Date(now.getTime() - hoursOf[range] * 3_600_000);
  return { from: from.toISOString(), to: now.toISOString() };
}

export function rangeDays(range: RecordsRange, now: Date): { from?: string; to?: string } {
  if (range === 'all') return {};
  const from = new Date(now.getTime() - hoursOf[range] * 3_600_000);
  return { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}

export const isUuid = (value: string | null): value is string =>
  value !== null && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
