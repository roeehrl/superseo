/** What a switch that is on stops. Chapter 25 section 12. */
import { featureSwitches } from '@superseo/api-contract/ops';
import { expect, test } from 'vitest';
import { isStopped, type Switches } from '../../src/pipeline/switches.ts';

const on = (...keys: string[]): Switches => ({
  on: new Map(keys.map((key) => [key, ''])),
  agentsPaused: false,
});

test('a suspended organization has every kind of work stopped, and another switch its own kind', () => {
  const kinds = [...new Set(featureSwitches.flatMap(({ stops }) => (stops === null ? [] : [stops])))];
  expect(kinds).toContain('browser');
  for (const kind of kinds) {
    expect(isStopped(on('abuse.suspend'), kind), kind).toBe(true);
    expect(isStopped(on(), kind), kind).toBe(false);
  }
  expect(isStopped(on('kill.browser'), 'browser')).toBe(true);
  expect(isStopped(on('kill.browser', 'cloud_signed_in'), 'outbound')).toBe(false);
  expect(isStopped(on('kill.outbound'), 'everything')).toBe(false);
});
