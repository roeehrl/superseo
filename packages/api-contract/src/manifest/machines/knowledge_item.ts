/** Knowledge item. Chapter 21 section 21, with chapter 16 section 5.4. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const knowledgeItemStates = [
  {
    key: 'live',
    meaning: 'Agents use its current version',
    seen: "`Knowledge`, as far as the organization's level shows: the title and summary at Summaries, the whole item at Read. `AdminKnowledge`",
  },
  {
    key: 'due',
    meaning: 'Its `verify_every_days` passed. It is still used',
    seen: '`AdminKnowledge`: "due". `Knowledge` shows the date it was last verified',
  },
  {
    key: 'retired',
    meaning: 'No longer used. Never deleted. `superseded_by` names what replaced it',
    seen: '`Knowledge`: gone, and plan items that rested on it are marked. `AdminKnowledge`, under retired',
  },
] as const satisfies readonly MachineState[];

export const knowledgeItemStateSchema = z.enum(knowledgeItemStates.map((state) => state.key));
export type KnowledgeItemState = z.infer<typeof knowledgeItemStateSchema>;

/** `knowledge_items.state`. */
export const knowledgeItemMachine = {
  record: 'Knowledge item',
  table: 'knowledge_items',
  state_column: 'state',
  initial: 'live',
  states: knowledgeItemStates,
  transitions: [
    {
      from: [],
      to: ['live'],
      cause: 'A proposal to add is approved',
      who: ['platform_admin'],
      operations: ['review.approve'],
      events: ['proposal.approved', 'knowledge.changed'],
      refused_when: [],
      derived: true,
      source: '21 §21, the diagram and row 4',
    },
    {
      from: ['live'],
      to: ['due'],
      cause: '`verify_every_days` passed',
      who: ['job'],
      operations: [],
      events: ['knowledge.due'],
      refused_when: [],
      source: '21 §21 row 9',
    },
    {
      from: ['due'],
      to: ['live'],
      cause: 'A Verify run found it still true. `last_verified_at` is stamped with no review',
      who: ['job'],
      operations: [],
      events: ['knowledge.verified'],
      refused_when: [],
      source: '21 §21 row 10',
    },
    {
      from: ['live', 'due'],
      to: ['retired'],
      cause:
        'A retire proposal is approved. Or a rule or an API changed and an admin retires it at once, with a typed reason',
      who: ['platform_admin'],
      operations: ['review.approve', 'knowledge.retire_now'],
      events: ['knowledge.retired'],
      refused_when: [],
      source: '21 §21 row 11',
    },
    // 16 section 10: a new version of an item that was due is live, verified with the sources of its proposal.
    {
      from: ['due'],
      to: ['live'],
      cause: 'An edit of it is approved',
      who: ['platform_admin'],
      operations: ['review.approve'],
      events: ['knowledge.changed'],
      refused_when: [],
      derived: true,
      source: '16 §10, 21 §21 row 4',
    },
    // 16 section 10: with its first version taken back, an item has nothing left to say.
    {
      from: ['live', 'due'],
      to: ['retired'],
      cause: 'The proposal that added it is rolled back',
      who: ['platform_admin'],
      operations: ['review.rollback'],
      events: ['knowledge.retired'],
      refused_when: [],
      derived: true,
      source: '16 §10, 21 §21 row 8',
    },
    // 21 section 21, the state `rolled_back` of a proposal: the earlier version is live again.
    {
      from: ['retired'],
      to: ['live'],
      cause: 'The proposal that retired it is rolled back',
      who: ['platform_admin'],
      operations: ['review.rollback'],
      events: ['knowledge.changed'],
      refused_when: [],
      derived: true,
      source: '16 §10, 21 §21 row 8',
    },
  ],
  events: [
    'proposal.approved',
    'knowledge.changed',
    'knowledge.due',
    'knowledge.verified',
    'knowledge.retired',
  ],
  timers: [timer('knowledge_verification'), timer('knowledge_dated_change_watch')],
  rules: [
    'An item changes only through a proposal in the ledger that a platform admin decides (16 §10). An organization can pin or veto an item for itself (`org_knowledge_prefs`), which is a setting of the organization and not a state of the item.',
    'Items are verified every 60, 90 or 180 days by their kind. A dated change is watched weekly, and daily in its last 30 days (16 §5.4).',
    'While a proposal waits, nothing changes: agents use the current item.',
    'When an item is retired, every plan item that rests on it is marked, and its supervisor plans that part again (21 §3).',
  ],
  source: '21 §21',
} as const satisfies RecordMachine<KnowledgeItemState>;
