/** The dates of a stream, of a product and of the organization. Chapter 21 section 28. */
import { localTime } from '../release/zone.ts';
import type { End, Stream } from './types.ts';

/** The earliest of what can stop it. Null: it has stopped, or no end of it is known. */
export const endOf = (stream: Stream): End | null => (stream.runs ? (stream.ends[0] ?? null) : null);

export interface FirstStop {
  readonly stream: Stream;
  readonly end: End;
}

export interface ProductDates {
  readonly product_id: string;
  /** The first day on which some of its planned work stops for want of a person. */
  readonly first_stop: FirstStop | null;
  readonly streams: readonly Stream[];
}

export interface Horizon {
  readonly products: readonly ProductDates[];
  /** The earliest date among the products. */
  readonly first_stop: FirstStop | null;
  /** The latest of the products' dates: from then on every product has something stopped. */
  readonly runs_alone_until: Date | null;
}

const earliest = (stops: readonly (FirstStop | null)[]): FirstStop | null =>
  stops.reduce<FirstStop | null>(
    (first, stop) => (stop !== null && (first === null || stop.end.at < first.end.at) ? stop : first),
    null,
  );

export function firstStopOf(streams: readonly Stream[]): FirstStop | null {
  return earliest(
    streams.map((stream) => {
      const end = endOf(stream);
      return end === null ? null : { stream, end };
    }),
  );
}

/** `productIds` names every product, also one that has no stream. */
export function horizonOf(productIds: readonly string[], streams: readonly Stream[]): Horizon {
  const products = productIds.map((product_id) => {
    const own = streams.filter((stream) => stream.product_id === product_id);
    return { product_id, streams: own, first_stop: firstStopOf(own) };
  });
  const dates = products.flatMap(({ first_stop }) => (first_stop === null ? [] : [first_stop.end.at]));
  return {
    products,
    first_stop: earliest(products.map(({ first_stop }) => first_stop)),
    runs_alone_until: dates.reduce<Date | null>((last, at) => (last === null || at > last ? at : last), null),
  };
}

const dayNumber = (at: Date, zone: string): number =>
  Date.parse(`${localTime(at, zone).date}T00:00:00Z`) / 86_400_000;

/** `ops.runway_days`: the days between today and the day of a date, in the organization's own time zone. */
export const daysUntil = (until: Date, now: Date, zone: string): number =>
  Math.max(0, dayNumber(until, zone) - dayNumber(now, zone));
