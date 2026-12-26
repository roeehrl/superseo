/**
 * A decision that is taken by default when nobody answers. Chapter 21 section 26, with chapter 28 section 4.
 *
 * It is not a stored state. It is read from the record's own state, `answer_by` and `defaulted_at`.
 */
import { z } from 'zod';
import type { EventName } from '../events.ts';
import { type TimerEntry, timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordTransition } from './shape.c.ts';

/** What the platform does when `answer_by` passes with no answer. `wait`: it is never decided by default. */
export const defaultActions = ['accept', 'apply', 'release', 'write_without', 'wait'] as const;
export const defaultActionSchema = z.enum(defaultActions);
export type DefaultAction = z.infer<typeof defaultActionSchema>;

/** The three fields of each record that waits for a person's decision. */
export const decisionFields = [
  {
    key: 'answer_by',
    meaning:
      'The time by which an answer is asked: the time the record was proposed or asked, plus `org_settings.default_wait_hours` (24 by default, 0 to 168, `settings.default_wait_set`)',
  },
  {
    key: 'default_action',
    meaning:
      'What the platform does when `answer_by` passes with no answer: `accept`, `apply`, `release`, `write_without`, or `wait`. `wait` means it is never decided by default',
  },
  {
    key: 'defaulted_at',
    meaning:
      'When the platform took the default. Empty while a person decided, or nobody has. `decision.undo` clears it',
  },
] as const satisfies readonly { key: string; meaning: string }[];

const decisionStates = [
  { key: 'waiting', meaning: '`answer_by` is set and nobody has answered', seen: null },
  { key: 'decided_by_person', meaning: 'A person decided, or answered', seen: null, end: true },
  {
    key: 'decided_by_default',
    meaning: '`defaulted_at` is set: the platform took its own recommended option',
    seen: '`WeeklyReview`: a line under "Decided without you", with Undo. An `fyi` notice',
  },
] as const satisfies readonly MachineState[];

export const decisionStateSchema = z.enum(decisionStates.map((state) => state.key));
export type DecisionState = z.infer<typeof decisionStateSchema>;

export interface DecisionMachine {
  readonly record: string;
  readonly states: readonly MachineState<DecisionState>[];
  readonly initial: DecisionState;
  readonly transitions: readonly RecordTransition<DecisionState>[];
  readonly events: readonly EventName[];
  readonly timers: readonly TimerEntry[];
  readonly rules: readonly string[];
  readonly source: string;
}

/**
 * The life of a decision over those fields. No operation in a row that says "the record's own operation":
 * `defaultRules` names the record, and its machine the operation.
 */
export const decisionMachine = {
  record: 'Decision',
  initial: 'waiting',
  states: decisionStates,
  transitions: [
    {
      from: [],
      to: ['waiting'],
      cause: 'The record is proposed or asked. `answer_by` and `default_action` are set',
      who: ['supervisor', 'member'],
      operations: [],
      events: [],
      refused_when: [],
      note: "The record's own operation, such as `plan.item_propose`, and the record's own event",
      source: '21 §26 row 1',
    },
    {
      from: ['waiting'],
      to: ['decided_by_person'],
      cause: 'A person accepts, applies, releases, rejects or answers',
      who: ['member'],
      operations: [],
      events: [],
      refused_when: [],
      note: "The record's own operation and the record's own event",
      source: '21 §26 row 2',
    },
    {
      from: ['waiting'],
      to: ['waiting'],
      to_when: '`default_action` becomes `wait`',
      cause:
        'A person disputes or opens a discussion. That is an answer, so the platform will not decide in their place',
      who: ['member'],
      operations: ['plan.item_dispute', 'revision.discuss'],
      events: ['plan_item.disputed', 'revision.discussed'],
      refused_when: [],
      note: "The event is the record's own",
      source: '21 §26 row 3',
    },
    {
      from: ['waiting'],
      to: ['decided_by_default'],
      cause:
        "`answer_by` passed, `default_action` is not `wait`, and the conditions of `defaultRules` still hold. The job makes the change through the same handler as the person's operation, sets `defaulted_at`, and raises an `fyi` notice",
      who: ['job'],
      operations: [],
      job: 'decision.default',
      events: ['decision.defaulted'],
      refused_when: [
        "The organization's agents or the product are paused: it is taken when the pause ends",
        'The condition no longer holds, for example the budget was spent meanwhile: `default_action` becomes `wait`',
      ],
      note: "The record's own event is written too",
      source: '21 §26 row 4',
    },
    {
      from: ['decided_by_default'],
      to: ['waiting'],
      to_when: '`defaulted_at` is cleared and `default_action` becomes `wait`',
      cause:
        'A person undoes it. The record returns to the state it waited in, so it is never decided by default a second time',
      who: ['member'],
      operations: ['decision.undo'],
      events: ['decision.undone'],
      refused_when: ['`defaulted_at` is empty', 'Undo is no longer open, by `defaultRules`'],
      note: "The record's own event is written too",
      source: '21 §26 row 5',
    },
  ],
  events: ['plan_item.disputed', 'revision.discussed', 'decision.defaulted', 'decision.undone'],
  timers: [timer('decision_wait')],
  rules: [
    'The sweep finds the records whose `answer_by` has passed and queues one job of the kind `decision.default` for each. The job takes a row lock and checks the state again, so an answer that arrives in the same minute wins.',
    '`default_wait_hours` set to 0 takes such a decision at the next sweep. A change of the setting applies to decisions asked after it. Those already waiting keep their `answer_by`.',
    'The audit row of a default names the platform as the actor, with "by default", the record, and the `default_wait_hours` that applied. No person and no agent is named as having decided.',
    'A waiting decision is told with a `needs_you` notice, nudged once 24 hours before `answer_by`. With a wait of 24 hours or less the first notice is that nudge. A default that was taken is an `fyi` notice, and a line under "Decided without you" in the weekly review, with Undo.',
    '`decision.list` reads these records: what waits, with its `answer_by` and what will happen then, and what was decided by default, with whether undo is still open.',
    'Nothing blocks the rest. While one record waits, the agents go on with every other item, and the supervisor never idles a product because one answer is missing (28 §4).',
    "An agent can never make a default come sooner. `settings.default_wait_set` is open to a person's coding agent with `confirm: true` like any setting, and no platform agent holds it (22 §1.9).",
  ],
  source: '21 §26',
} as const satisfies DecisionMachine;

interface DefaultRuleEntry {
  key: string;
  /** Where the three fields are. */
  tables: readonly string[];
  waits_in: string;
  /** What is done by default, beside `wait`. */
  action: Exclude<DefaultAction, 'wait'>;
  /** When `default_action` is that action. Otherwise it is `wait`. */
  action_when: string;
  at_answer_by: string;
  /** Null: there is nothing to undo. */
  undo_open: string | null;
  source: string;
  note?: string;
}

/** The records that may be decided by default. The list is closed (chapter 23 section 15.1). */
export const defaultRules = [
  {
    key: 'plan_item',
    tables: ['plan_items'],
    waits_in: 'proposed',
    action: 'accept',
    action_when: 'It is inside the budget and needs no new connection',
    at_answer_by: 'It becomes `accepted`, and its tasks are made as its gate allows',
    undo_open: 'Until one of its tasks went out. After that it is withdrawn with `plan.item_withdraw`',
    source: '21 §26, 21 §3',
  },
  {
    key: 'campaign',
    tables: ['campaigns', 'audiences'],
    waits_in: 'proposed',
    action: 'accept',
    action_when: 'It is inside the budget and needs no new connection or account',
    at_answer_by: 'The audience is confirmed and the campaign becomes `active`. Its tasks can be made',
    undo_open:
      'Until its first item has left. After that the campaign is paused with `campaign.pause` or discarded with `campaign.discard`',
    source: '21 §26, 21 §5',
  },
  {
    key: 'revision',
    tables: ['revisions'],
    waits_in: 'proposed',
    action: 'accept',
    action_when: 'It does not discard a campaign and is not in discussion',
    at_answer_by: 'It becomes `accepted`, and the supervisor applies it',
    undo_open: 'Until a task it added went out',
    source: '21 §26, 21 §19',
    note: '15 §12.3 adds two that wait: one whose insight is disputed, and one that a person or their coding agent proposed (Proposed there)',
  },
  {
    key: 'lesson',
    tables: ['org_lessons'],
    waits_in: 'proposed',
    action: 'apply',
    action_when: 'It does not rest on text from outside',
    at_answer_by: "It becomes `applied`: its change is in the organization's instructions",
    undo_open: 'Always: it is what `lesson.rollback` does',
    source: '21 §26, 21 §20',
    note: '16 §7.3 adds one that waits: a lesson that a person or their coding agent proposed (Proposed there)',
  },
  {
    key: 'prompt_set',
    tables: ['prompt_sets'],
    waits_in: 'waiting_release',
    action: 'release',
    action_when:
      "It is a later version that follows a released one and keeps its engines, runs and pacing, or the renewal of a set that ends, it fits the sampling budget, and it was not written by a person's coding agent. The first prompt set of a product always waits for a person",
    at_answer_by:
      'It becomes `released` for the next round, under the approval of the version before it. Its own request closes as `cancelled`',
    undo_open: 'Until a round opened with it',
    source: '21 §26, 21 §18',
  },
  {
    key: 'open_question',
    tables: ['product_profile'],
    waits_in: 'Open',
    action: 'write_without',
    action_when: 'Always',
    at_answer_by:
      'No state changes. From then on a draft that would need the fact is written without the claim. The question stays open and can be answered at any time',
    undo_open: null,
    source: '21 §26, 21 §2',
  },
] as const satisfies readonly DefaultRuleEntry[];

export const defaultRuleSchema = z.enum(defaultRules.map((rule) => rule.key));
export type DefaultRule = z.infer<typeof defaultRuleSchema>;

interface NeverByDefaultEntry {
  key: string;
  waiting: string;
  instead: string;
  source: string;
}

/** What is never decided by default, whatever the wait. */
export const neverByDefault = [
  {
    key: 'fact',
    waiting: 'A fact',
    instead: 'No fact is ever confirmed by default. The product profile is never confirmed by default',
    source: '21 §26, 21 §2',
  },
  {
    key: 'approval_request',
    waiting: 'An approval request for one item',
    instead: 'It expires after 7 days. No approval is ever given by default',
    source: '21 §26, 21 §8',
  },
  {
    key: 'standing_approval',
    waiting: 'A proposed standing approval, and one that ends',
    instead:
      'A proposal ends after 28 days. One that ends is never renewed by default: the person was told 3 days before',
    source: '21 §26, 21 §8.1',
  },
  {
    key: 'campaign_discard',
    waiting: 'A revision that discards a campaign',
    instead: 'It keeps waiting until the next reading, then expires',
    source: '21 §26, 21 §19',
  },
  {
    key: 'lesson_from_outside',
    waiting: 'A lesson that rests on text from outside',
    instead: 'It keeps waiting, then expires after 28 days',
    source: '21 §26, 21 §20',
  },
  {
    key: 'above_budget',
    waiting: 'A paid collection above the budget, or any plan item outside the budget',
    instead: 'It keeps waiting',
    source: '21 §26, 21 §3',
  },
  {
    key: 'mailbox_paused_itself',
    waiting: 'A mailbox that paused itself',
    instead: 'It waits for its owner or an organization owner',
    source: '21 §26, 21 §13',
  },
  {
    key: 'by_hand_task',
    waiting: 'A by-hand task nobody did',
    instead: 'It ends as `not_posted`. The supervisor plans around it',
    source: '21 §26, 21 §4',
  },
  {
    key: 'handoff',
    waiting: 'A hand-off nobody took in 60 minutes',
    instead: 'The session closes and the task is tried again, 3 times at most. Then it waits',
    source: '21 §26, 21 §14',
  },
] as const satisfies readonly NeverByDefaultEntry[];

const ruleByKey = new Map<string, DefaultRuleEntry>(defaultRules.map((rule) => [rule.key, rule]));

export function defaultRule(key: DefaultRule): DefaultRuleEntry {
  const rule = ruleByKey.get(key);
  if (rule === undefined) throw new Error(`Not in the manifest: ${key}`);
  return rule;
}
