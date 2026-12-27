/** Shared types and lookup word tables for Placements. Chapter 18a section 11.2. */
import type { DataOf, ParamsOf } from '@superseo/screens/define';

export type Placement = DataOf<'main', 'placement.list'>['items'][number];
export type PlacementFull = DataOf<'main', 'placement.get'>;
export type PlacementSummary = NonNullable<DataOf<'main', 'placement.list'>['summary']>;
export type PlacementRoute = Placement['route'];
export type PlacementState = Placement['state'];
export type PlacementReleased = Placement['released']['how'];
export type PlacementReply = DataOf<'main', 'placement.reply_list'>['items'][number];
export type PlacementReplyKind = NonNullable<PlacementReply['kind']>;
export type LinkItem = DataOf<'main', 'link.list'>['items'][number];
export type LinkStatsItem = DataOf<'main', 'link.stats'>['items'][number];
export type TaskItem = DataOf<'main', 'task.list'>['items'][number];
export type Window = ParamsOf<'Placements'>['window'];

export const askedWindow = (window: Window): string => window.replace('..', '_');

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
