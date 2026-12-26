import { describe, expect, it } from 'vitest';
import { createTestClock, hours, minutes } from '../src/index.ts';

describe('the test clock', () => {
  it('starts at Tuesday 12 January 2027, 09:00 UTC, and stands still', () => {
    const clock = createTestClock();
    expect(clock.now().toUTCString()).toBe('Tue, 12 Jan 2027 09:00:00 GMT');
    expect(clock.now()).toEqual(clock.now());
  });

  it('wakes each wait at its own time, in order, and those started on the way', async () => {
    const clock = createTestClock();
    const woke: string[] = [];
    const at = (name: string) => woke.push(`${name} ${clock.now().toISOString().slice(11, 16)}`);
    void clock.wait(hours(4)).then(() => at('second'));
    void clock.wait(hours(1)).then(async () => {
      at('first');
      await clock.wait(minutes(30));
      at('nested');
    });
    await clock.advance(hours(5));
    expect(woke).toEqual(['first 10:00', 'nested 10:30', 'second 13:00']);
    expect(clock.now().toISOString()).toBe('2027-01-12T14:00:00.000Z');
    expect(clock.waiting).toBe(0);
  });

  it('rejects a wait that is aborted, and forgets it', async () => {
    const clock = createTestClock();
    const stop = new AbortController();
    const waiting = clock.wait(1000, stop.signal);
    stop.abort(new Error('stopped'));
    await expect(waiting).rejects.toThrow('stopped');
    expect(clock.waiting).toBe(0);
  });

  it('goes back only when it is set', async () => {
    const clock = createTestClock();
    await expect(clock.advanceTo('2027-01-01T00:00:00Z')).rejects.toThrow('Use set');
    clock.set('2027-01-01T00:00:00Z');
    expect(clock.now().toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});
