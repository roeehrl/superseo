/** Shared types and lookup word tables for Placements. Chapter 18a section 11.2. */
import { type DataOf, daysOfWindow, type ParamsOf } from '@superseo/screens/define';
import { dayIn, plusDays } from '@superseo/screens/records';

export type Placement = DataOf<'main', 'placement.list'>['items'][number];
export type PlacementFull = DataOf<'main', 'placement.get'>;
export type PlacementSummary = NonNullable<DataOf<'main', 'placement.list'>['summary']>;
export type PlacementRoute = Placement['route'];
export type PlacementState = Placement['state'];
export type PlacementReleased = Placement['released']['how'];
export type PlacementReply = DataOf<'main', 'placement.reply_list'>['items'][number];
export type PlacementReplyKind = NonNullable<PlacementReply['kind']>;
export type ApprovalState = DataOf<'main', 'approval.get'>['state'];
export type PullRequestState = NonNullable<Placement['pull_request']>['state'];
export type LinkItem = DataOf<'main', 'link.list'>['items'][number];
export type LinkStatsItem = DataOf<'main', 'link.stats'>['items'][number];
export type TaskItem = DataOf<'main', 'task.list'>['items'][number];
export type Window = ParamsOf<'Placements'>['window'];

export const askedWindow = (window: Window): string => window.replace('..', '_');

/**
 * Matches `services/api/src/domain/metrics/window.ts`:
 * named windows end yesterday in the active time zone (`28d` = 28 days, `prev` = prior 28 days, `6w` = 42 days).
 */
export function resolveWindowDates(
  window: Window,
  now: Date,
  zone: string,
): { posted_from: string; posted_to: string } | null {
  const custom = daysOfWindow(window);
  if (custom !== null) return { posted_from: custom.from, posted_to: custom.to };
  const today = dayIn(now.getTime(), zone);
  const yesterday = plusDays(today, -1);
  if (window === '28d') return { posted_from: plusDays(yesterday, -27), posted_to: yesterday };
  if (window === 'prev')
    return { posted_from: plusDays(yesterday, -55), posted_to: plusDays(yesterday, -28) };
  if (window === '6w') return { posted_from: plusDays(yesterday, -41), posted_to: yesterday };
  return null;
}

export const routes = [
  'api',
  'by_hand',
  'browser',
  'pull_request',
] as const satisfies readonly PlacementRoute[];
export const states = [
  'recorded',
  'live',
  'not_found',
  'removed',
] as const satisfies readonly PlacementState[];

export const routeWords = {
  api: 'placements.route.api',
  browser: 'placements.route.browser',
  by_hand: 'placements.route.by_hand',
  pull_request: 'placements.route.pull_request',
} as const satisfies Record<PlacementRoute, string>;

export const stateWords = {
  recorded: 'placements.state.recorded',
  live: 'placements.state.live',
  not_found: 'placements.state.not_found',
  removed: 'placements.state.removed',
} as const satisfies Record<PlacementState, string>;

export const stateTones = {
  recorded: 'watch',
  live: 'fair',
  not_found: 'watch',
  removed: 'foul',
} as const satisfies Record<PlacementState, 'watch' | 'fair' | 'foul'>;

export const verifiedWords = {
  api: 'placements.verified.api',
  listener: 'placements.verified.listener',
  person: 'placements.verified.person',
} as const satisfies Record<NonNullable<Placement['verified_by']>, string>;

export const releasedWords = {
  item: 'placements.released.item',
  standing: 'placements.released.standing',
  by_hand: 'placements.released.by_hand',
  pull_request: 'placements.released.pull_request',
  open_form: 'placements.released.open_form',
} as const satisfies Record<PlacementReleased, string>;

export const replyKindWords = {
  question: 'placements.replies.kind.question',
  objection: 'placements.replies.kind.objection',
  thanks: 'placements.replies.kind.thanks',
  fault_report: 'placements.replies.kind.fault_report',
  hostile: 'placements.replies.kind.hostile',
  moderator_note: 'placements.replies.kind.moderator_note',
} as const satisfies Record<PlacementReplyKind, string>;

export const linkFormWords = {
  tagged: 'placements.link.form.tagged',
  short: 'placements.link.form.short',
  store_token: 'placements.link.form.store_token',
} as const satisfies Record<LinkItem['form'], string>;

export const whyNoClicksWords = {
  no_link: 'placements.clicks.why.no_link',
  not_connected: 'placements.clicks.why.not_connected',
  not_read: 'placements.clicks.why.not_read',
} as const satisfies Record<NonNullable<Placement['clicks']['why_none']>, string>;

export const whyNoCountWords = {
  not_connected: 'placements.clicks.why.not_connected',
  not_read: 'placements.clicks.why.not_read',
  withheld: 'placements.clicks.why.withheld',
} as const satisfies Record<'not_connected' | 'not_read' | 'withheld', string>;

export const checkByWords = {
  api: 'placements.checks.by.api',
  listener: 'placements.checks.by.listener',
  person: 'placements.checks.by.person',
} as const satisfies Record<PlacementFull['checks'][number]['by'], string>;

export const approvalStateWords = {
  pending: 'placements.detail.approval_state.pending',
  approved: 'placements.detail.approval_state.approved',
  sent_back: 'placements.detail.approval_state.sent_back',
  expired: 'placements.detail.approval_state.expired',
  cancelled: 'placements.detail.approval_state.cancelled',
  used: 'placements.detail.approval_state.used',
  void: 'placements.detail.approval_state.void',
} as const satisfies Record<ApprovalState, string>;

export const pullRequestStateWords = {
  open: 'placements.detail.meta.pr_state.open',
  merged: 'placements.detail.meta.pr_state.merged',
  closed: 'placements.detail.meta.pr_state.closed',
} as const satisfies Record<PullRequestState, string>;
