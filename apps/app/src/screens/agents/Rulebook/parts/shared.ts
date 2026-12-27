/** Shared types, filters, and word maps for Rulebook. Chapter 18b section 2.7. */
import type { DataOf } from '@superseo/screens/define';

export type VenueRow = DataOf<'main', 'venue.list'>['items'][number];
export type VenueRequest = DataOf<'main', 'venue.list'>['requests'][number];
export type VenueFull = DataOf<'main', 'venue.get'>;
export type CalendarData = DataOf<'main', 'queue.calendar'>;
export type DraftSummary = DataOf<'main', 'draft.summary'>;
export type SettingsData = DataOf<'main', 'settings.get'>;

export const routeFilterValues = ['api', 'browser', 'by_hand', 'pull_request'] as const;
export type RouteFilter = (typeof routeFilterValues)[number];

export const routeWords = {
  api: 'rulebook.table.route.api',
  browser: 'rulebook.table.route.browser',
  by_hand: 'rulebook.table.route.by_hand',
  pull_request: 'rulebook.table.route.pull_request',
  none: 'rulebook.table.route.none',
} as const;

export const tierWords = {
  brief_only: 'rulebook.table.tier.brief_only',
  assisted_draft: 'rulebook.table.tier.assisted_draft',
  draft_ok: 'rulebook.table.tier.draft_ok',
} as const;

export const verifyWords = {
  verified: 'rulebook.table.verify.verified',
  due: 'rulebook.table.verify.due',
  unverified: 'rulebook.table.verify.unverified',
} as const;

export const verifyTone = {
  verified: 'sea',
  due: 'watch',
  unverified: 'foul',
} as const;

export const changeWhatWords = {
  tightened: 'rulebook.changes.what.tightened',
  loosened: 'rulebook.changes.what.loosened',
  new_entry: 'rulebook.changes.what.new_entry',
  edited: 'rulebook.changes.what.edited',
} as const;

export const requestStateWords = {
  asked: 'rulebook.request.state.asked',
  answered: 'rulebook.request.state.answered',
} as const;
