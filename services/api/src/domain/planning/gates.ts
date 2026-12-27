/** The gates of a plan item, as they are stored and what they come to together. Chapter 21 section 3. */

import type { PlanGateState } from '@superseo/api-contract/ops/main/plan';
import { type GateKey, gateInputSchema } from '@superseo/api-contract/ops/main/task';
import { z } from 'zod';

/** A gate in the words of the Planner. `opens`: a day, or what opens it. */
const wordsSchema = z.strictObject({ gate: z.string(), opens: z.string().default('') });
const storedSchema = z.array(z.union([gateInputSchema, wordsSchema]));
export type StoredGate = z.output<typeof storedSchema>[number];

export interface ShownGate {
  readonly says: string;
  readonly key: GateKey;
  readonly state: PlanGateState;
  readonly opens_on: string | null;
  readonly needs: string | null;
}

export const gatesOf = (value: unknown): StoredGate[] => storedSchema.parse(value);

/** `today` is the day of the organization. A gate whose day has come is open. */
export function showGate(gate: StoredGate, today: string): ShownGate {
  if ('gate' in gate) {
    const { gate: says, opens } = gate;
    const isDay = z.iso.date().safeParse(opens).success;
    return {
      says,
      key: isDay ? 'date' : 'person',
      state: isDay ? (opens <= today ? 'open' : 'blocked_until') : opens === '' ? 'unknown' : 'blocked_on',
      opens_on: isDay ? opens : null,
      needs: isDay || opens === '' ? null : opens,
    };
  }
  const { says, key, opens_on = null, needs = null } = gate;
  if (key === 'date' && opens_on !== null) {
    return { says, key, state: opens_on <= today ? 'open' : 'blocked_until', opens_on, needs };
  }
  // Every other gate is read when a task is made for the item, so here it is not known to be open.
  return { says, key, state: 'blocked_on', opens_on, needs };
}

/** A gate with no day holds longer than any day, so it goes first. */
export function gateStateOf(gates: readonly StoredGate[], today: string) {
  const shown = gates.map((gate) => showGate(gate, today));
  const on = shown.find(({ state }) => state === 'blocked_on');
  if (on !== undefined) {
    return { gate_state: 'blocked_on', blocked_until: null, blocked_on: on.needs ?? on.says } as const;
  }
  if (shown.some(({ state }) => state === 'unknown')) {
    return { gate_state: 'unknown', blocked_until: null, blocked_on: null } as const;
  }
  const days = shown.flatMap(({ state, opens_on }) =>
    state === 'blocked_until' && opens_on !== null ? [opens_on] : [],
  );
  const last = days.sort().at(-1);
  return last === undefined
    ? ({ gate_state: 'open', blocked_until: null, blocked_on: null } as const)
    : ({ gate_state: 'blocked_until', blocked_until: last, blocked_on: null } as const);
}
