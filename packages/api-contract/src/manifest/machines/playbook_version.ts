/** Playbook version. Chapter 21 section 25, owned by chapter 16 section 11. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const playbookVersionStates = [
  {
    key: 'draft',
    meaning: 'It is being written',
    seen: null,
  },
  {
    key: 'in_evaluation',
    meaning: 'It is compared with the live version on saved cases',
    seen: null,
  },
  {
    key: 'in_shadow',
    meaning: 'It won, and runs beside the live one with its output kept and never used',
    seen: null,
  },
  {
    key: 'live',
    meaning: 'New runs use it',
    seen: null,
  },
  {
    key: 'retired',
    meaning: 'A later version took its place. Never deleted',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const playbookVersionStateSchema = z.enum(playbookVersionStates.map((state) => state.key));
export type PlaybookVersionState = z.infer<typeof playbookVersionStateSchema>;

/** `playbook_versions.state`. */
export const playbookVersionMachine = {
  record: 'Playbook version',
  table: 'playbook_versions',
  state_column: 'state',
  initial: 'draft',
  states: playbookVersionStates,
  transitions: [
    {
      from: [],
      to: ['draft'],
      cause: 'A draft version is saved',
      who: ['platform_admin'],
      operations: ['playbook.draft_save'],
      events: [],
      refused_when: [],
      derived: true,
      source: '20, 16 §11',
    },
    {
      from: ['draft'],
      to: ['draft'],
      cause: 'The draft is changed',
      who: ['platform_admin'],
      operations: ['playbook.draft_save'],
      events: [],
      refused_when: [],
      derived: true,
      source: '20, 16 §11',
    },
    {
      from: ['draft'],
      to: ['in_evaluation'],
      cause: 'The comparison starts',
      who: ['platform_admin'],
      operations: ['evaluation.run'],
      events: [],
      refused_when: [],
      derived: true,
      source: '16 §11.3',
    },
    {
      from: ['in_evaluation'],
      to: ['draft'],
      cause: 'The comparison was lost, and it is changed',
      who: ['platform_admin'],
      operations: ['playbook.draft_save'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The chapter does not say what a lost version becomes. A draft is the state in which it can be changed',
      source: '16 §11.3',
    },
    {
      from: ['in_evaluation'],
      to: ['in_shadow'],
      cause: 'A version that won its comparison starts a shadow run',
      who: ['platform_admin'],
      operations: ['playbook.shadow_start'],
      events: [],
      refused_when: ['It has no won comparison'],
      derived: true,
      source: '16 §11.3, 20',
    },
    {
      from: ['in_shadow'],
      to: ['in_evaluation'],
      cause: 'The shadow run ends, at its end date or by hand',
      who: ['platform_admin', 'job'],
      who_when: 'The job at its end date',
      operations: ['playbook.shadow_stop'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'It keeps its won comparison and waits for a person to promote it',
      source: '16 §11.3, 20',
    },
    {
      from: ['in_evaluation', 'in_shadow'],
      to: ['live'],
      cause: 'An admin promotes it. The version before it becomes `retired`',
      who: ['platform_admin'],
      operations: ['playbook.promote'],
      events: [],
      refused_when: ['It has no won comparison', 'Called without `confirm: true`'],
      derived: true,
      note: 'Nothing here is decided by default. The platform owner can override everything except the `must_pass` cases, with a typed reason',
      source: '16 §11.3, 20',
    },
    {
      from: ['live'],
      to: ['retired'],
      cause: 'A later version is promoted, or it is rolled back',
      who: ['platform_admin'],
      operations: ['playbook.promote', 'playbook.rollback'],
      events: [],
      refused_when: ['Called without `confirm: true`'],
      derived: true,
      source: '16 §11.3, 20',
    },
    {
      from: ['retired'],
      to: ['live'],
      cause: 'The version after it is rolled back. The proposals behind that one become `rolled_back`',
      who: ['platform_admin'],
      operations: ['playbook.rollback'],
      events: ['proposal.rolled_back'],
      refused_when: ['Called without `confirm: true`'],
      derived: true,
      source: '16 §11.3, 20',
    },
  ],
  events: ['proposal.rolled_back'],
  timers: [timer('playbook_shadow')],
  note: 'No chapter names an event for a playbook version.',
  source: '21 §25 row 16, 16 §11.3',
} as const satisfies RecordMachine<PlaybookVersionState>;
