import { createHash } from 'node:crypto';
import type { IdSource } from '@superseo/api-contract/primitives';

/**
 * The fixed id of a named record: the same words always give the same id, in every process.
 *
 *   fixedId('product', 'pad')
 */
export function fixedId(kind: string, name: string): string {
  const hex = createHash('sha256').update(`${kind}:${name}`).digest('hex');
  // A valid id of version 8, which the standard keeps for ids made by a rule of one's own.
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

export interface TestIds extends IdSource {
  /** The ids given out so far, the first one first. */
  readonly given: readonly string[];
}

/** Ids in a known order: ...0001, ...0002. `series` keeps two sources of one test apart. */
export function createTestIds(series = 0): TestIds {
  const given: string[] = [];
  return {
    given,
    next() {
      const id = `${series.toString(16).padStart(8, '0')}-0000-4000-8000-${(given.length + 1)
        .toString(16)
        .padStart(12, '0')}`;
      given.push(id);
      return id;
    },
  };
}
