/** The live counts of the side menu: records in the state that the item is about. Chapter 18a section 2.1. */
import { useEffect } from 'react';
import { useEngine } from '../define/engine.ts';
import type { DataOf } from '../define/types.ts';
import { dayAndTimeOf, momentOf } from '../palette/schema.ts';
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

const oneDay = 86_400_000;

/** Reads an answer again when a day begins where the person is: it depends on the day, and no event tells of that. */
function useNextDay(zone: string | null, operation: string): void {
  const { cache, clock } = useEngine();
  useEffect(() => {
    if (zone === null) return;
    const life = new AbortController();
    void (async () => {
      while (!life.signal.aborted) {
        const now = clock.now();
        const { day } = dayAndTimeOf(now.toISOString(), zone);
        const next = new Date(Date.parse(day) + oneDay).toISOString().slice(0, 10);
        const begins = momentOf(next, '00:00', zone);
        if (begins === undefined) return;
        // A second later, so that the server is in the new day too.
        await clock.wait(Date.parse(begins) - now.getTime() + 1000, life.signal);
        cache.refresh([operation]);
      }
    })().catch(() => {});
    return () => life.abort();
  }, [cache, clock, zone, operation]);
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
  const week = useMainRead('weekly.get', { opens: false }, { events: [] });
  useNextDay(week.state === 'ready' ? week.data.time_zone : null, 'weekly.get');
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
