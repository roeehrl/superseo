/**
 * The five fields of a cron expression, in UTC, read as the queue of the worker reads them: numbers, ranges,
 * lists, `*` and `*\/n`. Where both the day of the month and the day of the week are narrowed, either is enough.
 */
import { refuse } from '@superseo/api-contract/ops';

const minute = 60_000;
const day = 24 * 60 * minute;
/** 29 February comes back within 8 years, also over a year that is no leap year. */
const furthest = 8 * 366;

interface Field {
  readonly name: string;
  readonly min: number;
  readonly max: number;
}
const fields = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of the month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of the week', min: 0, max: 6 },
] as const satisfies readonly Field[];

export interface Cron {
  readonly minutes: readonly number[];
  readonly hours: readonly number[];
  readonly dates: readonly number[];
  readonly months: readonly number[];
  readonly weekdays: readonly number[];
}

/** Null: it is written wrong. */
function numbersOf(text: string, field: Field): number[] | null {
  const found = new Set<number>();
  // Sunday is 0, and 7 too.
  const top = field.name === 'day of the week' ? 7 : field.max;
  for (const part of text.split(',')) {
    const every = /^\*(?:\/(\d{1,3}))?$/.exec(part);
    const span = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(part);
    if (every !== null) {
      const step = Number(every[1] ?? 1);
      if (step < 1) return null;
      for (let value = field.min; value <= field.max; value += step) found.add(value);
    } else if (span !== null) {
      const from = Number(span[1]);
      const to = Number(span[2] ?? span[1]);
      if (from < field.min || to > top || (span[2] !== undefined && to <= from)) return null;
      for (let value = from; value <= to; value += 1) found.add(value > field.max ? field.min : value);
    } else return null;
  }
  return [...found].sort((a, b) => a - b);
}

/** Refuses an expression that is written wrong, with the field that is. */
export function parseCron(expression: string): Cron {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== fields.length) {
    throw refuse.invalid(
      'cron',
      'Give five fields: minute, hour, day of the month, month and day of the week. 03:15 every day is `15 3 * * *`.',
    );
  }
  const [minutes = [], hours = [], dates = [], months = [], weekdays = []] = fields.map((field, place) => {
    const numbers = numbersOf(parts[place] ?? '', field);
    if (numbers !== null) return numbers;
    throw refuse.invalid(
      'cron',
      `The ${field.name} \`${parts[place]}\` cannot be read. It takes ${field.min} to ${field.max}, as a number, a range such as \`1-5\`, a list or \`*/5\`.`,
    );
  });
  return { minutes, hours, dates, months, weekdays };
}

/** One space between the fields, so that the same time is the same text. */
export const tidyCron = (expression: string): string => expression.trim().split(/\s+/).join(' ');

function isOnDay(cron: Cron, at: Date): boolean {
  if (!cron.months.includes(at.getUTCMonth() + 1)) return false;
  const onDate = cron.dates.includes(at.getUTCDate());
  const onWeekday = cron.weekdays.includes(at.getUTCDay());
  const bothNarrow = cron.dates.length < 31 && cron.weekdays.length < 7;
  return bothNarrow ? onDate || onWeekday : onDate && onWeekday;
}

/** The first time after a moment. Null: there is none, as with 31 February. */
export function nextRun(cron: Cron, after: Date): Date | null {
  const first = Math.floor(after.getTime() / minute) * minute + minute;
  const today = Math.floor(first / day) * day;
  for (let step = 0; step <= furthest; step += 1) {
    const start = today + step * day;
    if (!isOnDay(cron, new Date(start))) continue;
    for (const hour of cron.hours) {
      for (const min of cron.minutes) {
        const at = start + (hour * 60 + min) * minute;
        if (at >= first) return new Date(at);
      }
    }
  }
  return null;
}
