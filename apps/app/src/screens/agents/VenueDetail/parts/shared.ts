/** Shared word maps and types for VenueDetail. Chapter 18b section 2.8. */
import type { DataOf } from '@superseo/screens/define';

export type VenueData = DataOf<'main', 'venue.get'>;
export type AccountRow = DataOf<'main', 'account.list'>['items'][number];
export type TaskRow = DataOf<'main', 'task.list'>['items'][number];
export type StandingRow = DataOf<'main', 'standing.list'>['items'][number];
export type PlacementRow = DataOf<'main', 'placement.list'>['items'][number];
export type SettingsData = DataOf<'main', 'settings.get'>;

export const routeWords = {
  api: 'venueDetail.routes.route.api',
  browser: 'venueDetail.routes.route.browser',
  by_hand: 'venueDetail.routes.route.by_hand',
  pull_request: 'venueDetail.routes.route.pull_request',
  none: 'venueDetail.routes.route.none',
} as const;

export const tierWords = {
  brief_only: 'venueDetail.routes.tier.brief_only',
  assisted_draft: 'venueDetail.routes.tier.assisted_draft',
  draft_ok: 'venueDetail.routes.tier.draft_ok',
} as const;

export const verifyWords = {
  verified: 'venueDetail.verified.state.verified',
  due: 'venueDetail.verified.state.due',
  unverified: 'venueDetail.verified.state.unverified',
} as const;

export const verifyStateTone = {
  verified: 'sea',
  due: 'watch',
  unverified: 'foul',
} as const;

export const checkResultWords = {
  no_change: 'venueDetail.verified.last_result.no_change',
  tightened: 'venueDetail.verified.last_result.tightened',
  loosened: 'venueDetail.verified.last_result.loosened',
  could_not_read: 'venueDetail.verified.last_result.could_not_read',
  new_entry: 'venueDetail.verified.last_result.new_entry',
} as const;

export const accountStandingWords = {
  new: 'venueDetail.accounts.standing.new',
  good: 'venueDetail.accounts.standing.good',
  limited: 'venueDetail.accounts.standing.limited',
  restricted: 'venueDetail.accounts.standing.restricted',
  unknown: 'venueDetail.accounts.standing.unknown',
} as const;

export const placementStateWords = {
  recorded: 'venueDetail.placements.state.recorded',
  live: 'venueDetail.placements.state.live',
  not_found: 'venueDetail.placements.state.not_found',
  removed: 'venueDetail.placements.state.removed',
} as const;

export const taskStateWords = {
  scheduled: 'venueDetail.tasks.state.scheduled',
  preparing: 'venueDetail.tasks.state.preparing',
  needs_person: 'venueDetail.tasks.state.needs_person',
  held: 'venueDetail.tasks.state.held',
  sending: 'venueDetail.tasks.state.sending',
  done: 'venueDetail.tasks.state.done',
  skipped: 'venueDetail.tasks.state.skipped',
  not_posted: 'venueDetail.tasks.state.not_posted',
  cancelled: 'venueDetail.tasks.state.cancelled',
} as const;

export const standingStateWords = {
  proposed: 'venueDetail.autopost.standing_state.proposed',
  active: 'venueDetail.autopost.standing_state.active',
  paused: 'venueDetail.autopost.standing_state.paused',
  ended: 'venueDetail.autopost.standing_state.ended',
  declined: 'venueDetail.autopost.standing_state.declined',
} as const;

export const standingTripWords = {
  removed: 'venueDetail.autopost.trip.removed',
  account_warning: 'venueDetail.autopost.trip.account_warning',
  complaint: 'venueDetail.autopost.trip.complaint',
  mail_health: 'venueDetail.autopost.trip.mail_health',
  sent_back: 'venueDetail.autopost.trip.sent_back',
  fact_changed: 'venueDetail.autopost.trip.fact_changed',
  rule_changed: 'venueDetail.autopost.trip.rule_changed',
  budget: 'venueDetail.autopost.trip.budget',
} as const;
