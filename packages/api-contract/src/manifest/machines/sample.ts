/** One run of a sample round: one prompt, on one engine, once. Chapter 21 section 18, with chapter 10 section 4.2. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const sampleStates = [
  {
    key: 'planned',
    meaning: 'It waits for its turn in the round',
    seen: null,
  },
  {
    key: 'ok',
    meaning: 'The engine answered. An engine that declines to answer has answered: no product is named',
    seen: null,
    end: true,
  },
  {
    key: 'retrying',
    meaning: 'It failed once and is tried once more inside the round',
    seen: null,
  },
  {
    key: 'failed',
    meaning: 'It failed for good, with one of the reasons',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const sampleStateSchema = z.enum(sampleStates.map((state) => state.key));
export type SampleState = z.infer<typeof sampleStateSchema>;

/** `samples.state`. */
export const sampleMachine = {
  record: 'Run of a sample round',
  table: 'samples',
  state_column: 'state',
  initial: 'planned',
  states: sampleStates,
  transitions: [
    {
      from: [],
      to: ['planned'],
      cause: 'A round is planned',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §18',
    },
    {
      from: ['planned', 'retrying'],
      to: ['ok'],
      cause: 'The engine answered, or declined to answer',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §18',
    },
    {
      from: ['planned'],
      to: ['retrying'],
      cause: 'The run failed. It is tried once more inside the round',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §18, 10 §4.2',
    },
    {
      from: ['retrying'],
      to: ['failed'],
      cause: 'The second try failed, or the round closed',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §18, 10 §4.2',
    },
  ],
  events: [],
  timers: [],
  rules: ['A failed run is tried once more inside the round (10 §4.2). A challenge is never solved.'],
  note: 'Chapter 21 names the states and the reasons in a sentence and gives no table and no event. The same table holds web ranks and store ranks, with the same four states (27 §13).',
  source: '21 §18, 10 §4.2',
} as const satisfies RecordMachine<SampleState>;

/** The reason of a run that failed. Chapter 21 section 18, chapter 10 section 4.2. */
export const sampleFailureReasons = [
  'challenged',
  'signed_out',
  'rate_limited',
  'timeout',
  'interface_changed',
  'setting_mismatch',
] as const;
export const sampleFailureReasonSchema = z.enum(sampleFailureReasons);
export type SampleFailureReason = z.infer<typeof sampleFailureReasonSchema>;
