/** Account standing. Chapter 21 section 25, owned by chapter 13 sections 3 and 5.6. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const accountStandingStates = [
  {
    key: 'good',
    meaning: 'Nothing holds it back',
    seen: null,
  },
  {
    key: 'new',
    meaning: 'It is young',
    seen: null,
  },
  {
    key: 'limited',
    meaning: 'The network holds it back in part',
    seen: null,
  },
  {
    key: 'restricted',
    meaning: 'The network restricted it. No promotional task is made for it',
    seen: null,
  },
  {
    key: 'unknown',
    meaning: 'It cannot be read',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const accountStandingStateSchema = z.enum(accountStandingStates.map((state) => state.key));
export type AccountStandingState = z.infer<typeof accountStandingStateSchema>;

/** `accounts.standing`. */
export const accountStandingMachine = {
  record: 'Account standing',
  table: 'accounts',
  state_column: 'standing',
  initial: 'unknown',
  states: accountStandingStates,
  transitions: [
    {
      from: [],
      to: ['good', 'new', 'limited', 'restricted', 'unknown'],
      cause: 'The account is connected and read',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '13 §3',
    },
    {
      from: ['good', 'new', 'limited', 'restricted', 'unknown'],
      to: ['good', 'new', 'limited', 'restricted', 'unknown'],
      lands: 'other',
      cause:
        'A signal moves it: a placement that was removed, a hold or a "verify you are human" step the person reports, karma that falls, a notice from the network, or the daily reading of its age and activity',
      who: ['job', 'member'],
      operations: ['account.standing_check', 'account.standing_report'],
      events: ['account.standing_changed'],
      refused_when: [],
      derived: true,
      note: 'Becoming `limited` or `restricted` raises the trip `account_warning` of a standing approval that posts from it (21 §8.1)',
      source: '13 §5.5, 20',
    },
  ],
  events: ['account.standing_changed'],
  timers: [],
  rules: [
    'When standing drops, tasks for that account stop, the supervisor asks the person what they saw, and proposes a pause for that place (13 §5.5).',
  ],
  note: 'It is read from the network, so any value may follow any other. No chapter names an event.',
  source: '21 §25 row 13, 13 §3',
} as const satisfies RecordMachine<AccountStandingState>;
