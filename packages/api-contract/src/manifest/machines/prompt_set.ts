/** One version of the prompt set. Chapter 21 sections 18 and 26, with chapter 10 section 5.1. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const promptSetStates = [
  {
    key: 'draft',
    meaning: 'It is being written. Nothing is sampled from it',
    seen: null,
  },
  {
    key: 'waiting_release',
    meaning: 'Its release was asked, and it waits for a person, until `answer_by`',
    seen: null,
  },
  {
    key: 'released',
    meaning: 'Rounds may open with it, until `ends_on`',
    seen: null,
  },
  {
    key: 'retired',
    meaning: 'It is no longer used',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const promptSetStateSchema = z.enum(promptSetStates.map((state) => state.key));
export type PromptSetState = z.infer<typeof promptSetStateSchema>;

/** `prompt_sets.state`. */
export const promptSetMachine = {
  record: 'Prompt set',
  table: 'prompt_sets',
  state_column: 'state',
  initial: 'draft',
  states: promptSetStates,
  transitions: [
    {
      from: [],
      to: ['draft'],
      cause: 'A prompt is added to or retired in the draft of the next version',
      who: ['supervisor', 'member'],
      operations: ['sample.prompt_add', 'sample.prompt_retire'],
      events: [],
      refused_when: [],
      derived: true,
      source: '10 §5.1, 19 §12',
    },
    {
      from: ['draft'],
      to: ['draft'],
      cause: 'Another prompt is added or retired. A wording is never edited',
      who: ['supervisor', 'member'],
      operations: ['sample.prompt_add', 'sample.prompt_retire'],
      events: [],
      refused_when: [],
      derived: true,
      source: '10 §5.1, 19 §12',
    },
    {
      from: ['draft'],
      to: ['waiting_release'],
      cause:
        'Its release is asked: these prompts, these engines, the runs, the pacing and an end date. `answer_by` and `default_action` are set',
      who: ['supervisor', 'member'],
      operations: ['sample.set_release'],
      events: ['approval.requested'],
      refused_when: [],
      derived: true,
      note: 'It always answers `pending_approval`: no standing approval covers it (20 §8)',
      source: '21 §18',
    },
    {
      from: ['waiting_release'],
      to: ['released'],
      cause: 'A person approves the release',
      who: ['person_only'],
      by_approver_rule: true,
      operations: ['approval.give'],
      events: ['approval.approved'],
      refused_when: ['The caller is an agent'],
      derived: true,
      note: 'Its prompts become `active` (19 §12)',
      source: '21 §18, 19 §12',
    },
    {
      from: ['waiting_release'],
      to: ['released'],
      cause:
        'Nobody answered by `answer_by`, and `default_action` is `release`. `defaulted_at` is set, `approval_id` is the approval of the version before it, and its own request closes as `cancelled` with the reason "decided by default"',
      who: ['job'],
      operations: [],
      job: 'decision.default',
      events: ['approval.cancelled', 'decision.defaulted'],
      refused_when: [
        "Its `default_action` is `wait`: the first prompt set of a product, a version that changes an engine, the runs or the pacing, one that costs more than the sampling budget, or one written by a person's coding agent",
        "The organization's agents or the product are paused: it is taken when the pause ends",
      ],
      derived: true,
      source: '21 §18 and §26',
    },
    {
      from: ['waiting_release'],
      to: ['draft'],
      cause: 'The release request is sent back or expires, with the note where one was given',
      who: ['person_only', 'job'],
      who_when: 'The job when the request expires',
      operations: ['approval.send_back'],
      events: ['approval.sent_back', 'approval.expired'],
      refused_when: [],
      derived: true,
      source: '21 §18',
    },
    {
      from: ['released'],
      to: ['waiting_release'],
      cause: 'A person undoes the default. `defaulted_at` is cleared and `default_action` becomes `wait`',
      who: ['member'],
      operations: ['decision.undo'],
      events: ['decision.undone'],
      refused_when: ['`defaulted_at` is empty', 'A round has opened with it'],
      derived: true,
      source: '21 §18 and §26',
    },
    {
      from: ['released'],
      to: ['retired'],
      cause: 'A later version took its place, or its `ends_on` passed',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'Assumed: the chapters list `retired` and do not say what moves a version there. 10 §5.1 says that the old version runs until the new one is released, and that a release lasts until `ends_on`',
      source: '21 §18, 10 §5.1',
    },
  ],
  events: [
    'approval.requested',
    'approval.approved',
    'approval.cancelled',
    'decision.defaulted',
    'approval.sent_back',
    'approval.expired',
    'decision.undone',
  ],
  timers: [timer('prompt_set_answer_by'), timer('prompt_set_end')],
  rules: [
    'A version released by default runs under the approval of the version before it. The request itself is never approved.',
    'The renewal of a set that ends is the same set, asked for again one round before its `ends_on`, with a new end date.',
    'The first prompt set of a product always waits for a person.',
    'A set whose renewal keeps waiting stops at its `ends_on`, and that date is counted in "runs alone until" (21 §28).',
    'The collector types no text that is not in the released version (10 §5.1).',
  ],
  source: '21 §18',
} as const satisfies RecordMachine<PromptSetState>;
