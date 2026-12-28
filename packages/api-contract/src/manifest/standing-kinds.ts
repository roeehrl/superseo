/**
 * Standing approvals: the closed list of eight kinds, the limits that hold for each, and the eight trips.
 * Chapter 28 section 2, chapter 21 section 8.1, chapter 23 section 12.1, and for what a kind means in an
 * engine chapter 11 section 5.7, chapter 13 section 5.14 and chapter 14 sections 6.7 and 8.5.
 *
 * The states, the six conditions of the release step and the events that raise each trip are in
 * `machines/standing_approval.ts`.
 *
 * The chapters name the columns of `standing_approvals` and not the keys inside `scope` and `caps`. A part
 * of a scope is named here for what the chapter says it holds. The two cap keys are those of the column's
 * check.
 */
import { z } from 'zod';
import type { Urgency } from '../primitives/scalars.ts';
import type { EventName } from './events.ts';
import type { standingTrips } from './machines/standing_approval.ts';

/**
 * The fields of a standing approval that say what it allows, in the order of chapter 28 section 2.1. All
 * kinds have them. `mailbox_id` stands for `account_id` in the two email kinds. `part_of_fingerprint` marks
 * what makes another standing approval when it changes.
 */
export const standingFields = [
  { key: 'product_id', holds: 'One product', part_of_fingerprint: true },
  { key: 'kind', holds: 'One of the closed list of 28 §2.2', part_of_fingerprint: true },
  { key: 'venue_id', holds: 'One place. Empty only for `directory_form`', part_of_fingerprint: true },
  { key: 'account_id', holds: 'One connected account. Empty for the email kinds', part_of_fingerprint: true },
  { key: 'mailbox_id', holds: 'The mailbox, for the email kinds', part_of_fingerprint: true },
  { key: 'route', holds: 'One route', part_of_fingerprint: true },
  {
    key: 'scope',
    holds: 'What the text may be: its text kinds, the campaign, and for a listing the fields that may change',
    part_of_fingerprint: true,
  },
  { key: 'caps', holds: 'At most N a day and N a week', part_of_fingerprint: false },
  { key: 'budget_cents', holds: 'What may be spent under it for its period', part_of_fingerprint: false },
  { key: 'starts_at', holds: 'Set when it is given', part_of_fingerprint: false },
  { key: 'ends_at', holds: 'It always ends', part_of_fingerprint: false },
  {
    key: 'hold_minutes',
    holds: 'Each item waits this long, visible, before it leaves',
    part_of_fingerprint: false,
  },
] as const;

export const standingCapKeys = ['per_day', 'per_week'] as const;
export type StandingCapKey = (typeof standingCapKeys)[number];

/** The defaults and limits of every kind. `status` is `assumed` where the chapter marks the number so. */
export const standingLimits = {
  /** 28 §2.1, 21 §8.1. */
  default_days: 28,
  max_days: 90,
  default_hold_minutes: 0,
  /** Real drafts made under the scope, that the person sees when giving it. 28 §2.1. */
  examples: 3,
  /** `standing.ending_soon`, before `ends_at`. 28 §2.5. */
  ending_soon_days: 3,
  /** A proposal nobody gives ends. 21 §8.1, assumed. */
  proposal_ends_after_days: 28,
  /** A declined scope is not proposed again for so long. 21 §8.1, 22 §3, assumed. */
  declined_scope_quiet_days: 28,
  /** Items in a row that fail a check or are refused by the second reader before `sent_back`. 28 §2.4. */
  sent_back_after_misses: 3,
  /** The supervisor proposes one after so many items of one scope approved as written. 22 §3, assumed. */
  propose_after_approvals: 5,
  propose_window_days: 28,
  /** A second reader that could not run is tried again. 21 §8.1. */
  second_reader_retry_minutes: 5,
  second_reader_retry_for_minutes: 60,
} as const;

/**
 * What never leaves under any standing approval: each needs a yes for the item. Chapter 28 section 2.2.
 */
export const neverStanding = [
  { key: 'billing_change', what: 'Billing changes' },
  { key: 'data_deletion', what: 'Deleting data' },
  { key: 'experiment_start', what: "A store listing experiment's start" },
  { key: 'complaint_answer', what: 'An answer to a complaint or a hostile message' },
  { key: 'first_account_use', what: 'The first use of a newly connected account' },
  { key: 'breakpoint', what: 'Anything a breakpoint catches' },
  { key: 'agent_text', what: "Any text supplied by a person's coding agent" },
] as const;

export type NeverStanding = (typeof neverStanding)[number]['key'];

interface ScopePart {
  key: string;
  holds: string;
}

interface StandingKindEntry {
  key: string;
  covers: string;
  /** The routes `standing_approvals.route` may take for it. */
  routes: readonly ('api' | 'browser')[];
  /** The text tier the place must have, where the kind states one. */
  place_tier: 'draft_ok' | null;
  /** Which of `account_id` and `mailbox_id` it names, and whether it names a place. */
  from: 'account' | 'mailbox';
  names_venue: boolean;
  scope: readonly ScopePart[];
  /** What one cap counts. */
  caps_count: string;
  /** What a cap may never be above. */
  cap_ceiling: string;
  /** Beyond `neverStanding`, what this kind does not cover. */
  never_covers: readonly string[];
  task_kinds: readonly string[];
  source: string;
  note?: string;
}

const textKinds = {
  key: 'text_kinds',
  holds: 'The kinds of text, such as a reply or a weekly note',
} as const;
const campaign = { key: 'campaign', holds: 'The campaign it serves' } as const;
const placePacing = "The place's pacing in the rulebook";

/** The closed list, in the order of chapter 28 section 2.2. */
export const standingKinds = [
  {
    key: 'post_api',
    covers: 'Posts through an official API in a place whose text tier is Draft ok',
    routes: ['api'],
    place_tier: 'draft_ok',
    from: 'account',
    names_venue: true,
    scope: [textKinds, campaign],
    caps_count: 'Posts',
    cap_ceiling: placePacing,
    never_covers: [
      'A place whose text tier is Assisted draft or Brief only, such as a dev.to article or a Threads post',
    ],
    task_kinds: ['communities.community_post'],
    source: '28 §2.2, 13 §5.14',
  },
  {
    key: 'reply_api',
    covers: 'Replies in threads through an official API, same tier',
    routes: ['api'],
    place_tier: 'draft_ok',
    from: 'account',
    names_venue: true,
    scope: [textKinds, campaign],
    caps_count: 'Replies',
    cap_ceiling: placePacing,
    never_covers: [
      "GitHub issues and discussions, and Bluesky or Mastodon in someone else's thread: the place is Assisted draft",
      "An answer to a moderator's note",
    ],
    task_kinds: ['communities.community_reply', 'communities.thread_reply'],
    source: '28 §2.2, 13 §5.14',
  },
  {
    key: 'review_reply',
    covers: 'Replies to store reviews, by star range',
    routes: ['api'],
    place_tier: null,
    from: 'account',
    names_venue: true,
    scope: [
      { key: 'listing', holds: 'The store and the listing' },
      { key: 'star_range', holds: 'The star range, for example 4 and 5 stars' },
      { key: 'review_kinds', holds: 'The kinds of review it may answer' },
    ],
    caps_count: 'Replies',
    cap_ceiling: placePacing,
    never_covers: [
      'A review below the star range',
      'A review sorted as a fault or a price complaint, and a hostile review, whatever their stars',
    ],
    task_kinds: ['stores.review_reply'],
    source: '28 §2.2, 11 §5.7',
  },
  {
    key: 'email_first',
    covers:
      'First emails and their follow-ups to new people who match an audience rule, inside the sequence caps',
    routes: ['api'],
    place_tier: 'draft_ok',
    from: 'mailbox',
    names_venue: true,
    scope: [
      campaign,
      { key: 'lead_kind', holds: 'The kind of lead: only one whose mail is Draft ok, `buyer` or `partner`' },
      {
        key: 'audience_rule',
        holds: "The audience's traits, roles and disqualifiers, and not a list of people",
      },
    ],
    caps_count: 'New people',
    cap_ceiling:
      "The mailbox's cap for the day, the sequence caps (at most 50 people in a wave and two per lead) and the rulebook entry of the kind of lead",
    never_covers: [
      'The kinds of lead editor, creator, reviewer, curator, maintainer and contributor',
      'Anyone outside the audience rule, on the do-not-contact list, in another sequence or written to in the last 90 days',
    ],
    task_kinds: ['outreach.release', 'answers.author_ask', 'answers.review_request'],
    source: '28 §2.2, 14 §5.4 and §6.7',
  },
  {
    key: 'email_answer',
    covers:
      'Answers to replies, by the kind of reply (for example "not now", or a question the fact sheet answers; never "interested", a complaint or a hostile message). An out-of-office reply needs no answer',
    routes: ['api'],
    place_tier: 'draft_ok',
    from: 'mailbox',
    names_venue: true,
    scope: [
      campaign,
      {
        key: 'reply_details',
        holds:
          'The details of the reply kinds whose answers may leave: not now (`later`, `declines`, `wrong_person`), and interested `asks_question` for a question the fact sheet answers',
      },
    ],
    caps_count: 'Answers',
    cap_ceiling:
      "The standing approval's own caps. An answer is not held back by the mailbox's cap for the day",
    never_covers: [
      'Interested: wants to go on, or names a price or terms',
      'A request to stop, a complaint, anger or any hostile message',
      'A reply that needs a reading: the Sorter was under 0.7 sure',
      'An out-of-office reply: it needs no answer',
      'An answer that needs a fact the fact sheet lacks',
    ],
    task_kinds: ['outreach.reply'],
    source: '28 §2.2, 14 §8.5',
  },
  {
    key: 'listing_change',
    covers: 'Changes to named fields of a store listing or a directory listing',
    routes: ['api', 'browser'],
    place_tier: null,
    from: 'account',
    names_venue: true,
    scope: [
      { key: 'listing', holds: 'The store or directory and the listing' },
      { key: 'locale', holds: 'The language of the listing' },
      { key: 'fields', holds: 'The fields that may change' },
    ],
    caps_count: 'Changes',
    cap_ceiling: placePacing,
    never_covers: [
      'A field the scope does not name',
      'A first listing in a new language (`stores.listing_locale`)',
      'A custom page, an in-app event, a featuring nomination or a marketplace entry',
    ],
    task_kinds: ['stores.listing_change'],
    source: '28 §2.2, 11 §5.7',
  },
  {
    key: 'directory_form',
    covers: 'Submitting an approved listing text to directories of a named kind',
    routes: ['browser'],
    place_tier: null,
    from: 'account',
    names_venue: false,
    scope: [
      { key: 'directory_kind', holds: 'The named kind of directory' },
      { key: 'listing_text', holds: 'The listing text that a person approved as an item, once' },
    ],
    caps_count: 'Submissions',
    cap_ceiling: placePacing,
    never_covers: ['A listing text that no person approved as an item'],
    task_kinds: ['communities.directory_submission', 'answers.listing_fix'],
    source: '28 §2.2, 13 §5.14',
  },
  {
    key: 'browser_post',
    covers:
      'Posts and replies through the browser signed in as the user, on a site where the admin switched that on',
    routes: ['browser'],
    place_tier: null,
    from: 'account',
    names_venue: true,
    scope: [
      {
        key: 'text_kinds',
        holds: 'The kinds of text. A launch post only where the scope names launch posts',
      },
      campaign,
    ],
    caps_count: 'Posts and replies',
    cap_ceiling:
      "Half the rulebook's pace for the place, rounded down, and never more than one post a day for one account in one place",
    never_covers: [
      'A place where "Let the platform post here as me" is off for that account',
      "An answer to a moderator's note",
    ],
    task_kinds: [
      'communities.community_reply',
      'communities.community_post',
      'communities.thread_reply',
      'communities.launch_post',
    ],
    source: '28 §2.2 and §3, 13 §5.13 and §5.14',
    note: 'The switch is `venue.autopost_set`, stored in `org_venue_overrides.autopost`. The rounding down is assumed (13 §5.13)',
  },
] as const satisfies readonly StandingKindEntry[];

export const standingKindSchema = z.enum(standingKinds.map((kind) => kind.key));
export type StandingKind = z.infer<typeof standingKindSchema>;

type TripKey = (typeof standingTrips)[number]['key'];

interface TripEntry {
  key: TripKey;
  what: string;
  /** What stops besides the standing approval itself, where a chapter names it. */
  also_pauses: string | null;
  /** Resuming is refused while this holds. */
  resume_refused_while: string | null;
  /** The kinds it can arise for. */
  kinds: readonly StandingKind[];
  notice: { event: EventName; urgency: Urgency };
  source: string;
}

const allKinds: readonly StandingKind[] = standingKinds.map((kind) => kind.key);
const postKinds = [
  'post_api',
  'reply_api',
  'review_reply',
  'listing_change',
  'directory_form',
  'browser_post',
] as const satisfies readonly StandingKind[];
const stopNotice = { event: 'standing.paused', urgency: 'stop' } as const;

/**
 * What every trip does: the standing approval goes to `paused` with `trip` and `paused_at` set, its items
 * that have not left are cancelled, `standing.paused` is published and a `stop` notice is raised (its rule
 * is in `notices.ts`). The next item in its scope waits for a person's yes. Only a person resumes it: no
 * agent and no job. Chapter 21 section 8.1 and chapter 23 section 12.1.
 */
export const tripPauses = ['the standing approval', 'its items that have not left'] as const;

/** The eight trips, in the order of chapter 28 section 2.4. */
export const standingTripRules = [
  {
    key: 'removed',
    what: 'A post it released was removed by the place or its moderators',
    also_pauses: null,
    resume_refused_while: null,
    kinds: postKinds,
    notice: stopNotice,
    source: '28 §2.4, 21 §8.1',
  },
  {
    key: 'account_warning',
    what: 'The account got a warning, a restriction, or a new challenge at sign-in',
    also_pauses: 'Tasks for that account stop',
    resume_refused_while: 'The account still has its warning',
    kinds: postKinds,
    notice: stopNotice,
    source: '28 §2.4, 21 §8.1, 23 §8',
  },
  {
    key: 'complaint',
    what: 'A reply the Sorter marks as a complaint or as hostile, to something it released',
    also_pauses: 'For email, the sequence the reply came from',
    resume_refused_while: null,
    kinds: allKinds,
    notice: stopNotice,
    source: '28 §2.4, 14 §6.7',
  },
  {
    key: 'mail_health',
    what: 'The mailbox it sends from paused itself',
    also_pauses: 'The mailbox is already paused, and it holds every sequence that sends from it',
    resume_refused_while: 'The mailbox is still paused',
    kinds: ['email_first', 'email_answer'],
    notice: stopNotice,
    source: '28 §2.4, 14 §6.7',
  },
  {
    key: 'sent_back',
    what: 'Three items in a row failed a check or were refused by the second reader',
    also_pauses: null,
    resume_refused_while: null,
    kinds: allKinds,
    notice: stopNotice,
    source: '28 §2.4, 21 §8.1',
  },
  {
    key: 'fact_changed',
    what: 'A fact its drafts rest on was withdrawn or changed',
    also_pauses: null,
    resume_refused_while: null,
    kinds: allKinds,
    notice: stopNotice,
    source: '28 §2.4, 21 §8.1',
  },
  {
    key: 'rule_changed',
    what: 'The rulebook entry of its place was tightened. It waits until a person has read the change',
    also_pauses: null,
    resume_refused_while: 'The changed rule was not read',
    kinds: allKinds,
    notice: stopNotice,
    source: '28 §2.4, 21 §8.1',
  },
  {
    key: 'budget',
    what: 'Its budget is spent',
    also_pauses: null,
    resume_refused_while: 'The budget is still spent',
    kinds: allKinds,
    notice: stopNotice,
    source: '28 §2.4, 21 §8.1',
  },
] as const satisfies readonly TripEntry[];

/**
 * The one other thing that pauses it, which is not a trip: the person who gave it left the organization, or
 * may no longer approve (D45). `trip` stays empty and the notice says why. Chapter 28 section 2.4.
 */
export const giverGonePause = {
  trip: null,
  notice: stopNotice,
  resolved_by: 'Whoever may approve today resumes it or ends it',
  source: '28 §2.4, 21 §8.1',
} as const;

const standingKindByKey = new Map<string, StandingKindEntry>(standingKinds.map((kind) => [kind.key, kind]));
const tripRuleByKey = new Map<string, TripEntry>(standingTripRules.map((trip) => [trip.key, trip]));

function found<Entry>(entry: Entry | undefined, key: string): Entry {
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}

export const standingKind = (key: StandingKind): StandingKindEntry => found(standingKindByKey.get(key), key);
export const standingTripRule = (key: TripKey): TripEntry => found(tripRuleByKey.get(key), key);
