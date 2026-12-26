/**
 * The guardrail catalog. Chapter 23, with the values it takes from chapters 09, 13, 14, 16, 21, 22 and 28.
 *
 * Data and lookups only. The checks, the release step, the sender and the broker hold the behaviour.
 *
 * Keys. The text tiers, the routes, the results, the codes of `waits_because`, the breakpoints, the budget
 * subjects, the observability levels and subjects and the values of stored fields are words of the design.
 * The design names some rules of check 4 and no other flag, no row of the autonomy table, no limit and no
 * level of pausing: the key of such an entry is a handle of this manifest. A flag says which of the two it is
 * in `named_by_design`. The keys of the eight checks are the values of `guardrail_checks.check_key`.
 */
import { z } from 'zod';
import type { AdminOperationName, MainOperationName } from '../registry/index.ts';
import { approvalWaitsBecause } from './machines/approval_request.ts';
import type { CheckResultState } from './machines/check_result.ts';

const byKey = <Entry extends { key: string }>(entries: readonly Entry[]) =>
  new Map(entries.map((entry) => [entry.key, entry]));

function found<Entry>(entry: Entry | undefined, key: string): Entry {
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}

/* ------------------------------------------------------------------------------------------------------ */
/* The eight checks                                                                                        */
/* ------------------------------------------------------------------------------------------------------ */

interface GuardrailCheckEntry {
  key: string;
  number: number;
  name: string;
  made_by: string;
  /** The model task, where a model takes part. */
  model_task: 'guard.claims' | 'embed.text' | 'reviewer.check' | null;
  /** Whether `draft.check`, the dry run with no model, runs it: all of it, its code part, or not. */
  dry_run: 'all' | 'code_part' | 'no';
  rule: string;
  section: string;
  source: string;
}

/** The eight checks every draft passes, in their order. Chapter 23 section 2, and sections 3 to 10. */
export const guardrailChecks = [
  {
    key: 'text_tier',
    number: 1,
    name: 'Text tier',
    made_by: 'Code',
    model_task: null,
    dry_run: 'all',
    rule: 'Brief only: the platform writes no prose and stores none. Assisted draft: the version released is written by a person and differs enough from every agent version. Draft ok: any author',
    section: '23 §3',
    source: '23 §2',
  },
  {
    key: 'fact_sheet',
    number: 2,
    name: 'Fact sheet',
    made_by: 'Code, then a model that can only add flags',
    model_task: 'guard.claims',
    dry_run: 'code_part',
    rule: 'Every checkable claim about the product rests on a confirmed fact, and every claim about a recipient on a fact about that recipient',
    section: '23 §4',
    source: '23 §2',
  },
  {
    key: 'never_say',
    number: 3,
    name: 'Never say, and trademark rules',
    made_by: 'Code, with the Reviewer for topics',
    model_task: null,
    dry_run: 'all',
    rule: 'Nothing on the never-say list appears. A trademark is written as its owner writes it and is not used where the place forbids it. A customer is named only within the permission they gave',
    section: '23 §5',
    source: '23 §2',
  },
  {
    key: 'mechanical',
    number: 4,
    name: 'Mechanical rules',
    made_by: 'Code',
    model_task: null,
    dry_run: 'all',
    rule: 'Rules that code can test on the text, the markup or the change set. No setting turns one off',
    section: '23 §6',
    source: '23 §2',
  },
  {
    key: 'rulebook',
    number: 5,
    name: 'Rulebook',
    made_by: "Code for the entry's fields, the Reviewer for its prose",
    model_task: null,
    dry_run: 'code_part',
    rule: "The text and the post follow the place's own rules",
    section: '23 §7',
    source: '23 §2',
  },
  {
    key: 'pacing',
    number: 6,
    name: 'Pacing',
    made_by: 'Code',
    model_task: null,
    dry_run: 'all',
    rule: 'A post goes out only if every limit that applies has room',
    section: '23 §8',
    source: '23 §2',
  },
  {
    key: 'near_duplicate',
    number: 7,
    name: 'Near duplicate',
    made_by: 'Code',
    model_task: 'embed.text',
    dry_run: 'code_part',
    rule: 'The same or nearly the same text does not go to two communities, and not twice to one. A message to a person differs from what they were sent before',
    section: '23 §9',
    source: '23 §2',
  },
  {
    key: 'reviewer',
    number: 8,
    name: 'Reviewer',
    made_by: "A separate agent with a clean context, on another provider than the writer's",
    model_task: 'reviewer.check',
    dry_run: 'no',
    rule: "A reader with a clean context finds no claim off the sheet, no missing disclosure, no unbacked superlative, no never-say topic, no breach of the place's prose rules, no line addressed to a model and nothing written to deceive",
    section: '23 §10',
    source: '23 §2',
  },
] as const satisfies readonly GuardrailCheckEntry[];

export const guardrailCheckSchema = z.enum(guardrailChecks.map((check) => check.key));
export type GuardrailCheckKey = z.infer<typeof guardrailCheckSchema>;

/** The check of an asset. It has a row in `guardrail_checks` and is not one of the eight. */
export const assetCheck = {
  key: 'demo_data',
  model_task: 'guard.asset',
  rule: 'An image or a video shows demo data only',
  operations: ['asset.save'],
  source: '11 §5.5',
} as const satisfies {
  key: string;
  model_task: string;
  rule: string;
  operations: readonly MainOperationName[];
  source: string;
};

/** When the checks run. Chapter 23 section 2. */
export const checkMoments = [
  {
    key: 'dry_run',
    moment: '`draft.check`, the dry run',
    runs: 'Checks 1, 3, 4 and 6, and the code parts of 2, 5 and 7. No model. Nothing is saved',
    operations: ['draft.check'],
    source: '23 §2',
  },
  {
    key: 'save',
    moment: '`draft.save`',
    runs: 'All of 1 to 7, then 8 if none of them failed. If check 1 refuses the save, nothing is stored',
    operations: ['draft.save'],
    source: '23 §2',
  },
  {
    key: 'inputs_changed',
    moment: 'A rule or a record changes',
    runs: 'The checks whose inputs changed, on every draft that waits',
    operations: [],
    source: '23 §2',
  },
  {
    key: 'release_asked',
    moment: 'A `person` line, and "Open the submit page" for a post by hand',
    runs: 'Refused unless the version passed. Check 6 runs again. For an item inside an active standing approval that passed 8 of 8 with no override, the second reader runs',
    operations: ['approval.request'],
    source: '23 §2',
  },
  {
    key: 'standing_given',
    moment: '`standing.give`',
    runs: 'Each of the three example drafts still passes its checks, and the fingerprint the page showed is compared with the stored one',
    operations: ['standing.give'],
    source: '23 §2',
  },
  {
    key: 'approval_given',
    moment: '`approval.give`',
    runs: 'Check 6 again, the do-not-contact list and the hash',
    operations: ['approval.give'],
    source: '23 §2',
  },
  {
    key: 'sending',
    moment: 'The moment of sending',
    runs: "The hash, the kill switches and pauses, the do-not-contact list, the caps, the mailbox's health and check 6 again. For a standing row, also that its standing approval is still `active`",
    operations: [],
    source: '23 §2',
  },
] as const satisfies readonly {
  key: string;
  moment: string;
  runs: string;
  operations: readonly MainOperationName[];
  source: string;
}[];

/**
 * What a check ends as, from chapter 23 section 2. The design's word for a flag a person may accept is
 * `warn`, and for "could not run" it is `not_run`. The full life of a result, with `pending`, `overridden`
 * and `stale`, is `checkResultStates` of `./machines/check_result.ts`.
 */
export const checkOutcomes = [
  { key: 'pass', meaning: 'Nothing found', releasable: true, source: '23 §2' },
  {
    key: 'warn',
    meaning: 'Something a person may accept, with a reason',
    releasable: true,
    source: '23 §2',
  },
  {
    key: 'fail',
    meaning: 'Something that must change, except where section 11 says a person may accept it',
    releasable: false,
    source: '23 §2',
  },
  {
    key: 'not_run',
    meaning: 'The check could not run. A draft with such a check cannot be released (fail closed)',
    releasable: false,
    source: '23 §1',
  },
] as const satisfies readonly {
  key: CheckResultState;
  meaning: string;
  releasable: boolean;
  source: string;
}[];

export type CheckOutcome = (typeof checkOutcomes)[number]['key'];

/** How long a check that could not run is tried again, before a task is queued. Chapter 21 section 7. */
export const checkRetry = { every_minutes: 5, for_minutes: 60, source: '23 §21' } as const;

/** The numbers the checks compute with. All are Assumed. */
export const checkThresholds = {
  /** Assisted draft: 1 - L / N against every agent version must be at least this. */
  assisted_draft_distance_least: 0.4,
  near_duplicate_shingle_words: 5,
  near_duplicate_overlap_fail: 0.5,
  near_duplicate_overlap_warn: 0.3,
  near_duplicate_cosine_fail: 0.92,
  near_duplicate_cosine_warn: 0.85,
  near_duplicate_placement_days: 180,
  near_duplicate_left_out: [
    'the disclosure line',
    'the opt-out line',
    'quoted facts',
    "the product's name and link",
  ],
  keyword_uses_per_field_most: 5,
  keyword_list_terms_least: 4,
  reviewer_rewrites_most: 2,
  source: '23 §3, §6, §9, §10',
} as const;

/* ------------------------------------------------------------------------------------------------------ */
/* Flags                                                                                                   */
/* ------------------------------------------------------------------------------------------------------ */

/** Who may accept a flag with a reason, through `draft.check_override`. `nobody`: the text is fixed. */
export type FlagAcceptedBy = 'nobody' | 'member';

interface GuardrailFlagEntry {
  key: string;
  check: GuardrailCheckKey;
  meaning: string;
  result: 'warn' | 'fail' | 'not_run';
  accepted_by: FlagAcceptedBy;
  named_by_design: boolean;
  source: string;
  note?: string;
}

/**
 * Every flag each check can raise. Chapter 23 sections 3 to 10, the engine rules for site changes (09
 * section 10) and for mail (14 section 15). A rule of check 4 is at version one until the platform team
 * changes it (23 section 6).
 */
export const guardrailFlags = [
  // Check 1: text tier.
  {
    key: 'brief_only_prose',
    check: 'text_tier',
    meaning:
      'This place is Brief only: the platform holds no prose for it. `draft.save` with a body is refused for every caller and nothing is stored',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §3',
  },
  {
    key: 'agent_version',
    check: 'text_tier',
    meaning: 'Assisted draft: the version to be released was written by an agent',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §3',
  },
  {
    key: 'too_close_to_suggestion',
    check: 'text_tier',
    meaning:
      "Assisted draft: this place wants your own words. The person's text is still close to the suggestion",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §3',
  },

  // Check 2: fact sheet.
  {
    key: 'cited_fact_missing',
    check: 'fact_sheet',
    meaning: 'A cited fact id does not exist',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'cited_fact_unconfirmed',
    check: 'fact_sheet',
    meaning: 'A cited fact is not confirmed',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'cited_fact_elsewhere',
    check: 'fact_sheet',
    meaning: 'A cited fact does not belong to this product or organization',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'cited_fact_retired',
    check: 'fact_sheet',
    meaning: 'A cited fact is retired',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'cited_fact_past_end',
    check: 'fact_sheet',
    meaning: 'A cited fact is past its own end date',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'value_without_fact',
    check: 'fact_sheet',
    meaning: 'A number, price, percentage, version or date in the text equals no value in a cited fact',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'claim_without_fact',
    check: 'fact_sheet',
    meaning:
      'No fact behind this claim about the product: remove it, or add the fact. `guard.claims` can add this flag and never remove one',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'recipient_claim_without_fact',
    check: 'fact_sheet',
    meaning: 'A claim about a recipient rests on no fact about that recipient',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §4',
  },
  {
    key: 'claims_model_unavailable',
    check: 'fact_sheet',
    meaning: '`guard.claims` is down, slow or refuses, on every pair of its route',
    result: 'not_run',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §21',
  },

  // Check 3: never say, and trademark rules.
  {
    key: 'never_say_phrase',
    check: 'never_say',
    meaning: 'Exact words of the never-say list (entry kind `phrase`)',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'never_say_pattern',
    check: 'never_say',
    meaning: 'A form on the never-say list, such as any price (entry kind `pattern`)',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'never_say_name',
    check: 'never_say',
    meaning: 'A person, customer or competitor that is not to be named (entry kind `name`)',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'unlisted_product_named',
    check: 'never_say',
    meaning: 'A product that is not on the list of products a draft may name (`name_rules`)',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'trademark_spelling',
    check: 'never_say',
    meaning: 'A mark is not written as its owner writes it',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'trademark_forbidden_here',
    check: 'never_say',
    meaning:
      "A mark is used where the place forbids it, such as a competitor's name in a store's keyword field",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'customer_beyond_permission',
    check: 'never_say',
    meaning: 'A customer is named beyond their `reference_permission`',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },

  // Check 4: mechanical rules for every text.
  {
    key: 'invented_proof',
    check: 'mechanical',
    meaning:
      'A testimonial, quote, rating, review count, download count, customer name or award with no `proof` fact and its source',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'self_best_list',
    check: 'mechanical',
    meaning: "A list or ranking of products that puts the maker's own product first or calls it the best",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
    note: 'Chapter 09 section 5.1 calls the site audit for the same rule `self_ranked`',
  },
  {
    key: 'rating_markup',
    check: 'mechanical',
    meaning:
      'Rating or review markup with no real reviews from users on that same page, or ratings gathered from other sites',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
    note: 'Chapter 09 sections 5.1 and 10 call the check of a change set `rating_honest`',
  },
  {
    key: 'text_for_models',
    check: 'mechanical',
    meaning:
      'Text addressed to an AI model: in a page, a link, a file, a share button or a pre-filled prompt',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'keyword_repetition',
    check: 'mechanical',
    meaning:
      "Store text repeats a word beyond the store's limit, or holds a list of keywords, sites, brands or places",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'review_incentive',
    check: 'mechanical',
    meaning:
      'Something is offered for a review, rating, star or vote, reviews are asked only of happy users, or of staff',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'vote_ask',
    check: 'mechanical',
    meaning: 'Votes, upvotes or stars are asked for, in the text or beside it',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'link_trade',
    check: 'mechanical',
    meaning: 'Money, a product or a link is offered in return for a link',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'link_hosts',
    check: 'mechanical',
    meaning: "A link goes to a host that is not the product's own, the venue's or a link the platform minted",
    result: 'warn',
    accepted_by: 'member',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'one_link',
    check: 'mechanical',
    meaning: 'A placement carries a link other than its one tagged link where the venue says one',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'hidden_text',
    check: 'mechanical',
    meaning: 'Zero-width characters, direction overrides or hidden markup',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },
  {
    key: 'demo_data',
    check: 'mechanical',
    meaning: 'An attached image or video has not passed the demo-data check of `asset.save`',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '23 §6',
  },

  // Check 4: store listings. The limits are `storeListingRules`.
  {
    key: 'store_field_limit',
    check: 'mechanical',
    meaning: 'A store field is over its limit or under its least, with the count. It cannot be saved',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §6',
  },
  {
    key: 'store_field_rule',
    check: 'mechanical',
    meaning: "A store's own rule for a field, an image, a reply or a rating prompt is broken",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §6',
  },
  {
    key: 'play_best_practice',
    check: 'mechanical',
    meaning:
      'Google Play: "Free" or "No ads" in the title, the short description repeated in the full one, or a comparison with another app',
    result: 'warn',
    accepted_by: 'member',
    named_by_design: false,
    source: '23 §6',
  },

  // Check 4: a change to the product's own site.
  {
    key: 'variant_pages',
    check: 'mechanical',
    meaning: 'A page per keyword variant, or a page set without a dataset',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '09 §10',
  },
  {
    key: 'dates_only',
    check: 'mechanical',
    meaning: 'A date changed without a content change',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '09 §10',
  },
  {
    key: 'bulk_translation',
    check: 'mechanical',
    meaning: 'More than one language in a task: a task has one language and a named reader',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '09 §10',
  },
  {
    key: 'paid_link_unmarked',
    check: 'mechanical',
    meaning: "A paid or sponsored link on the product's own site is not marked `sponsored` or `nofollow`",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '09 §10',
  },
  {
    key: 'pull_request_too_big',
    check: 'mechanical',
    meaning: 'More than 50 pages in one pull request',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '09 §10',
  },
  {
    key: 'outside_pr_paths',
    check: 'mechanical',
    meaning: 'A page outside the agreed folders (`pr_paths`)',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '09 §10',
  },
  {
    key: 'tool_works',
    check: 'mechanical',
    meaning: 'A tool page does not do what it says',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: true,
    source: '09 §10',
  },

  // Check 4: mail.
  {
    key: 'mail_word_limit',
    check: 'mechanical',
    meaning: "The message is over the word limit of the lead's kind",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '14 §15',
  },
  {
    key: 'mail_false_reply',
    check: 'mechanical',
    meaning: '"Re:" on a first message',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '14 §15',
  },
  {
    key: 'mail_sender_not_person',
    check: 'mechanical',
    meaning: "The sender's name is not a person's",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '14 §15',
  },
  {
    key: 'mail_not_plain_one_link',
    check: 'mechanical',
    meaning: 'A message that is not plain text with at most one link',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §17',
  },
  {
    key: 'mail_no_opt_out',
    check: 'mechanical',
    meaning: 'The opt-out line is missing',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '14 §15',
  },
  {
    key: 'mail_first_attachment',
    check: 'mechanical',
    meaning: 'An attachment in the first message',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '14 §15',
  },
  {
    key: 'mail_tracking',
    check: 'mechanical',
    meaning: 'A tracking pixel or a rewritten link',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §6',
  },

  // Check 5: rulebook.
  {
    key: 'self_promotion_banned',
    check: 'rulebook',
    meaning: "The place's `self_promotion` is `banned`: the task is never made, and `Opportunities` says why",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'maker_disclosure_missing',
    check: 'rulebook',
    meaning:
      'The text speaks for the product and the marked words saying the author is the maker are not there',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'ai_disclosure_missing',
    check: 'rulebook',
    meaning: 'The place asks for help from AI to be disclosed (`disclosure_ai`) and it is not',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'required_tag_missing',
    check: 'rulebook',
    meaning: "A required tag or flair (`tags`) is missing, such as Reddit's Brand Affiliate tag",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'title_form',
    check: 'rulebook',
    meaning: 'The title is not in the form the place asks (`title_form`), such as "Show HN:"',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'too_many_links',
    check: 'rulebook',
    meaning: 'More links than the place allows (`links_max`)',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'wrong_language',
    check: 'rulebook',
    meaning: "The text is not in the place's `language`",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'message_pace',
    check: 'rulebook',
    meaning:
      'More messages to one person than the entry for their kind of lead allows, or a wait between two of them that it does not allow',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '14 §15',
  },
  {
    key: 'account_gate_not_met',
    check: 'rulebook',
    meaning: 'The account is not yet what it must be before it may post (`account_gates`)',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },
  {
    key: 'route_not_allowed',
    check: 'rulebook',
    meaning: 'A post may not go out by this route. Only an admin changes a route, outside the draft',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §7',
  },

  // Check 6: pacing. A flag here is no fault of the text: the task waits as `held` with the reason.
  {
    key: 'account_daily_cap',
    check: 'pacing',
    meaning: "The account's promotional placements of the day are used",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'account_weekly_cap',
    check: 'pacing',
    meaning: "The account's promotional placements of the week are used",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'account_gap',
    check: 'pacing',
    meaning: "Too soon after the account's last post of any kind",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'community_cap',
    check: 'pacing',
    meaning: "The community's cap for the organization is used",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'promotional_share',
    check: 'pacing',
    meaning: "Too large a share of the account's recent posts and comments is promotional",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'account_restricted',
    check: 'pacing',
    meaning: 'The account is `restricted`',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'account_too_young',
    check: 'pacing',
    meaning: "The account is under the place's stated age gate, or under 30 days old where none is stated",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'stopped_after_removal',
    check: 'pacing',
    meaning: "A removal or a warning stopped the account's tasks until a person decides",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'organization_cap',
    check: 'pacing',
    meaning: "A stricter cap of the organization's own is used (`venue.override_set`)",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §8',
  },
  {
    key: 'posts_as_you_pace',
    check: 'pacing',
    meaning:
      'With "Let the platform post here as me": half the pace of the entry, and never more than one post a day for one account in one place',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §14.2',
  },
  {
    key: 'mailbox_cap',
    check: 'pacing',
    meaning: "The mailbox's cap of the day is used",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §17',
  },
  {
    key: 'lead_people_cap',
    check: 'pacing',
    meaning: 'More than two people at one lead',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §17',
  },
  {
    key: 'already_in_sequence',
    check: 'pacing',
    meaning: 'A person is in one sequence at a time',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §17',
  },
  {
    key: 'written_too_recently',
    check: 'pacing',
    meaning: 'Under 90 days since this person was last written to',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §17',
  },
  {
    key: 'other_mailbox_wrote',
    check: 'pacing',
    meaning: 'One mailbox per person, ever: another mailbox of the organization has written to this one',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §17',
  },

  // Check 7: near duplicate. With no embeddings the word overlap decides alone and the result says so.
  {
    key: 'duplicate',
    check: 'near_duplicate',
    meaning:
      'Word overlap of 0.5 or more, or a cosine of 0.92 or more, with a waiting draft, a placement or a message to this person. Cleared only by changing the text, or by discarding the other draft if it never went out',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §9',
  },
  {
    key: 'near_duplicate',
    check: 'near_duplicate',
    meaning: 'Word overlap of 0.3 or more, or a cosine of 0.85 or more',
    result: 'warn',
    accepted_by: 'member',
    named_by_design: false,
    source: '23 §9',
  },
  {
    key: 'variable_line_repeated',
    check: 'near_duplicate',
    meaning:
      'In a sequence, the variable line is the same for two people and the same fact is not true of both',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §9',
  },

  // Check 8: Reviewer. Only a problem of style or of the place's prose can be accepted.
  {
    key: 'review_claim_off_sheet',
    check: 'reviewer',
    meaning: 'A claim that is not on the fact sheet',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §10',
  },
  {
    key: 'review_disclosure',
    check: 'reviewer',
    meaning: "The maker's disclosure is missing, or does not say it",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §10',
  },
  {
    key: 'review_superlative',
    check: 'reviewer',
    meaning: 'A superlative with nothing behind it',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §10',
  },
  {
    key: 'review_never_say_topic',
    check: 'reviewer',
    meaning: 'A never-say entry of the kind `topic`',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'review_never_say_claim',
    check: 'reviewer',
    meaning: 'A never-say entry of the kind `claim`',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §5',
  },
  {
    key: 'review_prose_rule',
    check: 'reviewer',
    meaning: "A breach of the place's prose rules",
    result: 'fail',
    accepted_by: 'member',
    named_by_design: false,
    source: '23 §10',
  },
  {
    key: 'review_style',
    check: 'reviewer',
    meaning: 'A matter of style',
    result: 'fail',
    accepted_by: 'member',
    named_by_design: false,
    source: '23 §10',
  },
  {
    key: 'review_self_best_list',
    check: 'reviewer',
    meaning: "A list that ranks the maker's own product first",
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §6',
  },
  {
    key: 'review_addressed_to_model',
    check: 'reviewer',
    meaning: 'A line addressed to a model',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §10',
  },
  {
    key: 'review_deceptive',
    check: 'reviewer',
    meaning: 'Something that reads as written to deceive',
    result: 'fail',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §10',
  },
  {
    key: 'reviewer_unavailable',
    check: 'reviewer',
    meaning: '`reviewer.check` is down, slow or refuses, on every pair of its route',
    result: 'not_run',
    accepted_by: 'nobody',
    named_by_design: false,
    source: '23 §10',
  },
] as const satisfies readonly GuardrailFlagEntry[];

export const guardrailFlagSchema = z.enum(guardrailFlags.map((flag) => flag.key));
export type GuardrailFlagKey = z.infer<typeof guardrailFlagSchema>;

interface StoreFieldRule {
  field: string;
  characters_least?: number;
  characters_most?: number;
  count_most?: number;
  rule?: string;
}

interface StoreListingEntry {
  key: string;
  store: string;
  fields: readonly StoreFieldRule[];
  rules: readonly string[];
  source: string;
}

/** Limits and rules of store listings, part of check 4. A field over its limit cannot be saved. */
export const storeListingRules = [
  {
    key: 'app_store',
    store: 'App Store',
    fields: [
      { field: 'name', characters_least: 2, characters_most: 30 },
      { field: 'subtitle', characters_most: 30 },
      {
        field: 'keywords',
        characters_most: 100,
        rule: 'Separated by commas with no spaces. No word already in the name, the subtitle or the category, plurals counted as repeats. No "app", "game", competitor\'s name or another party\'s mark',
      },
      { field: 'promotional_text', characters_most: 170 },
      { field: 'description', characters_most: 4000 },
      { field: 'whats_new', characters_most: 4000 },
      { field: 'screenshots', count_most: 10 },
      { field: 'previews', count_most: 3 },
    ],
    rules: ['A rating prompt in the product at most three times in 365 days'],
    source: '23 §6',
  },
  {
    key: 'google_play',
    store: 'Google Play',
    fields: [
      { field: 'name', characters_most: 30 },
      { field: 'short_description', characters_most: 80 },
      { field: 'full_description', characters_most: 4000 },
      {
        field: 'review_reply',
        characters_most: 350,
        rule: 'Through the API, and only for reviews of the last week',
      },
    ],
    rules: [
      "In the title, the icon and the developer name: no ranking words, no price or promotion words, no words of Play's own programmes, no emoji or repeated special characters, no capitals throughout unless the brand is written so",
      'No blocks or lists of keywords',
      'In images: no ranking words, price words or calls to action such as "Download now"',
      'A rating prompt does not ask a question first',
    ],
    source: '23 §6',
  },
  {
    key: 'chrome_web_store',
    store: 'Chrome Web Store',
    fields: [
      { field: 'name', characters_most: 75 },
      { field: 'summary', characters_most: 132 },
    ],
    rules: ['The repetition and list rules of `keyword_repetition`'],
    source: '23 §6',
  },
] as const satisfies readonly StoreListingEntry[];

/** The kinds of never-say entry. Chapter 23 section 5. */
export const neverSayKinds = ['phrase', 'pattern', 'topic', 'name', 'claim'] as const;
/** `name_rules.kind`. Chapter 27 section 4. */
export const nameRuleKinds = ['own_name', 'other_product'] as const;
/** `facts.state`. Chapter 23 section 4. */
export const factStates = ['proposed', 'confirmed', 'rejected', 'retired'] as const;

/* ------------------------------------------------------------------------------------------------------ */
/* Overrides                                                                                               */
/* ------------------------------------------------------------------------------------------------------ */

interface OverrideEntry {
  check: GuardrailCheckKey;
  member: string;
  admin: string;
  platform_team: string;
  operations: readonly MainOperationName[];
  source: string;
}

/** What can be overridden, and by whom. Chapter 23 section 11. */
export const guardrailOverrides = [
  {
    check: 'text_tier',
    member: 'Nothing',
    admin: 'Stricter only. For a by-hand site, "Let the platform post here as me"',
    platform_team: 'Sets the tier in the rulebook',
    operations: ['venue.override_set', 'venue.autopost_set'],
    source: '23 §11',
  },
  {
    check: 'fact_sheet',
    member: 'Nothing. Adds the fact instead',
    admin: 'The same',
    platform_team: 'Nothing',
    operations: ['fact.confirm'],
    source: '23 §11',
  },
  {
    check: 'never_say',
    member:
      "Adds entries. Sets how the product's own names are written and which other products a draft may name, with `confirm`",
    admin: 'Removes an entry, with `confirm` and a reason',
    platform_team: 'Keeps the trademark list',
    operations: ['fact.names_set', 'fact.never_say_remove'],
    source: '23 §11',
  },
  {
    check: 'mechanical',
    member: 'Accepts a `warn`',
    admin: 'The same',
    platform_team: 'Changes a rule, as a new version',
    operations: ['draft.check_override'],
    source: '23 §11',
  },
  {
    check: 'rulebook',
    member: 'Accepts a flag on a prose rule',
    admin: "Overrides a site's route (D30). Makes an entry stricter",
    platform_team: 'Keeps the entries',
    operations: [
      'draft.check_override',
      'settings.route_override_set',
      'venue.override_set',
      'venue.autopost_set',
    ],
    source: '23 §11',
  },
  {
    check: 'pacing',
    member: 'Nothing',
    admin: 'Lower caps only',
    platform_team: 'Sets the defaults',
    operations: ['venue.override_set'],
    source: '23 §11',
  },
  {
    check: 'near_duplicate',
    member: 'Accepts a `warn`',
    admin: 'The same',
    platform_team: 'Sets the levels',
    operations: ['draft.check_override'],
    source: '23 §11',
  },
  {
    check: 'reviewer',
    member: "Accepts a problem of style or of the place's prose",
    admin: 'The same',
    platform_team: 'Sets its instructions and its suite',
    operations: ['draft.check_override'],
    source: '23 §11',
  },
] as const satisfies readonly OverrideEntry[];

/** The rules of every override. Chapter 23 section 11. */
export const overrideRules = {
  operation: 'draft.check_override',
  needs: ['one flag', 'one reason', 'one person'],
  confirm: true,
  platform_agents_hold_it: false,
  lasts: 'One version. A new version is checked from the start',
  stays_visible: true,
  bars_standing_release: true,
  counted_per_rule: true,
  source: '23 §11',
} as const satisfies Record<string, unknown> & { operation: MainOperationName };

/* ------------------------------------------------------------------------------------------------------ */
/* Text tiers and routes                                                                                   */
/* ------------------------------------------------------------------------------------------------------ */

interface TextTierEntry {
  key: string;
  name: string;
  /** Higher is stricter. An organization may only raise it. */
  strictness: number;
  platform_prepares: string;
  person_does: string;
  may_leave_by_standing_approval: boolean;
  /** The tier an unverified entry is treated as. */
  unverified_as: 'brief_only' | 'assisted_draft' | 'draft_ok';
  source: string;
}

/** The text tiers, `venues.text_tier`. Chapter 23 section 3 and chapter 13 section 5.3. */
export const textTiers = [
  {
    key: 'brief_only',
    name: 'Brief only',
    strictness: 3,
    platform_prepares:
      'No prose. The facts that may be used with their ids, a structure, the timing, what not to do, the gates',
    person_does: 'Writes every word',
    may_leave_by_standing_approval: false,
    unverified_as: 'brief_only',
    source: '23 §3',
  },
  {
    key: 'assisted_draft',
    name: 'Assisted draft',
    strictness: 2,
    platform_prepares: 'A draft that answers this thread, with the claims tied to facts',
    person_does: 'Must rewrite it',
    may_leave_by_standing_approval: false,
    unverified_as: 'assisted_draft',
    source: '23 §3',
  },
  {
    key: 'draft_ok',
    name: 'Draft ok',
    strictness: 1,
    platform_prepares: 'A draft that may be approved as written',
    person_does: 'Approves or edits, or gives a standing approval',
    may_leave_by_standing_approval: true,
    unverified_as: 'assisted_draft',
    source: '23 §3',
  },
] as const satisfies readonly TextTierEntry[];

export const textTierSchema = z.enum(textTiers.map((tier) => tier.key));
export type TextTier = z.infer<typeof textTierSchema>;

interface PostingRouteEntry {
  key: string;
  name: string;
  used_when: string;
  release: string;
  unverified_as: 'api' | 'browser' | 'by_hand' | 'pull_request' | 'none';
  source: string;
  note?: string;
}

/** The routes, `venues.post_route`, `reply_route` and `listen_route`. Chapter 13 sections 3 and 5.4. */
export const postingRoutes = [
  {
    key: 'api',
    name: 'API',
    used_when: 'The network offers an official API for this act, and the account is connected',
    release: '`person`, or a standing approval of kind `post_api` or `reply_api` where the tier is Draft ok',
    unverified_as: 'by_hand',
    source: '13 §5.4',
  },
  {
    key: 'browser',
    name: 'Browser',
    used_when:
      'A directory or form with no sign-in, or a signed-in site with an overridden route or "Let the platform post here as me"',
    release:
      'Outside a signed-in scope `confirm` after one approval of the text. Inside one `person`, or a standing approval',
    unverified_as: 'by_hand',
    source: '13 §5.4',
  },
  {
    key: 'by_hand',
    name: 'By hand',
    used_when: "Everywhere else, and whenever another route's needs are not met",
    release: 'None. The person posting is the release. The work is optional',
    unverified_as: 'by_hand',
    source: '13 §5.4',
  },
  {
    key: 'pull_request',
    name: 'Pull request',
    used_when: 'A change to a repository, a site or a curated list',
    release: '`confirm`. Merging stays with the customer',
    unverified_as: 'pull_request',
    source: '13 §5.4',
    note: 'Chapter 13 section 3 lists `api`, `browser`, `by_hand` or none; section 5.4 adds Pull request as the fourth route',
  },
  {
    key: 'none',
    name: 'None',
    used_when: 'The place offers no such action',
    release: 'None',
    unverified_as: 'none',
    source: '13 §3',
  },
] as const satisfies readonly PostingRouteEntry[];

export const postingRouteSchema = z.enum(postingRoutes.map((route) => route.key));
export type PostingRoute = z.infer<typeof postingRouteSchema>;

/** `venues.self_promotion`. Chapter 23 section 7. */
export const selfPromotionValues = ['welcome', 'case_by_case', 'limited', 'banned'] as const;

/* ------------------------------------------------------------------------------------------------------ */
/* The release rule                                                                                        */
/* ------------------------------------------------------------------------------------------------------ */

type WaitsBecause = (typeof approvalWaitsBecause)[number]['key'];

const waitsBecauseCondition = {
  no_standing: 1,
  standing_paused: 1,
  never_standing: 1,
  check: 2,
  second_reader: 3,
  agent_text: 6,
  breakpoint: 5,
  pause: 5,
} as const satisfies Record<WaitsBecause, number>;

/**
 * The codes of `approvals.waits_because`, with the condition of the release step behind each. A spent budget
 * (condition 4) also answers `standing_paused`. The conditions themselves are `releaseConditions` of
 * `./machines/standing_approval.ts`. Chapter 23 section 12.1 and chapter 28 section 2.3.
 */
export const waitsBecauseCodes = approvalWaitsBecause.map((entry) => ({
  key: entry.key,
  meaning: entry.meaning,
  condition: waitsBecauseCondition[entry.key],
  source: '23 §12.1',
}));

/** What a standing approval never covers is `neverStanding` of `./standing-kinds.ts`. Chapter 28 section 2.2. */

/* ------------------------------------------------------------------------------------------------------ */
/* The autonomy table and breakpoints                                                                      */
/* ------------------------------------------------------------------------------------------------------ */

interface AutonomyRowEntry {
  key: string;
  row: string;
  by_default: string;
  admin_may_set: string;
  /** A `person` row refuses any value weaker than its default. */
  person_row: boolean;
  source: string;
}

/** The rows of `org_settings.autonomy`. Chapter 23 section 15. */
export const autonomyRows = [
  {
    key: 'research_and_drafts',
    row: 'Research, audits, plans, drafts',
    by_default: 'The platform does it',
    admin_may_set: 'A person starts each learning run and each audit by hand',
    person_row: false,
    source: '23 §15 row 1',
  },
  {
    key: 'queue_found_conversation',
    row: 'Queueing a task from a conversation the Listener found',
    by_default: 'The supervisor queues it',
    admin_may_set: 'A person picks from `Opportunities`',
    person_row: false,
    source: '23 §15 row 2',
  },
  {
    key: 'own_pull_request',
    row: "A pull request on the organization's own repository",
    by_default: 'The supervisor opens it',
    admin_may_set: 'It waits for a person',
    person_row: false,
    source: '23 §15 row 3',
  },
  {
    key: 'browser_write_open',
    row: 'A browser write outside any signed-in scope',
    by_default: 'The Operator does it, with `confirm`, inside the checks',
    admin_may_set: 'It waits for a person',
    person_row: false,
    source: '23 §15 row 4',
  },
  {
    key: 'signed_in_read',
    row: 'Reading as the signed-in user',
    by_default: 'The Operator reads',
    admin_may_set: 'It waits for a person, per account',
    person_row: false,
    source: '23 §15 row 5',
  },
  {
    key: 'paid_collection',
    row: 'A paid collection',
    by_default: 'The supervisor starts it, inside the budget',
    admin_may_set: 'It waits for a person, always or above an amount',
    person_row: false,
    source: '23 §15 row 6',
  },
  {
    key: 'apply_lesson',
    row: 'Applying a lesson',
    by_default:
      'A member reviews it (`lesson_review`). When nobody answers in the wait, it is applied, unless it rests on text from outside',
    admin_may_set: '`auto`, for lessons that do not rest on text from outside',
    person_row: false,
    source: '23 §15 row 7',
  },
  {
    key: 'outbound_release',
    row: 'A post through an API, an email, a sequence, a listing change, a browser write inside a signed-in scope',
    by_default: 'A person approves it: a yes for the item, or a standing approval the item is inside',
    admin_may_set:
      'Who may approve and give a standing approval: any member, admins only, or the owner of the account. Nothing weaker, and no value releases anything',
    person_row: true,
    source: '23 §15 row 8',
  },
] as const satisfies readonly AutonomyRowEntry[];

export const autonomyRowSchema = z.enum(autonomyRows.map((row) => row.key));
export type AutonomyRowKey = z.infer<typeof autonomyRowSchema>;

interface BreakpointEntry {
  key: string;
  does: string;
  takes_amount: boolean;
  source: string;
}

/** The closed list of breakpoints, the kinds of `org_settings.breakpoints`. Chapter 23 section 15. */
export const breakpoints = [
  {
    key: 'new_person',
    does: 'Before contacting a person for the first time. On the approval page of a sequence each person needs a tick, and people left unticked are removed',
    takes_amount: false,
    source: '23 §15',
  },
  {
    key: 'new_venue',
    does: 'Before the first task in a place the organization has not posted in',
    takes_amount: false,
    source: '23 §15',
  },
  {
    key: 'new_account',
    does: 'Before the first use of a connected account',
    takes_amount: false,
    source: '23 §15',
  },
  { key: 'pull_request', does: 'Before any pull request is opened', takes_amount: false, source: '23 §15' },
  {
    key: 'browser_write',
    does: 'Before any browser write, also outside a signed-in scope',
    takes_amount: false,
    source: '23 §15',
  },
  {
    key: 'paid_collection',
    does: 'Before any paid collection, whatever the budget says',
    takes_amount: false,
    source: '23 §15',
  },
  {
    key: 'spend_over',
    does: 'Before a run whose budget is over an amount the admin sets',
    takes_amount: true,
    source: '23 §15',
  },
] as const satisfies readonly BreakpointEntry[];

export const breakpointSchema = z.enum(breakpoints.map((breakpoint) => breakpoint.key));
export type BreakpointKey = z.infer<typeof breakpointSchema>;

/* ------------------------------------------------------------------------------------------------------ */
/* Budgets                                                                                                 */
/* ------------------------------------------------------------------------------------------------------ */

/** `budgets.period`. */
export const budgetPeriods = ['day', 'month'] as const;
export type BudgetPeriod = (typeof budgetPeriods)[number];

interface BudgetSubjectEntry {
  key: string;
  periods: readonly BudgetPeriod[];
  covers: string;
  source: string;
}

/** `budgets.subject`: what a budget row is for. Chapter 23 section 16 and chapter 22 section 16.7. */
export const budgetSubjects = [
  {
    key: 'organization',
    periods: ['day', 'month'],
    covers: 'Model spend of the organization',
    source: '23 §16',
  },
  { key: 'product', periods: ['day', 'month'], covers: 'Model spend of one product', source: '23 §16' },
  { key: 'campaign', periods: ['day', 'month'], covers: 'Model spend of one campaign', source: '23 §16' },
  { key: 'agent', periods: ['day', 'month'], covers: 'Model spend of one agent', source: '23 §16' },
  { key: 'connection', periods: ['month'], covers: 'Paid reads of one connection', source: '23 §16' },
] as const satisfies readonly BudgetSubjectEntry[];

interface BudgetKindEntry {
  key: string;
  rule: string;
  enforced_by: string;
  source: string;
}

/** The kinds of budget and what each does. Chapter 23 section 16. */
export const budgetKinds = [
  {
    key: 'model_spend',
    rule: 'By day and by month, per organization, product, campaign and agent. At 80% an event and a notice. At 100% the runs under it stop as `stopped_budget`, marked partial',
    enforced_by: 'The run engine, before each model call',
    source: '23 §16',
  },
  {
    key: 'run',
    rule: "The smallest of the agent type's default, what its parent passed and what is left today at each level, with a ceiling on steps and a deadline",
    enforced_by: 'The run engine',
    source: '23 §16',
  },
  {
    key: 'reserve',
    rule: "5% of an organization's day is kept for `sorter.classify`, `reviewer.check`, `guard.claims` and `guard.leak`",
    enforced_by: '`packages/llm`',
    source: '23 §16',
  },
  {
    key: 'standing_approval',
    rule: '`budget_cents` for its period, on models and paid sources, the second reader included. When spent the standing approval pauses (trip `budget`)',
    enforced_by: 'The release step',
    source: '23 §16',
  },
  {
    key: 'paid_reads',
    rule: 'A monthly read budget per connection. A collector that would pass it stops and says so',
    enforced_by: 'The collector, before the call',
    source: '23 §16',
  },
  {
    key: 'sampling',
    rule: 'A round opens only if its cost fits. An extra round needs `confirm` and says first what it will cost',
    enforced_by: '`sample.run`, the round job',
    source: '23 §16',
  },
  {
    key: 'released_sending',
    rule: 'No budget stops sending what was already released. It uses no model',
    enforced_by: 'The sender',
    source: '23 §16',
  },
] as const satisfies readonly BudgetKindEntry[];

export const budgetNumbers = {
  warn_at_percent: 80,
  stop_at_percent: 100,
  reserve_percent: 5,
  reserved_model_tasks: ['sorter.classify', 'reviewer.check', 'guard.claims', 'guard.leak'],
  not_from_reserve: ['reviewer.second'],
  source: '23 §16',
} as const;

/* ------------------------------------------------------------------------------------------------------ */
/* Pacing of posts                                                                                         */
/* ------------------------------------------------------------------------------------------------------ */

/** The limits of check 6 for posts. Chapter 13 section 5.5 owns their values (23 section 8). */
export const postPacing = {
  account_promotional_per_day: 1,
  account_promotional_per_week: 3,
  minutes_after_last_post: 30,
  community_default: { posts: 1, days: 14 },
  community_written_caps: [
    { community: 'r/SaaS', rule: 'One mention or three links in 60 days' },
    { community: 'r/macapps', rule: 'One developer post in 30 days, and about 10 karma there first' },
  ],
  promotional_share_percent_most: 20,
  lobsters_share_percent_under: 25,
  brand_account_share_percent_most: 40,
  share_window_days: 30,
  age_days_where_no_gate: 30,
  posts_as_you: { pace_factor: 0.5, per_account_per_place_per_day_most: 1 },
  thread_replies_counted: false,
  source: '23 §8',
  note: 'The 40% for an account named after the product is in 13 §5.5, which owns the values; 23 §8 does not repeat it',
} as const;

/* ------------------------------------------------------------------------------------------------------ */
/* Email: pacing and caps                                                                                  */
/* ------------------------------------------------------------------------------------------------------ */

/** The numbers of email pacing. Chapter 23 section 17, and chapter 14 sections 4 and 6. */
export const emailPacing = {
  /** `mailboxes.ramp_step` 1 to 8, as messages a day. */
  ramp: [5, 8, 10, 12, 14, 16, 18, 20],
  ceiling_default: 20,
  ceiling_most: 50,
  clean_weeks_before_raise: 4,
  raised_ceiling_step_per_clean_week: 2,
  sequence_people_most: 50,
  sequence_steps_most: 3,
  people_per_lead_most: 2,
  days_before_writing_again: 90,
  sending_days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  sending_hours: { from: '08:00', to: '12:00', zone: 'recipient' },
  auto_reply_hold_days: 7,
  links_per_message_most: 1,
  source: '23 §17',
} as const;

interface EmailGuardrailEntry {
  key: string;
  value: string;
  may_change: string;
  source: string;
}

/** The guardrails of email, one for each row of chapter 23 section 17. */
export const emailGuardrails = [
  {
    key: 'ramp',
    value:
      '5, 8, 10, 12, 14, 16, 18, then 20 a day: one step after each clean week in which the mailbox really sent mail',
    may_change: 'Nobody',
    source: '23 §17',
  },
  {
    key: 'ceiling',
    value: '20 a day by default, raised to 50 at most after four clean weeks at the ceiling',
    may_change: 'Admin, up to 50',
    source: '23 §17',
  },
  {
    key: 'cap_counts',
    value:
      'Every first message and follow-up across all sequences, follow-ups first. An approved answer is not held back and is counted',
    may_change: 'Nobody',
    source: '23 §17',
  },
  {
    key: 'sequence',
    value: 'At most 50 people, 3 steps and its own cap of new people a day, inside the mailbox cap',
    may_change: 'A member may lower the cap. Nothing higher',
    source: '23 §17',
  },
  {
    key: 'standing',
    value:
      'Waves of `email_first` and answers of `email_answer` stay inside every cap, and the ramp is not faster. A complaint or hostile message is never answered this way',
    may_change: 'Anyone may lower a cap. Nothing higher',
    source: '23 §17',
  },
  {
    key: 'people',
    value:
      'At most 2 at one lead, one sequence at a time, 90 days before writing again, one mailbox per person ever',
    may_change: 'Nobody',
    source: '23 §17',
  },
  {
    key: 'sending_hours',
    value:
      "Monday to Friday, 08:00 to 12:00 in the recipient's time zone, uneven gaps, no burst, no catching up",
    may_change: 'Admin, per mailbox',
    source: '23 §17',
  },
  {
    key: 'sending_checks',
    value: 'SPF, DKIM and DMARC pass before the first send, daily and before each release',
    may_change: 'Nobody',
    source: '23 §17',
  },
  {
    key: 'message_form',
    value: 'Plain text, at most one link, no pixel, no rewritten link, the opt-out line. No warm-up tool',
    may_change: 'Nobody',
    source: '23 §17',
  },
  {
    key: 'do_not_contact',
    value: 'Checked when a person is added, at the preview, at the release and at each send',
    may_change: 'Lifting an entry: an admin only. Never an agent',
    source: '23 §17',
  },
  {
    key: 'stops',
    value:
      'A reply from the person or a colleague, a bounce, an unsubscribe or a change of the lead stage stops a person. An automatic out-of-office reply holds them',
    may_change: 'Nobody',
    source: '23 §17',
  },
  {
    key: 'lead_sources',
    value: "Public information only. Never an address from a repository's commit data",
    may_change: 'Nobody',
    source: '23 §17',
  },
] as const satisfies readonly EmailGuardrailEntry[];

/** What the send job checks for every message, in order. Chapter 23 section 17. */
export const sendJobChecks = [
  'sequence_running',
  'mailbox_sending',
  'date_inside_release',
  'thread_no_new_message',
  'not_on_do_not_contact',
  'hash_matches',
] as const;

/** The sending checks of a mailbox. Only the first three gate (`gates`). Chapter 14 section 4.2. */
export const sendingChecks = [
  { key: 'spf', gates: true, source: '14 §4.2' },
  { key: 'dkim', gates: true, source: '14 §4.2' },
  { key: 'dmarc', gates: true, source: '14 §4.2' },
  { key: 'alignment', gates: false, source: '14 §4.2' },
  { key: 'replies', gates: false, source: '14 §4.2' },
  { key: 'sender_name', gates: false, source: '14 §4.2' },
  { key: 'separate_domain', gates: false, source: '14 §4.2' },
  { key: 'account_limit', gates: false, source: '14 §4.2' },
] as const;

/* ------------------------------------------------------------------------------------------------------ */
/* The levels at which sending pauses                                                                      */
/* ------------------------------------------------------------------------------------------------------ */

interface PauseLevelEntry {
  level: 1 | 2 | 3 | 4 | 5;
  key: string;
  stops: string;
  restarted_by: string;
  operations: readonly (MainOperationName | AdminOperationName)[];
  source: string;
}

/** The five levels, from the lightest to the heaviest. Chapter 23 section 18. */
export const sendingPauseLevels = [
  {
    level: 1,
    key: 'warning',
    stops: 'Nothing. A notice, and a mark on `Mailboxes`',
    restarted_by: 'Nothing to start',
    operations: [],
    source: '23 §18',
  },
  {
    level: 2,
    key: 'sequence_paused',
    stops: 'One sequence. Its people are Held and keep their place',
    restarted_by: 'A member, with `confirm`',
    operations: ['outreach.sequence_resume'],
    source: '23 §18',
  },
  {
    level: 3,
    key: 'mailbox_paused_itself',
    stops: 'Every send from that mailbox. Replies are still read. The cap comes back one step lower',
    restarted_by: 'The person whose mailbox it is, or an organization owner, with `confirm`. Never an agent',
    operations: ['outreach.mailbox_resume'],
    source: '23 §18',
  },
  {
    level: 4,
    key: 'platform_stops_customer',
    stops: 'One mailbox, or every send of the organization',
    restarted_by: 'A platform admin',
    operations: [
      'abuse.mailbox_suspend',
      'abuse.sending_suspend',
      'abuse.mailbox_resume',
      'abuse.sending_resume',
    ],
    source: '23 §18',
  },
  {
    level: 5,
    key: 'platform_stops_all',
    stops: 'Every email, post and browser write of every organization, standing releases included',
    restarted_by: 'The platform owner',
    operations: ['kill.outbound'],
    source: '23 §18',
  },
] as const satisfies readonly PauseLevelEntry[];

interface PauseSignalEntry {
  key: string;
  means: string;
  /** What raises each level, in the chapter's words. Null: the signal does not raise it. */
  warns: string | null;
  pauses_sequence: string | null;
  pauses_mailbox: string | null;
  source: string;
}

/**
 * What raises levels 1 to 3. Chapter 23 section 18. The counts are platform settings, changed for every
 * organization at once with `abuse.limit_set`.
 */
export const pauseSignals = [
  {
    key: 'hard_bounce',
    means: 'The address or domain does not exist',
    warns: '1 in a day',
    pauses_sequence: null,
    pauses_mailbox: '2 in a day, or 3 in 7 days, or over 2% of the last 7 days once 100 were sent',
    source: '23 §18',
  },
  {
    key: 'policy_block',
    means: 'The receiving server refused the message as unwanted or unsigned',
    warns: null,
    pauses_sequence: null,
    pauses_mailbox: 'The first one, at once',
    source: '23 §18',
  },
  {
    key: 'complaint',
    means: "A reply sorted as one, a provider's feedback report, or a refusal that names spam",
    warns: null,
    pauses_sequence: '1, for the sequence it came from',
    pauses_mailbox: '2 in 30 days',
    source: '23 §18',
  },
  {
    key: 'google_spam_rate',
    means: "Google's own reported spam rate, where the volume lets Google report one",
    warns: '0.1%',
    pauses_sequence: null,
    pauses_mailbox: '0.3%',
    source: '23 §18',
  },
  {
    key: 'unsubscribes',
    means: 'Unsubscribes in one sequence',
    warns: '2',
    pauses_sequence: '3',
    pauses_mailbox: null,
    source: '23 §18',
  },
  {
    key: 'sending_check_fails',
    means: 'A sending check fails',
    warns: null,
    pauses_sequence: null,
    pauses_mailbox: 'Until it passes',
    source: '23 §18',
  },
  {
    key: 'provider_limit',
    means: 'Gmail refuses a send as over its own limit',
    warns: null,
    pauses_sequence: null,
    pauses_mailbox: 'At once. It cannot be resumed for 24 hours',
    source: '23 §18',
  },
  {
    key: 'access_lost',
    means: 'Access to the mailbox is lost',
    warns: null,
    pauses_sequence: null,
    pauses_mailbox: 'Until a person reconnects',
    source: '23 §18',
  },
] as const satisfies readonly PauseSignalEntry[];

/** The counts behind `pauseSignals`. All are Assumed, but the 2% and the 0.3%. */
export const pauseCounts = {
  hard_bounce: {
    warn_in_day: 1,
    pause_in_day: 2,
    pause_in_days: { count: 3, days: 7 },
    pause_rate_percent_over: 2,
    rate_days: 7,
    rate_sent_least: 100,
  },
  policy_block: { pause_count: 1 },
  complaint: { sequence_count: 1, mailbox_in_days: { count: 2, days: 30 } },
  google_spam_rate_percent: { warn: 0.1, pause: 0.3 },
  unsubscribes: { warn: 2, pause_sequence: 3 },
  provider_limit_resume_after_hours: 24,
  no_sync_unhealthy_after_hours: 24,
  source: '23 §18',
} as const;

/* ------------------------------------------------------------------------------------------------------ */
/* Limits on coding agents                                                                                 */
/* ------------------------------------------------------------------------------------------------------ */

interface CodingAgentLimitEntry {
  key: string;
  limit: string;
  rule: string;
  enforced_by: string;
  source: string;
}

/** The limits on a person's coding agent, one for each row of chapter 23 section 19. */
export const codingAgentLimits = [
  {
    key: 'level',
    limit: 'Level',
    rule: "Read only, Operate or Administer. The lower of the level and the person's role today applies. Administer lasts 8 hours",
    enforced_by: 'The pipeline, on every call',
    source: '23 §19',
  },
  {
    key: 'one_organization',
    limit: 'One organization',
    rule: 'A login is bound to the organization picked on the approval page. No tool takes an organization',
    enforced_by: 'The token',
    source: '23 §19',
  },
  {
    key: 'out_of_reach',
    limit: 'Out of reach',
    rule: 'Every `never` line of chapter 20 §6',
    enforced_by: 'The pipeline, for any caller that is not a person on a first-party session',
    source: '23 §19',
  },
  {
    key: 'confirm',
    limit: '`confirm`',
    rule: 'A `DANGER` line does nothing without `confirm: true`. It guards against a slip and is not consent',
    enforced_by: 'The pipeline',
    source: '23 §19',
  },
  {
    key: 'person',
    limit: '`person`',
    rule: "Answered `pending_approval`, or `released` with `released_under` inside an active standing approval for the platform's or a member's text. It cannot approve",
    enforced_by: 'The release step',
    source: '23 §19',
  },
  {
    key: 'own_text',
    limit: 'Its own text',
    rule: 'Text a coding agent supplied never leaves under a standing approval. The author is what the pipeline recorded',
    enforced_by: 'The release step, condition 6',
    source: '23 §19',
  },
  {
    key: 'standing_approvals',
    limit: 'Standing approvals',
    rule: 'May list, read, preview, propose, make stricter, pause and end. Never give, decline, renew, resume or widen',
    enforced_by: 'The pipeline',
    source: '23 §19',
  },
  {
    key: 'decisions_and_notices',
    limit: 'Decisions and notices',
    rule: 'May read what waits and what was decided by default, undo a default and snooze a notice. None makes anything leave',
    enforced_by: 'The pipeline',
    source: '23 §19',
  },
  {
    key: 'eight_checks',
    limit: 'The eight checks',
    rule: "An agent's draft is checked like any other. Assisted draft: a suggestion only. Brief only: prose refused",
    enforced_by: '`draft.save`',
    source: '23 §19',
  },
  {
    key: 'overrides_and_facts',
    limit: 'Overrides and facts',
    rule: '`draft.check_override`, `fact.confirm`, `product.profile_confirm` and `fact.names_set` need `confirm` and are logged with the client name',
    enforced_by: 'The pipeline',
    source: '23 §19',
  },
  {
    key: 'outside_text',
    limit: 'Text from outside',
    rule: 'Returned in `outside`, apart from guidance. Nothing outward happens on a coding agent word alone',
    enforced_by: 'The route',
    source: '23 §19',
  },
  {
    key: 'page',
    limit: 'The page',
    rule: 'An agent can show, mark, clear and look. It cannot press. Sign-in pages, the approval page and the live browser view register no view. No password field, chosen file or HTML is returned. An agent cannot resume a Stop',
    enforced_by: "The `gui` lines, of which the page's half is `never`",
    source: '23 §19',
  },
  {
    key: 'rates_and_sizes',
    limit: 'Rates and sizes',
    rule: '120 calls a minute with a burst of 30, 4 waits at a time, answers of 20,000 characters by default and 60,000 at most, 30 show intents a minute and one navigation a second',
    enforced_by: 'The pipeline',
    source: '23 §19',
  },
  {
    key: 'admin_server',
    limit: 'The admin server',
    rule: 'Another server, sign-in and token. The main server never names an admin operation',
    enforced_by: 'Two processes',
    source: '23 §19',
  },
  {
    key: 'platform_material',
    limit: 'Platform material',
    rule: "Filtered by the organization's level, as in the page",
    enforced_by: 'The route',
    source: '23 §19',
  },
  {
    key: 'public_directories',
    limit: 'Public directories',
    rule: "Tools that act inside someone else's web app through the browser are kept out of any tool set submitted to a public directory",
    enforced_by: 'The build of the tool list',
    source: '23 §19',
  },
  {
    key: 'record',
    limit: 'The record',
    rule: 'Every call is in `mcp_calls`. Every change is in the audit log with the client',
    enforced_by: 'The pipeline',
    source: '23 §19',
  },
] as const satisfies readonly CodingAgentLimitEntry[];

/** The numbers of the row "Rates and sizes". Chapter 23 section 19. */
export const codingAgentRates = {
  calls_per_minute: 120,
  burst: 30,
  waits_held_most: 4,
  answer_characters_default: 20_000,
  answer_characters_most: 60_000,
  show_intents_per_minute: 30,
  navigations_per_second: 1,
  administer_lasts_hours: 8,
  source: '23 §19',
} as const;

/* ------------------------------------------------------------------------------------------------------ */
/* The observability ceiling                                                                               */
/* ------------------------------------------------------------------------------------------------------ */

interface LevelEntry {
  key: string;
  name: string;
  rank: number;
  source: string;
}

/**
 * The four presets of the ceiling, lowest first: `org_settings.level_ceiling` and `level_own`. Chapter 05
 * section 4 and chapter 16 section 13.
 */
export const observabilityLevels = [
  { key: 'outcomes', name: 'Outcomes', rank: 1, source: '23 §20' },
  { key: 'summaries', name: 'Summaries', rank: 2, source: '23 §20' },
  { key: 'read', name: 'Read', rank: 3, source: '23 §20' },
  { key: 'full', name: 'Full', rank: 4, source: '23 §20' },
] as const satisfies readonly LevelEntry[];

export const observabilityLevelSchema = z.enum(observabilityLevels.map((level) => level.key));
export type ObservabilityLevel = z.infer<typeof observabilityLevelSchema>;

interface SubjectEntry {
  key: string;
  covers: string;
  shows: Record<ObservabilityLevel, string>;
  source: string;
}

/**
 * The eight subjects of the ceiling and what each preset shows. Chapter 16 section 13.2. What agents did
 * and why, with evidence and results, is shown at every level and is no subject. Which provider and tier ran
 * a call and what it cost are no subject either.
 */
export const observabilitySubjects = [
  {
    key: 'safety_layers',
    covers: 'The locked layers',
    shows: { outcomes: 'Full text', summaries: 'Full text', read: 'Full text', full: 'Full text' },
    source: '16 §13.2',
  },
  {
    key: 'run_trace',
    covers: 'Steps, tool calls and outputs of a run',
    shows: { outcomes: 'Step names only', summaries: 'Shown', read: 'Shown', full: 'Shown' },
    source: '16 §13.2',
  },
  {
    key: 'base_instructions',
    covers: "The platform's instruction layers",
    shows: { outcomes: 'Hidden', summaries: 'Summary', read: 'Full text', full: 'Full text, with versions' },
    source: '16 §13.2',
  },
  {
    key: 'playbooks',
    covers: 'Playbooks',
    shows: {
      outcomes: 'Hidden',
      summaries: 'Summary',
      read: 'Full text',
      full: 'Full text, with versions and diffs',
    },
    source: '16 §13.2',
  },
  {
    key: 'shared_knowledge',
    covers: 'Shared knowledge',
    shows: {
      outcomes: 'Title and summary of the items its own plans use',
      summaries: 'Title and summary of every item for its product types',
      read: 'Full items, with sources and dates',
      full: 'The same, with versions',
    },
    source: '16 §13.2',
  },
  {
    key: 'platform_learning',
    covers: "The platform's ledger and support counts",
    shows: { outcomes: 'Hidden', summaries: 'Hidden', read: 'Hidden', full: 'Shown, in aggregate' },
    source: '16 §13.2',
  },
  {
    key: 'evaluations',
    covers: 'Suites and results',
    shows: { outcomes: 'Hidden', summaries: 'Hidden', read: 'Hidden', full: 'Shown' },
    source: '16 §13.2',
  },
  {
    key: 'model_routes',
    covers: 'Why a route was chosen: the routing rule and the candidates',
    shows: { outcomes: 'Hidden', summaries: 'Hidden', read: 'Hidden', full: 'Shown' },
    source: '16 §13.2',
  },
] as const satisfies readonly SubjectEntry[];

export const observabilitySubjectSchema = z.enum(observabilitySubjects.map((subject) => subject.key));
export type ObservabilitySubject = z.infer<typeof observabilitySubjectSchema>;

/** The controls of the ceiling and the rules of applying it. Chapter 23 section 20 and 16 section 13. */
export const observabilityControls = [
  {
    key: 'ceiling',
    set_by: 'A platform admin, per organization',
    does: 'The most an organization can see of the platform material. A new organization starts with the ceiling of its plan',
    operations: ['level.set', 'level.default_set'],
    source: '16 §13.1',
  },
  {
    key: 'subject_override',
    set_by: 'A platform admin',
    does: 'Moves one subject for one organization',
    operations: ['level.override_set'],
    source: '16 §13.1',
  },
  {
    key: 'organization_switch',
    set_by: 'An admin of the organization',
    does: 'May set a lower level for its members, never a higher one',
    operations: ['settings.update'],
    source: '16 §13.1',
  },
  {
    key: 'person_mode',
    set_by: 'Each person',
    does: 'Simple or Power: which screens are in the menu. It reveals nothing above the level',
    operations: ['gui.prefs_set'],
    source: '16 §13.1',
  },
] as const satisfies readonly {
  key: string;
  set_by: string;
  does: string;
  operations: readonly (MainOperationName | AdminOperationName)[];
  source: string;
}[];

/* ------------------------------------------------------------------------------------------------------ */
/* Lookups                                                                                                 */
/* ------------------------------------------------------------------------------------------------------ */

const checkByKey = byKey<GuardrailCheckEntry>(guardrailChecks);
const flagByKey = byKey<GuardrailFlagEntry>(guardrailFlags);
const textTierByKey = byKey<TextTierEntry>(textTiers);
const routeByKey = byKey<PostingRouteEntry>(postingRoutes);
const autonomyRowByKey = byKey<AutonomyRowEntry>(autonomyRows);
const breakpointByKey = byKey<BreakpointEntry>(breakpoints);
const levelByKey = byKey<LevelEntry>(observabilityLevels);
const subjectByKey = byKey<SubjectEntry>(observabilitySubjects);

export const guardrailCheck = (key: GuardrailCheckKey): GuardrailCheckEntry =>
  found(checkByKey.get(key), key);
export const guardrailFlag = (key: GuardrailFlagKey): GuardrailFlagEntry => found(flagByKey.get(key), key);
export const flagsOfCheck = (check: GuardrailCheckKey): GuardrailFlagEntry[] =>
  guardrailFlags.filter((flag) => flag.check === check);
export const textTier = (key: TextTier): TextTierEntry => found(textTierByKey.get(key), key);
export const postingRoute = (key: PostingRoute): PostingRouteEntry => found(routeByKey.get(key), key);
export const autonomyRow = (key: AutonomyRowKey): AutonomyRowEntry => found(autonomyRowByKey.get(key), key);
export const breakpoint = (key: BreakpointKey): BreakpointEntry => found(breakpointByKey.get(key), key);
export const observabilityLevel = (key: ObservabilityLevel): LevelEntry => found(levelByKey.get(key), key);
export const observabilitySubject = (key: ObservabilitySubject): SubjectEntry =>
  found(subjectByKey.get(key), key);
