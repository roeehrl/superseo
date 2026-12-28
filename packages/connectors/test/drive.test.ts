/** The clock of a test moves only while nothing real is running. */
import { createTestClock } from '@superseo/testing';
import { expect, test } from 'vitest';
import { createRealWork, drive } from '../src/core/suite.ts';

/** As a query on a busy machine: it takes real turns of the program, and no time of the clock. */
async function slow<Result>(result: Result): Promise<Result> {
  for (let turn = 0; turn < 500; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  return result;
}

test('a deadline is not reached while real work runs, however long it takes', async () => {
  const clock = createTestClock();
  const real = createRealWork();
  const start = clock.now().getTime();
  const deadline = clock.wait(1_000).then(() => 'too late');
  const work = (async () => {
    await clock.wait(500);
    const first = await real.track(slow('first'));
    return [first, await real.track(slow('second')), clock.now().getTime() - start];
  })();
  expect(await drive(clock, Promise.race([work, deadline]), real)).toEqual(['first', 'second', 500]);
  expect(real.busy).toBe(false);
});

test('real work that fails is over too, and what nothing moves is named', async () => {
  const clock = createTestClock();
  const real = createRealWork();
  const work = real.track(slow(null).then(() => Promise.reject(new Error('The database is gone'))));
  await expect(drive(clock, work, real)).rejects.toThrow('The database is gone');
  await expect(drive(clock, new Promise(() => {}), real)).rejects.toThrow('waits for something');
});
