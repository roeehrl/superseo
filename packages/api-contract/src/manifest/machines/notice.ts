/** Notice. Chapter 21 section 27, with chapter 28 section 8 and chapter 05 section 6. Its rules by event are in `notices.ts`. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const noticeStates = [
  {
    key: 'sent',
    meaning: 'The first delivery went out',
    seen: 'The bell, the row on `Main`, `Notifications`, with its urgency as a chip',
  },
  {
    key: 'nudged',
    meaning: 'At least one nudge went out',
    seen: 'The same, with "reminded 2 times"',
  },
  {
    key: 'escalated',
    meaning: 'A `stop` that nobody acted on also went to the backup person, or to every owner',
    seen: 'The same, with who else was told',
  },
  {
    key: 'snoozed',
    meaning: 'Someone answered "Leave it until" with a date. No nudge goes out until then',
    seen: 'Every screen that shows the thing says who left it and until when',
  },
  {
    key: 'acted',
    meaning: 'Someone acted on the thing',
    seen: '"Dana resumed it, Mon 09:12". Under earlier notices',
    end: true,
  },
  {
    key: 'closed',
    meaning: 'The thing ended with nobody acting: it expired, it was decided by default, or a job ended it',
    seen: 'Under earlier notices, with how it ended',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const noticeStateSchema = z.enum(noticeStates.map((state) => state.key));
export type NoticeState = z.infer<typeof noticeStateSchema>;

/** `notifications.state`. */
export const noticeMachine = {
  record: 'Notice',
  table: 'notifications',
  state_column: 'state',
  initial: 'sent',
  states: noticeStates,
  transitions: [
    {
      from: [],
      to: ['sent'],
      cause:
        'An event that has a row in `notification_rules` is published. One notice is made for the thing, and its first deliveries are sent to the person it belongs to',
      who: ['job'],
      operations: [],
      job: 'notify.send',
      events: ['notice.sent'],
      refused_when: ['A notice for the same event and record is still open: no second one is made'],
      source: '21 §27 row 1',
    },
    {
      from: ['sent', 'nudged', 'escalated'],
      to: ['nudged'],
      cause: '`next_nudge_at` comes',
      who: ['job'],
      operations: [],
      job: 'notify.nudge',
      events: ['notice.nudged'],
      refused_when: [],
      source: '21 §27 row 2',
    },
    {
      from: ['sent', 'nudged'],
      to: ['escalated'],
      cause:
        'A `stop` was not acted on in 4 hours: it also goes to the backup person. After 24 hours: to every owner',
      who: ['job'],
      operations: [],
      job: 'notify.nudge',
      events: ['notice.escalated'],
      refused_when: ['No backup person is named: the 4-hour step is skipped'],
      source: '21 §27 row 3',
    },
    {
      from: ['sent', 'nudged', 'escalated'],
      to: ['snoozed'],
      cause: 'Whoever may act on the thing answers "Leave it until" with a date',
      who: ['member'],
      operations: ['notification.snooze'],
      events: ['notice.snoozed'],
      refused_when: [
        'The urgency is `fyi`',
        'The caller may not act on the thing',
        'The date is more than 28 days ahead (28 §8.2)',
      ],
      source: '21 §27 row 4',
    },
    {
      from: ['snoozed'],
      to: ['nudged'],
      cause: 'The date comes, or the snooze is ended with no date. The nudges start again',
      who: ['job', 'member'],
      operations: ['notification.snooze'],
      job: 'notify.nudge',
      events: ['notice.nudged'],
      refused_when: [],
      note: 'The job is for the date. A member ends it with no date',
      source: '21 §27 row 5',
    },
    {
      from: ['sent', 'nudged', 'escalated', 'snoozed'],
      to: ['acted'],
      cause:
        "A person, or a person's coding agent, changes the record the notice is about: approves or sends back, gives or declines, resumes, takes the hand-off, reconnects, answers",
      who: ['job'],
      who_when: "On the record's own event. The operation is the record's own",
      operations: [],
      events: ['notice.acted'],
      refused_when: [],
      note: 'The event carries who acted',
      source: '21 §27 row 6',
    },
    {
      from: ['sent', 'nudged', 'escalated', 'snoozed'],
      to: ['closed'],
      cause: 'The thing ended with nobody acting',
      who: ['job'],
      who_when: "On the record's own event",
      operations: [],
      events: ['notice.closed'],
      refused_when: [],
      source: '21 §27 row 7',
    },
  ],
  events: [
    'notice.sent',
    'notice.nudged',
    'notice.escalated',
    'notice.snoozed',
    'notice.acted',
    'notice.closed',
  ],
  timers: [
    timer('notice_stop_nudge'),
    timer('notice_stop_nudge_daily'),
    timer('notice_escalation_backup'),
    timer('notice_escalation_owners'),
    timer('notice_needs_you_nudge'),
    timer('notice_digest'),
    timer('notice_snooze'),
  ],
  rules: [
    "A notice goes first to the person it belongs to: the owner of the account or the mailbox, the person who was asked, or otherwise whoever may approve by the approver rule. That is `belongs_to`. A mailbox that paused itself belongs to more than one person: its owner and the organization's owners are told at once, since any of them may resume it. The backup person then follows as for any `stop` (28 §8.2).",
    'A notice stops nudging the moment anyone acts, and says who did. A nudge that was planned and not yet sent is dropped.',
    "A snooze changes nothing but the nudges. The thing stays as it is, and its own timer goes on: a request still expires, and a decision is still taken by default at its `answer_by`. A snooze by a coding agent is named like a person's: `snoozed_by` holds the agent login and the person it works for.",
    'A rule row may give an event its own nudge times. Two rows do. A hand-off is a `stop` that is nudged at 5 and at 20 minutes, because it lapses at 60 (21 §14). An approval request is a `needs_you` with its one nudge 24 hours before `expires_at` (21 §8).',
    "A person's own switches in `notification_prefs` may turn a channel off for `needs_you` and `fyi`. The last remaining channel of a `stop` cannot be turned off. Quiet hours hold the push and the email of a `needs_you`, and never a `stop`.",
    'What one turn of a supervisor asks of one person at one urgency goes out as one push and one email that lists each item (05 §6.4). Each item is still its own notice row, so each is acted on by itself.',
    "Nothing is approved inside an email or by a link alone. The button opens the platform's own page for the thing, under the person's sign-in (24 §7.2).",
    "A `stop` notice that could not be delivered on any channel is an alarm to the platform's admin. The thing stays stopped, which is the safe state.",
  ],
  note: 'After 24 hours a `stop` also goes to every owner: from `nudged`, since the nudges after the 4-hour step bring it back there. The diagram leaves out `snoozed` and `escalated` to `closed`, and the table has them.',
  source: '21 §27',
} as const satisfies RecordMachine<NoticeState>;
