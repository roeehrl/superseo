/** Reads a value out of an answer whose shape belongs to the operation. */

type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `run.state` of `{ run: { state: 'done' } }`. Undefined when a part of the way is missing. */
export function at(value: unknown, path: string): unknown {
  let held = value;
  for (const part of path.split('.')) {
    if (!isFields(held)) return undefined;
    held = held[part];
  }
  return held;
}

const firstOf =
  <Kind>(is: (value: unknown) => value is Kind) =>
  (value: unknown, ...paths: readonly string[]): Kind | undefined => {
    for (const path of paths) {
      const found = at(value, path);
      if (is(found)) return found;
    }
    return undefined;
  };

export const textAt = firstOf((value): value is string => typeof value === 'string');
export const numberAt = firstOf((value): value is number => typeof value === 'number');
export const listAt = firstOf((value): value is readonly unknown[] => Array.isArray(value));

/** An event number, which may be written as text. */
export function eventNumberAt(value: unknown, ...paths: readonly string[]): number | undefined {
  for (const path of paths) {
    const found = Number(at(value, path) ?? Number.NaN);
    if (Number.isInteger(found) && found >= 0) return found;
  }
  return undefined;
}
