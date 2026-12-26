/** Abuse flag. Chapter 23 section 18, the values in chapter 27 section 18. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const abuseFlagStates = [
  {
    key: 'open',
    meaning: 'A level was passed and a platform admin has not closed it',
    seen: '`AdminAbuse`: what tripped, when, for which organization and mailbox label, and what is held because of it',
  },
  {
    key: 'resolved',
    meaning: 'An admin closed it, with a note',
    seen: '`AdminAbuse`: it leaves the open flags',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const abuseFlagStateSchema = z.enum(abuseFlagStates.map((state) => state.key));
export type AbuseFlagState = z.infer<typeof abuseFlagStateSchema>;

/** `abuse_flags.state`. */
export const abuseFlagMachine = {
  record: 'Abuse flag',
  table: 'abuse_flags',
  state_column: 'state',
  initial: 'open',
  states: abuseFlagStates,
  transitions: [
    {
      from: [],
      to: ['open'],
      cause:
        'The counts of an organization pass a level, or two of its mailboxes are paused at level 3 at once',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '23 §18, 27 §18',
    },
    {
      from: ['open'],
      to: ['resolved'],
      cause: 'An admin closes it, with a note',
      who: ['platform_admin'],
      who_when: 'The admin role Scoped or higher',
      operations: ['abuse.flag_resolve'],
      events: [],
      refused_when: [],
      derived: true,
      source: '18b §5.3, 20',
    },
  ],
  events: [],
  timers: [],
  note: 'No chapter names an event.',
  source: '27 §18, 23 §18',
} as const satisfies RecordMachine<AbuseFlagState>;
