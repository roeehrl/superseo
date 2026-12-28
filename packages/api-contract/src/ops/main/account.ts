/** `account` of the main registry: Connected accounts and their standing */
import { z } from 'zod';
import { postingRouteSchema } from '../../manifest/guardrails.ts';
import { accountStandingStateSchema } from '../../manifest/machines/account_standing.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { browserProfileSchema, browserSessionSchema, handoffSchema, onRunnerSchema } from './browser.ts';
import { placementSchema } from './placement.ts';
import { placeRefSchema } from './task.ts';

export const accountRunsOnSchema = z.enum(['runner_first', 'cloud_only', 'runner_only']);
export const accountCodeSourceSchema = z.enum(['none', 'authenticator', 'mailbox_rule', 'both']);

const handleSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\p{Cc}]+$/u, 'One line');
const labelSchema = z.string().trim().max(200);
const noteSchema = z.string().trim().max(4000);

/**
 * What a person saw happen to an account. `verification` is a "verify you are human" step, and `all_well` says
 * that nothing holds it back any more.
 */
export const accountSeenSchema = z.enum(['warning', 'hold', 'restriction', 'verification', 'all_well']);

const capSchema = z.strictObject({
  used: z.int().nonnegative(),
  most: z.int().nonnegative(),
  left: z.int().nonnegative(),
});

/** What an account may still post. Chapter 23 section 8 and chapter 13 section 5.5. */
export const accountPacingSchema = z.strictObject({
  /** Posts that promote, in the last 24 hours and the last 7 days. One that was removed still counts. */
  day: capSchema,
  week: capSchema,
  /** Minutes that stand between two posts of any kind. */
  gap_minutes: z.int().nonnegative(),
  last_post_at: timestampSchema.nullable(),
  /** "Let the platform post here as me" is on for the whole network, so its pace is half. */
  is_halved: z.boolean(),
  /** Date until which the account is treated as young for promotional pacing. Null: not young or unknown. */
  young_until: dateSchema.nullable(),
  /** When it may promote again. Now, where there is room. Null: `held_by` says what comes first. */
  next_free_at: timestampSchema.nullable(),
  held_by: z.array(z.enum(['paused', 'removed', 'stopped', 'restricted', 'too_young', 'share'])),
});

const accountFields = {
  id: idSchema,
  /** The entry of the network itself. */
  venue_id: idSchema,
  place: placeRefSchema,
  handle: z.string(),
  label: z.string(),
  note: z.string(),
  /** The member whose account it is. Null: the organization's. */
  owner: actorSchema.nullable(),
  owner_id: idSchema.nullable(),
  /** Named after the product or the organization. More of what it says may promote. */
  is_brand_account: z.boolean(),
  /** The connection that reaches it through an API. */
  connection_id: idSchema.nullable(),
  created_on: dateSchema.nullable(),
  /** Null: the network does not say, and nobody has read it. */
  age_days: z.int().nullable(),
  /** The network's own score. */
  karma: z.int().nullable(),
  standing: accountStandingStateSchema,
  standing_reason: z.string().nullable(),
  standing_at: timestampSchema.nullable(),
  /** When its public activity was last read. */
  activity_read_at: timestampSchema.nullable(),
  /** The share of what it posts that promotes, from 0 to 1. Null: unknown. */
  promotional_share: z.number().min(0).max(1).nullable(),
  /** The most that the share may be, in per cent. */
  promotional_limit: z.strictObject({
    percent: z.number(),
    /** The place says "under": the share has to stay below, and may not reach it. */
    is_under: z.boolean(),
    days: z.int().positive(),
    is_over: z.boolean(),
  }),
  pacing: accountPacingSchema,
  /** A removal or a warning that no person has looked at. Nothing goes out from it until one does. */
  stopped: z
    .strictObject({
      at: timestampSchema,
      why: z.enum(['removal', 'warning']),
      placement_id: idSchema.nullable(),
    })
    .nullable(),
  paused: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** A post by hand went over a limit. */
  over_pace_at: timestampSchema.nullable(),
  /** A post was the suggestion unchanged, where the person's own words are asked for. */
  unchanged_suggestion_at: timestampSchema.nullable(),
  route: z.strictObject({ post: postingRouteSchema, reply: postingRouteSchema }),
  /** The places where "Let the platform post here as me" is on for it. */
  posts_as_you: z.array(placeRefSchema),
  runs_on: accountRunsOnSchema,
  code_source: accountCodeSourceSchema,
  /** Where it is signed in, for work in the browser. */
  sign_ins: z.array(
    browserProfileSchema.pick({
      id: true,
      place: true,
      runner: true,
      state: true,
      state_reason: true,
      signed_in_at: true,
      last_used_at: true,
      sign_in_ends_at: true,
      session_id: true,
      last_28_days: true,
      suggestion: true,
    }),
  ),
  first_used_at: timestampSchema.nullable(),
  added: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  removed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
};

/** An account with its standing and the pace that is left. */
export const accountSchema = z.strictObject(accountFields);

export const accountFullSchema = accountSchema.extend({
  /** Whether the organization has at least one connected mailbox usable for mailbox_rule / both. */
  has_mailbox: z.boolean(),
  /** Whether browser_rule.code_sender is configured for mailbox code reading. */
  has_code_sender: z.boolean(),
  /** Who set where its sign-in codes come from. Null: nobody has. */
  code_source_set: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** The sign-in codes of the last 28 days: those that the broker entered, and those a person was asked for. */
  codes_28_days: z.strictObject({
    from_authenticator: z.int().nonnegative(),
    from_mailbox: z.int().nonnegative(),
    handoffs: z.array(
      z.strictObject({
        /** What a page asks for outside the approved payload is about a write, and not here. */
        reason: handoffSchema.shape.reason.exclude(['outside_payload']),
        count: z.int().positive(),
      }),
    ),
  }),
  /** The newest first, 20 at most. `browser.session_list` has all. */
  sessions: z.array(browserSessionSchema),
  /** The newest first, 20 at most. `placement.list` has all. */
  placements: z.array(placementSchema),
  /** The newest first. */
  history: z.array(
    z.strictObject({
      at: timestampSchema,
      what: z.string(),
      by: actorSchema.nullable(),
      /** What a person saw happen to it, where that is what this is. */
      reported: z.strictObject({ saw: accountSeenSchema, note: z.string().nullable() }).nullable(),
    }),
  ),
});

export default mainContracts('account', {
  'account.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Without the accounts that only other products use. */
      product_id: idSchema.optional(),
      /** A network, or any place in it. */
      venue_id: idSchema.optional(),
      /** The membership of the person whose account it is. */
      owner_id: idSchema.optional(),
      standing: accountStandingStateSchema.optional(),
      with_removed: z.boolean().default(false),
    }),
    /** The newest first. */
    output: pageOf(accountSchema),
  }),

  'account.get': operation({
    input: z.strictObject({ account_id: idSchema }),
    output: accountFullSchema,
  }),

  /** No password and no key is asked for: a person signs in at the site itself, in `browser.session_open`. */
  'account.add': operation({
    input: z.strictObject({
      /** A network of the rulebook, or any place in it. */
      venue_id: idSchema,
      handle: handleSchema,
      label: labelSchema.default(''),
      note: noteSchema.default(''),
      /** Left out: yours. Null: the organization's. */
      owner_id: idSchema.nullable().optional(),
      is_brand_account: z.boolean().default(false),
      /** The day it was opened, where the network does not say. */
      created_on: dateSchema.optional(),
      runs_on: accountRunsOnSchema.default('runner_first'),
    }),
    output: accountSchema,
  }),

  'account.update': operation({
    input: z.strictObject({
      account_id: idSchema,
      label: labelSchema.optional(),
      note: noteSchema.optional(),
      /** Null: the organization's. */
      owner_id: idSchema.nullable().optional(),
      /** A session that runs now ends where it is. */
      runs_on: accountRunsOnSchema.optional(),
    }),
    output: accountSchema,
  }),

  'account.standing_check': operation({
    input: z.strictObject({ account_id: idSchema }),
    output: z.strictObject({
      account_id: idSchema,
      /** It stays as it is until the account was read. */
      standing: accountStandingStateSchema,
      standing_at: timestampSchema.nullable(),
      asked_at: timestampSchema,
      last_read_at: timestampSchema.nullable(),
    }),
  }),

  /** Everything but `all_well` stops the account until a person decides, in `account.resume`. */
  'account.standing_report': operation({
    input: z.strictObject({
      account_id: idSchema,
      saw: accountSeenSchema,
      /** What the network wrote, or where it was seen, in the words of the person. */
      note: noteSchema.min(1).optional(),
    }),
    output: accountSchema.extend({
      /** Those that posted from it, and paused themselves. */
      standing_approvals_paused: z.array(idSchema),
      tasks_held: z.int().nonnegative(),
    }),
  }),

  'account.pause': operation({
    input: z.strictObject({ account_id: idSchema }),
    output: accountSchema.extend({
      tasks_held: z.int().nonnegative(),
      /** Its browser sessions that were ended. A sign-in goes on. */
      sessions_stopped: z.int().nonnegative(),
    }),
  }),

  /** Ends the pause, and says that it goes on after a removal, a warning or a post over its pace. */
  'account.resume': operation({
    input: z.strictObject({ account_id: idSchema }),
    output: accountSchema.extend({ tasks_released: z.int().nonnegative() }),
  }),

  'account.remove': operation({
    input: z.strictObject({ account_id: idSchema }),
    output: accountSchema.extend({
      ended: z.strictObject({
        tasks: z.int().nonnegative(),
        requests: z.int().nonnegative(),
        standing_approvals: z.int().nonnegative(),
        sign_ins: z.int().nonnegative(),
        vault_entries: z.int().nonnegative(),
      }),
      /** What the runners do with its sign-ins and its sign-in secrets. */
      on_runners: z.array(
        z.strictObject({
          runner_id: idSchema,
          /** `being_removed`: it is told, or once it is back. `out_of_reach`: it was revoked, so delete them there by hand. */
          result: onRunnerSchema,
        }),
      ),
    }),
  }),

  'account.code_source_set': operation({
    input: z.strictObject({ account_id: idSchema, code_source: accountCodeSourceSchema }),
    output: accountSchema,
  }),
});
