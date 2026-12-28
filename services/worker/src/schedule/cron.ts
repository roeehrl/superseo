/** The times of a five-field cron expression, in UTC, on the clock that is passed in. */
import { parseCronItem } from 'graphile-worker';

const minute = 60_000;
export type Cron = (at: Date) => boolean;

/** Throws when the expression is wrong. */
export function parseCron(expression: string): Cron {
  const { match } = parseCronItem({ task: 'schedule', match: expression });
  return (at) =>
    match({
      min: at.getUTCMinutes(),
      hour: at.getUTCHours(),
      date: at.getUTCDate(),
      month: at.getUTCMonth() + 1,
      dow: at.getUTCDay(),
    });
}

/** The newest time in (after, now], or null. A worker that was down for days runs a schedule once. */
export function lastDue(cron: Cron, after: Date, now: Date): Date | null {
  const most = 40 * 24 * 60;
  let at = Math.floor(now.getTime() / minute) * minute;
  for (let step = 0; step < most && at > after.getTime(); step += 1, at -= minute) {
    if (cron(new Date(at))) return new Date(at);
  }
  return null;
}

/** The first time after `now`, inside the next 40 days. */
export function nextDue(cron: Cron, now: Date): Date | null {
  const most = 40 * 24 * 60;
  let at = Math.floor(now.getTime() / minute) * minute + minute;
  for (let step = 0; step < most; step += 1, at += minute) {
    if (cron(new Date(at))) return new Date(at);
  }
  return null;
}
