/** Install path. Chapter 21 section 25, owned by chapter 12 sections 3 and 5.3. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const installPathStates = [
  {
    key: 'live',
    meaning: 'Its install line works, as the install test proved',
    seen: null,
  },
  {
    key: 'planned',
    meaning: 'It is wanted and is not there yet',
    seen: null,
  },
  {
    key: 'gate_not_met',
    meaning: "The channel's entry bar is not met yet, such as its age or its stars",
    seen: null,
  },
  {
    key: 'broken',
    meaning: 'Its install test failed. Every task that would send people to it waits',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const installPathStateSchema = z.enum(installPathStates.map((state) => state.key));
export type InstallPathState = z.infer<typeof installPathStateSchema>;

/** `install_paths.state`. */
export const installPathMachine = {
  record: 'Install path',
  table: 'install_paths',
  state_column: 'state',
  initial: 'planned',
  states: installPathStates,
  transitions: [
    {
      from: [],
      to: ['planned'],
      cause: 'It is added',
      who: ['member', 'supervisor'],
      operations: ['source.install_save'],
      events: [],
      refused_when: [],
      derived: true,
      source: '20, 12 §5.3',
    },
    {
      from: [],
      to: ['live'],
      cause: 'The Learner or the Auditor finds a path that works already',
      who: ['supervisor'],
      operations: ['source.install_save'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'It follows from the meaning of `live`. The chapter does not spell it out',
      source: '12 §5.3',
    },
    {
      from: ['planned'],
      to: ['gate_not_met'],
      cause: "The channel's entry bar is checked and is not met",
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '12 §5.3',
    },
    {
      from: ['gate_not_met'],
      to: ['planned'],
      cause: "The channel's entry bar is met",
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '12 §5.3',
    },
    {
      from: ['planned', 'broken'],
      to: ['live'],
      cause: 'The install test passes on a release tag. Tasks that waited for it are released',
      who: ['job', 'provider'],
      operations: [],
      events: ['task.released'],
      refused_when: [],
      derived: true,
      source: '12 §5.3, 19 §16',
    },
    {
      from: ['live', 'planned'],
      to: ['broken'],
      cause: 'The install test fails. An `oss.repo_fix` task is queued',
      who: ['job', 'provider'],
      operations: [],
      events: ['task.held', 'task.created'],
      refused_when: [],
      derived: true,
      source: '12 §5.3, 19 §16',
    },
    {
      from: ['live', 'broken'],
      to: ['planned'],
      cause: 'Its install line is changed',
      who: ['member', 'supervisor'],
      operations: ['source.install_save'],
      events: [],
      refused_when: [],
      derived: true,
      source: '12 §5.3',
    },
  ],
  events: ['task.released', 'task.held', 'task.created'],
  timers: [],
  note: 'No chapter names an event for an install path. The events are those of the tasks that rest on it.',
  source: '21 §25 row 10, 12 §3',
} as const satisfies RecordMachine<InstallPathState>;
