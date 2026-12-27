/**
 * `standing` of the main registry: Scopes that a person approves once. Chapter 28 section 2 and chapter 21
 * section 8.1.
 */
import { z } from 'zod';
import { guardrailCheckSchema, textTierSchema } from '../../manifest/guardrails.ts';
import { checkResultStateSchema } from '../../manifest/machines/check_result.ts';
import { standingApprovalStateSchema, standingTrips } from '../../manifest/machines/standing_approval.ts';
import { standingKindSchema, standingLimits } from '../../manifest/standing-kinds.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import {
  approvalSchema,
  approvalWaitSchema,
  approverRuleSchema,
  mayApproveSchema,
  secondReadingSchema,
  standingRefSchema,
} from './approval.ts';
import { placeRefSchema } from './task.ts';

const count = z.int().min(0);
const words = z.string().trim().min(1).max(200);
const wordList = z.array(words).max(50);
const namedSchema = z.strictObject({ id: idSchema, name: z.string() });
const routeSchema = z.enum(['api', 'browser']);
const tripSchema = z.enum(standingTrips.map(({ key }) => key));

/**
 * What a standing approval covers inside its product, place, account and route. Which keys it has follows from
 * the kind: chapter 28 section 2.2. A scope that does not fit its kind is refused with what the kind never covers.
 */
export const standingScopeSchema = z.strictObject({
  /** `post_api`, `reply_api`, `browser_post`: the kinds of text. */
  text_kinds: wordList.optional(),
  /** The campaign it serves. Null: work that belongs to none. */
  campaign_id: idSchema.nullable().optional(),
  /** `review_reply`, `listing_change`: the store and its listing. Both null for a directory, named by the place. */
  listing: z.strictObject({ store: words.nullable(), product_source_id: idSchema.nullable() }).optional(),
  /** `review_reply` */
  star_range: z.strictObject({ from: z.int().min(1).max(5), to: z.int().min(1).max(5) }).optional(),
  review_kinds: wordList.optional(),
  /** `email_first` */
  lead_kind: words.optional(),
  audience_rule: z
    .strictObject({
      audience_id: idSchema,
      traits: wordList,
      roles: wordList,
      disqualifiers: wordList,
    })
    .optional(),
  /** `email_answer` */
  reply_details: wordList.optional(),
  /** `listing_change` */
  locale: words.optional(),
  fields: wordList.optional(),
  /** `directory_form`: the kind of directory, and the draft version that a person approved as an item. */
  directory_kind: words.optional(),
  listing_text: idSchema.optional(),
});

const scopeFields = {
  kind: standingKindSchema,
  venue_id: idSchema.nullable().optional(),
  account_id: idSchema.nullable().optional(),
  mailbox_id: idSchema.nullable().optional(),
  /** Needed only for a kind with two routes. */
  route: routeSchema.nullable().optional(),
  scope: standingScopeSchema,
};
const capsInputSchema = z.strictObject({
  per_day: z.int().min(1).nullable().optional(),
  per_week: z.int().min(1).nullable().optional(),
});
/** No hold is longer than the longest period of a standing approval. */
const holdSchema = z
  .int()
  .min(0)
  .max(standingLimits.max_days * 24 * 60);
const capsSchema = z.strictObject({ per_day: z.int().nullable(), per_week: z.int().nullable() });

const standingFieldsShown = {
  id: idSchema,
  state: standingApprovalStateSchema,
  kind: standingKindSchema,
  product_id: idSchema.nullable(),
  product: namedSchema.nullable(),
  venue_id: idSchema.nullable(),
  place: placeRefSchema.nullable(),
  text_tier: textTierSchema.nullable(),
  account_id: idSchema.nullable(),
  account: z.strictObject({ id: idSchema, handle: z.string(), label: z.string() }).nullable(),
  mailbox_id: idSchema.nullable(),
  mailbox: z.strictObject({ id: idSchema, address: z.string() }).nullable(),
  route: routeSchema,
  campaign_id: idSchema.nullable(),
  campaign: namedSchema.nullable(),
  /** The one kind of text it covers. Null: it names several, or none. */
  text_kind: z.string().nullable(),
  scope: standingScopeSchema,
  /** The scope in one sentence, made from the stored row. */
  sentence: z.string(),
  /** The SHA-256 of the scope. `standing.give` takes it, or its first 12 characters. */
  scope_hash: z.string(),
  fingerprint: z.string(),
  caps: capsSchema,
  /** What the caps count: items, or new people. */
  caps_count: z.string(),
  used: z.strictObject({ today: count, this_week: count }),
  budget_cents: count,
  spent_cents: count,
  starts_at: timestampSchema.nullable(),
  ends_at: timestampSchema,
  /** It works and ends in the next days. */
  ends_soon: z.boolean(),
  hold_minutes: count,
  proposed: z.strictObject({
    kind: z.enum(['person', 'person_agent', 'platform_agent', 'job']),
    by: actorSchema.nullable(),
    run_id: idSchema.nullable(),
    at: timestampSchema,
    /** The words of the one who proposed it. A page shows them apart from the scope. */
    reason: z.string(),
  }),
  given_at: timestampSchema.nullable(),
  given_by: actorSchema.nullable(),
  declined_at: timestampSchema.nullable(),
  declined_by: actorSchema.nullable(),
  decline_reason: z.string().nullable(),
  tightened_at: timestampSchema.nullable(),
  tightened_by: actorSchema.nullable(),
  renewed_at: timestampSchema.nullable(),
  renewed_by: actorSchema.nullable(),
  resumed_at: timestampSchema.nullable(),
  resumed_by: actorSchema.nullable(),
  /** Set while it is paused. */
  paused: z
    .strictObject({
      at: timestampSchema,
      /** Null: it paused itself. */
      by: actorSchema.nullable(),
      reason: z.string().nullable(),
      trip: tripSchema.nullable(),
      /** What the trip is, in one sentence. */
      says: z.string().nullable(),
      record: z.strictObject({ kind: z.string(), id: idSchema }).nullable(),
      /** What has to be true before a person can resume it. */
      resume_refused_while: z.string().nullable(),
      rule_read_at: timestampSchema.nullable(),
    })
    .nullable(),
  ended: z
    .strictObject({
      at: timestampSchema,
      by: actorSchema.nullable(),
      reason: z.string().nullable(),
      replaced_by_id: idSchema.nullable(),
    })
    .nullable(),
  /** What went out under it, what is approved and has not left yet, and what it held for a person. */
  went_out: z.strictObject({ count, last_at: timestampSchema.nullable() }),
  leaves_later: count,
  held: count,
  /** Another pause that stops it now, such as "Pause all outbound work". */
  stopped_by: z.string().nullable(),
  /** Why nobody could give this scope today: the place, the account or the audience changed. */
  no_longer_possible: z.string().nullable(),
  left_until: z.strictObject({ until: timestampSchema, by: actorSchema.nullable() }).nullable(),
  may_approve: mayApproveSchema.nullable(),
  created_at: timestampSchema,
};

/** A standing approval in a list. */
export const standingApprovalSchema = z.strictObject(standingFieldsShown);

/** A real draft made under the scope, as a person reads it before the yes. */
export const standingExampleSchema = z.strictObject({
  /** The version of the draft. `standing.propose` takes it. */
  id: idSchema,
  draft_id: idSchema,
  version: z.int(),
  title: z.string(),
  language: z.string().nullable(),
  body: z.string().nullable(),
  fields: z.record(z.string(), z.unknown()).nullable(),
  checks: z.array(z.strictObject({ check: guardrailCheckSchema, stands: checkResultStateSchema })),
  /** What a second reader said of it. Null: it was not asked about this version. */
  second_reader: secondReadingSchema.nullable(),
});

/** What a scope allows and what it never covers. */
const scopeAnswer = {
  kind: standingKindSchema,
  covers: z.string(),
  /** Whatever the scope says, these always wait for a yes. */
  never_covers: z.array(z.string()),
  caps_count: z.string(),
  /** What a cap may never be above. Null: only its own caps hold. */
  cap_ceiling: z.strictObject({ per_day: z.int(), per_week: z.int() }).nullable(),
};

/** Which rows of a standing approval are asked for. */
export const releaseListStateSchema = z.enum([
  /** It left, or a part of it did. */
  'left',
  /** It is released and has not left yet: inside its hold, behind a full cap, or while a pause is on. */
  'leaves_later',
  /** It was released and did not leave: it was stopped, its time passed, or the place did not take it. */
  'cancelled',
  /** It was inside the scope and waited for a person instead. */
  'held',
]);

/** One item of a standing approval: its approval row, with its checks and what became of it there. */
export const releasedItemSchema = approvalSchema.extend({
  release_state: releaseListStateSchema,
  /** When it left. Null: it did not, or not yet. */
  left_at: timestampSchema.nullable(),
  /** The eight checks of its version as they stand now. Empty: the item is no draft. */
  check_results: z.array(z.strictObject({ check: guardrailCheckSchema, stands: checkResultStateSchema })),
  placement: z
    .strictObject({
      id: idSchema,
      state: z.string(),
      url: z.string(),
      posted_at: timestampSchema,
      seen_live_at: timestampSchema.nullable(),
      last_checked_at: timestampSchema.nullable(),
      removed: z
        .strictObject({ at: timestampSchema, by_whom: z.string().nullable(), reason: z.string().nullable() })
        .nullable(),
    })
    .nullable(),
  /** The addresses that an email or a wave is written to. Empty: it is no email. */
  written_to: z.array(z.string()),
});

export default mainContracts('standing', {
  'standing.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      states: z.array(standingApprovalStateSchema).min(1).optional(),
      kinds: z.array(standingKindSchema).min(1).optional(),
      venue_id: idSchema.optional(),
      account_id: idSchema.optional(),
      mailbox_id: idSchema.optional(),
    }),
    output: pageOf(standingApprovalSchema).extend({
      /** Of the product that was asked for, or of all of them. */
      counts: z.strictObject({
        proposed: count,
        active: count,
        paused: count,
        ended: count,
        declined: count,
      }),
      /** Who may give one today. */
      approver: z.strictObject({ rule: approverRuleSchema, members: z.array(actorSchema) }),
    }),
  }),
  'standing.get': operation({
    input: z.strictObject({ standing_approval_id: idSchema }),
    output: z.strictObject({
      ...standingFieldsShown,
      ...scopeAnswer,
      examples: z.array(standingExampleSchema),
      /** What makes it stop itself. */
      trips: z.array(
        z.strictObject({
          key: tripSchema,
          what: z.string(),
          also_pauses: z.string().nullable(),
          resume_refused_while: z.string().nullable(),
        }),
      ),
      /** The requests of the last 28 days that a person approved and that are inside its scope. */
      approved_like_it: z.array(approvalSchema),
      history: z.array(
        z.strictObject({
          at: timestampSchema,
          what: z.enum([
            'proposed',
            'given',
            'declined',
            'tightened',
            'renewed',
            'paused',
            'rule_read',
            'resumed',
            'ended',
          ]),
          by: actorSchema.nullable(),
          reason: z.string().nullable(),
        }),
      ),
      approver: z.strictObject({ rule: approverRuleSchema, members: z.array(actorSchema) }),
    }),
  }),
  'standing.preview': operation({
    /** One that is stored, by its id, or a scope that nobody proposed yet. */
    input: z.strictObject({
      standing_approval_id: idSchema.optional(),
      product_id: idSchema.optional(),
      // In an address, what a kind does not name is left out: a query carries no null.
      ...scopeFields,
      kind: scopeFields.kind.optional(),
      scope: scopeFields.scope.optional(),
      /** With them the preview keeps to the caps. Left out: those that are stored, or none. */
      caps: capsInputSchema.optional(),
    }),
    output: z.strictObject({
      ...scopeAnswer,
      standing_approval_id: idSchema.nullable(),
      sentence: z.string(),
      scope_hash: z.string(),
      fingerprint: z.string(),
      route: routeSchema,
      scope: standingScopeSchema,
      caps: capsSchema,
      /** One with this very scope that is proposed, works or is paused. */
      same_scope: z.strictObject({ id: idSchema, state: standingApprovalStateSchema }).nullable(),
      /** The last 28 days, from the items that were asked for or released in them. */
      past: z.strictObject({
        from: dateSchema,
        to: dateSchema,
        would_have_left: count,
        would_have_waited: count,
        /** What the caps count of those that left: items, or new people. */
        units_left: count,
        days: z.array(z.strictObject({ date: dateSchema, left: count, waited: count })),
        items: z.array(
          z.strictObject({
            approval_id: idSchema,
            title: z.string(),
            at: timestampSchema,
            units: count,
            /** When it would have left inside the caps. Null: it would have waited. */
            leaves_at: timestampSchema.nullable(),
            /** Why it would have waited for a person all the same. */
            waits_because: approvalWaitSchema.nullable(),
            says: z.string().nullable(),
          }),
        ),
      }),
      /** The next 14 days, from the tasks that are planned in them and from what it released already. */
      next: z.strictObject({
        from: dateSchema,
        to: dateSchema,
        would_leave: count,
        days: z.array(z.strictObject({ date: dateSchema, leave: count })),
        items: z.array(
          z.strictObject({
            /** Null: what was released already belongs to no task. */
            task_id: idSchema.nullable(),
            /** Its approval, where this standing approval released it already. Null: it is only planned. */
            approval_id: idSchema.nullable(),
            title: z.string(),
            due_date: dateSchema.nullable(),
            leaves_on: dateSchema,
          }),
        ),
        /** What the caps leave for a day after the 14. */
        later: count,
      }),
      examples: z.array(standingExampleSchema),
      /** How many of the three examples are still to be drafted under this scope. */
      examples_missing: count,
      /** What to propose as its budget: what the reading of its items cost so far, over its period. */
      budget_cents: count,
      /** False: nothing was read twice for the organization yet, so it is the most that a reading may cost. */
      budget_is_known: z.boolean(),
    }),
  }),
  'standing.propose': operation({
    input: z.strictObject({
      product_id: idSchema,
      ...scopeFields,
      /** At most how many a day or a week. One of the two at least. */
      caps: capsInputSchema,
      budget_cents: count,
      /** Left out: 28 days ahead. 90 at most. */
      ends_at: timestampSchema.optional(),
      hold_minutes: holdSchema.optional(),
      /** Draft versions made under the scope. Left out: the newest that pass their checks. */
      examples: z.array(idSchema).max(standingLimits.examples).optional(),
      /** Why, for the person who decides. */
      reason: typedReasonSchema,
    }),
    output: z.strictObject({
      standing_approval: standingApprovalSchema,
      /** False: the same scope was proposed already and waits. */
      is_new: z.boolean(),
      /** Proposing the same scope again takes up the drafts that were made since. It can be given at 0. */
      examples_missing: count,
      /** How many Drafters were started now to make them, from the planned tasks inside the scope. */
      examples_started: count,
    }),
    show: {
      result: {
        screen: 'StandingApprovalDetail',
        params: { standing: 'data.standing_approval.id' },
      },
    },
  }),
  'standing.give': operation({
    input: z.strictObject({
      standing_approval_id: idSchema,
      /** What the page showed: the hash of the scope, or its first 12 characters. */
      fingerprint: z.string().trim().min(12).max(80),
      /** Another end than the proposed one, 90 days ahead at most. */
      ends_at: timestampSchema.optional(),
    }),
    output: standingApprovalSchema,
    show: { result: { screen: 'StandingApprovalDetail', params: { standing: 'data.id' } } },
  }),
  'standing.decline': operation({
    input: z.strictObject({ standing_approval_id: idSchema, reason: typedReasonSchema }),
    output: standingApprovalSchema,
    show: { result: { screen: 'StandingApprovalDetail', params: { standing: 'data.id' } } },
  }),
  'standing.renew': operation({
    input: z.strictObject({
      standing_approval_id: idSchema,
      /** Left out: 28 days ahead. 90 at most. */
      ends_at: timestampSchema.optional(),
    }),
    output: standingApprovalSchema,
    show: { result: { screen: 'StandingApprovalDetail', params: { standing: 'data.id' } } },
  }),
  'standing.tighten': operation({
    /** At least one value, each at least as strict as the one that holds. */
    input: z.strictObject({
      standing_approval_id: idSchema,
      caps: capsInputSchema.optional(),
      budget_cents: count.optional(),
      ends_at: timestampSchema.optional(),
      hold_minutes: holdSchema.optional(),
      reason: typedReasonSchema.optional(),
    }),
    output: standingApprovalSchema,
    show: { result: { screen: 'StandingApprovalDetail', params: { standing: 'data.id' } } },
  }),
  'standing.pause': operation({
    input: z.strictObject({ standing_approval_id: idSchema, reason: typedReasonSchema.optional() }),
    output: standingApprovalSchema,
    show: { result: { screen: 'StandingApprovalDetail', params: { standing: 'data.id' } } },
  }),
  'standing.resume': operation({
    input: z.strictObject({ standing_approval_id: idSchema }),
    output: standingApprovalSchema,
    show: { result: { screen: 'StandingApprovalDetail', params: { standing: 'data.id' } } },
  }),
  'standing.end': operation({
    input: z.strictObject({ standing_approval_id: idSchema, reason: typedReasonSchema.optional() }),
    output: standingApprovalSchema,
    show: { result: { screen: 'StandingApprovalDetail', params: { standing: 'data.id' } } },
  }),
  'standing.release_list': operation({
    input: z.strictObject({
      ...pageFields,
      standing_approval_id: idSchema,
      /** Left out: what left. */
      state: releaseListStateSchema.default('left'),
      /** Only what left, was released or was held at this moment or after it. */
      since: timestampSchema.optional(),
    }),
    /** The newest first. */
    output: pageOf(releasedItemSchema).extend({
      standing_approval: standingRefSchema,
      /** All of them, whatever `state` and `since` ask for. */
      counts: z.strictObject({ left: count, leaves_later: count, cancelled: count, held: count }),
    }),
  }),
});
