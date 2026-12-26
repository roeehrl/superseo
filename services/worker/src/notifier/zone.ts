/** Times of day of one person, in their own time zone. Chapter 05 section 6.4. */

const minute = 60_000;
const day = 86_400_000;

export interface LocalTime {
  /** YYYY-MM-DD */
  readonly date: string;
  /** Since midnight. */
  readonly minutes: number;
}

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

/** The zone when the program knows it, and otherwise the one that is given instead. */
export function knownZone(zone: string | null, otherwise: string): string {
  if (zone === null) return otherwise;
  try {
    formatOf(zone);
    return zone;
  } catch {
    return otherwise;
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
  let before = at;
  for (let round = 0; round < 3; round += 1) {
    const off = wanted - asUtc(localTime(new Date(at), zone));
    if (off === 0) return new Date(at);
    before = at;
    at += off;
  }
  return new Date(Math.max(at, before));
}

export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * day).toISOString().slice(0, 10);

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
export const weekdayOf = (date: string): string =>
  weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 'monday';

/** `07:30` or `07:30:00`, as a column of the type time gives it. */
export function minutesOf(time: string): number {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
}

/** The last moment at which a clock of this zone showed this time of day. */
export function lastTime(now: Date, zone: string, minutes: number): Date {
  const { date } = localTime(now, zone);
  const today = momentOf({ date, minutes }, zone);
  return today <= now ? today : momentOf({ date: addDays(date, -1), minutes }, zone);
}

/** The next moment at which a clock of this zone shows this time of day. */
export function nextTime(now: Date, zone: string, minutes: number): Date {
  const { date } = localTime(now, zone);
  const today = momentOf({ date, minutes }, zone);
  return today > now ? today : momentOf({ date: addDays(date, 1), minutes }, zone);
}
