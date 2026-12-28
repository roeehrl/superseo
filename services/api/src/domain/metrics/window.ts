/** Windows of days. Chapter 15 section 5. Days are never converted: a window is a pair of dates. */
import { refuse } from '@superseo/api-contract/ops';
import {
  type Days,
  daysSchema,
  type NamedWindow,
  namedWindows,
} from '@superseo/api-contract/ops/main/metric';
import type { ReadContext } from '../../context.ts';
import { addDays, localTime } from '../release/zone.ts';
import type { Reference } from './reference.ts';

const lengths: Readonly<Record<NamedWindow, number>> = { '28d': 28, prev: 28, '6w': 42, '12w': 84 };
/** The most days that are read at once. */
const most = 400;

/** The last and the first day are both in it. */
export const lengthOf = ({ from, to }: Days): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

export const lastDays = (to: string, days: number): Days => ({ from: addDays(to, 1 - days), to });

/** The same number of days that come right before. */
export const daysBefore = (window: Days): Days => ({
  from: addDays(window.from, -lengthOf(window)),
  to: addDays(window.from, -1),
});

export interface Window {
  readonly days: Days;
  /**
   * The last day of which a reading counts for a number that is not added up, such as stars: today, for a
   * window that ends yesterday, since such a number is shown as read.
   */
  readonly read_to: string;
  readonly today: string;
}

export async function timeZoneOf(ctx: ReadContext): Promise<string> {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return time_zone;
}

/** Two days in one text, as `window` of an input has them. */
function daysIn(text: string): Days {
  const [from, to] = text.split('_');
  const days = daysSchema.safeParse({ from, to });
  if (!days.success) throw refuse.invalid('window', 'Give two days as 2026-12-15_2027-01-11.');
  return days.data;
}

/** The window as days. A named one ends yesterday, in the time zone of the organization. */
export async function windowOf(ctx: ReadContext, given: string | Days = '28d'): Promise<Window> {
  const today = localTime(ctx.now, await timeZoneOf(ctx)).date;
  const yesterday = addDays(today, -1);
  const named = namedWindows.find((name) => name === given);
  if (named !== undefined) {
    const last = lastDays(yesterday, lengths[named]);
    const days = named === 'prev' ? daysBefore(last) : last;
    return { days, read_to: named === 'prev' ? days.to : today, today };
  }
  const asked = typeof given === 'string' ? daysIn(given) : given;
  if (asked.from > asked.to) throw refuse.invalid('window', 'The window ends before it begins.');
  if (lengthOf(asked) > most) throw refuse.invalid('window', `A window has up to ${most} days.`);
  return { days: asked, read_to: asked.to === yesterday ? today : asked.to, today };
}

/** The window of a reference, which is the same on every day that it is read. Chapter 15 section 6. */
export async function windowOfReference(
  ctx: ReadContext,
  { window, read_to }: Pick<Reference, 'window' | 'read_to'>,
): Promise<Window> {
  return { ...(await windowOf(ctx, window)), read_to: read_to ?? window.to };
}
