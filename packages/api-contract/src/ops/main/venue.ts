/** `venue` of the main registry: The rulebook as the organization sees it, opportunities and listings */
import { z } from 'zod';
import { textTierSchema } from '../../manifest/guardrails.ts';
import { accountStandingStateSchema } from '../../manifest/machines/account_standing.ts';
import { opportunityStateSchema } from '../../manifest/machines/opportunity.ts';
import { productVenueStateSchema } from '../../manifest/machines/product_venue.ts';
import { rulebookEntryStateSchema } from '../../manifest/machines/rulebook_entry.ts';
import { venueListingStateSchema } from '../../manifest/machines/venue_listing.ts';
import { providerKeySchema } from '../../manifest/providers.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, gateStandingSchema, pageFields, pageOf } from '../fields.ts';
import { listenRouteSchema, writeRouteSchema } from './settings.ts';
import { languageSchema, taskChangedSchema } from './task.ts';

const count = z.int().nonnegative();
const atLeastOne = z.int().min(1);

/* --------------------------------------------------------------------------------- what an entry says */

export const selfPromotionSchema = z.enum(['welcome', 'case_by_case', 'limited', 'banned']);

/**
 * The limits as they are written: in the entry, or in the organization's own. Only what is stated is there. The
 * words are those of the Pacing check (23 section 8).
 */
export const writtenPacingSchema = z.strictObject({
  account_per_day: count.optional(),
  account_per_week: count.optional(),
  minutes_after_last_post: count.optional(),
  community: z.strictObject({ posts: count, days: atLeastOne, links: count.optional() }).optional(),
  share_percent_most: z.number().min(0).max(100).optional(),
  share_percent_under: z.number().min(0).max(100).optional(),
  share_window_days: atLeastOne.optional(),
  listing_change: z.strictObject({ changes: count, days: atLeastOne }).optional(),
  open_pull_requests_most: count.optional(),
  messages_most: count.optional(),
  days_between_messages: z.strictObject({ least: count, most: count }).optional(),
});
export type WrittenPacing = z.infer<typeof writtenPacingSchema>;

/**
 * The limits in force: the entry's, the platform's default where it states none, and the organization's own
 * where that is stricter. The first six are of a place where people post, the seventh of a store's listing, the
 * eighth of a repository and the last two of mail. Those that a place does not have are null.
 */
export const venuePacingSchema = z.strictObject({
  account_per_day: count.nullable(),
  account_per_week: count.nullable(),
  minutes_after_last_post: count.nullable(),
  /** Promotional posts by anyone in the organization. `links`: how many where the place counts them apart. */
  community: z.strictObject({ posts: count, days: atLeastOne, links: count.nullable() }).nullable(),
  /** The most of an account's posts that may promote. `is_under`: the line itself is already too much. */
  promotional_share: z
    .strictObject({ percent: z.number(), is_under: z.boolean(), days: atLeastOne })
    .nullable(),
  /** The same for an account that is named after the product. */
  brand_share_percent: z.number().nullable(),
  listing_change: z.strictObject({ changes: count, days: atLeastOne }).nullable(),
  open_pull_requests_most: count.nullable(),
  messages_most: count.nullable(),
  days_between_messages: z.strictObject({ least: count, most: count }).nullable(),
  /** The entry states a limit of its own, so that this is not the platform's default alone. */
  is_stated: z.boolean(),
});

/** Where the place does not state a gate it says `unknown`. */
const gateSchema = z.union([z.number().min(0), z.literal('unknown')]);
export const accountGatesSchema = z.strictObject({
  age_days: gateSchema.optional(),
  karma: gateSchema.optional(),
  community_karma: gateSchema.optional(),
  note: z.string().optional(),
});

export const venueRuleSchema = z.strictObject({
  /** The rule as it was read. */
  text: z.string(),
  source_url: z.string().nullable(),
});

const disclosureSchema = z.strictObject({
  required: z.boolean(),
  how: z.string().optional(),
  phrases: z.array(z.string()).optional(),
});

const venueFieldSchema = z.strictObject({
  label: z.string().optional(),
  characters_least: count.optional(),
  characters_most: count.optional(),
  count_most: count.optional(),
  words_most: count.optional(),
  sentences_most: count.optional(),
  rules: z.array(z.string()).optional(),
});

const browserRuleSchema = z.strictObject({
  hosts: z.array(z.string()),
  search_fields: z.array(z.string()),
  may_write: z.boolean(),
  reads_per_hour_most: z.int().nullable(),
  code_sender: z.string().nullable(),
});

/** What the entry says to everybody, in the words that both servers show. */
export const venueRulesSchema = z.strictObject({
  tier_reason: z.string(),
  /** `third_party`: not read on the place's own page, which the screen says. */
  rules_source: z.enum(['own_page', 'third_party']).nullable(),
  works_there: z.string(),
  gets_removed: z.string(),
  disclosure_maker: disclosureSchema.nullable(),
  disclosure_ai: disclosureSchema.nullable(),
  /** The fields of a place that has several, each with its limits. */
  fields: z.record(z.string(), venueFieldSchema),
  browser_rule: browserRuleSchema,
  tags: z.array(z.string()),
  title_form: z.string().nullable(),
  links_max: count.nullable(),
  language: z.string().nullable(),
  /** How long a conversation there is worth answering. */
  stale_after_hours: z.int(),
  directory_kind: z.string().nullable(),
  sign_in_required: z.boolean().nullable(),
  hosts: z.array(z.string()),
  /** What the place says about automated posts, when that was read, and what an account risks there. */
  automation_rule: z.string().nullable(),
  automation_rule_read_on: dateSchema.nullable(),
  account_risk: z.string().nullable(),
  /** Removals that no rule explains. Counted, and never said whose. */
  unexplained_removals: z.strictObject({ count, last_on: dateSchema.nullable() }),
});

/** What an entry was read as, and when it is read again. */
export const verificationSchema = z.strictObject({
  state: rulebookEntryStateSchema,
  last_verified_at: timestampSchema.nullable(),
  every_days: z.int(),
  /** Null: it was never read, or is due already. */
  next_at: timestampSchema.nullable(),
  /** Since when it is due. After 14 days it is unverified. */
  due_at: timestampSchema.nullable(),
  /** Since when a stricter rule holds that a person of the platform has not confirmed yet. */
  provisional_since: timestampSchema.nullable(),
});

/** One change of the entry that was applied. The values are those of the entry's own fields. */
export const venueChangeSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  what: z.enum(['tightened', 'loosened', 'new_entry', 'edited']),
  in_review: z.boolean(),
  fields: z.array(z.strictObject({ field: z.string(), before: z.unknown(), after: z.unknown() })),
});

/* ----------------------------------------------------------------------------- the organization's own */

export const venueRoutesSchema = z.strictObject({
  listen_route: listenRouteSchema,
  post_route: writeRouteSchema,
  reply_route: writeRouteSchema,
});

const setSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

/** The organization's override of one place. A part that it does not have is null. */
export const venueOverrideSchema = z.strictObject({
  text_tier: textTierSchema.nullable(),
  pacing: writtenPacingSchema.nullable(),
  tightened: setSchema.nullable(),
  paused: setSchema.nullable(),
  routes: venueRoutesSchema.partial().nullable(),
  routes_set: setSchema.nullable(),
  /** The entry changed under it, and an admin has not looked at it since. */
  review_asked_at: timestampSchema.nullable(),
});
export type VenueOverride = z.infer<typeof venueOverrideSchema>;

const accountRefSchema = z.strictObject({ id: idSchema, handle: z.string(), label: z.string() });

/** An account for which "Let the platform post here as me" is on. */
export const postsAsSchema = z.strictObject({
  account: accountRefSchema,
  /** It was switched on for the whole site, and this community has no switch of its own for the account. */
  is_of_network: z.boolean(),
  set_by: actorSchema.nullable(),
  set_at: timestampSchema,
});

/** A place as the rest of the unit names it. */
export const venueRefSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  network: z.string(),
  community: z.string().nullable(),
});
export type VenueRef = z.infer<typeof venueRefSchema>;

/** A product's tie to a place. Chapter 13 section 3. */
export const productVenueSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  venue: venueRefSchema,
  /** How well the place fits the product, from 0 to 1. Null: nobody has judged it. */
  fit: z.number().nullable(),
  fit_reason: z.string(),
  state: productVenueStateSchema,
  state_reason: z.string().nullable(),
  account: accountRefSchema.nullable(),
  /** Promotional posts of this product there since Monday, by the time zone of the organization. */
  posts_this_week: count,
  last_activity_at: timestampSchema.nullable(),
  /** When it is listened to next. Null: nothing is listened for. */
  next_listen_at: timestampSchema.nullable(),
  set_by: actorSchema.nullable(),
  updated_at: timestampSchema,
});
export type ProductVenue = z.infer<typeof productVenueSchema>;

/* -------------------------------------------------------------------------- what is asked of the platform */

export const venueRequestSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(['add', 'report']),
  /** The entry that a report is about. */
  venue: venueRefSchema.nullable(),
  name: z.string(),
  url: z.string().nullable(),
  detail: z.string(),
  state: z.enum(['asked', 'answered']),
  answer: z.string().nullable(),
  answered_at: timestampSchema.nullable(),
  asked: setSchema,
});
export type VenueRequest = z.infer<typeof venueRequestSchema>;

/* ------------------------------------------------------------------------------------------ the rulebook */

/**
 * One row of the rulebook. The routes, the tier and the pacing are those in force for this organization, which
 * is what an agent has to keep to. What the entry itself says is in `rulebook`.
 */
export const venueRowSchema = venueRefSchema.extend({
  url: z.string().nullable(),
  is_network: z.boolean(),
  ...venueRoutesSchema.shape,
  text_tier: textTierSchema,
  rulebook: venueRoutesSchema.extend({ text_tier: textTierSchema }),
  self_promotion: selfPromotionSchema.nullable(),
  rules: z.array(venueRuleSchema),
  pacing: venuePacingSchema,
  account_gates: accountGatesSchema,
  verification: verificationSchema,
  override: venueOverrideSchema.nullable(),
  /** The organization paused the place, or the whole site that it is on: nothing goes out there. */
  is_paused: z.boolean(),
  /** Which of the two was paused, and is opened again with `venue.override_set`. Null: neither. */
  pause_of: venueRefSchema.nullable(),
  /**
   * Whether the platform may post here as a person. Null: the place is none of the four that have the switch.
   * For the accounts of `posts_as` the route is the browser, and a finished draft may go out.
   */
  posts_as_you: z.boolean().nullable(),
  posts_as: z.array(postsAsSchema),
  /** What changed in the entry in the last 28 days, the newest first. */
  changes: z.array(venueChangeSchema),
  /** Standing approvals that wait until a person has read the stricter rule. */
  waiting_for_reading: z.array(idSchema),
  /** The ties of the product that was asked for, or of every product. */
  ties: z.array(productVenueSchema),
});
export type VenueRow = z.infer<typeof venueRowSchema>;

/** One cap, and what is left of it now. */
const capSchema = z.strictObject({
  most: count,
  days: z.number().positive(),
  used: count,
  left: count,
  /** When a full cap has room again. Null: there is room now, or the cap is nothing. */
  free_at: timestampSchema.nullable(),
});

const accountPaceSchema = z.strictObject({
  account: accountRefSchema,
  per_day: capSchema,
  per_week: capSchema,
  /**
   * What the place leaves the organization when it posts as this account. For one that the platform posts as it is
   * less than for the others. Both are as in `pace_left`.
   */
  community: capSchema.nullable(),
  community_links: capSchema.nullable(),
  /** Everything of this account in this place, for one that the platform posts as. Null for the others. */
  posts_as_you: capSchema.nullable(),
  /** The end of the pause after its last post that is known. Null: there is none. */
  gap_until: timestampSchema.nullable(),
  /** The share of its posts that promote, in per cent. Null: it cannot be read. */
  share_percent: z.number().nullable(),
  share_percent_most: z.number(),
});

export const venueSchema = venueRowSchema.extend({
  ...venueRulesSchema.shape,
  version: z.int(),
  /** The run of the newest finished check, and what it found. */
  last_check: z
    .strictObject({
      run_id: idSchema.nullable(),
      result: z.enum(['no_change', 'tightened', 'loosened', 'could_not_read', 'new_entry']),
      at: timestampSchema,
    })
    .nullable(),
  /** What the pacing leaves. Null for a place where nobody posts, such as mail or a store's listing. */
  pace_left: z
    .strictObject({
      /**
       * Of the whole organization, for a post without a link, or for any where links are not counted apart. Null: the
       * place is a whole network that writes no such cap, and what holds there are the caps of each account.
       */
      community: capSchema.nullable(),
      /**
       * For a post with a link, where the place counts them apart: "one mention or three links in 60 days". The one
       * kind has no room while the other stands in the window. Null: a post with a link counts like any other.
       */
      community_links: capSchema.nullable(),
      /** One for each account of the organization on this network. */
      accounts: z.array(accountPaceSchema),
    })
    .nullable(),
  /** "Let the platform post here as me". Null: the place is none of the four that have the switch. */
  autopost: z
    .strictObject({
      /** What the switch covers: on X replies alone. */
      what: z.string(),
      accounts: z.array(
        z.strictObject({
          account: accountRefSchema,
          is_on: z.boolean(),
          /** It was said for the whole site, and holds here until this community says otherwise. */
          is_of_network: z.boolean(),
          /** Who switched it on or off, and when. Null: nobody did, so it is off. */
          set_by: actorSchema.nullable(),
          set_at: timestampSchema.nullable(),
        }),
      ),
      automation_rule: z.string().nullable(),
      automation_rule_read_on: dateSchema.nullable(),
      account_risk: z.string().nullable(),
      /** The pace of an account while it is on: half of the place's, and never more than one a day. */
      pace: z.strictObject({
        account_per_day: count,
        account_per_week: z.strictObject({ posts: count, days: z.number() }),
        /** Null for a whole network that writes no such cap. */
        community: z.strictObject({ posts: count, days: z.number() }).nullable(),
      }),
    })
    .nullable(),
  /** The rules that the organization reported here and that the platform has not answered yet, the oldest first. */
  reports: z.array(venueRequestSchema),
});
export type Venue = z.infer<typeof venueSchema>;

/* ------------------------------------------------------------------------------ searching and listening */

export const venueSearchSchema = z.strictObject({
  venue: venueRefSchema,
  route: listenRouteSchema,
  /** Which of the providers answered. */
  provider: providerKeySchema,
  query: z.string(),
  /** From when on. Null: none was asked for, or what was searched has no dates. */
  since: timestampSchema.nullable(),
  results: z.array(
    z.strictObject({
      position: atLeastOne,
      url: z.string(),
      kind: z.enum(['post', 'comment', 'page']),
      posted_at: timestampSchema.nullable(),
      replies: count.nullable(),
      score: z.number().nullable(),
    }),
  ),
  /** True: more was found than `limit` let through. */
  has_more: z.boolean(),
});
export type VenueSearch = z.infer<typeof venueSearchSchema>;

/**
 * One thing that is listened for, with the health of its reads. What the source said of a read that failed is in
 * the answer's `outside`, with `listening_query:<id>` as its source.
 */
export const listeningQuerySchema = z.strictObject({
  id: idSchema,
  query: z.string(),
  language: z.string(),
  state: z.enum(['active', 'paused']),
  /** `waiting`: it was not read yet. `failing`: the last read did not work. */
  health: z.enum(['healthy', 'failing', 'waiting', 'paused']),
  next_poll_at: timestampSchema.nullable(),
  last_polled_at: timestampSchema.nullable(),
  last_ok_at: timestampSchema.nullable(),
  /** Of this month, where the reads are paid. */
  reads_this_month: count,
  cost_this_month_micros: microsSchema,
  set_by: actorSchema.nullable(),
  updated_at: timestampSchema,
});

/** Where the conversations of a place come from. */
export const listeningSourceSchema = z.strictObject({
  provider: providerKeySchema,
  name: z.string(),
  /**
   * `signed_in_page`: read by the Listener in a browser that is signed in as `account`. `search`: asked for through
   * the provider, by `connection_id` where it needs one.
   */
  kind: z.enum(['search', 'signed_in_page']),
  /**
   * `needs_connection`, `needs_account` and `needs_sign_in`: what is missing, so that nothing is read through it.
   * `degraded`: the last reads failed.
   */
  state: z.enum([
    'healthy',
    'degraded',
    'lost',
    'paused',
    'needs_connection',
    'needs_account',
    'needs_sign_in',
  ]),
  connection_id: idSchema.nullable(),
  account: accountRefSchema.nullable(),
  last_ok_at: timestampSchema.nullable(),
});

export const listeningSchema = z.strictObject({
  product_id: idSchema,
  venue: venueRefSchema,
  listen_route: listenRouteSchema,
  /** Null: the product has no tie to the place. */
  tie: z.strictObject({ id: idSchema, state: productVenueStateSchema }).nullable(),
  queries: z.array(listeningQuerySchema),
  sources: z.array(listeningSourceSchema),
  /** Null: reading there costs nothing. */
  paid_reads: z
    .strictObject({
      month: z.string(),
      /** Of these queries. */
      reads: count,
      cost_micros: microsSchema,
      /** Of the whole connection, which is what the budget is for. Null without a connection. */
      connection_spent_micros: microsSchema.nullable(),
      budget_micros: microsSchema.nullable(),
      left_micros: microsSchema.nullable(),
      is_spent: z.boolean(),
      starts_again_at: timestampSchema,
    })
    .nullable(),
});
export type Listening = z.infer<typeof listeningSchema>;

const webAddressSchema = z.url({ protocol: /^https?$/ }).max(2000);

/** What an admin may set tighter. A cap of nothing is a pause, which has its own field. */
const ownPacingSchema = z
  .strictObject({
    account_per_day: atLeastOne.optional(),
    account_per_week: atLeastOne.optional(),
    minutes_after_last_post: atLeastOne.max(43_200).optional(),
    community: z.strictObject({ posts: atLeastOne, days: atLeastOne.max(365) }).optional(),
    share_percent_most: z.number().min(0).max(100).optional(),
    listing_change: z.strictObject({ changes: atLeastOne, days: atLeastOne.max(365) }).optional(),
    open_pull_requests_most: atLeastOne.optional(),
  })
  .refine((given) => Object.values(given).some((value) => value !== undefined), {
    error: 'Name at least one limit, or give null for the rulebook’s',
  });

/* ----------------------------------------------------------------------- "Let the platform post here as me" */

export const autopostChangedSchema = z.strictObject({
  venue: venueRefSchema,
  account: accountRefSchema,
  is_on: z.boolean(),
  /** What holds for this account there now. */
  post_route: writeRouteSchema,
  reply_route: writeRouteSchema,
  text_tier: textTierSchema,
  /** The standing approvals that stopped with the switch. What they had not sent goes back to By hand. */
  standing_paused: z.array(idSchema),
  /** Requests that waited for a yes or had one, and had not left. Each was withdrawn. */
  requests_withdrawn: count,
  /** The waiting drafts for this place whose checks run again. */
  drafts_checked_again: count,
});

/* ------------------------------------------------------------------------------ the conversations found */

/** Chapter 27 section 6: `issue` comes from the product's own repository, and `reply` stands under a placement. */
export const opportunityKindSchema = z.enum([
  'question',
  'comparison',
  'complaint',
  'launch_thread',
  'issue',
  'reply',
]);
/** `found` by a listening query, on the product's `own` pages, a `reply` to a placement, or `added` by hand. */
export const opportunityOriginSchema = z.enum(['found', 'own', 'reply', 'added']);
export const freshnessSchema = z.enum(['fresh', 'aging', 'stale']);
/** The list of 13 section 5.1. */
export const dismissalReasonSchema = z.enum([
  'not_a_fit',
  'wrong_audience',
  'place_would_not_welcome',
  'too_late',
  'already_answered',
  'not_now',
]);

/** One that is blocking keeps the conversation from the queue of the supervisor, whatever its fit. */
export const opportunityRiskSchema = z.strictObject({ risk: z.string(), is_blocking: z.boolean() });

/**
 * A conversation in a list. Its title is text from outside: it stands in the answer's `outside`, with
 * `opportunity:<id>` as its source.
 */
export const opportunityRowSchema = z.strictObject({
  id: idSchema,
  product: z.strictObject({ id: idSchema, name: z.string() }),
  venue: venueRefSchema,
  url: z.string(),
  origin: opportunityOriginSchema,
  /** Null: it is not scored yet. */
  kind: opportunityKindSchema.nullable(),
  state: opportunityStateSchema,
  /** From 0 to 100, and the only score. Freshness and risks are never added into it. Null: not scored yet. */
  fit: z.int().min(0).max(100).nullable(),
  scored_at: timestampSchema.nullable(),
  /** The first reason why it fits. */
  reason: z.string().nullable(),
  risks: z.array(opportunityRiskSchema),
  /**
   * The fact that an honest answer needs and the sheet does not hold: it keeps the fit at 50 at most (13 section 5.1).
   * `fact.propose` or an answer to the open question of the profile adds it. Null: none is missing.
   */
  missing_fact: z.string().nullable(),
  freshness: freshnessSchema,
  /** The end of the reply window of the place. Null: nobody knows when it was posted. */
  stale_at: timestampSchema.nullable(),
  posted_at: timestampSchema.nullable(),
  seen_at: timestampSchema,
  language: z.string().nullable(),
  /** How an answer would leave, by the rulebook and the organization's own settings. */
  route: writeRouteSchema,
  text_tier: textTierSchema,
  /** The account that the product uses there. */
  account: accountRefSchema.nullable(),
  /** The platform posts there as this account. */
  posts_as_you: z.boolean(),
  /** The paid reads of the place are spent for this month, so nothing new is found there. */
  paid_reads_spent: z.boolean(),
  task_id: idSchema.nullable(),
  dismissal: z
    .strictObject({
      reason: dismissalReasonSchema,
      note: z.string().nullable(),
      by: actorSchema.nullable(),
      at: timestampSchema,
    })
    .nullable(),
});
export type OpportunityRow = z.infer<typeof opportunityRowSchema>;

/**
 * One conversation. In the answer's `outside` stand, in this order: the post itself, and the words quoted for each
 * of `reasons` that has `evidence`.
 */
export const opportunitySchema = opportunityRowSchema.extend({
  reasons: z.array(
    z.strictObject({
      reason: z.string(),
      /** Where the quoted words were read. */
      evidence: z.strictObject({ from: z.string(), source: z.string(), read_at: timestampSchema }).nullable(),
    }),
  ),
  /** The Listener's name for whoever wrote it. */
  author: z.string().nullable(),
  /** The account as it stands now. Null: the product has none there. */
  account_standing: z
    .strictObject({
      standing: accountStandingStateSchema,
      reason: z.string().nullable(),
      is_paused: z.boolean(),
    })
    .nullable(),
  /** Why it cannot be queued now. Null: it can. */
  cannot_queue: z.string().nullable(),
  found_by: z.strictObject({
    /** The run that scored it. */
    run_id: idSchema.nullable(),
    query: z.strictObject({ id: idSchema, query: z.string() }).nullable(),
    /** The member who added it. */
    added_by: actorSchema.nullable(),
    /** The placement that it answers. */
    placement_id: idSchema.nullable(),
  }),
});
export type Opportunity = z.infer<typeof opportunitySchema>;

/** A quote as the Listener returns it. The words are text from outside, and are stored as such. */
const evidenceSchema = z.strictObject({
  quote: z.string().max(4000),
  from: z.string().max(200),
  source: z.string().max(2000),
  read_at: timestampSchema,
});

const toOpportunity = {
  result: { screen: 'Opportunities', params: { opportunity: 'input.opportunity_id' } },
} as const;

/* ------------------------------------------------------------------------------- the product's listings */

export const listingKindSchema = z.enum([
  'directory',
  'review_site',
  'registry',
  'curated_list',
  'assistant_directory',
]);

/**
 * The product in one place. Its own words there are text from outside: they stand in the answer's `outside`, one
 * block for each of `facts`, with `venue_listing:<id>#<field>` as its source.
 */
export const listingSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  venue: venueRefSchema,
  kind: listingKindSchema,
  state: venueListingStateSchema,
  /** Why the place declined it. It is not sent again without a change. Given as text from outside. */
  has_reason: z.boolean(),
  url: z.string().nullable(),
  /** What the listing says of the product, one for each thing it says, against the fact sheet. */
  facts: z.array(
    z.strictObject({
      /** What it is about, in the words of the check: "price". */
      field: z.string(),
      /** `agrees` and `differs` are against `fact`. `unknown`: no confirmed fact speaks of it. */
      against: z.enum(['agrees', 'differs', 'unknown']),
      /** The confirmed fact it was compared with. Null: there is none, or it was retired since. */
      fact: z.strictObject({ id: idSchema, statement: z.string() }).nullable(),
    }),
  ),
  /** When it was last read. Null: never. */
  checked_at: timestampSchema.nullable(),
  /** A fact it was compared with changed or was retired since, so the comparison has to be made again. */
  is_outdated: z.boolean(),
});
export type Listing = z.infer<typeof listingSchema>;

const toVenue = { result: { screen: 'VenueDetail', params: { venue: 'input.venue_id' } } } as const;

export default mainContracts('venue', {
  'venue.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** The ties are those of this product, and the places that it has one with come first. */
      product_id: idSchema.optional(),
      /** True: only the places that the product, or any product, has a tie with. */
      tied: z.boolean().default(false),
      networks: z.array(z.string().min(1)).min(1).max(20).optional(),
      /** Any of its three routes, as they are in force. */
      route: writeRouteSchema.optional(),
      /** Words in the name, the network or the community. */
      q: z.string().trim().min(1).max(200).optional(),
      /** True: only the entries that changed in the last 28 days. */
      changed: z.boolean().default(false),
      /** True: only the places where the organization has something of its own. */
      overridden: z.boolean().default(false),
      verify_states: z.array(rulebookEntryStateSchema).min(1).optional(),
      /** The state of the product's tie. */
      tie_states: z.array(productVenueStateSchema).min(1).optional(),
    }),
    output: pageOf(venueRowSchema).extend({
      /**
       * What the organization asked of the platform, with the answers: the newest 50, and on the first page alone. A
       * place that was asked for and is not in the rulebook yet stands only here.
       */
      requests: z.array(venueRequestSchema),
    }),
  }),

  'venue.get': operation({
    input: z.strictObject({ venue_id: idSchema }),
    output: venueSchema,
    show: toVenue,
  }),

  /** The titles, the texts and the authors of what is found stand in the answer's `outside`, in the same order. */
  'venue.search': operation({
    input: z.strictObject({
      venue_id: idSchema,
      query: z.string().trim().min(2).max(150),
      since: timestampSchema.optional(),
      language: z
        .string()
        .regex(/^[a-z]{2}$/, 'Two letters, such as "en"')
        .optional(),
      limit: z.int().min(1).max(50).default(20),
    }),
    output: venueSearchSchema,
  }),

  /** `queries` is the whole of what is listened for there. What is left out is listened for no more. */
  'venue.listen_set': operation({
    input: z.strictObject({
      product_id: idSchema,
      venue_id: idSchema,
      queries: z
        .array(
          z.strictObject({
            query: z.string().trim().min(2).max(150),
            language: z
              .string()
              .regex(/^[a-z]{2}$/, 'Two letters, such as "en"')
              .default('en'),
            state: z.enum(['active', 'paused']).default('active'),
          }),
        )
        .max(50),
    }),
    output: listeningSchema,
    show: { result: { screen: 'ProductCommunities', params: {} } },
  }),

  'venue.listen_get': operation({
    input: z.strictObject({ product_id: idSchema, venue_id: idSchema }),
    output: listeningSchema,
  }),

  /** What is left out stays as it is. A new tie is `watching` until it is said otherwise. */
  'venue.product_set': operation({
    input: z.strictObject({
      product_id: idSchema,
      venue_id: idSchema,
      state: productVenueStateSchema.optional(),
      /** Needed to close it, and kept for a pause. */
      state_reason: z.string().trim().min(3).max(1000).optional(),
      /** The account that is used there. Null: none. */
      account_id: idSchema.nullable().optional(),
      fit: z.number().min(0).max(1).optional(),
      fit_reason: z.string().trim().max(2000).optional(),
    }),
    output: productVenueSchema,
    show: { result: { screen: 'ProductCommunities', params: {} } },
  }),

  'venue.report': operation({
    input: z.strictObject({
      venue_id: idSchema,
      /** The rule as the person read it. */
      rule: z.string().trim().min(3).max(4000),
      /** Where it was read. */
      url: webAddressSchema.optional(),
    }),
    output: z.strictObject({
      request: venueRequestSchema,
      /** The state of the entry now. */
      verify_state: rulebookEntryStateSchema,
    }),
    show: toVenue,
  }),

  'venue.request_add': operation({
    input: z.strictObject({
      name: z.string().trim().min(2).max(200),
      url: webAddressSchema.optional(),
      /** Why it matters, or what is known of its rules. */
      detail: z.string().trim().max(4000).default(''),
    }),
    output: venueRequestSchema,
  }),

  /**
   * It only tightens: a value that is looser than the rulebook's is refused. What is left out stays as it is, and
   * null takes the organization's own away, so that the rulebook's holds again.
   */
  'venue.override_set': operation({
    input: z
      .strictObject({
        venue_id: idSchema,
        text_tier: textTierSchema.nullable().optional(),
        /** The whole of the organization's own limits there. */
        pacing: ownPacingSchema.nullable().optional(),
        paused: z.boolean().optional(),
      })
      .refine(
        ({ text_tier, pacing, paused }) =>
          text_tier !== undefined || pacing !== undefined || paused !== undefined,
        { path: ['text_tier'], error: 'Name at least one of text_tier, pacing and paused' },
      ),
    output: z.strictObject({
      venue: venueRefSchema,
      /** Null: nothing of the organization's own is left. */
      override: venueOverrideSchema.nullable(),
      text_tier: textTierSchema,
      pacing: venuePacingSchema,
      /** What holds now. A community stays paused while the whole site is, which `pause_of` then names. */
      is_paused: z.boolean(),
      pause_of: venueRefSchema.nullable(),
      /** The waiting drafts for this place whose checks run again. */
      drafts_checked_again: count,
    }),
    show: toVenue,
  }),

  /**
   * "Let the platform post here as me", for one place and one account. Set on a whole site it holds for each
   * community that has no switch of its own. Set on a community it holds there alone, also when it is off. Without
   * `confirm` the answer says what the place's own rule says about automated posts, and what the account risks.
   */
  'venue.autopost_set': operation({
    input: z.strictObject({ venue_id: idSchema, account_id: idSchema, is_on: z.boolean() }),
    output: autopostChangedSchema,
    show: toVenue,
  }),

  'venue.opportunity_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      venue_id: idSchema.optional(),
      kinds: z.array(opportunityKindSchema).min(1).optional(),
      /** The route by which an answer would leave. */
      routes: z.array(writeRouteSchema).min(1).optional(),
      text_tiers: z.array(textTierSchema).min(1).optional(),
      /** Left out: those that are open. */
      states: z.array(opportunityStateSchema).min(1).default(['new', 'queued']),
      /**
       * The least fit, from 0 to 100. Left out, one under 50 is not shown, and one that is not scored yet is. With
       * 0 everything is shown.
       */
      fit: z.int().min(0).max(100).optional(),
      /** `fit`: the highest first, and last what is not scored yet. `newest`: by when it was seen. */
      order: z.enum(['fit', 'newest']).default('fit'),
    }),
    output: pageOf(opportunityRowSchema).extend({
      /** False: no source that is listened to can be read, so nothing is found until one is connected. */
      has_source: z.boolean(),
    }),
  }),

  'venue.opportunity_get': operation({
    input: z.strictObject({ opportunity_id: idSchema }),
    output: opportunitySchema,
    show: toOpportunity,
  }),

  /** One conversation is one row for a product: one that is there already is answered as it stands. */
  'venue.opportunity_add': operation({
    input: z.strictObject({
      product_id: idSchema,
      url: webAddressSchema,
      /** Left out, the place is found by the address. */
      venue_id: idSchema.optional(),
      /** What was written there, for a place that the platform cannot read, such as a chat. */
      title: z.string().trim().max(500).optional(),
      text: z.string().trim().min(1).max(20_000).optional(),
      posted_at: timestampSchema.optional(),
      language: languageSchema.optional(),
    }),
    output: opportunityRowSchema,
    show: { result: { screen: 'Opportunities', params: { opportunity: 'data.id' } } },
  }),

  /** The score is the supervisor's to give, from what the Listener returned. A person picks one whatever its fit. */
  'venue.opportunity_queue': operation({
    input: z.strictObject({
      opportunity_id: idSchema,
      /** Left out, the account that the product uses there. */
      account_id: idSchema.optional(),
      /** Why it is worth an answer. Left out, the first reason of its score. */
      why: z.string().trim().min(3).max(1000).optional(),
      /** The Listener's run. */
      run_id: idSchema.optional(),
      kind: opportunityKindSchema.exclude(['issue', 'reply']).optional(),
      fit: z.number().min(0).max(1).optional(),
      reasons: z
        .array(z.strictObject({ reason: z.string().min(1).max(2000), evidence: evidenceSchema }))
        .min(1)
        .max(20)
        .optional(),
      risks: z
        .array(z.strictObject({ risk: z.string().min(1).max(1000), is_blocking: z.boolean() }))
        .max(20)
        .optional(),
      /** The fact that an honest answer needs and the sheet does not hold, as the Listener names it. */
      missing_fact: z.string().trim().min(1).max(1000).nullable().optional(),
      /** As the Listener read them. The rulebook decides, so a looser one changes nothing. */
      route: writeRouteSchema.nullable().optional(),
      text_tier: textTierSchema.nullable().optional(),
    }),
    output: z.strictObject({ opportunity: opportunityRowSchema, task: taskChangedSchema }),
    show: toOpportunity,
  }),

  'venue.opportunity_dismiss': operation({
    input: z.strictObject({
      opportunity_id: idSchema,
      reason: dismissalReasonSchema,
      /** In the person's own words. */
      note: z.string().trim().min(1).max(1000).optional(),
    }),
    output: z.strictObject({
      opportunity: opportunityRowSchema,
      /** The task that was made for it and ended with it. */
      task_cancelled: idSchema.nullable(),
      /**
       * How many of the conversations that its listening query found were dismissed for this reason. From the
       * third on the supervisor proposes to change the query, or to close the place for this product. Null: no
       * query found it.
       */
      dismissed_for_this: count.nullable(),
    }),
    show: toOpportunity,
  }),

  'venue.listing_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      kinds: z.array(listingKindSchema).min(1).optional(),
      states: z.array(venueListingStateSchema).min(1).optional(),
    }),
    output: pageOf(
      listingSchema.extend({
        /** What the place asks of an entry, as its rules were read. Null: nobody read any. */
        rule: z.string().nullable(),
        /** What the plan waits for before the product is sent there. Null: nothing, or the plan has nothing for it. */
        gate: gateStandingSchema.nullable(),
      }),
    ),
  }),

  /** The page is read by a job. Its answer is in the listing once `checked_at` is later than `queued_at`. */
  'venue.listing_check': operation({
    input: z.strictObject({ listing_id: idSchema }),
    output: z.strictObject({ listing: listingSchema, queued_at: timestampSchema }),
    show: { result: { screen: 'AnswerSources', params: {} } },
  }),
});
