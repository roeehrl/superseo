/**
 * The days of an organization, in the time zone that an answer names. A day is `2027-01-12`, as the contracts write it,
 * and `format.day` takes it as it is. A day is not always 24 hours long, so none of this is a sum of hours.
 */
import { dayMs } from '@superseo/ui/charts';

/** What the clocks show there, read as if it were UTC. */
function wallOf(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute'), of('second'));
}

const timeOf = (moment: number | string): number =>
  typeof moment === 'number' ? moment : new Date(moment).getTime();

/** The day that a moment is in, there. */
export const dayIn = (moment: number | string, zone: string): string =>
  new Date(wallOf(timeOf(moment), zone)).toISOString().slice(0, 10);

/** So many days after a day, or before it. */
export const plusDays = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + count * dayMs).toISOString().slice(0, 10);

/** The moment at which a day begins there: midnight, or the first moment after it where the clocks jump over it. */
export function midnightOf(day: string, zone: string): number {
  const wall = Date.parse(`${day}T00:00:00.000Z`);
  // The clocks change once at most in the days around it, so one of these two is how far they are from UTC then.
  const before = wall - (wallOf(wall - dayMs, zone) - (wall - dayMs));
  const after = wall - (wallOf(wall + dayMs, zone) - (wall + dayMs));
  const found = [before, after].filter((at) => wallOf(at, zone) === wall);
  return found.length === 0 ? before : Math.min(...found);
}

/** Midnight of the day that a moment is in, there. */
export const startOfDay = (at: number, zone: string): number => midnightOf(dayIn(at, zone), zone);

/** The first day of each week of the line, for the captions under it. The first one is today. */
export const weeksOf = (from: number, end: number): readonly number[] =>
  Array.from({ length: Math.floor((end - from) / (7 * dayMs)) + 1 }, (_, week) => from + week * 7 * dayMs);
