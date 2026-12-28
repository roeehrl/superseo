/**
 * The weekly review: one row of `weekly_reviews` for a person and a week. It has two times and no state, and
 * closing it decides nothing: each act in it is its own operation on its own machine. Chapter 21 section 28,
 * with chapter 28 section 7.
 */
import type { MainOperationName } from '../../registry/index.ts';
import { timer } from '../timers.ts';

interface WeeklyReviewTime {
  field: string;
  set_when: string;
  operation: MainOperationName;
  source: string;
}

export const weeklyReviewTimes = [
  {
    field: 'opened_at',
    set_when: "`weekly.get` is read for that week the first time in the person's own session",
    operation: 'weekly.get',
    source: '21 §28',
  },
  {
    field: 'closed_at',
    set_when: 'The person closes it',
    operation: 'weekly.close',
    source: '21 §28',
  },
] as const satisfies readonly WeeklyReviewTime[];

export const weeklyReviewTimers = [timer('weekly_review_day')] as const;
