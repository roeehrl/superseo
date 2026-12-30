/** Numbers, dates, durations and money through Intl, in the locale's way (05 section 7). */
import { type AnyLocale, localeEntry, pseudoLocale, sourceLocale } from './locales.ts';
import { pseudoFormatted } from './pseudo.ts';

export interface FormatOptions {
  /** The person's time zone, as `Europe/London`. Times are UTC without one. */
  readonly timeZone?: string;
}

export type DurationUnit = 'day' | 'hour' | 'minute' | 'second';

const unitMs: readonly (readonly [DurationUnit, number])[] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
  ['second', 1000],
];

export interface Formatter {
  number(value: number, options?: Intl.NumberFormatOptions): string;
  /** A share between 0 and 1. */
  percent(share: number, decimals?: number): string;
  /** A figure that is sampled, with its range: "22% 15–30". All three are shares between 0 and 1. */
  shareWithRange(share: number, low: number, high: number): string;
  /** Millionths of a unit of money, as every `_micros` field holds it. Dollars unless it says otherwise. */
  money(micros: number, currency?: string): string;
  /** "Thu 14 Jan". A day of the calendar, `2027-01-14`, is that day in every time zone. */
  day(moment: Date | string): string;
  /** "14 Jan 2027". It takes a day of the calendar too. */
  date(moment: Date | string): string;
  /** "08:21". */
  time(moment: Date | string): string;
  /** "Thu 14 Jan, 08:21". */
  dateTime(moment: Date | string): string;
  /** The two largest units that are not zero: "2 days, 3 hours". */
  duration(ms: number, style?: 'long' | 'short'): string;
  list(items: readonly string[], type?: 'conjunction' | 'disjunction' | 'unit'): string;
  /** Friendly language name with BCP-47 code, using Intl.DisplayNames when available. */
  language(code: string): string;
  /** Time zone identifier formatted through the locale wrapper. */
  timeZone(zone: string): string;
}

/** `2027-01-14` is no moment. Read as one it is midnight in UTC, which is the day before in half of the world. */
const isDay = (moment: Date | string) => typeof moment === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(moment);

export function createFormatter(locale: AnyLocale, options: FormatOptions = {}): Formatter {
  if (locale === pseudoLocale.key) {
    const english = createFormatter(sourceLocale(locale), options);
    return {
      ...english,
      day: (moment) => pseudoFormatted(english.day(moment)),
      date: (moment) => pseudoFormatted(english.date(moment)),
      dateTime: (moment) => pseudoFormatted(english.dateTime(moment)),
      duration: (ms, style) => pseudoFormatted(english.duration(ms, style)),
      list: (items, type) => pseudoFormatted(english.list(items, type)),
      language: (code) => pseudoFormatted(english.language(code)),
      timeZone: (zone) => pseudoFormatted(english.timeZone(zone)),
    };
  }
  const { intl } = localeEntry(locale);
  const timeZone = options.timeZone ?? 'UTC';
  const zoneOf = (moment: Date | string) => (isDay(moment) ? 'UTC' : timeZone);

  const number = (value: number, more: Intl.NumberFormatOptions = {}) =>
    new Intl.NumberFormat(intl, more).format(value);
  const percent = (share: number, decimals = 0) =>
    number(share, { style: 'percent', maximumFractionDigits: decimals });
  const list: Formatter['list'] = (items, type = 'conjunction') =>
    new Intl.ListFormat(intl, { type, style: type === 'unit' ? 'short' : 'long' }).format(items);

  /** The parts of a moment in the zone, so that the order of the English forms is the design's own. */
  function parts(moment: Date | string): Record<string, string> {
    const format = new Intl.DateTimeFormat(intl, {
      timeZone: zoneOf(moment),
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    return Object.fromEntries(format.formatToParts(new Date(moment)).map(({ type, value }) => [type, value]));
  }

  const day = (moment: Date | string) => {
    if (locale !== 'en') {
      return new Intl.DateTimeFormat(intl, {
        timeZone: zoneOf(moment),
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(new Date(moment));
    }
    const at = parts(moment);
    return `${at.weekday} ${at.day} ${at.month}`;
  };
  const time = (moment: Date | string) => {
    if (locale !== 'en') {
      return new Intl.DateTimeFormat(intl, {
        timeZone: zoneOf(moment),
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(moment));
    }
    const at = parts(moment);
    return `${at.hour}:${at.minute}`;
  };
  const dateTime = (moment: Date | string) => {
    if (locale !== 'en') {
      return new Intl.DateTimeFormat(intl, {
        timeZone: zoneOf(moment),
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(moment));
    }
    return `${day(moment)}, ${time(moment)}`;
  };

  return {
    number,
    percent,
    shareWithRange: (share, low, high) =>
      `${percent(share)} ${number(Math.round(low * 100))}–${number(Math.round(high * 100))}`,
    money: (micros, currency = 'USD') =>
      number(micros / 1_000_000, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }),
    day,
    date: (moment) =>
      new Intl.DateTimeFormat(intl, {
        timeZone: zoneOf(moment),
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date(moment)),
    time,
    dateTime,
    duration(ms, style = 'long') {
      let left = Math.abs(ms);
      const found: string[] = [];
      for (const [unit, size] of unitMs) {
        const count = Math.floor(left / size);
        left -= count * size;
        if (count === 0) continue;
        found.push(number(count, { style: 'unit', unit, unitDisplay: style }));
        if (found.length === 2) break;
      }
      if (found.length === 0) {
        if (Math.abs(ms) > 0) {
          return `< ${number(1, { style: 'unit', unit: 'second', unitDisplay: style })}`;
        }
        found.push(number(0, { style: 'unit', unit: 'second', unitDisplay: style }));
      }
      return list(found, 'unit');
    },
    list,
    language(code) {
      if (!('DisplayNames' in Intl)) return code;
      try {
        const names = new Intl.DisplayNames([intl], { type: 'language' });
        const name = names.of(code);
        if (name === undefined || name === '' || name.toLowerCase() === code.toLowerCase()) return code;
        return `${name} (${code})`;
      } catch {
        return code;
      }
    },
    timeZone: (zone) => zone,
  };
}
