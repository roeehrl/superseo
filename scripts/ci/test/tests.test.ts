import { describe, expect, test } from 'vitest';
import { shapeDifferences } from '../../../packages/connectors/src/core/recording.ts';
import { createIds, realFaults } from '../old-client/ids.ts';
import { findForms } from '../switched-off.ts';
import { jobs, mayBeSkipped, notRun, partProblems } from '../test.ts';

describe('the test jobs', () => {
  const part = { name: 'One', packages: ['packages/ui'], shards: 1, when: 'change' } as const;

  test('hold every package once', () => {
    expect(partProblems(['packages/ui'], { part })).toEqual([]);
    expect(partProblems(['packages/ui', 'packages/new'], { part })).toEqual([
      'packages/new is in no part of scripts/ci/test.ts',
    ]);
    expect(partProblems([], { part })).toHaveLength(1);
    expect(partProblems(['packages/ui'], { part, two: part })).toHaveLength(1);
  });
  test('have a name of their own, and isolation is one of them', () => {
    const names = jobs().map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.some((name) => /isolation/i.test(name))).toBe(true);
  });
});

test('a test that did not run is told, unless its file is on the list', () => {
  const assertionResults = [
    { status: 'passed', fullName: 'a' },
    { status: 'skipped', fullName: 'b' },
  ];
  const report = {
    numPassedTests: 1,
    numFailedTests: 0,
    testResults: [{ name: '/r/x.test.ts', startTime: 0, endTime: 1, assertionResults }],
  };
  expect(notRun(report, new Set(), '/r')).toEqual(['x.test.ts: "b" did not run (skipped)']);
  expect(notRun(report, new Set(['x.test.ts']), '/r')).toEqual([]);
});

test('a test that runs on one system alone may not be skipped there', () => {
  const list = [{ file: 'a.test.ts' }, { file: 'b.test.ts', runs_on: 'linux' }] as const;
  expect([...mayBeSkipped(list, 'linux')]).toEqual(['a.test.ts']);
  expect([...mayBeSkipped(list, 'darwin')]).toEqual(['a.test.ts', 'b.test.ts']);
});

describe('a test that is switched off', () => {
  test.each([
    "test.skip('a', () => {});",
    "it.only('a', () => {});",
    "describe.skipIf(x)('a', () => {});",
    "test.todo('a');",
  ])('is found: %s', (text) => {
    expect(findForms(text)).toHaveLength(1);
  });
  test('is not seen in a word of the test', () => {
    expect(findForms("test('skips a draft', () => { list.skip(3); });")).toEqual([]);
  });
});

describe('the old client', () => {
  test('leaves new fields alone, and nothing else', () => {
    const fresh = { code: 'unrecognized_keys', path: ['items', 0], message: 'new' };
    const gone = { code: 'invalid_type', path: ['items', 0, 'id'], message: 'Required' };
    expect(realFaults([fresh])).toEqual([]);
    expect(realFaults([fresh, gone])).toEqual(['items.0.id: Required']);
    expect(
      realFaults([{ code: 'invalid_union', path: [], message: 'none', errors: [[gone], [fresh]] }]),
    ).toEqual([]);
    expect(
      realFaults([{ code: 'invalid_union', path: [], message: 'none', errors: [[gone], [gone]] }]),
    ).toHaveLength(1);
  });
  test('learns the ids that open a record', () => {
    const ids = createIds();
    expect(ids.inputFor(['fact_id'])).toBeNull();
    ids.learn('fact', { items: [{ id: 'f1', product_id: 'p1' }, { id: 'f2' }] });
    expect(ids.inputFor(['fact_id', 'product_id'])).toEqual({ fact_id: 'f1', product_id: 'p1' });
    expect(ids.inputFor([])).toEqual({});
  });
});

test('a recording that has lost a field is out of date, and one that has gained some is not', () => {
  expect(shapeDifferences({ a: 1, b: 'x' }, { a: 2 })).not.toEqual([]);
  expect(shapeDifferences({ a: 1 }, { a: 2, b: 'new' })).toEqual([]);
});
