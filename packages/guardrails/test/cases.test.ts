import { describe, expect, test } from 'vitest';
import { allRuns, missingCases, wrongWith } from '../cases/index.ts';

test('every rule of the manifest has a text that raises it and one that passes', () => {
  expect(missingCases()).toEqual([]);
});

describe('the cases', () => {
  test.each(
    allRuns().map((run) => [`${run.check}, ${run.flag}, ${run.kind}: ${run.case.name}`, run] as const),
  )('%s', async (_, run) => {
    expect(await wrongWith(run)).toBeNull();
  });
});
