/** `budget` of the main registry: Budgets and costs */
import { z } from 'zod';
import { budgetPeriods, budgetSubjects } from '../../manifest/guardrails.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema } from '../fields.ts';
import { runAgentTypeSchema } from './run.ts';

/**
 * The key in `plan_limits` of what an organization's models may cost in a day, in millionths of a dollar: the
 * line "Model spend a day" of a plan. Chapter 23 section 16: a budget is set inside the plan's limits.
 */
export const modelSpendLimitKey = 'model_spend_day';

export const budgetSubjectSchema = z.enum(budgetSubjects.map((subject) => subject.key));
export const budgetPeriodSchema = z.enum(budgetPeriods);

/** One budget with what is spent of it since its period began. */
export const budgetSchema = z.strictObject({
  id: idSchema,
  subject: budgetSubjectSchema,
  /** The product, the campaign, the agent or the connection. Null for the organization. */
  subject_id: idSchema.nullable(),
  /** Its name, as the screens show it. */
  name: z.string(),
  product_id: idSchema.nullable(),
  period: budgetPeriodSchema,
  amount_micros: microsSchema,
  spent_micros: microsSchema,
  left_micros: microsSchema,
  /** 100 and more: the runs under it stop. */
  percent: z.number(),
  state: z.enum(['open', 'warned', 'spent']),
  period_starts_at: timestampSchema,
  period_ends_at: timestampSchema,
  /** What is spent at the end of the period, at the pace so far. */
  pace_micros: microsSchema,
  set_by: actorSchema.nullable(),
  set_at: timestampSchema,
});

/** One line of the cost ledger: the calls that share what the ledger is grouped by. */
export const ledgerRowSchema = z.strictObject({
  /** Null in a ledger that is not split by day. */
  day: dateSchema.nullable(),
  /** The agent type, the product or the run. All null: calls that belong to none, such as a check. */
  agent_type: runAgentTypeSchema.nullable(),
  agent_name: z.string().nullable(),
  product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  run_id: idSchema.nullable(),
  provider: z.string(),
  tier: z.string().nullable(),
  calls: z.int(),
  /** With the tokens read from and written to a cache. */
  input_tokens: z.int(),
  cached_tokens: z.int(),
  output_tokens: z.int(),
  cost_micros: microsSchema,
});

/** How much of one quota of one provider is used. */
export const quotaUseSchema = z.strictObject({
  provider: z.string(),
  name: z.string(),
  /** What is counted: "sends today", "calls a minute, the most today". */
  what: z.string(),
  /** `of_whole` counts to 1. `micros` is money. */
  unit: z.enum(['count', 'micros', 'of_whole']),
  /** Null: the provider does not report it. */
  used: z.number().nullable(),
  /** Null where the provider names none, or it is the platform's to hold. */
  limit: z.number().nullable(),
  resets_at: timestampSchema.nullable(),
  read_at: timestampSchema.nullable(),
  /** The connection or the mailbox it is counted for. */
  connection_id: idSchema.nullable(),
});

const costSchema = z.strictObject({ calls: z.int(), cost_micros: microsSchema });

export default mainContracts('budget', {
  'budget.get': operation({
    input: z.strictObject({ product_id: idSchema.optional() }),
    output: z.strictObject({
      budgets: z.array(budgetSchema),
      /** What all models cost the organization, or the product that was asked for, today and this month. */
      spent: z.strictObject({ day_micros: microsSchema, month_micros: microsSchema }),
      /** The same for each product today. What belongs to none is under a null. */
      by_product: z.array(
        z.strictObject({
          product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
          day_micros: microsSchema,
          month_micros: microsSchema,
        }),
      ),
      /** The last 14 days in the organization's time zone, the oldest first. */
      days: z.array(z.strictObject({ day: dateSchema, cost_micros: microsSchema })),
      /** What one run gets at the most, unless a lower one is passed. */
      run_defaults: z.array(
        z.strictObject({
          agent_type: runAgentTypeSchema,
          agent_name: z.string(),
          budget_micros: microsSchema,
        }),
      ),
      /** The most that a day's budget may be, from the plan. Null: the plan sets none. */
      plan_day_limit_micros: microsSchema.nullable(),
      /** The part of the organization's day that is kept for sorting replies and checking texts. */
      reserve_percent: z.int(),
      time_zone: z.string(),
      read_at: timestampSchema,
    }),
    show: { result: { screen: 'Control' } },
  }),
  'budget.ledger': operation({
    input: z.strictObject({
      /** 28 days up to today, when they are left out. In the organization's time zone, both days included. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
      product_id: idSchema.optional(),
      agent_types: z.array(runAgentTypeSchema).optional(),
      provider: z.string().max(100).optional(),
      group_by: z.enum(['agent_type', 'product', 'run']).default('agent_type'),
      /** One row for each day, or one for the whole range. */
      by_day: z.boolean().default(true),
    }),
    output: z.strictObject({
      from: dateSchema,
      to: dateSchema,
      time_zone: z.string(),
      rows: z.array(ledgerRowSchema),
      /** There are more rows than the answer holds: ask for fewer days. The totals count all of them. */
      cut: z.boolean(),
      total: costSchema.extend({ input_tokens: z.int(), output_tokens: z.int() }),
      today: costSchema,
      by_provider: z.array(costSchema.extend({ provider: z.string() })),
      by_tier: z.array(costSchema.extend({ tier: z.string().nullable() })),
      read_at: timestampSchema,
    }),
    show: { result: { screen: 'Control' } },
  }),
  'budget.quota_get': operation({
    input: z.strictObject({ product_id: idSchema.optional() }),
    output: z.strictObject({
      queues: z.strictObject({
        runs: z.strictObject({
          running: z.int(),
          queued: z.int(),
          /** How many of an organization's runs are worked at once. */
          places: z.int(),
          oldest_queued_at: timestampSchema.nullable(),
        }),
        waits: z.strictObject({ for_a_person: z.int(), for_a_timer: z.int() }),
        browser_sessions: z.strictObject({ held: z.int(), queued: z.int() }),
        /** Emails of sequences: what is due today and has not left, and what left. */
        outbound_mail: z.strictObject({ queued: z.int(), sent_today: z.int(), cap_today: z.int() }),
        /** Released items that wait for their hold or for a free slot. */
        releases: z.strictObject({ queued: z.int(), next_at: timestampSchema.nullable() }),
        collectors: z.strictObject({ queued: z.int(), today: z.int(), failed_today: z.int() }),
        answer_samples: z.strictObject({
          open: z.int(),
          next_round_at: timestampSchema.nullable(),
          next_round_answers: z.int().nullable(),
          next_round_cost_micros: microsSchema.nullable(),
        }),
      }),
      quotas: z.array(quotaUseSchema),
      read_at: timestampSchema,
    }),
    show: { result: { screen: 'Control' } },
  }),
  'budget.set': operation({
    input: z.strictObject({
      subject: budgetSubjectSchema,
      /** The product, the campaign, the agent or the connection. Left out for the organization. */
      subject_id: idSchema.optional(),
      period: budgetPeriodSchema,
      /** Null removes the budget. */
      amount_micros: microsSchema.min(0).nullable(),
    }),
    /** Null after a budget was removed. */
    output: z.strictObject({ budget: budgetSchema.nullable() }),
    show: { result: { screen: 'Control' } },
  }),
});
