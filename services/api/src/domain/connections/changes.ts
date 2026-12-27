/** The changes that providers announced with a date: chapter 04 section 4, chapter 18b sections 3.1 and 5.7. */
import { datedChanges } from '@superseo/api-contract/manifest/providers';

const day = 86_400_000;
/**
 * 18b section 5.7 flags a change inside its warning time and gives no number. A quarter is long enough to
 * move to another version of an API, and flags the two changes that the mockup counts as ahead.
 */
export const changeWarningDays = 90;

const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** The first and the last day it can fall on: one day, or a month where the provider named no day. */
function spanOf(change: { readonly date: string | null; readonly when: string }): {
  from: number;
  to: number;
} {
  if (change.date !== null) {
    const at = Date.parse(`${change.date}T00:00:00Z`);
    return { from: at, to: at };
  }
  const [, name = '', year = ''] = /([A-Z][a-z]+) (\d{4})/.exec(change.when) ?? [];
  const month = months.indexOf(name);
  if (month < 0) throw new Error(`A dated change with no month: ${change.when}`);
  return { from: Date.UTC(Number(year), month, 1), to: Date.UTC(Number(year), month + 1, 0) };
}

export interface ChangeAhead {
  readonly key: string;
  readonly provider: string | null;
  readonly date: string | null;
  readonly when: string;
  readonly change: string;
  readonly platform_does: string;
  readonly days_left: number;
  readonly is_near: boolean;
}

/** What is still ahead, the nearest first. Of one provider, when it is named. */
export function changesAhead(now: Date, providers?: readonly string[]): ChangeAhead[] {
  const today = Math.floor(now.getTime() / day) * day;
  return datedChanges
    .filter(
      (entry) => providers === undefined || (entry.provider !== null && providers.includes(entry.provider)),
    )
    .map((entry) => ({ entry, span: spanOf(entry) }))
    .filter(({ span }) => span.to >= today)
    .sort((a, b) => a.span.from - b.span.from)
    .map(({ entry, span }) => {
      const { key, provider, date, when, change, platform_does } = entry;
      const days_left = Math.max(0, (span.from - today) / day);
      return {
        key,
        provider,
        date,
        when,
        change,
        platform_does,
        days_left,
        is_near: days_left <= changeWarningDays,
      };
    });
}

/** As the main app shows them, on the card of their provider. */
export const changesOf = (now: Date, provider: string) =>
  changesAhead(now, [provider]).map(({ key, date, when, change, platform_does }) => ({
    key,
    date,
    when,
    change,
    platform_does,
  }));
