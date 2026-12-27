/** The days of a line, in the time zone that its answer names. */
import { dayMs } from '@superseo/ui/charts';

/** Midnight of the day that a moment is in, there. */
export function startOfDay(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return at - ((of('hour') * 60 + of('minute')) * 60 + of('second')) * 1000 - (at % 1000);
}

/** The first day of each week of the line, for the captions under it. The first one is today. */
export const weeksOf = (from: number, end: number): readonly number[] =>
  Array.from({ length: Math.floor((end - from) / (7 * dayMs)) + 1 }, (_, week) => from + week * 7 * dayMs);
