/** The days of the calendar, and what stands on each of them. Chapter 18a section 8.7. */
import { type AnyLocale, localeEntry } from '@superseo/i18n';
import type { DataOf } from '@superseo/screens/define';
import { dayIn, plusDays } from '@superseo/screens/records';
import { noonOf } from '../../ApprovalDetail/parts/request.ts';

export type Calendar = DataOf<'main', 'queue.calendar'>;
export type Day = Calendar['days'][number];
export type Task = Day['tasks'][number];
export type Leaving = Day['leaving'][number];
export type Gate = Day['gates'][number];
export type Standing = DataOf<'main', 'standing.list'>['items'][number];
export type Decision = DataOf<'main', 'decision.list'>['items'][number];
export type Runway = DataOf<'main', 'queue.runway_get'>;
export type View = 'month' | 'week' | 'list';

export { dayIn, noonOf, plusDays };

/** Short weekday name for a calendar day (`2027-01-12`), formatted in the active locale. */
export const weekdayOf = (day: string, locale: AnyLocale): string =>
  new Intl.DateTimeFormat(localeEntry(locale).intl, { timeZone: 'UTC', weekday: 'short' }).format(
    new Date(noonOf(day)),
  );

/** Day and short month without the weekday, formatted in the active locale. */
export const monthDayOf = (day: string, locale: AnyLocale): string =>
  new Intl.DateTimeFormat(localeEntry(locale).intl, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(new Date(noonOf(day)));

/** Minutes since midnight (0..1439) for a moment in the organization's time zone, for locale-safe sorting. */
export function minutesInZone(at: string, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(at));
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? '0');
  return of('hour') * 60 + of('minute');
}

/** Minutes since midnight for a raw `HH:MM` clock string, or `Infinity` when unset. */
export function minutesOfTime(time: string | null): number {
  if (time === null) return Number.POSITIVE_INFINITY;
  const [hour = '0', minute = '0'] = time.split(':');
  return Number(hour) * 60 + Number(minute);
}

/** The Monday of the week that a day is in. */
export function mondayOf(day: string): string {
  const weekday = (new Date(noonOf(day)).getUTCDay() + 6) % 7;
  return plusDays(day, -weekday);
}

export const weeksOf = (days: readonly Day[]): readonly (readonly Day[])[] =>
  Array.from({ length: Math.ceil(days.length / 7) }, (_, week) => days.slice(week * 7, week * 7 + 7));

/** How a task gets out, as the page says it. After the end of what lets it go, it waits for a yes again. */
export type How =
  'by_itself' | 'waits' | 'approved' | 'by_hand' | 'nothing' | 'done' | 'closed' | 'held' | 'not_posted';

export function howOf(
  task: Task,
  day: string,
  { standing, runway, zone }: { standing: readonly Standing[]; runway: Runway | null; zone: string },
): How {
  switch (task.state) {
    case 'done':
      return 'done';
    case 'skipped':
    case 'cancelled':
      return 'closed';
    case 'not_posted':
      return 'not_posted';
    case 'held':
      return 'held';
    default:
  }
  const how = task.leaves?.how ?? 'nothing';
  if (how === 'needs_yes') return 'waits';
  if (how !== 'by_itself') return how;
  const under = standing.find(({ id }) => id === task.leaves?.standing_approval_id);
  if (under !== undefined && day > dayIn(under.ends_at, zone)) return 'waits';
  const streams = runway?.products.find(({ product_id }) => product_id === task.product_id)?.streams ?? [];
  const stream = streams.find(
    ({ venue_id, account_id }) =>
      venue_id !== null &&
      venue_id === task.venue_id &&
      (account_id === null || account_id === task.account_id),
  );
  const hasStopped =
    stream !== undefined && (stream.stopped || (stream.until !== null && day > dayIn(stream.until, zone)));
  return hasStopped ? 'waits' : 'by_itself';
}

export type Tone = 'ink' | 'faint' | 'magenta' | 'sea' | 'fair' | 'watch' | 'foul';
export const toneOf = {
  by_itself: 'sea',
  waits: 'magenta',
  approved: 'sea',
  by_hand: 'ink',
  nothing: 'faint',
  done: 'fair',
  closed: 'faint',
  held: 'watch',
  not_posted: 'faint',
} as const satisfies Record<How, Tone>;

/** Whether a person can move it: what is being sent, is over or was closed keeps its day. */
export const mayMove = ({ state }: Task): boolean =>
  state === 'scheduled' || state === 'preparing' || state === 'needs_person' || state === 'held';

/** What stands on a day beside its tasks, from the lists that have a date of their own. */
export interface Marks {
  readonly ends: readonly Standing[];
  readonly decisions: readonly Decision[];
  /** The first stop is on this day. */
  readonly stop: NonNullable<Runway['first_stop']> | null;
  /** The whole runs until this day. */
  readonly isLast: boolean;
}

export function marksOf(
  day: string,
  zone: string,
  {
    standing,
    decisions,
    runway,
  }: { standing: readonly Standing[]; decisions: readonly Decision[]; runway: Runway | null },
): Marks {
  const isOn = (at: string | null) => at !== null && dayIn(at, zone) === day;
  return {
    ends: standing.filter(({ ends_at }) => isOn(ends_at)),
    decisions: decisions.filter(
      ({ answer_by, state, default_action }) =>
        state === 'waiting' && default_action !== 'wait' && isOn(answer_by),
    ),
    stop: runway !== null && isOn(runway.first_stop_at) ? runway.first_stop : null,
    isLast: runway !== null && isOn(runway.runs_alone_until),
  };
}

export const isEmpty = (day: Day, marks: Marks): boolean =>
  day.tasks.length +
    day.leaving.length +
    day.gates.length +
    day.readings.length +
    day.dated_changes.length +
    marks.ends.length +
    marks.decisions.length ===
    0 && marks.stop === null;
