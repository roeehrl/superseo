/** `venue` of the admin registry: New group (chapter 16). The rulebook */
import { z } from 'zod';
import { textTierSchema } from '../../manifest/guardrails.ts';
import { rulebookEntryStateSchema } from '../../manifest/machines/rulebook_entry.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { listenRouteSchema, writeRouteSchema } from '../main/settings.ts';
import {
  accountGatesSchema,
  selfPromotionSchema,
  venuePacingSchema,
  venueRefSchema,
  venueRoutesSchema,
  venueRuleSchema,
  venueRulesSchema,
  verificationSchema,
  writtenPacingSchema,
} from '../main/venue.ts';

const count = z.int().nonnegative();

/** A person of the platform's team. */
const staffSchema = z.strictObject({ id: idSchema, name: z.string() });

/** One proposed change, or one check that found one. Chapter 16 section 12. */
export const venueProposalSchema = z.strictObject({
  id: idSchema,
  /** Null: it is a place that the rulebook does not have yet. */
  venue: venueRefSchema.nullable(),
  /** The name of the place, also of a new one. */
  name: z.string(),
  /**
   * What a check found, or how an edit that a person proposed compares with the entry: `pending` is one that is
   * neither stricter nor looser.
   */
  result: z.enum(['pending', 'no_change', 'tightened', 'loosened', 'could_not_read', 'new_entry']),
  trigger: z.enum([
    'schedule',
    'removal',
    'account_warning',
    'research_finding',
    'dated_change',
    'report',
    'launch',
    'admin',
  ]),
  /** The tighter rule holds already, until a person decides. */
  is_provisional: z.boolean(),
  applied_at: timestampSchema.nullable(),
  /** The fields that differ, before and after. */
  diff: z.array(z.strictObject({ field: z.string(), before: z.unknown(), after: z.unknown() })),
  /** The person who proposed it. Null: a run did. */
  proposed_by: staffSchema.nullable(),
  run_id: idSchema.nullable(),
  proposed_at: timestampSchema,
});

/** The pages that a check read, each with the copy that was kept. */
export const venueEvidenceSchema = z.strictObject({
  url: z.string(),
  read_at: timestampSchema.nullable(),
  /** An address that gives the copy for a quarter of an hour. Null: none was kept. */
  capture_url: z.string().nullable(),
});

export const venueCheckSchema = venueProposalSchema.omit({ venue: true, name: true }).extend({
  pages_read: z.array(venueEvidenceSchema),
  finished_at: timestampSchema.nullable(),
  decision: z.enum(['approved', 'rejected']).nullable(),
  decided_by: staffSchema.nullable(),
  decided_at: timestampSchema.nullable(),
  decision_note: z.string().nullable(),
});

/** How many organizations have something of their own for a place. Never which. */
const overrideCountsSchema = z.strictObject({
  organizations: count,
  routes: count,
  tighter: count,
  paused: count,
  posts_as_you: count,
});

/**
 * What one organization wrote: the rule that it read, or why it asks for a place. Its words are text from outside,
 * and stand in the answer's `outside` with `venue_request:<id>` as their source. Which organization wrote it is
 * not said.
 */
export const askedDetailSchema = z.strictObject({
  id: idSchema,
  /** Where it read the rule, or the address of the place that it asks for. */
  url: z.string().nullable(),
  asked_at: timestampSchema,
  /** False: it wrote nothing beside the name and the address. */
  has_words: z.boolean(),
});

export const adminVenueRowSchema = venueRefSchema.extend({
  url: z.string().nullable(),
  is_network: z.boolean(),
  ...venueRoutesSchema.shape,
  text_tier: textTierSchema,
  tier_reason: z.string(),
  self_promotion: selfPromotionSchema.nullable(),
  /** What the entry states. */
  pacing: writtenPacingSchema,
  /** What holds, with the platform's defaults. */
  pacing_in_force: venuePacingSchema,
  verification: verificationSchema,
  /** Due for more than 14 days. */
  is_overdue: z.boolean(),
  /** What the place says about automated posts, and what an account risks there. */
  automation_rule: z.string().nullable(),
  automation_rule_read_on: dateSchema.nullable(),
  account_risk: z.string().nullable(),
  version: z.int(),
  overrides: overrideCountsSchema,
  /** The changes that wait for a decision. */
  waiting_changes: z.array(idSchema),
  /** Reports of organizations that nobody answered yet. */
  open_reports: count,
});
export type AdminVenueRow = z.infer<typeof adminVenueRowSchema>;

export const adminVenueSchema = adminVenueRowSchema.extend({
  ...venueRulesSchema.shape,
  rules: z.array(venueRuleSchema),
  account_gates: accountGatesSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

/* --------------------------------------------------------------------------------------- changing an entry */

const atLeastOne = z.int().min(1);
const words = z.string().trim().max(4000);
const line = z.string().trim().min(1).max(300);
const hostSchema = z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'A host, such as news.example.com');

/**
 * What an admin edits of an entry. A field that is left out stays as it is. Null: it is not read, or the place
 * has no such rule. The routes, the tier and the limits are what the platform keeps to, and the words are quoted
 * from the place.
 */
export const venueEditSchema = z
  .strictObject({
    name: line,
    url: z
      .url({ protocol: /^https?$/ })
      .max(2000)
      .nullable(),
    hosts: z.array(hostSchema).max(20),
    directory_kind: line.nullable(),
    sign_in_required: z.boolean().nullable(),
    listen_route: listenRouteSchema,
    post_route: writeRouteSchema,
    reply_route: writeRouteSchema,
    text_tier: textTierSchema,
    tier_reason: words,
    self_promotion: selfPromotionSchema.nullable(),
    disclosure_maker: venueRulesSchema.shape.disclosure_maker,
    disclosure_ai: venueRulesSchema.shape.disclosure_ai,
    /** All of its limits: one that is left out here goes back to the platform's default. */
    pacing: writtenPacingSchema,
    account_gates: accountGatesSchema,
    stale_after_hours: atLeastOne.max(8760),
    rules_source: venueRulesSchema.shape.rules_source,
    rules: z
      .array(
        z.strictObject({
          text: z.string().trim().min(1).max(2000),
          source_url: z.url().max(2000).optional(),
        }),
      )
      .max(100),
    works_there: words,
    gets_removed: words,
    automation_rule: words.min(1).nullable(),
    automation_rule_read_on: dateSchema.nullable(),
    account_risk: words.min(1).nullable(),
    fields: venueRulesSchema.shape.fields,
    browser_rule: venueRulesSchema.shape.browser_rule.partial(),
    tags: z.array(line).max(50),
    title_form: line.nullable(),
    links_max: count.nullable(),
    language: z.string().min(2).max(20).nullable(),
    verify_every_days: atLeastOne.max(365),
  })
  .partial();
export type VenueEdit = z.infer<typeof venueEditSchema>;

const decidedSchema = z.strictObject({
  change: venueCheckSchema,
  /** The entry as it stands now. Null: the place was not added. */
  venue: adminVenueSchema.nullable(),
  /** How many requests and reports of organizations this answered. */
  requests_answered: count,
});

export default adminContracts('venue', {
  'venue.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Words in the name, the network or the community. */
      q: z.string().trim().min(1).max(200).optional(),
      networks: z.array(z.string().min(1)).min(1).max(20).optional(),
      /** Any of the three routes. */
      route: writeRouteSchema.optional(),
      text_tiers: z.array(textTierSchema).min(1).optional(),
      verify_states: z.array(rulebookEntryStateSchema).min(1).optional(),
      /** True: only the entries with a change that waits for a decision. */
      waiting: z.boolean().default(false),
    }),
    output: pageOf(adminVenueRowSchema).extend({
      /** Every change that waits, the oldest first. A new place is only here: it has no entry yet. */
      waiting_changes: z.array(venueProposalSchema),
      /** The changes announced with a date, the next one first. Each starts a check on its day. */
      dated_changes: z.array(
        z.strictObject({
          id: idSchema,
          title: z.string(),
          summary: z.string(),
          effective_on: dateSchema,
        }),
      ),
    }),
  }),

  /** By the entry, or by a change: a proposed new place has no entry. */
  'venue.get': operation({
    input: z
      .strictObject({ venue_id: idSchema.optional(), change_id: idSchema.optional() })
      .refine(({ venue_id, change_id }) => (venue_id === undefined) !== (change_id === undefined), {
        path: ['venue_id'],
        error: 'Give either venue_id or change_id',
      }),
    output: z.strictObject({
      /** Null: the change proposes a place that the rulebook does not have. */
      venue: adminVenueSchema.nullable(),
      /** What waits for a decision, the oldest first. With `change_id`, that one alone. */
      proposed: z.array(venueCheckSchema),
      /** The last 50 checks and changes, the newest first. */
      checks: z.array(venueCheckSchema),
      /** The rules that organizations reported and that nobody answered yet: the first 50, the oldest first. */
      reports: z.array(askedDetailSchema),
      /** The most that a check costs the platform, which is shown before one is started. */
      check_cost_most_micros: count,
    }),
  }),

  /** What has been due for longest comes first, and then what was never verified. */
  'venue.due': operation({
    input: z.strictObject({
      ...pageFields,
      states: z
        .array(rulebookEntryStateSchema.extract(['due', 'unverified']))
        .min(1)
        .optional(),
    }),
    output: pageOf(adminVenueRowSchema),
  }),

  /** The places that are asked for most come first. No answer names an organization. */
  'venue.request_list': operation({
    input: z.strictObject({
      ...pageFields,
      /** `report`: the entries that organizations said look wrong. */
      kind: z.enum(['add', 'report']).default('add'),
      state: z.enum(['asked', 'answered']).default('asked'),
    }),
    output: pageOf(
      z.strictObject({
        /** The newest request of the place. */
        id: idSchema,
        /** The entry that a report is about. */
        venue: venueRefSchema.nullable(),
        name: z.string(),
        url: z.string().nullable(),
        organizations: count,
        requests: count,
        first_asked_at: timestampSchema,
        last_asked_at: timestampSchema,
        /** The newest 20 requests of the place, the newest first. */
        details: z.array(askedDetailSchema),
      }),
    ),
  }),

  /** Nothing changes until it is accepted. The same edit twice is one proposal. */
  'venue.propose': operation({
    input: z
      .strictObject({
        /** The entry to edit. Left out: a place that the rulebook does not have, with its `network` and a name. */
        venue_id: idSchema.optional(),
        network: z
          .string()
          .regex(/^[a-z][a-z0-9_]{1,60}$/, 'The key of the network, such as hacker_news')
          .optional(),
        /** The community inside the network, as it is written there: r/webdev. */
        community: line.optional(),
        entry: venueEditSchema,
        /**
         * True: a rule that is new in words alone is stricter, so an organization has to read it before its
         * standing approvals go on. What the routes, the tier and the limits say is seen without it.
         */
        is_stricter: z.boolean().default(false),
      })
      .refine(({ venue_id, network }) => (venue_id === undefined) !== (network === undefined), {
        path: ['venue_id'],
        error: 'Give venue_id for an edit, or network for a new place',
      })
      .refine(({ venue_id, community }) => venue_id === undefined || community === undefined, {
        path: ['community'],
        error: 'An entry stays the one of its community',
      })
      .refine(({ venue_id, entry }) => venue_id !== undefined || entry.name !== undefined, {
        path: ['entry', 'name'],
        error: 'Name the new place',
      }),
    output: venueProposalSchema,
    show: { result: { screen: 'AdminRulebook', params: { change: 'data.id' } } },
  }),

  /** A Researcher's run reads the entry again. Its findings come in as a change, or as a check without one. */
  'venue.verify': operation({
    input: z.strictObject({ venue_id: idSchema }),
    output: z.strictObject({
      venue: venueRefSchema,
      verification: verificationSchema,
      queued_at: timestampSchema,
      cost_most_micros: count,
    }),
    show: { result: { screen: 'AdminRulebook', params: { venue: 'input.venue_id' } } },
  }),

  'venue.change_approve': operation({
    input: z.strictObject({
      change_id: idSchema,
      note: z.string().trim().min(1).max(1000).optional(),
      /** What the organizations read that asked for the place, or reported it. */
      answer: z.string().trim().min(1).max(1000).optional(),
    }),
    output: decidedSchema,
    show: { result: { screen: 'AdminRulebook', params: { change: 'input.change_id' } } },
  }),

  'venue.change_reject': operation({
    input: z.strictObject({
      change_id: idSchema,
      reason: typedReasonSchema,
      answer: z.string().trim().min(1).max(1000).optional(),
    }),
    output: decidedSchema.extend({
      /** The stricter rule held already, and the entry is as it was before. */
      was_undone: z.boolean(),
    }),
    show: { result: { screen: 'AdminRulebook', params: { change: 'input.change_id' } } },
  }),
});
