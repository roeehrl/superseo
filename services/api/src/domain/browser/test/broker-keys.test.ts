/** `BROKER_PUBLIC_KEYS` as the configuration gives it. Chapter 24 section 8. */
import { expect, it } from 'vitest';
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
