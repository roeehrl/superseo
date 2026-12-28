/** Check result: chapter 21 section 7, with section 22 and chapter 28. */
import { z } from 'zod';
import type { KeyedMachine } from './shape.a.ts';
import type { MachineState } from './shape.b.ts';

export const checkResultStates = [
  { key: 'pending', meaning: 'Not yet run', seen: 'A grey dot' },
  { key: 'pass', meaning: 'Nothing found', seen: 'A tick' },
  {
    key: 'warn',
    meaning: 'Something a person may accept',
    seen: 'The words marked, with the reason and "Accept, with a reason"',
  },
  {
    key: 'fail',
    meaning: 'Something that must change',
    seen: 'The words marked, with the rule and what to do',
  },
  {
    key: 'not_run',
    meaning: 'The check could not run',
    seen: '"Could not check", with why. The draft cannot be released',
  },
  {
    key: 'overridden',
    meaning: 'A person accepted a `warn`, or a `fail` of a kind that allows it',
    seen: '"Accepted by Lin Wei", with the reason. Shown again on `ApprovalDetail`',
  },
  { key: 'stale', meaning: 'An input changed after the check ran', seen: '"Checking again"' },
] as const satisfies readonly MachineState[];

export const checkResultStateSchema = z.enum(checkResultStates.map((state) => state.key));
export type CheckResultState = z.infer<typeof checkResultStateSchema>;

export const checkResultMachine = {
  record: 'Check result',
  table: 'guardrail_checks',
  state_column: 'result',
  initial: 'pending',
  states: checkResultStates,
  transitions: [
    {
      key: 'version_saved',
      from: [],
      to: ['pending'],
      cause: 'A version is saved',
      who: ['job'],
      operations: ['draft.save'],
      on_events: ['draft.version_saved'],
      events: [],
      refused_when: [],
      source: '21 §7 row 1',
    },
    {
      key: 'check_ran',
      from: ['pending'],
      to: ['pass', 'warn', 'fail'],
      cause: 'The check runs',
      who: ['job'],
      operations: [],
      events: ['draft.check_done'],
      refused_when: [],
      source: '21 §7 row 2',
    },
    {
      key: 'check_could_not_run',
      from: ['pending'],
      to: ['not_run'],
      cause: 'A model, an embedding or a record the check needs is missing',
      who: ['job'],
      operations: [],
      events: ['draft.check_not_run'],
      refused_when: [],
      source: '21 §7 row 3',
    },
    {
      key: 'try_again',
      from: ['not_run'],
      to: ['pending'],
      cause: 'The sweep tries again every 5 minutes for an hour, or a person asks',
      who: ['job', 'member'],
      operations: ['draft.recheck'],
      timers: ['retry'],
      events: [],
      refused_when: [],
      source: '21 §7 row 4',
    },
    {
      key: 'override',
      from: ['warn', 'fail'],
      to: ['overridden'],
      cause: 'A person accepts it, with a reason',
      who: ['member'],
      operations: ['draft.check_override'],
      events: ['draft.check_overridden'],
      refused_when: ['The check or the rule does not allow it', 'No reason is given'],
      note: '`draft.check_override` is `DANGER` with `confirm`. No platform agent holds the line (23 §11)',
      source: '21 §7 row 5',
    },
    {
      key: 'input_changed',
      from: ['pass', 'warn', 'overridden'],
      to: ['stale'],
      cause: "A fact, a never-say entry, the venue's entry or the pacing counters changed",
      who: ['job'],
      operations: [],
      events: ['draft.check_stale'],
      refused_when: [],
      source: '21 §7 row 6',
    },
    {
      key: 'run_again',
      from: ['stale'],
      to: ['pending'],
      cause: 'Run again, at once',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      source: '21 §7 row 7',
    },
  ],
  events: ['draft.check_done', 'draft.check_not_run', 'draft.check_overridden', 'draft.check_stale'],
  kept: [],
  timers: [
    {
      key: 'retry',
      field: null,
      starts: 'The check could not run',
      value: 'Every 5 minutes for an hour',
      lasts: { unit: 'hour', counts: [1] },
      every: { unit: 'minute', counts: [5] },
      result:
        'It is `pending` again, and runs. After an hour of `not_run` a task is queued in the group `unblock`',
      setting: null,
      events: [],
      status: 'proposed',
      source: '21 §7 and §22',
    },
  ],
  decision: null,
  rules: [
    'Checks 1 to 7 all run on every save, so the person sees every flag at once. The one exception: if the Text tier check refuses the save, nothing is stored and nothing else runs.',
    'The Reviewer runs only when checks 1 to 7 have no `fail` and no `not_run`.',
    'The Pacing check is always run again when a release is asked for, when it is given, and at the moment of sending. Its earlier result is never trusted.',
    'After an hour of `not_run` a task is queued in the group `unblock`.',
    'The second reader of a standing release is not a ninth check and has no row here. The count stays "8 of 8". What it said is on the item\'s approval row, in `second_reader` (21 §8.1, 22 §10.1).',
    'A result of `overridden` keeps the item out of every standing approval (28 §2.3).',
  ],
  note: 'One row for each version and each of the eight checks.',
  source: '21 §7',
} as const satisfies KeyedMachine<CheckResultState>;

export type CheckResultTransition = (typeof checkResultMachine)['transitions'][number]['key'];
