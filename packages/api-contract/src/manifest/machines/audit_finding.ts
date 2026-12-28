/** Audit finding. Chapter 21 section 25, owned by chapter 09 sections 3 and 5.1. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const auditFindingStates = [
  {
    key: 'open',
    meaning: 'A check did not pass',
    seen: null,
  },
  {
    key: 'task_queued',
    meaning: 'A task will fix it. `task_id` names it',
    seen: null,
  },
  {
    key: 'fixed',
    meaning: 'A later audit passed it',
    seen: null,
  },
  {
    key: 'dismissed',
    meaning: 'A person set it aside, with a reason',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const auditFindingStateSchema = z.enum(auditFindingStates.map((state) => state.key));
export type AuditFindingState = z.infer<typeof auditFindingStateSchema>;

/** `audit_findings.state`. */
export const auditFindingMachine = {
  record: 'Audit finding',
  table: 'audit_findings',
  state_column: 'state',
  initial: 'open',
  states: auditFindingStates,
  transitions: [
    {
      from: [],
      to: ['open'],
      cause: 'An audit finds that a check does not pass',
      who: ['supervisor'],
      operations: ['source.audit_start'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The operation starts the audit. The supervisor records what the Auditor returns',
      source: '09 §5.1',
    },
    {
      from: ['open'],
      to: ['task_queued'],
      cause: 'The supervisor queues a task for it',
      who: ['supervisor'],
      operations: ['task.create'],
      events: ['task.created'],
      refused_when: [],
      derived: true,
      source: '09 §5.1',
    },
    {
      from: ['open', 'task_queued'],
      to: ['fixed'],
      cause: 'A later audit passes it',
      who: ['supervisor'],
      operations: ['source.audit_start'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'Nobody marks it fixed by hand',
      source: '09 §5.1',
    },
    {
      from: ['open', 'task_queued'],
      to: ['dismissed'],
      cause: 'A person dismisses it, with a reason',
      who: ['member'],
      operations: ['source.finding_update'],
      events: [],
      refused_when: ['No reason is given'],
      derived: true,
      source: '20, 09 §9',
    },
    {
      from: ['dismissed'],
      to: ['open'],
      cause: 'A person reopens it, with a reason',
      who: ['member'],
      operations: ['source.finding_update'],
      events: [],
      refused_when: ['No reason is given'],
      derived: true,
      source: '20, 09 §9',
    },
    {
      from: ['fixed'],
      to: ['open'],
      cause: 'A later audit finds that the check does not pass again',
      who: ['supervisor'],
      operations: ['source.audit_start'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'Assumed: the chapter does not say whether the row is opened again or a new one is made',
      source: '09 §5.1',
    },
  ],
  events: ['task.created'],
  timers: [],
  note: 'No chapter names an event for a finding. The event of its task is written.',
  source: '21 §25 row 3, 09 §3',
} as const satisfies RecordMachine<AuditFindingState>;
