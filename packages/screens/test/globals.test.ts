import { createFormatter, formatMessage } from '@superseo/i18n';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { config, z } from 'zod';
import { added } from '#platform/globals.ts';
import '../src/globals.ts';

vi.mock('expo-crypto', () => ({
  randomUUID: () => 'c0ffee00-0000-4000-8000-000000000001',
  getRandomValues: (bytes: Uint8Array) => bytes.fill(7),
}));

afterEach(() => vi.unstubAllGlobals());

it('is the side of the browser here, which lacks nothing', () => {
  expect(added).toEqual([]);
});

it('makes no code at run time, which the rules of the page forbid', () => {
  expect(config().jitless).toBe(true);
  const made = vi.fn();
  vi.stubGlobal('Function', made);
  expect(z.strictObject({ id: z.uuid() }).safeParse({ id: 'x' }).success).toBe(false);
  expect(made).not.toHaveBeenCalled();
});

it('gives the engine of a phone the plurals, the lists and the random numbers it lacks', async () => {
  const {
    Locale: _locale,
    PluralRules: _plural,
    ListFormat: _list,
    ...hermes
  } = Object.fromEntries(
    Object.getOwnPropertyNames(Intl).map((name) => [name, Intl[name as keyof typeof Intl]]),
  );
  vi.stubGlobal('Intl', hermes);
  vi.stubGlobal('crypto', undefined);
  const sorted = Object.getOwnPropertyDescriptor(Array.prototype, 'toSorted') as PropertyDescriptor;
  Reflect.deleteProperty(Array.prototype, 'toSorted');
  onTestFinished(() => void Object.defineProperty(Array.prototype, 'toSorted', sorted));
  expect(() =>
    formatMessage('en', { one: '{count} draft', other: '{count} drafts' }, { count: 1 }),
  ).toThrow();

  const phone = await import('../src/platform/native/globals.ts');

  expect(phone.added).toEqual(['crypto.getRandomValues', 'crypto.randomUUID']);
  expect(globalThis.crypto.randomUUID()).toBe('c0ffee00-0000-4000-8000-000000000001');
  expect(formatMessage('en', { one: '{count} draft', other: '{count} drafts' }, { count: 1 })).toBe(
    '1 draft',
  );
  expect(formatMessage('en', { one: '{count} draft', other: '{count} drafts' }, { count: 2 })).toBe(
    '2 drafts',
  );
  const given = [3, 1, 2];
  expect([given.toSorted(), given.toSorted((one, other) => other - one), given]).toEqual([
    [1, 2, 3],
    [3, 2, 1],
    [3, 1, 2],
  ]);
  const format = createFormatter('en');
  expect(format.list(['a', 'b', 'c'])).toBe('a, b and c');
  expect(format.duration(93_600_000)).toBe('1 day, 2 hours');
});
