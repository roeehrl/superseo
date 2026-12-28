/** Opportunity. Chapter 21 sections 25 and 25.1, owned by chapter 13 sections 3 and 5.1. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const opportunityStates = [
  {
    key: 'new',
    meaning: 'It is scored and stored',
    seen: null,
  },
  {
    key: 'queued',
    meaning: 'A task was made for it',
    seen: null,
  },
  {
    key: 'dismissed',
    meaning: 'A person dismissed it, with a reason',
    seen: null,
    end: true,
  },
  {
    key: 'expired',
    meaning: 'The conversation grew too old',
    seen: null,
    end: true,
  },
  {
    key: 'answered',
    meaning: 'The placement of its task was recorded',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const opportunityStateSchema = z.enum(opportunityStates.map((state) => state.key));
export type OpportunityState = z.infer<typeof opportunityStateSchema>;

/** `opportunities.state`. */
export const opportunityMachine = {
  record: 'Opportunity',
  table: 'opportunities',
  state_column: 'state',
  initial: 'new',
  states: opportunityStates,
  transitions: [
    {
      from: [],
      to: ['new'],
      cause: 'The Listener scored a conversation or read a reply under a placement, or a member added one',
      who: ['supervisor', 'member'],
      operations: ['venue.opportunity_add', 'placement.verify'],
      events: ['opportunity.found'],
      refused_when: [],
      derived: true,
      note: 'The operation is for the member. The supervisor records what the Listener returns',
      source: '21 §25.1',
    },
    {
      from: ['new'],
      to: ['queued'],
      cause: 'A task is made for it',
      who: ['supervisor', 'member'],
      operations: ['venue.opportunity_queue'],
      events: ['opportunity.queued'],
      refused_when: [
        'The account is `limited` or `restricted`',
        'There is no pacing slot before the window closes',
      ],
      derived: true,
      note: 'The supervisor queues at a fit of 0.7 or more. A person queues whatever its fit',
      source: '21 §25.1, 13 §5.1',
    },
    {
      from: ['new', 'queued'],
      to: ['dismissed'],
      cause: 'A member dismisses it, with the reason',
      who: ['member'],
      operations: ['venue.opportunity_dismiss'],
      events: ['opportunity.dismissed'],
      refused_when: ['No reason is given'],
      derived: true,
      source: '21 §25.1, 13 §5.1',
    },
    {
      from: ['new', 'queued'],
      to: ['expired'],
      cause: 'The conversation grew too old',
      who: ['job'],
      operations: [],
      events: ['opportunity.expired'],
      refused_when: [],
      derived: true,
      source: '21 §25.1',
    },
    {
      from: ['queued'],
      to: ['answered'],
      cause: 'The placement of its task was recorded',
      who: ['sender', 'member'],
      operations: ['placement.record'],
      events: ['opportunity.answered', 'placement.recorded'],
      refused_when: [],
      derived: true,
      source: '21 §25.1',
    },
  ],
  events: [
    'opportunity.found',
    'opportunity.queued',
    'opportunity.dismissed',
    'opportunity.expired',
    'opportunity.answered',
    'placement.recorded',
  ],
  timers: [],
  note: 'Chapter 21 names the values and the events, and gives no table of changes.',
  source: '21 §25 row 11, 13 §3',
} as const satisfies RecordMachine<OpportunityState>;

/** Why a person dismisses one. They may add words. Chapter 13 section 5.1. */
export const opportunityDismissReasons = [
  'not a fit',
  'wrong audience',
  'the place would not welcome it',
  'too late',
  'already answered',
  'not now',
] as const;
