/** Days and weeks of an organization, in its own time zone. */

export interface LocalTime {
  /** YYYY-MM-DD */
  readonly date: string;
  readonly minutes: number;
}

const minute = 60_000;
const day = 86_400_000;

const formats = new Map<string, Intl.DateTimeFormat>();
function formatOf(zone: string): Intl.DateTimeFormat {
  let format = formats.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    formats.set(zone, format);
  }
  return format;
}

/** Whether the program knows a zone by this name. */
export function isZone(zone: string): boolean {
  try {
    formatOf(zone);
    return true;
  } catch {
    return false;
  }
}

export function localTime(at: Date, zone: string): LocalTime {
  const parts = new Map<string, string>(
    formatOf(zone)
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  );
  const part = (type: string) => parts.get(type) ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

const asUtc = ({ date, minutes }: LocalTime): number => Date.parse(`${date}T00:00:00Z`) + minutes * minute;

/** The moment of a local time. A time that the clocks skip is the one after the gap. */
export function momentOf(local: LocalTime, zone: string): Date {
  const wanted = asUtc(local);
  let at = wanted;
  for (let round = 0; round < 3; round += 1) {
    const off = wanted - asUtc(localTime(new Date(at), zone));
    if (off === 0) break;
    at += off;
  }
  return new Date(at);
}

export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * day).toISOString().slice(0, 10);

/** 1 is Monday. */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** The Monday of the week of a day. */
export const weekOf = (date: string): string => addDays(date, 1 - weekdayOf(date));
