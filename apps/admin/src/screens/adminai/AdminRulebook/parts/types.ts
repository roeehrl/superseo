/** Shared types and word maps for AdminRulebook. Chapter 18b section 5.13. */
import type { DataOf } from '@superseo/screens/define';

export type VenueList = DataOf<'admin', 'venue.list'>;
export type VenueRow = VenueList['items'][number];
export type VenueProposal = VenueList['waiting_changes'][number];
export type DatedChange = VenueList['dated_changes'][number];
export type VenueDetailAnswer = DataOf<'admin', 'venue.get'>;
export type VenueCheck = VenueDetailAnswer['proposed'][number];
export type VenueFull = NonNullable<VenueDetailAnswer['venue']>;

export const filterWords = {
  all: 'adminRulebook.filter.all',
  networks: 'adminRulebook.filter.networks',
  communities: 'adminRulebook.filter.communities',
  due: 'adminRulebook.filter.due',
  changed: 'adminRulebook.filter.changed',
} as const;

export const resultWords = {
  pending: 'adminRulebook.change.result_pending',
  no_change: 'adminRulebook.change.result_no_change',
  tightened: 'adminRulebook.change.result_tightened',
  loosened: 'adminRulebook.change.result_loosened',
  could_not_read: 'adminRulebook.change.result_could_not_read',
  new_entry: 'adminRulebook.change.result_new_entry',
} as const;

export function resultTone(result: VenueProposal['result']): 'fair' | 'foul' | 'watch' | 'magenta' | 'plain' {
  switch (result) {
    case 'tightened':
      return 'magenta';
    case 'loosened':
      return 'watch';
    case 'could_not_read':
      return 'foul';
    case 'no_change':
      return 'fair';
    default:
      return 'plain';
  }
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}
