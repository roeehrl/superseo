/**
 * What stands in the jsonb columns that the checks read. Chapter 27 names the columns, chapter 13 section 3
 * and chapter 23 say what each holds, and this file gives them one shape for whoever writes them: the
 * rulebook of the platform, the overrides of an organization and the drafts of a change to a site.
 *
 * A value that does not have its shape is never guessed at: the check that needs it could not run.
 */
import { z } from 'zod';

const count = z.int().min(0);

/** `venues.pacing` and `org_venue_overrides.pacing`: only what differs from `postPacing`. 13 section 5.5. */
export const pacingShape = z.strictObject({
  /** Promotional placements of one account on the network, a day and a week. */
  account_per_day: count.optional(),
  account_per_week: count.optional(),
  /** Minutes since the account's last post of any kind. */
  minutes_after_last_post: count.optional(),
  /** Promotional placements in this place by anyone in the organization, and of links beside mentions. */
  community: z.strictObject({ posts: count, days: z.int().min(1), links: count.optional() }).optional(),
  /** The most of the account's posts that may be promotional, in per cent, and over how many days. */
  share_percent_most: z.number().min(0).max(100).optional(),
  /** The same as a line that must not be reached: Lobsters says "under a quarter". */
  share_percent_under: z.number().min(0).max(100).optional(),
  share_window_days: z.int().min(1).optional(),
  /** A store: changes to one listing in so many days (11 section 10). */
  listing_change: z.strictObject({ changes: count, days: z.int().min(1) }).optional(),
  /** A repository: pull requests of the platform that are open at once (12 section 10). */
  open_pull_requests_most: count.optional(),
  /** Mail, by the kind of lead (14 section 6.2). */
  messages_most: count.optional(),
  days_between_messages: z.strictObject({ least: count, most: count }).optional(),
});
export type Pacing = z.infer<typeof pacingShape>;

/** `venues.account_gates`. `unknown`: the place does not state it. */
const gate = z.union([z.number().min(0), z.literal('unknown')]);
export const accountGatesShape = z.strictObject({
  age_days: gate.optional(),
  /** The network's own score. */
  karma: gate.optional(),
  /** The score inside this community. */
  community_karma: gate.optional(),
  /** What code cannot read, in words. The Reviewer and the person see it. */
  note: z.string().optional(),
});

/** `venues.disclosure_maker` and `disclosure_ai`: whether the place asks for it, and how it is shown there. */
export const disclosureShape = z.strictObject({
  required: z.boolean(),
  /** In words, for the person and the writer. */
  how: z.string().optional(),
  /** Words that say it here. Any of them is enough, beside those the check knows. */
  phrases: z.array(z.string()).optional(),
});

/** `venues.fields`: the fields of a place that has several, with their limits. 11 section 3. */
export const venueFieldsShape = z.record(
  z.string(),
  z.strictObject({
    label: z.string().optional(),
    characters_least: count.optional(),
    characters_most: count.optional(),
    count_most: count.optional(),
    /** For mail, by the kind of lead (14 section 6.2). */
    words_most: count.optional(),
    sentences_most: count.optional(),
    rules: z.array(z.string()).optional(),
  }),
);

/** One entry of `venues.rules`: a rule in the place's own words, as it was read. */
export const venueRuleShape = z.union([
  z.string(),
  z.strictObject({ text: z.string(), source_url: z.string().optional() }),
]);

/** `venues.browser_rule`. Chapter 24 section 10 and chapter 23 sections 14 and 14.1. */
export const browserRuleShape = z.strictObject({
  /** The hosts a session for this place may open besides the task's own address. */
  hosts: z.array(z.string()).default([]),
  /** Search and filter fields that a read may use, by their name or label on the page. */
  search_fields: z.array(z.string()).default([]),
  may_write: z.boolean().default(false),
  reads_per_hour_most: z.int().min(1).nullable().default(null),
  /** The address its sign-in codes come from. */
  code_sender: z.string().nullable().default(null),
});
export type BrowserRule = z.infer<typeof browserRuleShape>;

/** `accounts.recent_activity`: counts only (23 section 8). */
export const recentActivityShape = z.strictObject({
  /** The account's posts and comments on the network in the last `days` days. */
  days: z.int().min(1).optional(),
  posts: count.optional(),
  promotional: count.optional(),
  /** Its last post of any kind, also one that the platform did not make. */
  last_post_at: z.iso.datetime().optional(),
  /** The score inside a community, by the id of its entry. */
  community_karma: z.record(z.string(), z.number()).optional(),
  /** A warning of the network, and when a person decided that the account goes on. */
  warned_at: z.iso.datetime().optional(),
  cleared_at: z.iso.datetime().optional(),
});

/** `org_venue_overrides.autopost`: the accounts that "Let the platform post here as me" holds for. */
export const autopostShape = z.record(z.string(), z.strictObject({ by: z.string(), at: z.string() }));

/** One file of `draft_versions.change_set`. */
export const changedFileShape = z.strictObject({
  path: z.string().min(1),
  /** Null: a new file. */
  before: z.string().nullable(),
  /** Null: the file is removed. */
  after: z.string().nullable(),
  /** The address of the page that the file makes, and its language. */
  url: z.string().nullable().optional(),
  language: z.string().nullable().optional(),
  /** The set the page is one of. A set has its dataset (09 section 5.2). */
  page_set_id: z.string().nullable().optional(),
  /** Hosts whose links on this page are paid for. */
  paid_hosts: z.array(z.string()).optional(),
});
export type ChangedFile = z.infer<typeof changedFileShape>;

/** One entry of `draft_versions.facts_used`. */
export const citedFactShape = z.object({
  claim: z.string(),
  fact_id: z.string().nullish(),
  lead_fact_id: z.string().nullish(),
});

/** One entry of `guardrail_checks.flags`. */
export const storedFlagShape = z.object({
  id: z.string(),
  flag: z.string(),
  words: z.string(),
  text: z.string(),
  rule: z.object({ id: z.string(), version: z.string() }),
  level: z.enum(['warn', 'fail', 'not_run']),
  can_override: z.boolean(),
  accepted: z
    .object({
      by: z.string(),
      via_login_id: z.string().nullable(),
      at: z.string(),
      reason: z.string(),
    })
    .optional(),
});
export type StoredFlag = z.infer<typeof storedFlagShape>;

/** `mailboxes.sending_hours`: 1 is Monday. */
export const sendingHoursShape = z.strictObject({
  days: z.array(z.int().min(1).max(7)).min(1),
  from: z.string().regex(/^\d{2}:\d{2}$/),
  to: z.string().regex(/^\d{2}:\d{2}$/),
});
export type SendingHours = z.infer<typeof sendingHoursShape>;
