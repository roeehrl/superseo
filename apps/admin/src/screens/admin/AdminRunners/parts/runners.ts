/** Shared types and label tables for AdminRunners. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type RunnerList = DataOf<'admin', 'runner.list'>;
export type Runner = RunnerList['items'][number];
export type RunnerDetail = DataOf<'admin', 'runner.get'>;
export type RunnerRange = '24h' | '7d' | '28d';
export type ReleaseList = DataOf<'admin', 'release.list'>;
export type RunnerRelease = ReleaseList['items'][number];
export type RunnerPolicy = DataOf<'admin', 'runner.policy_get'>;

export const refreshRunners = ['runner.list', 'runner.get'] as const;
export const refreshReleases = ['release.list', 'runner.list'] as const;
export const refreshPolicy = ['runner.policy_get', 'runner.list'] as const;

export const rangeWords = {
  '24h': 'adminRunners.range.24h',
  '7d': 'adminRunners.range.7d',
  '28d': 'adminRunners.range.28d',
} as const satisfies Record<RunnerRange, string>;

export const healthWords = {
  enrolling: 'adminRunners.health.enrolling',
  online: 'adminRunners.health.online',
  off: 'adminRunners.health.off',
  refused: 'adminRunners.health.refused',
  revoked: 'adminRunners.health.revoked',
} as const satisfies Record<Runner['health'], string>;

export const healthState = {
  enrolling: 'sea',
  online: 'fair',
  off: 'watch',
  refused: 'foul',
  revoked: 'plain',
} as const satisfies Record<Runner['health'], State>;

export const channelWords = {
  stable: 'adminRunners.channel.stable',
  early: 'adminRunners.channel.early',
  pinned: 'adminRunners.channel.pinned',
} as const satisfies Record<Runner['update_channel'], string>;

export const standingWords = {
  live: 'adminRunners.standing.live',
  earlier: 'adminRunners.standing.earlier',
  rolled_back: 'adminRunners.standing.rolled_back',
  offered: 'adminRunners.standing.offered',
  withdrawn: 'adminRunners.standing.withdrawn',
} as const satisfies Record<RunnerRelease['standing'], string>;

export const sessionKindWords = {
  open_web: 'adminRunners.session_kind.open_web',
  signed_in: 'adminRunners.session_kind.signed_in',
  sign_in: 'adminRunners.session_kind.sign_in',
  keep_alive: 'adminRunners.session_kind.keep_alive',
} as const satisfies Record<RunnerDetail['sessions'][number]['kind'], string>;

export const sessionStateWords = {
  queued: 'adminRunners.session_state.queued',
  starting: 'adminRunners.session_state.starting',
  running: 'adminRunners.session_state.running',
  handoff: 'adminRunners.session_state.handoff',
  closing: 'adminRunners.session_state.closing',
  finished: 'adminRunners.session_state.finished',
  stopped: 'adminRunners.session_state.stopped',
  failed: 'adminRunners.session_state.failed',
} as const satisfies Record<RunnerDetail['sessions'][number]['state'], string>;
