/** `settings` of the main registry: The organization's settings, the autonomy table, breakpoints, route overrides. */
import { z } from 'zod';
import {
  autonomyRowSchema,
  breakpointSchema,
  observabilityLevelSchema,
  observabilitySubjectSchema,
} from '../../manifest/guardrails.ts';
import { idSchema, microsSchema, timeOfDaySchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema } from '../fields.ts';
import { keptKindSchema } from '../org-settings.ts';

export const approverRuleSchema = z.enum(['any_member', 'admins', 'account_owner']);
export const listenRouteSchema = z.enum(['api', 'browser', 'by_hand', 'none']);
export const writeRouteSchema = z.enum(['api', 'browser', 'by_hand', 'pull_request', 'none']);

/** A language tag of BCP 47: `en`, `pt-BR`. */
const languageSchema = z.string().regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/, {
  error: 'A language tag such as "en" or "pt-BR"',
});

const generalSchema = z.strictObject({
  time_zone: z.string(),
  default_language: z.string(),
  other_languages: z.array(z.string()),
  /** Times of day in the organization's time zone. Empty: the platform's own times. */
  reminder_times: z.array(timeOfDaySchema),
  lesson_review: z.enum(['review', 'auto']),
  share_lessons: z.boolean(),
});

const levelSchema = z.strictObject({
  /** The most this organization can see, set by the platform. */
  ceiling: observabilityLevelSchema,
  /** The organization's own level. Null: it follows the ceiling. */
  own: observabilityLevelSchema.nullable(),
  subjects: z.array(
    z.strictObject({
      subject: observabilitySubjectSchema,
      ceiling: observabilityLevelSchema,
      own: observabilityLevelSchema.nullable(),
      in_force: observabilityLevelSchema,
    }),
  ),
});

const autonomyRowStateSchema = z.strictObject({
  row: autonomyRowSchema,
  what: z.string(),
  by_default: z.string(),
  /** What an admin may set instead. */
  may_set: z.string(),
  /** Nothing weaker than the default can be set. */
  is_floor: z.boolean(),
  value: z.enum(['default', 'wait', 'auto']),
  over_micros: microsSchema.nullable(),
  account_ids: z.array(idSchema).nullable(),
  set_by: actorSchema.nullable(),
  set_at: timestampSchema.nullable(),
});

const breakpointStateSchema = z.strictObject({
  breakpoint: breakpointSchema,
  does: z.string(),
  takes_amount: z.boolean(),
  is_on: z.boolean(),
  amount_micros: microsSchema.nullable(),
  set_by: actorSchema.nullable(),
  set_at: timestampSchema.nullable(),
});

const routesSchema = z.strictObject({
  listen: listenRouteSchema,
  post: writeRouteSchema,
  reply: writeRouteSchema,
});

const routeOverrideSchema = z.strictObject({
  venue_id: idSchema,
  venue: z.string(),
  /** The routes in force: the override where there is one, and the rulebook's elsewhere. */
  routes: routesSchema,
  rulebook: routesSchema,
  set_by: actorSchema.nullable(),
  set_at: timestampSchema,
});

const keptSchema = z.strictObject({
  kind: keptKindSchema,
  name: z.string(),
  days: z.int(),
  /** The platform's own period, which is also the longest. */
  platform_days: z.int(),
});

const settingsSchema = z.strictObject({
  general: generalSchema,
  approver_rule: approverRuleSchema,
  approval_expiry_days: z.int(),
  default_wait_hours: z.int(),
  backup_person: z.strictObject({ membership_id: idSchema, name: z.string() }).nullable(),
  signin_from_vault: z.boolean(),
  kept: z.array(keptSchema),
  level: levelSchema,
  autonomy: z.array(autonomyRowStateSchema),
  breakpoints: z.array(breakpointStateSchema),
  route_overrides: z.array(routeOverrideSchema),
});

export default mainContracts('settings', {
  'settings.get': operation({ input: z.strictObject({}), output: settingsSchema }),

  'settings.update': operation({
    input: z.strictObject({
      time_zone: z.string().min(1).optional(),
      default_language: languageSchema.optional(),
      other_languages: z.array(languageSchema).max(20).optional(),
      reminder_times: z.array(timeOfDaySchema).max(6).optional(),
      lesson_review: z.enum(['review', 'auto']).optional(),
      share_lessons: z.boolean().optional(),
      /** Null: follow the ceiling again. */
      level_own: observabilityLevelSchema.nullable().optional(),
      /** One subject at another level than the rest. Null takes the exception away. */
      level_own_overrides: z
        .partialRecord(observabilitySubjectSchema, observabilityLevelSchema.nullable())
        .optional(),
    }),
    output: z.strictObject({ general: generalSchema, level: levelSchema }),
  }),

  'settings.approver_rule_set': operation({
    input: z.strictObject({ approver_rule: approverRuleSchema }),
    output: z.strictObject({
      approver_rule: approverRuleSchema,
      /** Standing approvals that paused, because the person who gave them may no longer approve (24 section 7). */
      standing_approvals_paused: z.int().min(0),
    }),
  }),

  'settings.approval_expiry_set': operation({
    input: z.strictObject({ approval_expiry_days: z.int().min(1).max(14) }),
    output: z.strictObject({ approval_expiry_days: z.int() }),
  }),

  'settings.autonomy_set': operation({
    input: z.strictObject({
      row: autonomyRowSchema,
      /** `wait`: a person starts it or says yes. `auto`: only for `apply_lesson`, which has no `wait`. */
      value: z.enum(['default', 'wait', 'auto']),
      /** Only for `paid_collection`: wait above this amount. */
      over_micros: microsSchema.positive().optional(),
      /** Only for `signed_in_read`: wait for these accounts. */
      account_ids: z.array(idSchema).min(1).max(100).optional(),
    }),
    output: autonomyRowStateSchema,
  }),

  'settings.breakpoint_set': operation({
    input: z.strictObject({
      breakpoint: breakpointSchema,
      /** Needed for `spend_over`, and for no other. */
      amount_micros: microsSchema.positive().optional(),
    }),
    output: breakpointStateSchema,
  }),

  'settings.breakpoint_remove': operation({
    input: z.strictObject({ breakpoint: breakpointSchema }),
    output: breakpointStateSchema,
  }),

  'settings.route_override_set': operation({
    input: z
      .strictObject({
        venue_id: idSchema,
        listen: listenRouteSchema.optional(),
        post: writeRouteSchema.optional(),
        reply: writeRouteSchema.optional(),
      })
      .refine((input) => input.listen ?? input.post ?? input.reply, {
        path: ['post'],
        error: 'Name at least one of listen, post and reply',
      }),
    output: routeOverrideSchema,
    show: { result: { screen: 'VenueDetail', params: { venue: 'input.venue_id' } } },
  }),

  'settings.route_override_clear': operation({
    input: z.strictObject({ venue_id: idSchema }),
    output: z.strictObject({ venue_id: idSchema, routes: routesSchema }),
    show: { result: { screen: 'VenueDetail', params: { venue: 'input.venue_id' } } },
  }),

  'settings.signin_switch_set': operation({
    input: z.strictObject({ signin_from_vault: z.boolean() }),
    output: z.strictObject({ signin_from_vault: z.boolean() }),
  }),

  'settings.retention_set': operation({
    input: z.strictObject({
      kind: keptKindSchema,
      /** Null: the platform's own period again. */
      days: z.int().min(1).nullable(),
    }),
    output: keptSchema,
    show: { result: { screen: 'Data', params: { part: 'kept' } } },
  }),

  'settings.default_wait_set': operation({
    input: z.strictObject({ default_wait_hours: z.int().min(0).max(168) }),
    output: z.strictObject({
      default_wait_hours: z.int(),
      /** Decisions that wait already. They keep the time they were given (21 section 26). */
      already_waiting: z.int(),
    }),
  }),

  'settings.backup_person_set': operation({
    input: z.strictObject({
      /** Null: nobody. The step after 4 hours is then left out. */
      membership_id: idSchema.nullable(),
    }),
    output: z.strictObject({
      backup_person: z.strictObject({ membership_id: idSchema, name: z.string() }).nullable(),
    }),
  }),
});
