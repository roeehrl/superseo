/** Campaign: chapter 21 section 5, with sections 22 and 26 and chapter 28. */
import { z } from 'zod';
import type { KeyedMachine } from './shape.a.ts';
import type { MachineState } from './shape.b.ts';

export const campaignStates = [
  {
    key: 'proposed',
    meaning: 'The supervisor made it from accepted items. It waits for the person, until `answer_by`',
    seen: '`Campaign`: the audience, the venues and the first tasks, with Confirm, and "confirmed on Tue 09:00 if nobody answers" or "waits for you" with the reason',
  },
  {
    key: 'active',
    meaning:
      'A person confirmed it, or nobody answered in time and the platform did. Its tasks are made and worked',
    seen: '`Campaign`, `ProductOverview`, its tasks on `Main`. One confirmed by default says "decided without you", with Undo',
  },
  { key: 'paused', meaning: 'A person paused it', seen: '`Campaign`: "paused", and what waits' },
  {
    key: 'finished',
    meaning: 'It ended. Its results stay',
    seen: '`Campaign`, read-only, with its results',
    end: true,
  },
  {
    key: 'discarded',
    meaning: 'It was dropped',
    seen: '`ProductOverview`, under earlier campaigns',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const campaignStateSchema = z.enum(campaignStates.map((state) => state.key));
export type CampaignState = z.infer<typeof campaignStateSchema>;

export const campaignMachine = {
  record: 'Campaign',
  table: 'campaigns',
  state_column: 'state',
  initial: 'proposed',
  states: campaignStates,
  transitions: [
    {
      key: 'propose',
      from: [],
      to: ['proposed'],
      cause: 'A plan item is accepted and needs a campaign',
      who: ['supervisor', 'member'],
      operations: ['campaign.save'],
      on_events: ['plan_item.accepted'],
      events: ['campaign.proposed'],
      refused_when: ['The product already has a campaign for that audience'],
      source: '21 §5 row 1',
    },
    {
      key: 'confirm',
      from: ['proposed'],
      to: ['active'],
      cause: 'The person confirms it',
      who: ['member'],
      operations: ['campaign.confirm'],
      events: ['campaign.confirmed'],
      refused_when: ['Its audience is not confirmed'],
      source: '21 §5 row 2',
    },
    {
      key: 'confirm_by_default',
      from: ['proposed'],
      to: ['active'],
      to_when: '`defaulted_at` is set, and its audience is confirmed',
      cause:
        'Nobody answered by `answer_by`, and `default_action` is `accept`: the campaign is inside the budget and needs no new connection or account. Its audience, if it is still proposed, is confirmed in the same step. `defaulted_at` is set',
      who: ['job'],
      operations: [],
      job: 'decision.default',
      timers: ['answer_by'],
      events: ['campaign.confirmed', 'decision.defaulted'],
      refused_when: [
        '`default_action` is `wait`: the campaign stays `proposed`',
        "The organization's agents or the product are paused: it is taken when the pause ends",
        'The condition no longer holds, for example the budget was spent meanwhile: `default_action` becomes `wait`',
      ],
      note: 'The last two guards are of the row "Decided by default" in 21 §26',
      source: '21 §5 row 3',
    },
    {
      key: 'undo_default',
      from: ['active'],
      to: ['proposed'],
      to_when: '`defaulted_at` is cleared and `default_action` is `wait`',
      cause:
        "A person undoes the default. The campaign's tasks are cancelled, none of which has gone out, and `default_action` becomes `wait`",
      who: ['member'],
      operations: ['decision.undo'],
      events: ['decision.undone'],
      refused_when: [
        '`defaulted_at` is empty',
        'An item of the campaign already left: it is paused with `campaign.pause` or discarded with `campaign.discard` instead',
      ],
      source: '21 §5 row 4',
    },
    {
      key: 'pause',
      from: ['active'],
      to: ['paused'],
      cause: 'A person pauses it',
      who: ['member'],
      operations: ['campaign.pause'],
      events: ['campaign.paused'],
      refused_when: [],
      source: '21 §5 row 5',
    },
    {
      key: 'resume',
      from: ['paused'],
      to: ['active'],
      cause: 'A person resumes it',
      who: ['member'],
      operations: ['campaign.resume'],
      events: ['campaign.resumed'],
      refused_when: [],
      source: '21 §5 row 6',
    },
    {
      key: 'finish',
      from: ['active', 'paused'],
      to: ['finished'],
      cause: 'A person ends it, or every item is done',
      who: ['member', 'supervisor'],
      operations: ['campaign.finish'],
      events: ['campaign.finished'],
      refused_when: ['A sequence of it is Running'],
      source: '21 §5 row 7',
    },
    {
      key: 'discard',
      from: ['proposed', 'active', 'paused'],
      to: ['discarded'],
      cause: 'A person discards it, or accepts a revision that does',
      who: ['member'],
      operations: ['campaign.discard'],
      events: ['campaign.discarded'],
      refused_when: ['Called without `confirm: true`'],
      source: '21 §5 row 8',
    },
  ],
  events: [
    'campaign.proposed',
    'campaign.confirmed',
    'decision.defaulted',
    'decision.undone',
    'campaign.paused',
    'campaign.resumed',
    'campaign.finished',
    'campaign.discarded',
  ],
  kept: [
    {
      key: 'revise',
      in: ['active'],
      cause: 'An accepted revision changes the campaign',
      operations: [],
      events: ['campaign.revised'],
      source: '21 §5',
      note: 'The operations are those of the revision (21 §19)',
    },
  ],
  timers: [
    {
      key: 'answer_by',
      field: 'answer_by',
      starts: 'The campaign, or the audience, was proposed',
      value: '`default_wait_hours`: 24 by default, 0 to 168',
      lasts: { unit: 'hour', counts: [24] },
      result:
        '`active`, when `default_action` is `accept`. The audience is confirmed in the same step. A campaign whose `default_action` is `wait` stays `proposed`',
      setting: {
        stored_in: 'org_settings.default_wait_hours',
        operations: ['settings.default_wait_set'],
        least: { unit: 'hour', counts: [0] },
        most: { unit: 'hour', counts: [168] },
      },
      events: [],
      status: 'decided',
      note: "A change of the setting applies to decisions asked after it. Those already waiting keep their `answer_by`. While the organization's agents or the product are paused no default is taken: it is taken when the pause ends",
      source: '21 §26',
    },
    {
      key: 'decision_nudge',
      field: 'notifications.next_nudge_at',
      starts: '`answer_by`',
      value: '24 hours before `answer_by`',
      lasts: { unit: 'hour', counts: [24] },
      before: true,
      result:
        'The `needs_you` notice of the waiting decision is nudged once. With a wait of 24 hours or less the first notice is that nudge',
      setting: null,
      events: ['notice.nudged'],
      status: 'proposed',
      source: '21 §26',
    },
    {
      key: 'reading',
      field: null,
      starts: 'The campaign runs',
      value: 'Every 28 days',
      lasts: { unit: 'day', counts: [28] },
      result: 'The campaign is read, and an Analyst writes insights and revisions (21 §19)',
      setting: null,
      events: [],
      status: 'other_chapter',
      source: '21 §5, §19 and §22, 03 §3',
    },
  ],
  decision: {
    waits_in: 'proposed',
    default_actions: ['accept', 'wait'],
    default_when:
      '`accept`, when it is inside the budget and needs no new connection or account. Otherwise `wait`',
    at_answer_by: 'The audience is confirmed and the campaign becomes `active`. Its tasks can be made',
    undo_until:
      'Until its first item has left. After that the campaign is paused with `campaign.pause` or discarded with `campaign.discard`',
    source: '21 §26',
  },
  rules: [
    "A pause holds the campaign's tasks and pauses its sequences. Approvals already given stay valid until their own time runs out.",
    'Discarding cancels open tasks, withdraws open approval requests and stops its sequences. Placements and numbers stay.',
    'An accepted revision changes an `active` campaign without changing its state. The event is `campaign.revised`.',
    'Each campaign is read every 28 days (21 §19).',
    "`answer_by` is the time the campaign, or the audience, was proposed plus the organization's wait, `default_wait_hours`, 24 by default. `default_action` is `accept` for one that is inside the budget and needs no new connection or account, and `wait` for any other. A proposed audience is confirmed by default on the same terms, with `audience.confirm`'s own handler, and a campaign is never confirmed before its audience.",
    "A default can be undone until the campaign's first item has left (28 §4). Confirming a campaign sends nothing: each item that leaves still needs its own approval, a person's or one under a standing approval (21 §8).",
  ],
  note: 'A proposed audience carries the same three fields and is decided by default on the same terms, before its campaign. Chapter 21 gives the audience no machine and no event of its own.',
  source: '21 §5',
} as const satisfies KeyedMachine<CampaignState>;

export type CampaignTransition = (typeof campaignMachine)['transitions'][number]['key'];
