/**
 * What happens when a guardrail cannot run. Chapter 23 section 21. Every one of them fails closed: a guardrail
 * that is broken stops what it guards, and never lets it through. This table is for whoever builds the thing
 * that is guarded, and the tests of this package hold the parts that live here to it.
 */
export const stops = [
  'draft_waits',
  'word_overlap_decides',
  'stricter_defaults',
  'item_waits',
  'person_asked',
  'hand_off',
  'stays_stopped',
  'decision_waits',
  'reserve_pays',
  'nothing_new_released',
  'not_sent_and_tried_again',
  'not_sent_and_security_event',
  'navigation_refused',
  'mailbox_pauses',
  'counts_as_on',
] as const;
export type Stop = (typeof stops)[number];

export interface CannotRun {
  readonly key: string;
  readonly what_fails: string;
  readonly stop: Stop;
  /** Whether it is tried every 5 minutes for an hour, and then a task is queued. */
  readonly is_tried_again: boolean;
  readonly seen: string;
}

const row = (
  key: string,
  what_fails: string,
  stop: Stop,
  is_tried_again: boolean,
  seen: string,
): CannotRun => ({
  key,
  what_fails,
  stop,
  is_tried_again,
  seen,
});

export const whenItCannotRun: readonly CannotRun[] = [
  row(
    'model_check',
    '`guard.claims` or the Reviewer: no provider answers',
    'draft_waits',
    true,
    '"Could not check", then a task after an hour',
  ),
  row('embedding', 'No vector can be made', 'word_overlap_decides', false, 'A note on the check'),
  row(
    'venue_entry',
    "The place's entry is unverified or missing",
    'stricter_defaults',
    false,
    'A warning on the task',
  ),
  row(
    'account_activity',
    "The account's activity cannot be read",
    'stricter_defaults',
    false,
    '"Unknown", on `Accounts` and on the task',
  ),
  row(
    'second_reader',
    'No model of the other provider answers',
    'item_waits',
    true,
    '"Waiting for the second reader", then a task',
  ),
  row(
    'standing_scope',
    "A standing approval's scope, caps or spend cannot be read or compared",
    'person_asked',
    false,
    'The request, with why it waits',
  ),
  row(
    'sign_in_code',
    'The authenticator secret cannot be opened, or no message comes in time',
    'hand_off',
    false,
    'A hand-off, as for any code',
  ),
  row(
    'notifier',
    'A `stop` notice reaches nobody on any channel',
    'stays_stopped',
    false,
    'The row on `Main`',
  ),
  row(
    'default_decision',
    'The budget or the connections cannot be read at `answer_by`',
    'decision_waits',
    true,
    '"Waits for you"',
  ),
  row('day_budget', "The day's budget is spent", 'reserve_pays', false, '"The day\'s budget is spent"'),
  row('reserve', 'The reserve is spent too', 'nothing_new_released', true, 'The same, with what waits'),
  row(
    'do_not_contact',
    'The do-not-contact list cannot be read at sending',
    'not_sent_and_tried_again',
    true,
    'A late send',
  ),
  row(
    'hash',
    'The hash cannot be computed or compared',
    'not_sent_and_security_event',
    false,
    'A security event, and the request under Expired',
  ),
  row(
    'browser_address',
    'The broker cannot check an address',
    'navigation_refused',
    false,
    'A failed step in the session',
  ),
  row(
    'mail_signals',
    "The mail provider's signals stop arriving",
    'mailbox_pauses',
    false,
    '"Reconnect needed", or "no news from Gmail since"',
  ),
  row('kill_switch', 'A kill switch cannot be read', 'counts_as_on', false, 'Work waits'),
];

/** A switch as it is to be taken: one that cannot be read counts as on. */
export const isSwitchOn = (read: boolean | 'unknown'): boolean => read !== false;
