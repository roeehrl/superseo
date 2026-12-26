/** A request for a `person` line of the admin registry. Chapter 24 section 12, the values in chapter 27 section 18. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const platformApprovalStates = [
  {
    key: 'pending',
    meaning: 'It waits for the platform owner',
    seen: '`AdminCustomers` and `AdminRecords`: the request with who asked and why',
  },
  {
    key: 'approved',
    meaning: 'The owner said yes, and the operation is about to run',
    seen: null,
  },
  {
    key: 'rejected',
    meaning: 'The owner said no, with a reason. Nothing runs',
    seen: null,
    end: true,
  },
  {
    key: 'expired',
    meaning: 'Nobody answered in time, or it was approved and the operation did not run in time',
    seen: null,
    end: true,
  },
  {
    key: 'used',
    meaning: 'The operation it waited for ran',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const platformApprovalStateSchema = z.enum(platformApprovalStates.map((state) => state.key));
export type PlatformApprovalState = z.infer<typeof platformApprovalStateSchema>;

/** `platform_approvals.state`. */
export const platformApprovalMachine = {
  record: 'Platform approval',
  table: 'platform_approvals',
  state_column: 'state',
  initial: 'pending',
  states: platformApprovalStates,
  transitions: [
    {
      from: [],
      to: ['pending'],
      cause: 'A `person` line of the admin registry is called. `customer.delete` is the only one',
      who: ['platform_admin'],
      operations: ['customer.delete'],
      events: [],
      refused_when: [],
      derived: true,
      source: '20, 27 §18',
    },
    {
      from: ['pending'],
      to: ['approved'],
      cause: 'The platform owner approves it under their own session',
      who: ['person_only'],
      who_when: 'The platform owner',
      operations: ['approval.approve'],
      events: [],
      refused_when: ['The caller is an agent', 'The sign-in is not fresh', 'Called without `confirm: true`'],
      derived: true,
      source: '20',
    },
    {
      from: ['pending'],
      to: ['rejected'],
      cause: 'The platform owner rejects it, with a reason',
      who: ['person_only'],
      who_when: 'The platform owner',
      operations: ['approval.reject'],
      events: [],
      refused_when: ['The caller is an agent', 'No reason is given'],
      derived: true,
      source: '20',
    },
    {
      from: ['pending', 'approved'],
      to: ['expired'],
      cause: 'Nobody answered in time, or it was approved and the operation did not run in time',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'No chapter gives the time for a request of the admin registry',
      source: '27 §18',
    },
    {
      from: ['approved'],
      to: ['used'],
      cause: 'The operation it waited for ran on the exact input that was approved',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '20, 27 §18',
    },
  ],
  events: [],
  timers: [],
  note: 'No chapter gives a table of changes or names an event.',
  source: '27 §18, 24 §12',
} as const satisfies RecordMachine<PlatformApprovalState>;
