/** Proposal in the learning ledger. Chapter 21 section 21, with chapter 16 section 10. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const learningProposalStates = [
  {
    key: 'proposed',
    meaning: 'In the queue',
    seen: '`AdminKnowledge`: the diff, the evidence with the date and kind of each source, what it would touch as counts, how long it has waited',
  },
  {
    key: 'comparing',
    meaning: 'The candidate and the current version are being run on saved cases',
    seen: '`AdminKnowledge`: "comparing"',
  },
  {
    key: 'compared',
    meaning: 'The comparison is stored as won or lost',
    seen: '`AdminKnowledge`: won: Approve is offered. Lost: only Reject and Ask for more',
  },
  {
    key: 'approved',
    meaning: 'A new version of the item is live',
    seen: '`AdminKnowledge`: the version it made',
  },
  {
    key: 'rejected',
    meaning: 'Closed with a reason',
    seen: '`AdminKnowledge`: the reason, which goes back to where the proposal came from',
    end: true,
  },
  {
    key: 'rolled_back',
    meaning: 'It was approved, and the earlier version is live again',
    seen: '`AdminKnowledge`: "rolled back"',
    end: true,
  },
  {
    key: 'expired',
    meaning: 'It waited 90 days',
    seen: '`AdminKnowledge`: it can be proposed again with fresh sources',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const learningProposalStateSchema = z.enum(learningProposalStates.map((state) => state.key));
export type LearningProposalState = z.infer<typeof learningProposalStateSchema>;

/** `learning_proposals.state`. */
export const learningProposalMachine = {
  record: 'Knowledge proposal',
  table: 'learning_proposals',
  state_column: 'state',
  initial: 'proposed',
  states: learningProposalStates,
  transitions: [
    {
      from: [],
      to: ['proposed'],
      cause: "A Scan, Verify or Watch run, a shared lesson, or an admin's edit",
      who: ['job', 'platform_admin'],
      operations: ['knowledge.propose'],
      events: ['proposal.proposed'],
      refused_when: [
        'A proposal to add has no source that a run opened',
        'A record from a lesson names an organization',
      ],
      source: '21 §21 row 1',
    },
    {
      from: ['proposed'],
      to: ['comparing'],
      cause: 'It changes what agents do, so a comparison is needed',
      who: ['platform_admin'],
      operations: ['evaluation.run'],
      events: ['proposal.comparing'],
      refused_when: [],
      source: '21 §21 row 2',
    },
    {
      from: ['comparing'],
      to: ['compared'],
      cause: 'The comparison ends',
      who: ['job'],
      operations: [],
      events: ['proposal.compared'],
      refused_when: [],
      source: '21 §21 row 3',
    },
    {
      from: ['proposed', 'compared'],
      to: ['approved'],
      cause: 'An admin approves. The item gets a new version',
      who: ['platform_admin'],
      operations: ['review.approve'],
      events: ['proposal.approved', 'knowledge.changed'],
      refused_when: ['It changes what agents do and has no won comparison'],
      source: '21 §21 row 4',
    },
    {
      from: ['proposed', 'compared'],
      to: ['rejected'],
      cause: 'An admin rejects',
      who: ['platform_admin'],
      operations: ['review.reject'],
      events: ['proposal.rejected'],
      refused_when: ['No reason is given'],
      source: '21 §21 row 5',
    },
    {
      from: ['proposed'],
      to: ['proposed'],
      cause: 'An admin asks for more. A Verify run is queued',
      who: ['platform_admin'],
      operations: ['review.ask'],
      events: ['proposal.asked'],
      refused_when: [],
      note: 'The state table offers Ask for more on a lost comparison too, and the transition table gives it only from `proposed`. The transition table is what is built',
      source: '21 §21 row 6',
    },
    {
      from: ['proposed', 'compared'],
      to: ['expired'],
      cause: '90 days',
      who: ['job'],
      operations: [],
      events: ['proposal.expired'],
      refused_when: [],
      source: '21 §21 row 7',
    },
    {
      from: ['approved'],
      to: ['rolled_back'],
      cause: 'An admin rolls it back',
      who: ['platform_admin'],
      operations: ['review.rollback'],
      events: ['proposal.rolled_back', 'knowledge.changed'],
      refused_when: [],
      note: 'A rollback of a playbook version does the same to the proposals behind it (16 §11.3)',
      source: '21 §21 row 8',
    },
  ],
  events: [
    'proposal.proposed',
    'proposal.comparing',
    'proposal.compared',
    'proposal.approved',
    'knowledge.changed',
    'proposal.rejected',
    'proposal.asked',
    'proposal.expired',
    'proposal.rolled_back',
  ],
  timers: [timer('knowledge_proposal_expiry')],
  rules: ['A person decides every proposal. The default of D61 does not reach this queue (16 §10).'],
  source: '21 §21',
} as const satisfies RecordMachine<LearningProposalState>;
