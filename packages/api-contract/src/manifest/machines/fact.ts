/** Fact. Chapter 21 section 25, owned by chapter 23 section 4. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const factStates = [
  {
    key: 'proposed',
    meaning: 'No draft may rest on it yet',
    seen: null,
  },
  {
    key: 'confirmed',
    meaning: 'A person confirmed it. A draft may rest on it',
    seen: null,
  },
  {
    key: 'rejected',
    meaning: 'A person said no, with a reason',
    seen: null,
    end: true,
  },
  {
    key: 'retired',
    meaning: 'It is no longer true. No draft may rest on it',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const factStateSchema = z.enum(factStates.map((state) => state.key));
export type FactState = z.infer<typeof factStateSchema>;

/** `facts.state`. */
export const factMachine = {
  record: 'Fact',
  table: 'facts',
  state_column: 'state',
  initial: 'proposed',
  states: factStates,
  transitions: [
    {
      from: [],
      to: ['proposed'],
      cause: 'A new fact, or a change to one, is proposed with its source',
      who: ['supervisor', 'member'],
      operations: ['fact.propose', 'product.profile_save'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The facts of a proposed profile are proposed with it (21 §2)',
      source: '23 §4, 20',
    },
    {
      from: ['proposed'],
      to: ['confirmed'],
      cause: 'A person confirms it, or confirms the proposed profile that holds it',
      who: ['member'],
      operations: ['fact.confirm', 'product.profile_confirm'],
      events: [],
      refused_when: ['The caller is a platform agent', 'Called without `confirm: true`'],
      derived: true,
      source: '21 §25 row 1, 23 §4',
    },
    {
      from: ['proposed'],
      to: ['rejected'],
      cause: 'A person rejects it, with a reason',
      who: ['member'],
      operations: ['fact.reject'],
      events: [],
      refused_when: ['No reason is given'],
      derived: true,
      source: '20, 23 §4',
    },
    {
      from: ['confirmed'],
      to: ['retired'],
      cause: 'A person retires it. Every waiting draft that cites it becomes stale and its checks run again',
      who: ['member'],
      operations: ['fact.retire', 'fact.confirm', 'product.profile_confirm'],
      events: [],
      refused_when: ['Called without `confirm: true`'],
      derived: true,
      note: 'Confirming a change retires the fact it replaces, in the same act. It raises the trip `fact_changed` of a standing approval whose drafts rest on it (21 §8.1)',
      source: '20, 23 §4',
    },
  ],
  events: [],
  timers: [],
  rules: [
    'No fact is ever confirmed by default (21 §26).',
    'A fact the person marks "not public" is still a fact. Saying it is stopped by the never-say check (23 §4).',
  ],
  note: 'No chapter names an event for a fact.',
  source: '21 §25 row 1, 23 §4',
} as const satisfies RecordMachine<FactState>;
