import { createTestClock } from '@superseo/testing';
import { Redis } from 'ioredis';
import { afterAll, expect, test } from 'vitest';
import { createRates } from '../../src/adapters/rates.ts';

const redis = new Redis('redis://127.0.0.1:6379/0');
const who = `test:${globalThis.crypto.randomUUID()}`;
afterAll(async () => {
  await redis.del(`rate:calls:${who}`, `rate:calls:${who}:other`);
  redis.disconnect();
});

test('a bucket gives its burst, then one at a time, and never that of another caller', async () => {
  const clock = createTestClock();
  const rates = createRates({ redis, clock });
  const limit = { name: 'calls', amount: 60, per_ms: 60_000, burst: 3 };
  for (let n = 0; n < 3; n += 1) expect(await rates.take(limit, who)).toEqual({ ok: true });
  expect(await rates.take(limit, who)).toEqual({
    ok: false,
    retry_at: new Date(clock.now().getTime() + 1000),
  });
  expect(await rates.take(limit, `${who}:other`)).toEqual({ ok: true });
  await clock.advance(1000);
  expect(await rates.take(limit, who)).toEqual({ ok: true });
  expect((await rates.take(limit, who)).ok).toBe(false);
  await clock.advance(3_600_000);
  for (let n = 0; n < 3; n += 1) expect((await rates.take(limit, who)).ok).toBe(true);
  expect((await rates.take(limit, who)).ok).toBe(false);
});
