/**
 * The browser session, its hand-off, and the profile it starts from: chapter 21 sections 14 and 14.1.
 */
import { z } from 'zod';
import type { Machine, MachineState } from './shape.b.ts';

const browserSessionStates = [
  {
    key: 'queued',
    meaning:
      "It waits for the account's lock, for a place (the runner, or one of the cloud broker's 2 slots), or for a switch",
    seen: 'Accounts: "waiting", with what for',
  },
  {
    key: 'starting',
    meaning: 'The pass was issued and the profile is being copied',
    seen: 'BrowserSession: "starting"',
  },
  {
    key: 'running',
    meaning: 'The Operator is working inside its allow-list',
    seen: 'BrowserSession: the live view, the action log, the allow-list, Take over, Stop the session',
  },
  {
    key: 'handoff',
    meaning:
      'Held for a person: a CAPTCHA, a device approval, a passkey, a code sent by SMS, or a code the platform was not given a source for',
    seen: 'BrowserSession, PhoneHandoff: "paused for a hand-off", why, until when, who was asked to take it, Take over, then Hand back. Main in the group "Would move faster with you". A stop notice, and a reminder at 5 and at 20 minutes',
  },
  {
    key: 'closing',
    meaning: 'The broker writes the profile back and releases the lock',
    seen: 'BrowserSession: "finishing"',
  },
  {
    key: 'finished',
    meaning: 'Done. The recording is stored',
    seen: 'Accounts: the session with its recording',
    end: true,
  },
  {
    key: 'stopped',
    meaning: 'A person, a deadline, the budget or a switch ended it',
    seen: 'Accounts: "stopped", with the reason',
    end: true,
  },
  {
    key: 'failed',
    meaning: 'It crashed or could not start',
    seen: 'Accounts: "failed", with the reason, and whether the next session needs a fresh sign-in',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const browserSessionStateSchema = z.enum(browserSessionStates.map((state) => state.key));
export type BrowserSessionState = z.infer<typeof browserSessionStateSchema>;

/** `browser_sessions.state`. Chapter 21 section 14. */
export const browserSessionMachine = {
  record: 'Browser session',
  table: 'browser_sessions',
  state_column: 'state',
  states: browserSessionStates,
  initial: 'queued',
  transitions: [
    {
      from: [],
      to: ['queued'],
      cause: 'A task needs a browser',
      who: ['supervisor', 'job', 'member'],
      operations: ['browser.session_open'],
      events: ['session.queued'],
      refused_when: [
        "The allow-list is empty, or names webmail, the platform's own addresses or a private address. kill.browser is on",
      ],
      note: 'browser.session_open also takes a member, for a sign-in session with sign_in_at (21 §14.1).',
      source: '21 §14 row 1',
    },
    {
      from: ['queued'],
      to: ['starting'],
      cause: "The account's lock is free and the place the account's runs_on gives can be reached (21 §14.1)",
      who: ['broker'],
      operations: [],
      events: ['session.starting'],
      refused_when: [],
      source: '21 §14 row 2',
    },
    // 21 section 1: a wait has an end. One that waits for a runner that stays off could else be ended by nobody.
    {
      from: ['queued'],
      to: ['stopped'],
      cause: 'It is not needed any more: a person or the Operator ends it before it starts',
      who: ['member', 'supervisor', 'job'],
      operations: ['browser.session_close'],
      events: ['session.stopped'],
      refused_when: [],
      derived: true,
      source: '21 §1, §14',
    },
    {
      from: ['starting'],
      to: ['running'],
      cause: 'The browser is up and, for a signed-in session, signed in',
      who: ['broker'],
      operations: [],
      events: ['session.running'],
      refused_when: [],
      source: '21 §14 row 3',
    },
    {
      from: ['starting'],
      to: ['failed'],
      cause:
        "The runner refused the pass, the cloud profile's file did not open, or the browser did not start",
      who: ['broker'],
      operations: [],
      events: ['session.failed'],
      refused_when: [],
      source: '21 §14 row 4',
    },
    {
      from: ['starting', 'running'],
      to: ['starting', 'running'],
      lands: 'same',
      cause:
        "The site asks for a sign-in code, and the account's code_source gives a source for it: the broker computes the code from the vault entry totp_seed, or takes it from the mailbox rule, and types it as key presses. No hand-off opens (D62)",
      who: ['broker'],
      operations: [],
      events: ['browser.code_entered'],
      refused_when: [
        'code_source is none, or gives no source for this kind of code',
        'The sign-in switch is off for the organization',
        'The code was refused twice: then a hand-off opens',
      ],
      source: '21 §14 row 5',
    },
    {
      from: ['starting', 'running'],
      to: ['handoff'],
      cause:
        'A CAPTCHA, a device approval, a passkey, a code sent by SMS, a sign-in code with no source the platform may use, or an action outside the approved payload',
      who: ['broker', 'supervisor'],
      operations: ['browser.handoff_open'],
      events: ['handoff.opened'],
      refused_when: [],
      source: '21 §14 row 6',
    },
    {
      from: ['handoff'],
      to: ['handoff'],
      to_when: 'Assigned to a member',
      cause:
        'A member names the member who should take it. That person is told, and the reminders go to them',
      who: ['member'],
      operations: ['browser.handoff_assign'],
      events: ['handoff.assigned'],
      refused_when: ['The person named is a Viewer or not a member', 'The hand-off is already taken'],
      source: '21 §14 row 7',
    },
    {
      from: ['handoff'],
      to: ['handoff'],
      from_when: 'Not taken',
      cause: 'Nobody has taken it after 5 minutes, and again after 20',
      who: ['job'],
      operations: [],
      events: ['handoff.reminded'],
      refused_when: [],
      source: '21 §14 row 8',
    },
    {
      from: ['handoff'],
      to: ['handoff'],
      to_when: 'Taken',
      cause: 'The person takes the keyboard in the live view',
      who: ['person_only'],
      operations: ['browser.handoff_take'],
      events: ['handoff.taken'],
      refused_when: ['Another person holds it'],
      source: '21 §14 row 9',
    },
    {
      from: ['handoff'],
      to: ['running'],
      from_when: 'Taken',
      cause: 'The person hands it back',
      who: ['person_only'],
      operations: ['browser.handoff_return'],
      events: ['handoff.returned'],
      refused_when: ['The caller is not the person who took it'],
      source: '21 §14 row 10',
    },
    {
      from: ['handoff'],
      to: ['closing'],
      cause: 'Nobody took it in 60 minutes, or the person who took it was idle for 10',
      who: ['job'],
      operations: [],
      events: ['handoff.lapsed'],
      refused_when: [],
      source: '21 §14 row 11',
    },
    {
      from: ['running'],
      to: ['closing'],
      cause:
        "The goal's check passed, the Operator closed it, a person stopped it, 3 minutes passed with no progress, the 15-minute deadline or the budget was reached, or a switch came on",
      who: ['broker', 'member'],
      operations: ['browser.session_close'],
      events: ['session.closing'],
      refused_when: [],
      source: '21 §14 row 12',
    },
    {
      from: ['closing'],
      to: ['finished', 'stopped'],
      cause: 'The profile is written back and the lock released',
      who: ['broker'],
      operations: [],
      events: ['session.finished', 'session.stopped'],
      refused_when: [],
      note: 'session.finished for finished, session.stopped for stopped.',
      source: '21 §14 row 13',
    },
    {
      from: ['running', 'handoff'],
      to: ['failed'],
      cause:
        "A crash, or the session's place was lost. A session is never moved to the other place: its task is tried again (21 §14.1)",
      who: ['broker'],
      operations: [],
      events: ['session.failed'],
      refused_when: [],
      source: '21 §14 row 14',
    },
  ],
  events: [
    'session.queued',
    'session.starting',
    'session.running',
    'session.failed',
    'browser.code_entered',
    'handoff.opened',
    'handoff.assigned',
    'handoff.reminded',
    'handoff.taken',
    'handoff.returned',
    'handoff.lapsed',
    'session.closing',
    'session.finished',
    'session.stopped',
  ],
  timers: [
    {
      key: 'pass',
      starts: 'The pass was issued',
      value: '60 seconds and one use',
      lasts: { unit: 'second', counts: [60] },
      result: 'The pass is refused',
      field: null,
      status: 'other_chapter',
      source: '21 §14, 21 §22',
    },
    {
      key: 'no_progress',
      starts: 'The last progress of the Operator',
      value: '3 minutes',
      lasts: { unit: 'minute', counts: [3] },
      result: 'closing',
      field: null,
      status: 'other_chapter',
      source: '21 §14, 21 §22',
    },
    {
      key: 'working_time',
      starts: 'The session is running',
      value: '15 minutes of working time. It does not run while the session is held for a hand-off',
      lasts: { unit: 'minute', counts: [15] },
      result: 'closing',
      field: null,
      status: 'other_chapter',
      source: '21 §14, 21 §22',
    },
    {
      key: 'runner_offline',
      starts: 'The runner went offline, for a queued session of an account that may run in the cloud',
      value: '5 minutes',
      lasts: { unit: 'minute', counts: [5] },
      result: 'The session starts from the cloud profile, when one is ready',
      field: null,
      status: 'assumed',
      note: 'One of the timings read with runner.policy_get',
      source: '21 §14.1, 21 §22',
    },
    {
      key: 'code_message',
      starts: 'The site asked for a sign-in code',
      value: 'A message that arrived within 10 minutes after the site asked',
      lasts: { unit: 'minute', counts: [10] },
      result: 'No code is typed, and a hand-off opens',
      field: null,
      status: 'proposed',
      note: 'A code is typed twice at most. After that a hand-off opens',
      source: '21 §14, 21 §22',
    },
    {
      key: 'keep_alive',
      starts: 'A sign-in is about to lapse',
      value: 'Before the sign-in would lapse',
      lasts: null,
      result: 'A short visit, which is a session with no write',
      field: null,
      status: 'other_chapter',
      source: '21 §14, 21 §22',
    },
  ],
  rules: [
    'A pass is good for 60 seconds and one use (24 §11).',
    'A hand-off that nobody takes lapses after 60 minutes. The person is reminded at 5 and at 20 minutes. When it lapses the session is closed, with its profile written back, and its task is tried again at the next daily queue turn: needs_person to scheduled, with tasks.handoff_tries one higher (21 §4, 28 §4). A site that asked for a person once often does not ask the next day. After 3 tries the task stays in the queue as needing a person, under "Would move faster with you", with a stop notice. No work is lost: a new session goes straight to the same step. Nothing else waits for the hand-off: every other task of the product goes on. The 60 minutes are Proposed: 15 was too short for a person away from the desk. The 10 minutes of an idle person are Assumed and tuned in phase 5.',
    'Sign-in codes (Decided, D62, which replaces the last sentence of D48). An admin sets per account where the platform may take a code: accounts.code_source is none, authenticator, mailbox_rule or both (account.code_source_set, never an agent). With authenticator, the broker computes the code from the write-only vault entry of the kind totp_seed. With mailbox_rule, a fixed rule with no model reads the newest message from the site\'s known sender that arrived within 10 minutes after the site asked, takes the code and hands it to the broker. The message is not stored, not shown to any agent and not used for anything else, and the access log gets the row "a sign-in code was read by rule from <sender>". The Operator never sees a code or the secret: the broker types, and the frames of the fill are dropped from the recording like any vault fill (24 §10.1). A code sent by SMS, a CAPTCHA, a device approval and a passkey stay hand-offs. The 10 minutes and the two tries of a code are Proposed.',
    'A session is kept alive: the broker makes a short visit before a sign-in would lapse, so that sites ask less often (28 §5). The visit is a session like any other, with no write.',
    "The session's own deadline of 15 minutes counts the time it works. It does not run while the session is held for a hand-off.",
    'A hand-off is told to the member who owns the task, or to the member named with browser.handoff_assign. Naming someone does not lock it: any member who may take it still can. Its notice is of the urgency stop, so quiet hours never hold it back (05 §6, 28 §8.1). Its rule row sets the reminders at 5 and at 20 minutes in place of the nudges at 1 and at 4 hours, because the hand-off itself ends at 60 minutes (21 §27).',
    "While a person holds the keyboard, the agent's input is paused, no secret is typed and the recorder pauses. The action log notes the gap.",
    'On a phone a hand-off may show a field for a code beside the live view. What is typed there goes straight to the focused field of the session and is kept nowhere: not stored, not logged, not in a trace (24 §10).',
    'A write in a signed-in scope does not hold a session open for days. browser.act goes through the release step with the exact fields and the control to press. Outside a standing approval it stores the approval request, the session closes, and the run goes on with other work (21 §15). After the approval a new session does exactly that payload. Inside a standing approval of the kind browser_post, listing_change or directory_form the answer is released, and the same session does exactly that payload when leaves_at is now. With a hold or a full cap, a new session does it at leaves_at.',
    'A new challenge at sign-in, one the account did not have before, trips the standing approvals of that account (account_warning, 21 §8.1).',
    'After a crash the profile is marked stale, and the next session starts with a fresh sign-in as a hand-off (D46).',
    'With the runner off, a session of an account that has a cloud profile starts in the cloud after 5 minutes (21 §14.1, D58). A session of an account set to "Runner only", or with no cloud profile, stays queued. Open-web sessions go on in the cloud.',
  ],
  source: '21 §14',
} as const satisfies Machine<BrowserSessionState>;

const handoffStates = [
  { key: 'open', meaning: 'The hand-off waits for a person. A member may be named to take it', seen: null },
  { key: 'taken', meaning: 'A person holds the keyboard', seen: null },
  { key: 'returned', meaning: 'The person handed the session back', seen: null, end: true },
  {
    key: 'lapsed',
    meaning: 'Nobody took it in 60 minutes, or the person who took it was idle for 10',
    seen: null,
    end: true,
  },
  {
    key: 'cancelled',
    meaning: 'The session failed while the hand-off was open or taken',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const handoffStateSchema = z.enum(handoffStates.map((state) => state.key));
export type HandoffState = z.infer<typeof handoffStateSchema>;

/** `handoffs.state`. Chapter 21 section 14. */
export const handoffMachine = {
  record: 'Hand-off',
  table: 'handoffs',
  state_column: 'state',
  states: handoffStates,
  initial: 'open',
  transitions: [
    {
      from: [],
      to: ['open'],
      cause:
        'A CAPTCHA, a device approval, a passkey, a code sent by SMS, a sign-in code with no source the platform may use, or an action outside the approved payload',
      who: ['broker', 'supervisor'],
      operations: ['browser.handoff_open'],
      events: ['handoff.opened'],
      refused_when: [],
      derived: true,
      source: '21 §14 row 6',
    },
    {
      from: ['open'],
      to: ['open'],
      to_when: 'Assigned to a member',
      cause:
        'A member names the member who should take it. That person is told, and the reminders go to them',
      who: ['member'],
      operations: ['browser.handoff_assign'],
      events: ['handoff.assigned'],
      refused_when: ['The person named is a Viewer or not a member', 'The hand-off is already taken'],
      derived: true,
      source: '21 §14 row 7',
    },
    {
      from: ['open'],
      to: ['open'],
      cause: 'Nobody has taken it after 5 minutes, and again after 20',
      who: ['job'],
      operations: [],
      events: ['handoff.reminded'],
      refused_when: [],
      derived: true,
      source: '21 §14 row 8',
    },
    {
      from: ['open'],
      to: ['taken'],
      cause: 'The person takes the keyboard in the live view',
      who: ['person_only'],
      operations: ['browser.handoff_take'],
      events: ['handoff.taken'],
      refused_when: ['Another person holds it'],
      derived: true,
      source: '21 §14 row 9',
    },
    {
      from: ['taken'],
      to: ['returned'],
      cause: 'The person hands it back',
      who: ['person_only'],
      operations: ['browser.handoff_return'],
      events: ['handoff.returned'],
      refused_when: ['The caller is not the person who took it'],
      derived: true,
      source: '21 §14 row 10',
    },
    {
      from: ['open', 'taken'],
      to: ['lapsed'],
      cause: 'Nobody took it in 60 minutes, or the person who took it was idle for 10',
      who: ['job'],
      operations: [],
      events: ['handoff.lapsed'],
      refused_when: [],
      derived: true,
      source: '21 §14 row 11',
    },
    {
      from: ['open', 'taken'],
      to: ['cancelled'],
      cause:
        "A crash, or the session's place was lost. A session is never moved to the other place: its task is tried again (21 §14.1)",
      who: ['broker'],
      operations: [],
      events: ['session.failed'],
      refused_when: [],
      derived: true,
      note: 'The chapter lists the state cancelled and no row that leads to it. The one way a held session ends that is neither returned nor lapsed is this row.',
      source: '21 §14 row 14',
    },
  ],
  events: [
    'handoff.opened',
    'handoff.assigned',
    'handoff.reminded',
    'handoff.taken',
    'handoff.returned',
    'handoff.lapsed',
    'session.failed',
  ],
  timers: [
    {
      key: 'reminders',
      starts: 'The hand-off opened and nobody has taken it',
      value: 'At 5 and at 20 minutes',
      lasts: { unit: 'minute', counts: [5, 20] },
      result: 'handoff.reminded, in place of the nudges at 1 and at 4 hours',
      field: null,
      status: 'proposed',
      source: '21 §14, 21 §22',
    },
    {
      key: 'pick_up',
      starts: 'The hand-off opened and nobody has taken it',
      value: '60 minutes',
      lasts: { unit: 'minute', counts: [60] },
      result: 'lapsed. The session is closing, with its profile written back',
      field: null,
      status: 'proposed',
      source: '21 §14, 21 §22',
    },
    {
      key: 'idle_person',
      starts: 'The person who took it was last active',
      value: '10 minutes',
      lasts: { unit: 'minute', counts: [10] },
      result: 'lapsed. The session is closing',
      field: null,
      status: 'assumed',
      source: '21 §14, 21 §22',
    },
    {
      key: 'task_retry',
      starts: 'The hand-off lapsed',
      value: 'At the next daily queue turn, 3 times at most',
      lasts: null,
      result:
        'The task goes from needs_person to scheduled. After 3 tries it stays in the queue as needing a person, with a stop notice',
      field: 'tasks.handoff_tries',
      status: 'other_chapter',
      note: 'The field counts the tries',
      source: '21 §14, 21 §22',
    },
  ],
  note: 'The chapter gives the five states of this record in a sentence. Its transitions are read from the rows of the browser session.',
  source: '21 §14',
} as const satisfies Machine<HandoffState>;

const browserProfileStates = [
  {
    key: 'signing_in',
    meaning: 'A sign-in session for this place is open, as a hand-off',
    seen: 'BrowserSession: the live view. Accounts: "signing in"',
  },
  {
    key: 'ready',
    meaning: 'Signed in. Sessions may start from it',
    seen: 'Accounts: the place, and when it last ran',
  },
  {
    key: 'needs_sign_in',
    meaning: 'The site signed it out, a crash left it stale, or it was reset',
    seen: 'Accounts: "needs a sign-in", and a task in the group "Would move faster with you". A later sign-in that the broker can type from the vault, with a code where the account has a code source, needs no person and does not reach this state (21 §14)',
  },
] as const satisfies readonly MachineState[];

export const browserProfileStateSchema = z.enum(browserProfileStates.map((state) => state.key));
export type BrowserProfileState = z.infer<typeof browserProfileStateSchema>;

/** `browser_profiles.state`. Chapter 21 section 14.1. */
export const browserProfileMachine = {
  record: 'Browser profile',
  table: 'browser_profiles',
  state_column: 'state',
  states: browserProfileStates,
  initial: 'signing_in',
  transitions: [
    {
      from: [],
      to: ['signing_in'],
      cause: 'A person starts a sign-in in one place',
      who: ['member'],
      operations: ['browser.session_open'],
      events: ['session.queued'],
      refused_when: [
        'The place is the cloud and the switch cloud_signed_in is off',
        "The runner named is not the organization's",
        'The account already has a session',
      ],
      note: 'With sign_in_at.',
      source: '21 §14.1 row 1',
    },
    {
      from: ['signing_in'],
      to: ['ready'],
      cause: 'The person signed in and handed the session back',
      who: ['person_only'],
      operations: ['browser.handoff_return'],
      events: ['handoff.returned'],
      refused_when: [],
      source: '21 §14.1 row 2',
    },
    {
      from: ['signing_in'],
      to: ['needs_sign_in'],
      cause:
        'The hand-off lapsed or the session failed. A profile that was never signed in is removed instead',
      who: ['job'],
      operations: [],
      events: ['handoff.lapsed', 'session.failed'],
      refused_when: [],
      note: 'A profile that was never signed in is removed instead.',
      source: '21 §14.1 row 3',
    },
    {
      from: ['ready'],
      to: ['needs_sign_in'],
      cause: 'A crash after cookies changed, a session that found itself signed out, or a reset',
      who: ['broker', 'admin'],
      who_when: 'An admin for browser.profile_reset, the broker for the rest',
      operations: ['browser.profile_reset'],
      events: ['session.failed'],
      refused_when: [],
      source: '21 §14.1 row 4',
    },
    {
      from: ['needs_sign_in'],
      to: ['signing_in'],
      cause: 'A person starts the sign-in again',
      who: ['member'],
      operations: ['browser.session_open'],
      events: ['session.queued'],
      refused_when: [
        'The place is the cloud and the switch cloud_signed_in is off',
        "The runner named is not the organization's",
        'The account already has a session',
      ],
      note: 'With sign_in_at.',
      source: '21 §14.1 row 5',
    },
    {
      from: [],
      to: ['ready'],
      cause: 'A cloud password is stored in the vault, allowing automated sign-in',
      who: ['admin'],
      operations: ['browser.vault_set'],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §14, §14.1',
    },
    {
      from: ['needs_sign_in'],
      to: ['ready'],
      cause: 'A cloud password is stored in the vault for a profile that needed a sign-in',
      who: ['admin'],
      operations: ['browser.vault_set'],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §14, §14.1',
    },
  ],
  events: ['session.queued', 'handoff.returned', 'handoff.lapsed', 'session.failed'],
  timers: [],
  rules: [
    'A place with no ready profile is skipped. With runner_first and only a cloud profile, the session starts in the cloud at once.',
    'Going back needs no step: the first session that leaves queued after the runner is online again starts on the runner.',
    'A session that has started is never moved. If its place is lost it becomes failed, and its task is tried again under the same table.',
    'The lock is on the account, so the two profiles of one account are never in use together.',
    'The cloud broker starts at most 2 sessions at once, signed-in and open-web together (25 §2).',
    'The 5 minutes are Assumed, and are one of the timings read with runner.policy_get.',
  ],
  note: 'A profile keeps its place, cloud or one runner, for its whole life. An account has at most one in each place (D58).',
  source: '21 §14.1',
} as const satisfies Machine<BrowserProfileState>;

interface SessionPlaceEntry {
  key: string;
  is_default?: true;
  /** The runner is online, or offline for less than 5 minutes. */
  runner_online: { words: string; order: readonly ('runner' | 'cloud' | 'wait')[] };
  /** The runner has been offline for 5 minutes or more. */
  runner_offline: { words: string; order: readonly ('runner' | 'cloud' | 'wait')[] };
  source: string;
}

/**
 * Where a session starts, by `accounts.runs_on`: chapter 21 section 14.1. `order` is what the broker tries,
 * first to last. A place with no `ready` profile is skipped: with `runner_first` and only a cloud profile the
 * session starts in the cloud at once. A session that has started is never moved.
 */
export const sessionPlaces = [
  {
    key: 'runner_first',
    runner_online: { words: 'The runner. If it is offline, the session waits', order: ['runner', 'wait'] },
    runner_offline: {
      words: 'The cloud profile. With none ready, the session waits',
      order: ['cloud', 'wait'],
    },
    source: '21 §14.1',
    is_default: true,
  },
  {
    key: 'runner_only',
    runner_online: { words: 'The runner. If it is offline, the session waits', order: ['runner', 'wait'] },
    runner_offline: { words: 'The session waits', order: ['wait'] },
    source: '21 §14.1',
  },
  {
    key: 'cloud_only',
    runner_online: { words: 'The cloud', order: ['cloud'] },
    runner_offline: { words: 'The cloud', order: ['cloud'] },
    source: '21 §14.1',
  },
] as const satisfies readonly SessionPlaceEntry[];

export const runsOnSchema = z.enum(sessionPlaces.map((entry) => entry.key));
export type RunsOn = z.infer<typeof runsOnSchema>;

export function sessionPlace(key: RunsOn): SessionPlaceEntry {
  const entry = sessionPlaces.find((place) => place.key === key);
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}
