/** Standing approval: chapter 21 section 8.1, with section 22 and chapter 28. */
import { z } from 'zod';
import type { KeyedMachine } from './shape.a.ts';
import type { MachineState } from './shape.b.ts';

export const standingApprovalStates = [
  {
    key: 'proposed',
    meaning: 'A member, a coding agent or the supervisor proposed it. Nothing leaves under it',
    seen: '`StandingApprovals` under Proposed. `StandingApprovalDetail`: the scope in one sentence, the preview, three example drafts, the caps, the trips, who asks and why, the fingerprint, and "Give this standing approval, until <date>". The weekly review. A `needs_you` notice',
  },
  {
    key: 'active',
    meaning: 'A person gave it. Items inside its scope leave by themselves',
    seen: '`StandingApprovals` under Active: what left under it, what is spent, when it ends. `Main`: "went out by itself"',
  },
  {
    key: 'paused',
    meaning: "A trip paused it, or a person did. Items inside its scope wait for a person's yes",
    seen: '`StandingApprovals`, in red after a trip, with the trip, the item behind it, and Resume. A `stop` notice. `Main`: its stream is listed as stopped, with who it waits for (21 §28)',
  },
  {
    key: 'ended',
    meaning: 'Its date passed, somebody ended it, or a newer one took its scope',
    seen: '`StandingApprovals` under Ended, with what left under it. It is proposed again, not reopened',
    end: true,
  },
  {
    key: 'declined',
    meaning: 'A person declined the proposal',
    seen: '`StandingApprovals` under Ended, with the reason',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const standingApprovalStateSchema = z.enum(standingApprovalStates.map((state) => state.key));
export type StandingApprovalState = z.infer<typeof standingApprovalStateSchema>;

/**
 * The six conditions of the release step, checked in this order by code. The step stops at the first that
 * does not hold. Conditions 3, 4 and 5 have two lines each. Chapter 21 section 8.1 and chapter 28 section
 * 2.3.
 */
export const releaseConditions = [
  {
    number: 1,
    condition: 'A standing approval is `active` and the item is inside its scope',
    when_not: 'An ordinary request, `pending_approval`',
    waits_because: ['no_standing', 'standing_paused', 'never_standing'],
  },
  {
    number: 2,
    condition: 'All eight checks pass, and none was overridden',
    when_not:
      'A `warn` that stands, or a flag a person accepted: an ordinary request that names the check. A `fail` or a `not_run`: the `person` line is refused as always, and the draft stays `flagged` for a person (21 §6). Both count towards the trip `sent_back`',
    waits_because: ['check'],
  },
  {
    number: 3,
    condition: 'The second reader agrees',
    when_not: 'It disagrees: an ordinary request with its reason. It counts towards `sent_back`',
    waits_because: ['second_reader'],
  },
  {
    number: 3,
    condition: 'The second reader agrees',
    when_not:
      "It could not run: the item waits and is tried again every 5 minutes for an hour. Then a task is queued in the group `unblock`. The item never leaves on one provider's word, and this is not a trip",
    waits_because: [],
  },
  {
    number: 4,
    condition: 'The caps have room',
    when_not:
      'The item is released, and `leaves_at` is the next free slot. It waits for tomorrow, not for a person',
    waits_because: [],
  },
  {
    number: 4,
    condition: 'The budget has room',
    when_not:
      'The trip `budget`: the standing approval pauses itself, and the item becomes an ordinary request',
    waits_because: ['standing_paused'],
  },
  {
    number: 5,
    condition: 'No breakpoint matches',
    when_not: 'A request of the kind `breakpoint`',
    waits_because: ['breakpoint'],
  },
  {
    number: 5,
    condition: 'No pause is on',
    when_not: 'Nothing is released. An ordinary request. Approved work waits for the pause to end, as before',
    waits_because: ['pause'],
  },
  {
    number: 6,
    condition: 'The text was written by a platform writing agent or by a member',
    when_not: "An ordinary request. Text that a person's coding agent supplied always waits",
    waits_because: ['agent_text'],
  },
] as const;

/**
 * `standing_approvals.trip`: what makes one pause itself. `on_events` are the events that raise it. Only a
 * person resumes it. Chapter 21 section 8.1 and chapter 28 section 2.4.
 */
export const standingTrips = [
  {
    key: 'removed',
    raised_by: 'A post it released was removed by the place or its moderators',
    raised_when:
      '`placement.removed` (21 §9) for a placement whose approval row is of this standing approval',
    on_events: ['placement.removed'],
  },
  {
    key: 'account_warning',
    raised_by: 'The account got a warning, a restriction, or a new challenge at sign-in',
    raised_when:
      '`accounts.standing` becomes `limited` or `restricted` (13 §3), or a hand-off opens for a challenge the account did not have before (21 §14)',
    on_events: [],
  },
  {
    key: 'complaint',
    raised_by: 'The Sorter marked a reply to something it released as a complaint or as hostile',
    raised_when:
      '`thread.reply_sorted` (21 §11), and the sorting of a reply under a placement or of a store review (13 §5.10, 11 §5.4)',
    on_events: ['thread.reply_sorted'],
  },
  {
    key: 'mail_health',
    raised_by: 'The mailbox it sends from paused itself',
    raised_when: '`mailbox.paused_itself` (21 §13)',
    on_events: ['mailbox.paused_itself'],
  },
  {
    key: 'sent_back',
    raised_by:
      'Three items in a row failed a check or were refused by the second reader. `miss_streak` counts them, and a released item sets it to 0',
    raised_when:
      "The release step, for conditions 2 and 3. And `draft.flagged` (21 §6), when the draft of an item inside the scope goes to the person after the Drafter's two rounds",
    on_events: ['draft.flagged'],
  },
  {
    key: 'fact_changed',
    raised_by: 'A fact its drafts rest on was withdrawn or changed',
    raised_when: 'The same change that makes a draft `stale` (21 §6)',
    on_events: [],
  },
  {
    key: 'rule_changed',
    raised_by: 'The rulebook entry of its place was tightened. It waits until a person has read the change',
    raised_when: '`venue.provisional`, or `venue.changed` with a value that tightens (21 §25.1)',
    on_events: ['venue.provisional', 'venue.changed'],
  },
  {
    key: 'budget',
    raised_by: '`spent_cents` reached `budget_cents`',
    raised_when: 'The release step',
    on_events: [],
  },
] as const;

export const standingApprovalMachine = {
  record: 'Standing approval',
  table: 'standing_approvals',
  state_column: 'state',
  initial: 'proposed',
  states: standingApprovalStates,
  transitions: [
    {
      key: 'propose',
      from: [],
      to: ['proposed'],
      cause:
        'Somebody proposes a scope, with caps, a budget and an end date. Three example drafts are made under it',
      who: ['member', 'supervisor'],
      operations: ['standing.propose'],
      events: ['standing.proposed'],
      refused_when: [
        'The kind is not on the closed list',
        'The scope names what can never be under one (28 §2.2)',
        "A cap is above the place's pacing, the mailbox's cap or the sequence caps",
        'The end is more than 90 days away',
        'The kind is `browser_post` and the "posts as you" switch is off for that place and account',
        'The same scope is already proposed: that one is returned',
      ],
      source: '21 §8.1 row 1',
    },
    {
      key: 'give',
      from: ['proposed'],
      to: ['active'],
      cause: 'A person gives it, under their own signed-in session, with the fingerprint the page showed',
      who: ['person_only'],
      by_approver_rule: true,
      operations: ['standing.give'],
      events: ['standing.given'],
      refused_when: [
        'The caller is an agent',
        'The fingerprint the page showed is not the stored one',
        'Called without `confirm: true`',
        'An example draft no longer passes its checks',
        'The account or the mailbox is paused',
      ],
      source: '21 §8.1 row 2',
    },
    {
      key: 'decline',
      from: ['proposed'],
      to: ['declined'],
      cause: 'A person declines it, with a reason',
      who: ['person_only'],
      by_approver_rule: true,
      operations: ['standing.decline'],
      events: ['standing.declined'],
      refused_when: ['The caller is an agent'],
      note: 'Chapter 21 says "a person only". 28 §2.5 gives it to whoever may approve by the approver rule, and wins',
      source: '21 §8.1 row 3',
    },
    {
      key: 'tighten',
      from: ['proposed', 'active', 'paused'],
      to: ['proposed', 'active', 'paused'],
      lands: 'same',
      cause:
        'Somebody makes it stricter: lower caps, a lower budget, an earlier end, a longer hold. The fingerprint does not change, because the scope did not',
      who: ['member', 'supervisor'],
      operations: ['standing.tighten'],
      events: ['standing.tightened'],
      refused_when: ['Any value would be looser'],
      source: '21 §8.1 row 4',
    },
    {
      key: 'pause',
      from: ['active'],
      to: ['paused'],
      cause: 'A trip (the table below), or somebody pauses it. Its rows that have not left yet are cancelled',
      who: ['job', 'member', 'supervisor'],
      operations: ['standing.pause'],
      events: ['standing.paused'],
      refused_when: [],
      note: 'The event carries the trip. After a trip a `stop` notice is raised. When the person who gave it may no longer approve, it is paused with `trip` empty',
      source: '21 §8.1 row 5',
    },
    {
      key: 'resume',
      from: ['paused'],
      to: ['active'],
      cause: 'A person resumes it',
      who: ['person_only'],
      by_approver_rule: true,
      operations: ['standing.resume'],
      events: ['standing.resumed'],
      refused_when: [
        'The caller is an agent',
        'Called without `confirm: true`',
        'The cause of the trip still holds: the mailbox is still paused, the budget is still spent, the changed rule was not read, the account still has its warning',
        '`ends_at` has passed',
      ],
      source: '21 §8.1 row 6',
    },
    {
      key: 'renew',
      from: ['active', 'paused'],
      to: ['active', 'paused'],
      lands: 'same',
      cause: 'A person renews it: the same scope, a new end date',
      who: ['person_only'],
      by_approver_rule: true,
      operations: ['standing.renew'],
      events: ['standing.renewed'],
      refused_when: [
        'The caller is an agent',
        'Called without `confirm: true`',
        'The new end is more than 90 days ahead',
        'The scope would change: that is a new standing approval',
      ],
      source: '21 §8.1 row 7',
    },
    {
      key: 'end',
      from: ['active', 'paused'],
      to: ['ended'],
      cause:
        '`ends_at` passes. Or somebody ends it. Or a newer one for the same scope was given. Its rows that have not left yet are cancelled',
      who: ['job', 'member', 'supervisor'],
      operations: ['standing.end'],
      job: 'standing.expire',
      timers: ['ends_at'],
      events: ['standing.ended'],
      refused_when: [],
      note: 'The job is for `ends_at`. The others end it with `standing.end`, or by giving a newer one for the same scope',
      source: '21 §8.1 row 8',
    },
    {
      key: 'proposal_unanswered',
      from: ['proposed'],
      to: ['ended'],
      cause: 'Nobody gave it in 28 days (Assumed). A proposal is never given by default',
      who: ['job'],
      operations: [],
      job: 'sweep.timers',
      timers: ['proposal_unanswered'],
      events: ['standing.ended'],
      refused_when: [],
      source: '21 §8.1 row 9',
    },
  ],
  events: [
    'standing.proposed',
    'standing.given',
    'standing.declined',
    'standing.tightened',
    'standing.paused',
    'standing.resumed',
    'standing.renewed',
    'standing.ended',
  ],
  kept: [
    {
      key: 'release_item',
      in: ['active'],
      cause:
        'The release step released an item under it. It adds the cost of the second reader to `spent_cents` and sets `miss_streak` to 0',
      operations: [
        'approval.request',
        'thread.reply_send',
        'outreach.sequence_start',
        'outreach.note_send',
        'browser.act',
      ],
      events: ['standing.released'],
      source: '21 §8.1',
    },
    {
      key: 'ending_soon',
      in: ['active', 'paused'],
      cause: '`ends_at` is 3 days away',
      operations: [],
      events: ['standing.ending_soon'],
      source: '21 §8.1 and §28',
      note: 'The job is `standing.expire`',
    },
  ],
  timers: [
    {
      key: 'ends_at',
      field: 'ends_at',
      starts: 'It was given',
      value: '28 days by default, 90 at most',
      lasts: { unit: 'day', counts: [28] },
      result: '`ended`. Never renewed by default (D61)',
      setting: {
        stored_in: 'standing_approvals.ends_at',
        operations: ['standing.propose', 'standing.tighten', 'standing.give', 'standing.renew'],
        least: null,
        most: { unit: 'day', counts: [90] },
      },
      events: ['standing.ended'],
      status: 'other_chapter',
      source: '21 §8.1 and §22, 28 §2.1',
    },
    {
      key: 'ending_soon',
      field: null,
      starts: '`ends_at`',
      value: '3 days before `ends_at`',
      lasts: { unit: 'day', counts: [3] },
      before: true,
      result: 'A `needs_you` notice with Renew',
      setting: null,
      events: ['standing.ending_soon'],
      status: 'other_chapter',
      source: '21 §8.1 and §22, 28 §2.5',
    },
    {
      key: 'proposal_unanswered',
      field: null,
      starts: 'It was proposed',
      value: '28 days',
      lasts: { unit: 'day', counts: [28] },
      result: '`ended`. The supervisor may propose the scope again',
      setting: null,
      events: ['standing.ended'],
      status: 'assumed',
      source: '21 §8.1 and §22',
    },
    {
      key: 'hold_minutes',
      field: 'approvals.leaves_at',
      starts: 'An item was released under it',
      value: '`hold_minutes`, 0 by default',
      lasts: { unit: 'minute', counts: [0] },
      result: 'The item leaves. Until then it is visible and can be stopped',
      setting: {
        stored_in: 'standing_approvals.hold_minutes',
        operations: ['standing.propose', 'standing.tighten'],
        least: { unit: 'minute', counts: [0] },
        most: null,
      },
      events: [],
      status: 'other_chapter',
      source: '21 §8.1, 28 §2.1',
    },
    {
      key: 'declined_scope',
      field: null,
      starts: 'A person declined the scope',
      value: '28 days',
      lasts: { unit: 'day', counts: [28] },
      result: 'The supervisor may propose the scope again',
      setting: null,
      events: [],
      status: 'assumed',
      source: '21 §8.1, 22 §3',
    },
  ],
  decision: null,
  rules: [
    '`ended` and `declined` are final. An ended scope is proposed again as a new record, with new examples. The supervisor does not propose again a scope that was declined in the last 28 days (22 §3).',
    'A wider scope has another fingerprint, so it is another standing approval, which a person gives. There is no operation that widens one.',
    'When the person who gave it is removed from the organization, or may no longer approve by the approver rule, the standing approval is paused as if a person had paused it. `trip` stays empty, and the `stop` notice says why. Whoever may approve today resumes it or ends it. It is a pause and not a ninth trip: the trips stay eight (28 §2.4).',
    'When a standing approval becomes `active`, given or resumed, the sweep runs the release step again for each request that waits inside its scope with `waits_because` of `no_standing` or `standing_paused`. One that passes all six conditions is released: its request closes as `cancelled`, and a `standing` row is born. One that does not pass stays as it is (28 §2.3).',
    'A pause or an end stops what has not left. What already left stays: its placements, its sends and its rows are history. Switching off "Let the platform post here as me" does the same for a standing approval of the kind `browser_post`: nothing more is released, and a released item that has not left does not leave.',
    '`approval.give` and `approval.send_back` refuse a row of the kind `standing`, with the reason `state`: it was never `pending`.',
    '"Pause all outbound work" and the kill switches hold standing releases like every other send (21 §1). They do not change `state`.',
    "A standing approval can be proposed and given for an account that was never used, which is what the starter standing approvals of onboarding are. `standing.propose` does not refuse one for that reason. The first item on a never-used account is never inside a standing approval (28 §2.2): the release step answers `never_standing` for it, and it waits for a person's yes. From the second item on, the standing approval applies (28 §2.3).",
    'The supervisor proposes one when a person approved five items of one scope as written inside 28 days (22 §3). Onboarding offers starter proposals for the places the plan uses (28 §7). Each is only `proposed`.',
  ],
  note: 'No decision on a standing approval is ever taken by default: a proposal ends, and one that ends is not renewed (21 §26).',
  source: '21 §8.1',
} as const satisfies KeyedMachine<StandingApprovalState>;

export type StandingApprovalTransition = (typeof standingApprovalMachine)['transitions'][number]['key'];
