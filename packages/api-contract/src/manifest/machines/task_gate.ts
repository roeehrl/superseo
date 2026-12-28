/** A gate of a task. Chapter 21 section 25, owned by chapter 11 section 3. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const taskGateStates = [
  {
    key: 'met',
    meaning: 'What it checks holds',
    seen: null,
  },
  {
    key: 'not_met',
    meaning: 'What it checks does not hold yet',
    seen: null,
  },
  {
    key: 'failed',
    meaning: 'It was tried and failed, such as an install test',
    seen: null,
  },
  {
    key: 'unknown',
    meaning: 'It cannot be read, or the person has not looked',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const taskGateStateSchema = z.enum(taskGateStates.map((state) => state.key));
export type TaskGateState = z.infer<typeof taskGateStateSchema>;

/** `tasks.gates`. */
export const taskGateMachine = {
  record: 'A gate of a task',
  table: 'tasks',
  state_column: 'gates',
  initial: 'unknown',
  states: taskGateStates,
  transitions: [
    {
      from: [],
      to: ['met', 'not_met', 'failed', 'unknown'],
      cause: 'The gates are copied from the plan item, each with what it checks and its state',
      who: ['supervisor'],
      operations: ['task.create'],
      events: ['task.created'],
      refused_when: [],
      derived: true,
      source: '11 §3',
    },
    {
      from: ['met', 'not_met', 'failed', 'unknown'],
      to: ['met', 'not_met', 'failed', 'unknown'],
      cause:
        "The gates are checked again: by the job, on a member's call, or by the person's answer to a gate that only a person can see",
      who: ['job', 'member', 'supervisor'],
      operations: ['task.gate_check'],
      events: [],
      refused_when: [],
      derived: true,
      source: '11 §9, 12 §5.7, 13 §5.11',
    },
  ],
  events: ['task.created'],
  timers: [],
  rules: [
    'While one gate is unmet the task is `held` (21 §4, 12 §3).',
    "The word `open` is kept for the plan item's `gate_state`, where it means that nothing blocks (11 §3).",
  ],
  note: 'It is a value inside `tasks.gates`, one for each gate, and not a state of the task. Any value may follow any other: each check writes what it found. No chapter names an event: a task that is released from its gate writes `task.released`.',
  source: '21 §25 row 9, 11 §3',
} as const satisfies RecordMachine<TaskGateState>;
