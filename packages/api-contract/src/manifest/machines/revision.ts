/** Revision. Chapter 21 sections 19 and 26. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const revisionStates = [
  {
    key: 'proposed',
    meaning: 'Waits for the person, until `answer_by`',
    seen: '`Revision`: the diff, the reasoning, the expected effect, the risk. Accept, Reject, Discuss. And "accepted on Tue 09:00 if nobody answers", or "waits for you" for one that discards a campaign',
  },
  {
    key: 'in_discussion',
    meaning: 'A chat thread is open on it',
    seen: '`Revision`: the same, with the thread',
  },
  {
    key: 'accepted',
    meaning:
      'The person agreed, or nobody answered in time and the platform accepted it. The supervisor is applying it',
    seen: '`Revision`: "accepted, applying". One accepted by default says "decided without you", with Undo',
  },
  {
    key: 'applied',
    meaning: 'The campaign and its tasks were changed',
    seen: '`Revision`: "applied", with what changed and the mark on the numbers',
  },
  {
    key: 'rejected',
    meaning: 'The person said no, with a reason',
    seen: '`Revision`: under earlier revisions',
    end: true,
  },
  {
    key: 'expired',
    meaning: 'A new reading came before a decision',
    seen: '`Revision`: under earlier revisions',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const revisionStateSchema = z.enum(revisionStates.map((state) => state.key));
export type RevisionState = z.infer<typeof revisionStateSchema>;

/** `revisions.state`. */
export const revisionMachine = {
  record: 'Revision',
  table: 'revisions',
  state_column: 'state',
  initial: 'proposed',
  states: revisionStates,
  transitions: [
    {
      from: [],
      to: ['proposed'],
      cause: 'The Analyst proposes, or a person does',
      who: ['supervisor', 'member'],
      operations: ['revision.propose'],
      events: ['revision.proposed'],
      refused_when: [
        'It names no insight',
        'It would change two things on one page or listing in one window',
      ],
      source: '21 §19 row 6',
    },
    {
      from: ['proposed'],
      to: ['in_discussion'],
      cause: 'The person opens a thread',
      who: ['member'],
      operations: ['revision.discuss'],
      events: ['revision.discussed'],
      refused_when: [],
      note: 'It is an answer, and sets `default_action` to `wait`',
      source: '21 §19 row 7',
    },
    {
      from: ['proposed', 'in_discussion'],
      to: ['accepted'],
      cause: 'The person accepts',
      who: ['member'],
      operations: ['revision.accept', 'campaign.discard'],
      events: ['revision.accepted'],
      refused_when: ['It discards a campaign and came through `revision.accept`'],
      note: '`campaign.discard` is for one that discards a campaign',
      source: '21 §19 row 8',
    },
    {
      from: ['proposed'],
      to: ['accepted'],
      cause: 'Nobody answered by `answer_by`, and `default_action` is `accept`. `defaulted_at` is set',
      who: ['job'],
      operations: [],
      job: 'decision.default',
      events: ['revision.accepted', 'decision.defaulted'],
      refused_when: [
        'It discards a campaign, or it is `in_discussion`: its `default_action` is `wait`, and it stays as it is',
      ],
      source: '21 §19 row 9',
    },
    {
      from: ['accepted', 'applied'],
      to: ['proposed'],
      cause:
        'A person undoes the default. What the supervisor changed is changed back, tasks it added that have not gone out are cancelled, and `default_action` becomes `wait`',
      who: ['member'],
      operations: ['decision.undo'],
      events: ['decision.undone'],
      refused_when: ['`defaulted_at` is empty', 'A task the revision added already went out'],
      source: '21 §19 row 10',
    },
    {
      from: ['accepted'],
      to: ['applied'],
      cause: 'The supervisor changed the campaign',
      who: ['supervisor'],
      operations: ['campaign.save', 'task.create', 'task.cancel'],
      events: ['revision.applied'],
      refused_when: [],
      source: '21 §19 row 11',
    },
    {
      from: ['proposed', 'in_discussion'],
      to: ['rejected'],
      cause: 'The person rejects, with a reason',
      who: ['member'],
      operations: ['revision.reject'],
      events: ['revision.rejected'],
      refused_when: ['No reason is given'],
      source: '21 §19 row 12',
    },
    {
      from: ['proposed', 'in_discussion'],
      to: ['expired'],
      cause: 'The next 28-day reading comes, for one that kept waiting',
      who: ['job'],
      operations: [],
      events: ['revision.expired'],
      refused_when: [],
      source: '21 §19 row 13',
    },
    {
      from: ['proposed', 'in_discussion'],
      to: ['expired'],
      cause: 'A newer revision on the same subject takes its place',
      who: ['supervisor', 'member'],
      operations: ['revision.propose'],
      events: ['revision.expired'],
      refused_when: [],
      derived: true,
      note: 'Chapter 21 has no row for it. Chapter 15 says that at most one revision for each page, listing or setting is open, and that a newer one replaces an open one on the same subject',
      source: '15 §12.3',
    },
  ],
  events: [
    'revision.proposed',
    'revision.discussed',
    'revision.accepted',
    'decision.defaulted',
    'decision.undone',
    'revision.applied',
    'revision.rejected',
    'revision.expired',
  ],
  timers: [timer('revision_answer_by'), timer('reading_due')],
  rules: [
    'A reading is due every 28 days for each product, and is read again later because every source revises its recent days.',
    'If the supervisor cannot apply an accepted revision, it stays `accepted` with the reason, and a task is queued.',
    'A rejected revision and its reason can become a lesson (21 §20).',
    '`answer_by` is the time it was proposed plus `default_wait_hours`. `default_action` is `accept`, and `wait` for a revision that discards a campaign: a discard cannot be undone, so it is never taken by default (28 §4). Opening a discussion is an answer and sets `wait`.',
    'A revision accepted by default is applied like any other, and its mark on the numbers says "decided without you".',
  ],
  note: '15 §12.3 adds two that are never accepted by default: one whose insight is disputed, and one that a person or their coding agent proposed (Proposed there). Their `default_action` is `wait`. Chapter 21 does not name them and does not speak against them.',
  source: '21 §19',
} as const satisfies RecordMachine<RevisionState>;
