/** From a value to a place on the drawing. A chart's axis starts at zero unless its scale is a log one. */

export interface Scale {
  at(value: number): number;
  /** The value at a place, for reading a chart under the pointer. */
  back(place: number): number;
  readonly domain: readonly [number, number];
  readonly range: readonly [number, number];
}

type Pair = readonly [number, number];

export function linearScale(domain: Pair, range: Pair): Scale {
  const span = domain[1] - domain[0];
  const room = range[1] - range[0];
  return {
    domain,
    range,
    // A domain of one value, such as one day of data, sits in the middle of its room.
    at: (value) => (span === 0 ? range[0] + room / 2 : range[0] + ((value - domain[0]) / span) * room),
    back: (place) => (room === 0 ? domain[0] : domain[0] + ((place - range[0]) / room) * span),
  };
}

/** Equal steps are equal factors. A value at or under zero has no place on it: it stands at the start. */
export function logScale(domain: Pair, range: Pair): Scale {
  const low = Math.max(domain[0], Number.MIN_VALUE);
  const inner = linearScale([Math.log10(low), Math.log10(Math.max(domain[1], low))], range);
  return {
    domain: [low, domain[1]],
    range,
    at: (value) => (value <= low ? range[0] : inner.at(Math.log10(value))),
    back: (place) => 10 ** inner.back(place),
  };
}

export const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), high);

/** Round values from zero to at least the largest one, for the lines of a grid. Whole numbers for counts. */
export function niceTicks(largest: number, about = 4, options: { whole?: boolean } = {}): number[] {
  if (!(largest > 0) || !Number.isFinite(largest)) return [0, 1];
  const rough = largest / Math.max(1, about);
  const unit = 10 ** Math.floor(Math.log10(rough));
  const steps = options.whole && unit <= 1 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  let step = (steps.find((size) => size * unit >= rough * 0.999) ?? 10) * unit;
  if (options.whole) step = Math.max(1, Math.round(step));
  const count = Math.ceil(largest / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(12)));
}

/** Rings and lines of a log scale: 10, 30, 100, 300, 1,000. Each is about three times the one before. */
export function logTicks(largest: number, smallest = 10): number[] {
  const ticks: number[] = [];
  const start = 10 ** Math.floor(Math.log10(Math.max(smallest, 1e-9)));
  for (let ten = start; ; ten *= 10) {
    for (const tick of [ten, 3 * ten]) {
      ticks.push(Number(tick.toPrecision(12)));
      if (tick >= largest && ticks.length > 2) return ticks;
    }
  }
}

/** Which of the values get a label, so that no two labels touch. The last one always has its label. */
export function spacedOut(
  places: readonly number[],
  widths: readonly number[],
  gap = 12,
  bounds?: readonly [number, number],
): number[] {
  if (places.length === 0) return [];
  const center = (index: number) => {
    const at = places[index] ?? 0;
    if (bounds === undefined) return at;
    const half = (widths[index] ?? 0) / 2;
    return clamp(at, bounds[0] + half, Math.max(bounds[1] - half, bounds[0] + half));
  };
  for (let step = 1; step <= places.length; step += 1) {
    const chosen: number[] = [];
    for (let index = places.length - 1; index >= 0; index -= step) chosen.unshift(index);
    const fits = chosen.every((index, position) => {
      const next = chosen[position + 1];
      if (next === undefined) return true;
      const end = center(index) + (widths[index] ?? 0) / 2;
      const start = center(next) - (widths[next] ?? 0) / 2;
      return start - end >= gap;
    });
    if (fits) return chosen;
  }
  return [places.length - 1];
}
