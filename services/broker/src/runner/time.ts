/**
 * The two things about time that go wrong on a person's machine. Its clock is off after a sleep, and then no pass is
 * in time and no code of an authenticator is right: so the platform's time counts, which comes with each dial-in.
 * And the machine sleeps although it was set not to (25 section 2): that is seen from a wait that took much longer
 * than it should, and is shown in the app.
 */
import type { Clock } from '@superseo/api-contract/primitives';

/** The way of the message is part of the difference, so a small one says nothing. */
const smallestMs = 2_000;

export function createPlatformClock(machine: Clock) {
  let off = 0;
  const clock: Clock = {
    now: () => new Date(machine.now().getTime() + off),
    wait: (ms, signal) => machine.wait(ms, signal),
  };
  return {
    clock,
    /** How far the machine's own clock is behind, in seconds. Below zero: ahead. */
    get offSeconds(): number {
      return Math.round(off / 1000);
    },
    /** Answers how far the time jumped, in ms. */
    set(now: Date): number {
      const difference = now.getTime() - machine.now().getTime();
      const next = Math.abs(difference) < smallestMs ? 0 : difference;
      const jump = next - off;
      if (Math.abs(jump) < smallestMs && next !== 0) return 0;
      off = next;
      return jump;
    },
  };
}
export type PlatformClock = ReturnType<typeof createPlatformClock>;

const looksEveryMs = 15_000;
/** A busy machine is late by seconds. */
const asleepFromMs = 60_000;
const day = 24 * 60 * 60_000;

export function createWatch(machine: Clock, onSleep: (ms: number) => void) {
  let slept: { readonly until: number; readonly ms: number }[] = [];
  const recent = () => {
    const from = machine.now().getTime() - day;
    slept = slept.filter(({ until }) => until > from);
    return slept;
  };
  return {
    /** Until the signal. */
    async run(signal: AbortSignal): Promise<void> {
      for (;;) {
        const from = machine.now().getTime();
        await machine.wait(looksEveryMs, signal);
        const until = machine.now().getTime();
        const ms = until - from - looksEveryMs;
        if (ms < asleepFromMs) continue;
        slept.push({ until, ms });
        onSleep(ms);
      }
    },
    health: () => {
      const all = recent();
      const last = all.at(-1);
      return {
        asleep_minutes_24h: Math.round(all.reduce((sum, { ms }) => sum + ms, 0) / 60_000),
        ...(last === undefined ? {} : { woke_at: new Date(last.until).toISOString() }),
      };
    },
  };
}
export type Watch = ReturnType<typeof createWatch>;
