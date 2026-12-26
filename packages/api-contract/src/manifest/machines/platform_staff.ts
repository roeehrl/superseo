/** A person of the platform's own team. Chapter 24 section 12, the values in chapter 27 section 18. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const platformStaffStates = [
  {
    key: 'invited',
    meaning: 'The owner invited them and they have not signed in',
    seen: null,
  },
  {
    key: 'active',
    meaning: 'They can use the admin app within their role',
    seen: null,
  },
  {
    key: 'removed',
    meaning: 'Their admin sessions and agent logins ended at once',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const platformStaffStateSchema = z.enum(platformStaffStates.map((state) => state.key));
export type PlatformStaffState = z.infer<typeof platformStaffStateSchema>;

/** `platform_staff.state`. */
export const platformStaffMachine = {
  record: 'Platform staff',
  table: 'platform_staff',
  state_column: 'state',
  initial: 'invited',
  states: platformStaffStates,
  transitions: [
    {
      from: [],
      to: ['invited'],
      cause: 'The platform owner invites a person with an admin role',
      who: ['person_only'],
      who_when: 'The platform owner, with the `ops` tool',
      operations: ['staff.invite'],
      events: [],
      refused_when: ['The caller is an agent', 'Called without `confirm: true`'],
      derived: true,
      source: '20',
    },
    {
      from: ['invited'],
      to: ['active'],
      cause: 'They sign in to the admin app for the first time',
      who: ['person_only'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The chapters name no operation for it: it is the sign-in',
      source: '27 §18',
    },
    {
      from: ['invited', 'active'],
      to: ['removed'],
      cause: 'The platform owner removes them',
      who: ['person_only'],
      who_when: 'The platform owner, with the `ops` tool',
      operations: ['staff.remove'],
      events: [],
      refused_when: ['The caller is an agent', 'Called without `confirm: true`'],
      derived: true,
      source: '20',
    },
  ],
  events: [],
  timers: [],
  note: 'No chapter names an event.',
  source: '27 §18, 24 §12',
} as const satisfies RecordMachine<PlatformStaffState>;
