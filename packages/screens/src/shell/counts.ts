/** The live counts of the side menu: records in the state that the item is about. Chapter 18a section 2.1. */
import type { DataOf } from '../define/types.ts';
import { type Count, countOf, mostCounted, useAdminRead, useMainRead } from './reads.ts';

export type CountKey = 'approvals' | 'inbox' | 'opportunities' | 'insights' | 'abuse' | 'knowledge';
export interface MenuCounts {
  readonly counts: Readonly<Partial<Record<CountKey, Count>>>;
  /** The person's review day has come, and the review is not closed. */
  readonly reviewWaits: boolean;
}

/** `is_due` is of `weekly.get`: today is the review day or after it, and nobody closed the week. */
interface Week {
  readonly is_due?: boolean;
  readonly closed?: unknown;
}

export function useMainCounts(): MenuCounts {
  const limit = mostCounted;
  const approvals = countOf(
    useMainRead('approval.list', { limit, states: ['pending'] }, { events: ['approval.*'] }),
  );
  // Its counts are over every page, so one row is enough.
  const threads = useMainRead('thread.list', { limit: 1 }, { events: ['thread.*'] });
  const byState = threads.state === 'ready' ? threads.data?.counts.by_state : undefined;
  const inbox: Count | null =
    byState === undefined ? null : { count: byState.needs_reading + byState.needs_answer, isMore: false };
  const opportunities = countOf(
    useMainRead('venue.opportunity_list', { limit, states: ['new'] }, { events: ['opportunity.*'] }),
  );
  const insights = countOf(
    useMainRead('insight.list', { limit, states: ['new'] }, { events: ['insight.*'] }),
  );
  const week = useMainRead('weekly.get', {}, { events: [] });
  const review = week.state === 'ready' ? (week.data as Week) : null;
  return {
    counts: {
      ...(approvals === null ? {} : { approvals }),
      ...(inbox === null ? {} : { inbox }),
      ...(opportunities === null ? {} : { opportunities }),
      ...(insights === null ? {} : { insights }),
    },
    reviewWaits: review?.is_due === true && (review.closed ?? null) === null,
  };
}

export function useAdminCounts(): MenuCounts {
  const abuse = useAdminRead('abuse.list', { limit: 1, flagged: true }, { events: [] });
  const knowledge = countOf(useAdminRead('review.list', { limit: mostCounted }, { events: ['knowledge.*'] }));
  const flags =
    abuse.state === 'ready' ? (abuse.data as DataOf<'admin', 'abuse.list'>).totals.open_flags : null;
  return {
    counts: {
      ...(flags === null ? {} : { abuse: { count: flags, isMore: false } }),
      ...(knowledge === null ? {} : { knowledge }),
    },
    reviewWaits: false,
  };
}
