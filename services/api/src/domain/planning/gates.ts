/**
 * The gates of a plan item, as they are stored and what they come to together. Chapter 21 section 3. What a number or a
 * date decides is read by code, by the same reading as that of a task (08 section 2), and each time anew: the fact that
 * an item waited for is confirmed without a word to the plan.
 */

import type { PlanGateState } from '@superseo/api-contract/ops/main/plan';
import { type GateKey, gateInputSchema, isPersonGate } from '@superseo/api-contract/ops/main/task';
import type { IdSource } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { type GateDesk, type GateInput, gateOf, readGates } from '../tasks_drafts/gates.ts';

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

/** What the reading of its gates needs of an item. */
export interface GatedItem {
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly venue_id: string | null;
}

/** The gates of an item have no ids: they get theirs with the task. */
const noIds: IdSource = { next: () => '' };
const isCodeRead = (gate: StoredGate): gate is GateInput =>
  'key' in gate && gate.key !== 'date' && !isPersonGate(gate.key);

const planStateOf = { met: 'open', not_met: 'blocked_on', failed: 'blocked_on', unknown: 'unknown' } as const;

/** Every gate of the item as it stands now. */
export async function showGates(
  desk: GateDesk,
  item: GatedItem,
  gates: readonly StoredGate[],
): Promise<ShownGate[]> {
  const coded = gates.filter(isCodeRead);
  if (coded.length === 0) return gates.map((gate) => showGate(gate, desk.today));
  const read = await readGates(
    desk,
    { id: null, account_id: null, language: null, record_kind: null, record_id: null, ...item },
    coded.map((gate) => gateOf(noIds, gate)),
  );
  return gates.map((gate) => {
    const found = isCodeRead(gate) ? read[coded.indexOf(gate)] : undefined;
    if (found === undefined) return showGate(gate, desk.today);
    const { says, key, opens_on, needs, evidence } = found;
    const state = planStateOf[found.state];
    return {
      says,
      key,
      state,
      opens_on,
      needs: state === 'open' ? null : state === 'unknown' ? (evidence ?? needs) : needs,
    };
  });
}

/** `today` is the day of the organization. A gate whose day has come is open. */
function showGate(gate: StoredGate, today: string): ShownGate {
  if ('gate' in gate) {
    const { gate: says, opens } = gate;
    const isDay = z.iso.date().safeParse(opens).success;
    if (isDay) {
      return {
        says,
        key: 'date',
        state: opens <= today ? 'open' : 'blocked_until',
        opens_on: opens,
        needs: null,
      };
    }
    const leadingIso = /^(\d{4}-\d{2}-\d{2})(?:\b|\s|$)(.*)$/.exec(opens.trim());
    const isoDay = leadingIso?.[1];
    if (isoDay !== undefined && z.iso.date().safeParse(isoDay).success) {
      const open = isoDay <= today;
      const extra = (leadingIso?.[2] ?? '').trim().replace(/^[.,;:\-–—]+\s*/, '');
      return {
        says,
        key: 'date',
        state: open ? 'open' : 'blocked_until',
        opens_on: isoDay,
        needs: open || extra === '' ? null : extra,
      };
    }
    return {
      says,
      key: 'person',
      state: opens === '' ? 'unknown' : 'blocked_on',
      opens_on: null,
      needs: opens === '' ? null : opens,
    };
  }
  const { says, key, opens_on = null, needs = null } = gate;
  if (key === 'date' && opens_on !== null) {
    return { says, key, state: opens_on <= today ? 'open' : 'blocked_until', opens_on, needs };
  }
  // A person answers it once a task is made for the item, so here it holds.
  return { says, key, state: 'blocked_on', opens_on, needs };
}

/** A gate with no day holds longer than any day, so it goes first. */
export function gateStateOf(shown: readonly ShownGate[]) {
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
