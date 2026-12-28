/** Lesson. Chapter 21 sections 20 and 26, with chapter 16 section 7. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const lessonStates = [
  {
    key: 'proposed',
    meaning: 'A grader found the evidence supports it. It waits for a member, until `answer_by`',
    seen: '`Lessons`: the sentence, the evidence, the one change to the instructions as a diff. Accept, Reject. And "applied on Tue 09:00 if nobody answers", or "waits for you" for one that rests on text from outside',
  },
  {
    key: 'applied',
    meaning: "Its change is in the organization's instructions",
    seen: '`Lessons`: "applied", with the instruction version, the prediction, and the runs and results since. Roll back. One applied by default says "decided without you", with Undo',
  },
  {
    key: 'waiting_review',
    meaning: "It is applied here, and its shared record waits in the platform's review",
    seen: '`Lessons`: "waiting for review", with the exact record that left',
  },
  {
    key: 'rejected',
    meaning: 'A member said no',
    seen: '`Lessons`: under earlier lessons, with the reason',
    end: true,
  },
  {
    key: 'rolled_back',
    meaning: 'Its change was taken out again',
    seen: '`Lessons`: "rolled back", with by whom and why',
    end: true,
  },
  {
    key: 'expired',
    meaning: 'Not decided in 28 days',
    seen: '`Lessons`: under earlier lessons',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const lessonStateSchema = z.enum(lessonStates.map((state) => state.key));
export type LessonState = z.infer<typeof lessonStateSchema>;

/** `org_lessons.state`. */
export const lessonMachine = {
  record: 'Lesson',
  table: 'org_lessons',
  state_column: 'state',
  initial: 'proposed',
  states: lessonStates,
  transitions: [
    {
      from: [],
      to: ['proposed'],
      cause: 'A supervisor or the orchestrator proposes after a reading, or a person does',
      who: ['supervisor', 'member'],
      operations: ['lesson.propose'],
      events: ['lesson.proposed'],
      refused_when: [
        'The evidence is weaker than 16 §7.2 asks',
        'It rests on mail content, code or chat',
        'It would change the fact sheet, the never-say list, the autonomy table or a rulebook override',
      ],
      source: '21 §20 row 1',
    },
    {
      from: ['proposed'],
      to: ['applied'],
      cause: 'A member accepts. Or `lesson_review` is `auto`',
      who: ['member', 'job'],
      who_when: 'The job when `lesson_review` is `auto`',
      operations: ['lesson.accept'],
      events: ['lesson.applied'],
      refused_when: [
        'It conflicts with a locked layer or a rulebook entry',
        'It rests on text from outside and `auto` is on: such a lesson always waits for a person',
      ],
      source: '21 §20 row 2',
    },
    {
      from: ['proposed'],
      to: ['applied'],
      cause: 'Nobody answered by `answer_by`, and `default_action` is `apply`. `defaulted_at` is set',
      who: ['job'],
      operations: [],
      job: 'decision.default',
      events: ['lesson.applied', 'decision.defaulted'],
      refused_when: [
        'It rests on text from outside: its `default_action` is `wait`',
        'It conflicts with a locked layer or a rulebook entry',
      ],
      source: '21 §20 row 3',
    },
    {
      from: ['applied', 'waiting_review'],
      to: ['proposed'],
      cause:
        'A person undoes the default. Its change is taken out of the instructions, as a rollback does, and `default_action` becomes `wait`',
      who: ['member'],
      operations: ['decision.undo'],
      events: ['decision.undone'],
      refused_when: ['`defaulted_at` is empty'],
      note: '16 §7.3 says that an undone lesson is rolled back. Chapter 21 wins on states: it is `proposed` again',
      source: '21 §20 row 4',
    },
    {
      from: ['proposed'],
      to: ['rejected'],
      cause: 'A member rejects',
      who: ['member'],
      operations: ['lesson.reject'],
      events: ['lesson.rejected'],
      refused_when: [],
      source: '21 §20 row 5',
    },
    {
      from: ['proposed'],
      to: ['expired'],
      cause: '28 days, for one that kept waiting',
      who: ['job'],
      operations: [],
      events: ['lesson.expired'],
      refused_when: [],
      source: '21 §20 row 6',
    },
    {
      from: ['applied'],
      to: ['waiting_review'],
      cause: 'It passed its check at one further reading, and `share_lessons` is on',
      who: ['job'],
      operations: [],
      events: ['lesson.shared'],
      refused_when: [],
      source: '21 §20 row 7',
    },
    {
      from: ['waiting_review'],
      to: ['applied'],
      cause:
        "The platform decided on the shared record. The organization's own change is not touched either way",
      who: ['platform_admin'],
      operations: ['review.approve', 'review.reject'],
      events: ['lesson.review_done'],
      refused_when: [],
      source: '21 §20 row 8',
    },
    {
      from: ['applied', 'waiting_review'],
      to: ['rolled_back'],
      cause: 'A person rolls it back',
      who: ['member'],
      operations: ['lesson.rollback'],
      events: ['lesson.rolled_back'],
      refused_when: ['Called without `confirm: true`'],
      source: '21 §20 row 9',
    },
  ],
  events: [
    'lesson.proposed',
    'lesson.applied',
    'decision.defaulted',
    'decision.undone',
    'lesson.rejected',
    'lesson.expired',
    'lesson.shared',
    'lesson.review_done',
    'lesson.rolled_back',
  ],
  timers: [timer('lesson_answer_by'), timer('lesson_expiry')],
  rules: [
    'At each later reading the Analyst checks the prediction. A lesson that fails its check twice is put up for rollback with a task. A person decides, and nothing waits for it.',
    '`default_action` is `apply`, and `wait` for a lesson that rests on text from outside: it would change instructions from untrusted text, so it always waits for a person (28 §4, 23 §15.1).',
    'A lesson applied by default can always be undone, because a rollback is always open.',
    'With `lesson_review` set to `auto` a lesson is applied at once, and no default is needed.',
  ],
  note: '16 §7.3 adds (Proposed) that a lesson proposed by a person or their coding agent is never applied by default. Chapter 21 names only text from outside, and does not speak against it.',
  source: '21 §20',
} as const satisfies RecordMachine<LessonState>;
