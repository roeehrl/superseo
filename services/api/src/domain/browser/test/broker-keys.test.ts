/** `BROKER_PUBLIC_KEYS` as the configuration gives it. Chapter 24 section 8. */
import { expect, it } from 'vitest';
import { readConfig } from '../../../config.ts';
import { testEnvironment } from '../../../testing.ts';
import { brokerKeysOf, readBrokerKeys } from '../broker-keys.ts';

const key = (byte: number, length = 32) => Buffer.alloc(length, byte).toString('base64');

it('reads the newest pair first and the one before it, and takes no other text', () => {
  const values = { BROKER_PUBLIC_KEYS: `${key(1)}:${key(2)}, ${key(3)}:${key(4)}` };
  expect(brokerKeysOf({ values }).map(({ identity, sealing }) => [identity[0], sealing[0]])).toEqual([
    [1, 2],
    [3, 4],
  ]);
  expect(brokerKeysOf({ values: {} })).toEqual([]);
  for (const wrong of [key(1), `${key(1)}:${key(2, 31)}`, `${key(1)}:${key(2)},`, 'none']) {
    expect(() => readBrokerKeys(wrong)).toThrow('BROKER_PUBLIC_KEYS');
  }
});

it('is a variable of the main server, which does not start with keys that it cannot read', () => {
  const start = (given: Record<string, string>, server: 'main' | 'admin' = 'main') =>
    readConfig({ ...testEnvironment(server), ...given }, () => 'a secret');
  const BROKER_PUBLIC_KEYS = `${key(1)}:${key(2)}`;
  expect(brokerKeysOf(start({ BROKER_PUBLIC_KEYS }))).toHaveLength(1);
  expect(brokerKeysOf(start({}))).toEqual([]);
  expect(() => start({ BROKER_PUBLIC_KEYS: key(1) })).toThrow('BROKER_PUBLIC_KEYS: One or two pairs');
  expect(() => start({ BROKER_PUBLIC_KEYS }, 'admin')).toThrow('BROKER_PUBLIC_KEYS: not a variable');
});
