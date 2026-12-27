/** `model` of the admin registry: Models, tasks and routes. Chapter 22 sections 16.1 to 16.8, 18b section 5.9. */
import { z } from 'zod';
import {
  modelProviderSchema,
  modelTaskSchema,
  modelTierSchema,
  routeKindSchema,
} from '../../manifest/model-tasks.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';

/** The provider's key in the registry of adapters: `anthropic`. */
export const aiProviderKeySchema = modelProviderSchema;

/** The five kinds of token that `model_calls` counts and `prices` has a row for (22 section 16.7). */
export const tokenKindSchema = z.enum(['input', 'output', 'cache_read', 'cache_write', 'reasoning']);

const effortSchema = z.enum(['low', 'medium', 'high']);

/** `models.capabilities` (22 section 16.1). */
export const modelCapabilitiesSchema = z.strictObject({
  tools: z.boolean(),
  strict_tools: z.boolean(),
  structured_output: z.boolean(),
  images: z.boolean(),
  prompt_cache: z.boolean(),
  context_tokens: z.int().positive(),
  max_output_tokens: z.int().nonnegative(),
  effort_levels: z.array(effortSchema),
  embeddings: z.boolean(),
  batch: z.boolean(),
});

/** What one kind of token costs. The price is for a million tokens, in millionths of a dollar. */
export const tokenPriceSchema = z.strictObject({
  token_kind: tokenKindSchema,
  /** The price in a batch, where the provider asks less for one. */
  is_batch: z.boolean(),
  /** The size step: it holds for a prompt of at least this many tokens. */
  from_input_tokens: z.int().nonnegative(),
  price_per_million_micros: microsSchema,
  starts_on: dateSchema,
});

/** Why a pair would not serve a call now. The next pair of the route does. */
export const pairSkipSchema = z.enum([
  'no_such_model',
  'needs_not_covered',
  'no_price',
  'provider_off',
  'no_key',
  'provider_down',
  'pair_down',
]);

/** What a task can ask of a pair, by the names of `modelCapabilitiesSchema`. */
export const modelNeedSchema = z.enum([
  'tools',
  'structured_output',
  'images',
  'context_tokens',
  'effort_levels',
  'embeddings',
]);

export const modelUseSchema = z.strictObject({
  task: modelTaskSchema,
  /** The place of the pair on the active route, the first one 0. */
  place: z.int().nonnegative(),
  /** What the task needs and the model does not offer: the route passes over it. */
  missing: z.array(modelNeedSchema),
});

export const modelEntrySchema = z.strictObject({
  id: idSchema,
  provider: z.string(),
  provider_name: z.string(),
  /** The provider's own id of the model. */
  model: z.string(),
  tier: modelTierSchema,
  capabilities: modelCapabilitiesSchema,
  /** Those that hold today. */
  prices: z.array(tokenPriceSchema),
  /** False: no call is made, because what it would cost is not known. */
  has_price: z.boolean(),
  /** The platform's active routes that name it. */
  used_by: z.array(modelUseSchema),
  added_at: timestampSchema,
  changed_at: timestampSchema,
});

/** One pair of a route, as the screens show it. */
export const routePairSchema = z.strictObject({
  place: z.int().nonnegative(),
  provider: z.string(),
  provider_name: z.string(),
  model: z.string(),
  /** Null for a model that is not among the entries. */
  tier: modelTierSchema.nullable(),
  settings: z.strictObject({
    effort: effortSchema.nullable(),
    max_output_tokens: z.int().positive().nullable(),
  }),
  /** Null: it would serve a call now. */
  skipped: pairSkipSchema.nullable(),
  missing: z.array(modelNeedSchema),
});

/** A condition of a route of the kind `rule`. All that `when` names has to hold (22 section 16.4). */
export const routeRuleSchema = z.strictObject({
  when: z
    .strictObject({
      input_tokens_from: z.int().nonnegative(),
      input_tokens_below: z.int().positive(),
      has_images: z.boolean(),
      languages: z.array(z.string().min(2)).min(1),
      plans: z.array(z.string().min(1)).min(1),
      budget_left_below: z.number().min(0).max(1),
      attempt_from: z.int().positive(),
    })
    .partial(),
  /** The place of the pair to use. */
  pair: z.int().nonnegative(),
});

/** Names one version of a route. The groups `evaluation` and `price` use it too. */
export const routeVersionRefSchema = z.strictObject({
  id: idSchema,
  task: modelTaskSchema,
  /** Null: the platform's route. */
  org_id: idSchema.nullable(),
  version: z.int().positive(),
});

/** The finished run of the evaluation suite that a version stands on (26 section 7.4). */
export const routeGateSchema = z.strictObject({
  eval_run_id: idSchema,
  passed: z.boolean().nullable(),
  score: z.number().nullable(),
  baseline_score: z.number().nullable(),
  cases: z.int().nonnegative(),
  must_pass_failures: z.int().nonnegative(),
  finished_at: timestampSchema.nullable(),
});

/** A shadow run in short. `model.shadow_get` has all of it. */
export const shadowRunRefSchema = z.strictObject({
  id: idSchema,
  candidate_route_id: idSchema.nullable(),
  candidate_version: z.int().positive().nullable(),
  started_at: timestampSchema,
  ends_at: timestampSchema,
  /** Null: it runs. */
  ended_at: timestampSchema.nullable(),
  sampled: z.int().nonnegative(),
  graded: z.int().nonnegative(),
  verdict: z.enum(['won', 'tied', 'lost', 'too_few']),
});

export const routeVersionSchema = routeVersionRefSchema.extend({
  /** `earlier`: it is neither active nor a draft. A rollback makes one active again. */
  state: z.enum(['active', 'draft', 'earlier']),
  kind: routeKindSchema,
  pairs: z.array(routePairSchema),
  rules: z.array(routeRuleSchema),
  deadline_ms: z.int().positive(),
  retries: z.int().nonnegative(),
  /** True until a version is promoted on evidence (22 section 16.4), which the owner's override is not. */
  is_starting_guess: z.boolean(),
  /** Every pair is of one provider: nothing takes over while it is down (22 section 16.6). */
  has_one_provider: z.boolean(),
  /** The run it was promoted on. Null for a starting route and for a draft. */
  gate: routeGateSchema.nullable(),
  /** The owner's reason for doing without a passing run: the route is shown as "not evaluated". */
  override: z
    .strictObject({
      reason: z.string(),
      by: z.string().nullable(),
      /** True once each of its pairs passed the whole suite after all: the mark goes. */
      is_evaluated_since: z.boolean(),
    })
    .nullable(),
  /** The last shadow run it was the candidate of. */
  shadow: shadowRunRefSchema.nullable(),
  /** Null: it came with the platform. */
  changed_by: z.string().nullable(),
  note: z.string(),
  created_at: timestampSchema,
  activated_at: timestampSchema.nullable(),
  /** When `model.route_set` made it active. A changed deadline takes it over. Null: it was never promoted. */
  promoted_at: timestampSchema.nullable(),
  /** An active version is on watch for 28 days after its promotion (16 section 11). Null for any other. */
  watched_until: timestampSchema.nullable(),
  /** The version that a rollback returns to. Null where none served before it, and for one that is not active. */
  rolls_back_to: z.int().positive().nullable(),
  /** That it was rolled back, until it serves again. */
  rolled_back: z
    .strictObject({
      at: timestampSchema,
      by: z.string().nullable(),
      reason: z.string(),
      /** The version that served again. Null: the platform's route did, in place of an organization's own. */
      to_version: z.int().positive().nullable(),
    })
    .nullable(),
});

export const routeChangeSchema = z.strictObject({
  what: z.enum(['kind', 'pair', 'rules', 'deadline_ms', 'retries']),
  /** The place of the pair. Null for anything else. */
  place: z.int().nonnegative().nullable(),
  /** Null: there was none. */
  before: z.string().nullable(),
  after: z.string().nullable(),
});

const historyItemSchema = routeVersionSchema.extend({
  /**
   * What `changes` compares it with: the version that served before it, for a draft the one that serves now, or
   * the older of two that were asked for.
   */
  compared_with: z.int().positive().nullable(),
  changes: z.array(routeChangeSchema),
});

/** What the design fixes for a task (22 sections 16.3 and 16.6). */
export const modelTaskFactsSchema = z.strictObject({
  task: modelTaskSchema,
  does: z.string(),
  /** Who makes the call: agent types, and parts of the platform that are no agent. */
  used_by: z.array(z.string()),
  needs: z.array(modelNeedSchema),
  /** What else the design asks of a pair, in words. */
  needs_also: z.string().nullable(),
  provider_rule: z
    .enum(['other_than_the_writers_where_two_are_set_up', 'always_other_than_the_writers'])
    .nullable(),
  /** What follows when the tries on a pair are used up. The rule for each error is that of 22 section 16.6. */
  fallback: z.enum(['next_pair', 'other_provider_only', 'none']),
  when_none_answers: z.string().nullable(),
});

export const modelTaskEntrySchema = modelTaskFactsSchema.extend({
  /** The platform's active route, with the deadline and the tries. Null: none, and the task waits as "no model". */
  route: routeVersionSchema.nullable(),
  /** False: every pair is skipped, so the runs of the task wait with the reason "no model". */
  is_served: z.boolean(),
  /** The versions that are kept as drafts. */
  drafts: z.array(z.int().positive()),
  /** The shadow run of the task that is on. */
  shadow: shadowRunRefSchema.nullable(),
  /** How many organizations were given a route of their own. */
  own_routes: z.int().nonnegative(),
  last_24_hours: z.strictObject({
    calls: z.int().nonnegative(),
    cost_micros: microsSchema,
    /** Calls that a pair answered in the place of one that had failed or was marked down. */
    fallbacks: z.int().nonnegative(),
  }),
});

/** How work turned out: `count` of `of` (22 section 16.8). A task without a signal of its own has none. */
const taskSignalSchema = z.strictObject({
  signal: z.enum([
    /** Drafts that the Reviewer sent back. */
    'sent_back',
    /** Drafts that a person changed. */
    'rewritten',
    /** Texts that the Reviewer passed and a person sent back. */
    'found_after',
    'disagreed',
    'approved_anyway',
    /** Texts that the second reader let out and that were taken down after. */
    'taken_down',
    'not_run',
    'corrected',
    'dismissed',
    'disputed',
    'changed',
    /** Posts that the Operator reported as made and the live checks did not find. */
    'not_there',
  ]),
  count: z.int().nonnegative(),
  of: z.int().nonnegative(),
  /** Of `rewritten`: how far the person's final text is from the draft, from 0, the same, to 1, over all of them. */
  mean_distance: z.number().min(0).max(1).nullable(),
});

/** What is watched for a pair (22 section 16.8). */
const pairNumbersSchema = z.strictObject({
  /** Its place on this version. Null for a pair that served in the time and is not on it. */
  place: z.int().nonnegative().nullable(),
  provider: z.string(),
  model: z.string(),
  tier: modelTierSchema.nullable(),
  /** Every try, also the failed ones. */
  calls: z.int().nonnegative(),
  answered: z.int().nonnegative(),
  /** Its part of the answers of the task, from 0 to 1. Null when there were none. */
  share: z.number().nullable(),
  cost_micros: microsSchema,
  cost_per_answer_micros: microsSchema.nullable(),
  median_ms: z.int().nonnegative().nullable(),
  slowest_twentieth_ms: z.int().nonnegative().nullable(),
  /** How many tries failed, by the kind of error. */
  failures: z.record(z.string(), z.int().positive()),
  /** How often it took over from a pair that had failed or was marked down. */
  fallbacks: z.int().nonnegative(),
  /** Its last whole run of the suite of the task. */
  evaluation: routeGateSchema.nullable(),
  /** Of the work that is known to have come of its answers. */
  signals: z.array(taskSignalSchema),
});

const routeProblemSchema = z.strictObject({
  /** The place of the pair. Null for the route as a whole. */
  place: z.int().nonnegative().nullable(),
  /** True: a route with this problem cannot be made active. */
  refuses: z.boolean(),
  why: z.string(),
});

/** What still stands between a version and `model.route_set` (26 section 7.4). */
export const promotionSchema = z.strictObject({
  is_met: z.boolean(),
  missing: z.array(
    z.strictObject({
      place: z.int().nonnegative(),
      provider: z.string(),
      model: z.string(),
      /** What to do next: a run of the suite, or a shadow run beside the live version. */
      needs: z.enum(['evaluation', 'shadow_run']),
      why: z.string(),
      /** False: a case that must pass did not, or was never run, and the owner's reason does not stand in for it. */
      can_be_overridden: z.boolean(),
      /** The last whole run of the suite for this pair. Null: there is none. */
      eval_run_id: idSchema.nullable(),
    }),
  ),
});

/** A pair as a person or an agent writes it. */
const pairInputSchema = z
  .strictObject({
    provider: aiProviderKeySchema,
    /** A route names a model by its tier. The newest model of the tier that can do the task is taken. */
    tier: modelTierSchema.optional(),
    /** In place of the tier: the provider's own id of one model. */
    model: z.string().min(1).optional(),
    /** As an answer has them. Null or left out: as the task has it. */
    settings: z
      .strictObject({
        effort: effortSchema.nullable(),
        max_output_tokens: z.int().positive().nullable(),
      })
      .partial()
      .optional(),
  })
  .refine((pair) => (pair.tier === undefined) !== (pair.model === undefined), {
    message: 'Name a tier or a model, and not both',
    path: ['tier'],
  });

const ruleInputSchema = routeRuleSchema.refine(({ when }) => Object.keys(when).length > 0, {
  message: 'A rule names at least one condition',
  path: ['when'],
});

/** What a call was like, never what it said (18b section 5.10). */
const shadowRequestSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  org_id: idSchema.nullable(),
  org_name: z.string().nullable(),
  input_tokens: z.int().nonnegative().nullable(),
  output_tokens: z.int().nonnegative().nullable(),
  /** Whose answer was the better one. Null: it was not graded yet. */
  better: z.enum(['candidate', 'live', 'same']).nullable(),
  /** How the call of the candidate ended: `ok`, or the kind of error. Null: it was not asked yet. */
  candidate_outcome: z.string().nullable(),
  /** The candidate's less the live call's. */
  cost_difference_micros: microsSchema.nullable(),
  ms_difference: z.int().nullable(),
});

/** One side of a shadow run, over the same requests as the other. */
const shadowSideSchema = z.strictObject({
  cost_per_call_micros: microsSchema.nullable(),
  median_ms: z.int().nonnegative().nullable(),
  /** Nine calls in ten took no longer. */
  nine_in_ten_ms: z.int().nonnegative().nullable(),
  /** How many took longer than the deadline of the candidate. */
  late: z.int().nonnegative(),
});

/** A shadow run with its comparison so far. `playbook.shadow_start` makes them too. */
export const shadowRunSchema = z.strictObject({
  id: idSchema,
  task: modelTaskSchema,
  is_running: z.boolean(),
  candidate: z.strictObject({
    kind: z.enum(['route', 'instruction', 'playbook']),
    /** The id of the version that is tried. */
    id: idSchema,
    /** Of a route. */
    route: routeVersionSchema.nullable(),
  }),
  /** The route that serves beside it. */
  live: routeVersionSchema.nullable(),
  /** The part of the live calls that is taken, from 0 to 1. */
  live_share: z.number().positive().max(1),
  cost_ceiling_micros: microsSchema,
  /** On the candidate's calls and on the grading. */
  spent_micros: microsSchema,
  started_at: timestampSchema,
  started_by: z.string().nullable(),
  ends_at: timestampSchema,
  ended_at: timestampSchema.nullable(),
  how_ended: z.enum(['end_date', 'cost_ceiling', 'by_hand']).nullable(),
  ended_by: z.string().nullable(),
  comparison: z.strictObject({
    sampled: z.int().nonnegative(),
    graded: z.int().nonnegative(),
    /** Of the candidate. */
    wins: z.int().nonnegative(),
    ties: z.int().nonnegative(),
    losses: z.int().nonnegative(),
    /** The candidate's part of the calls that were no tie, with a range of 95%. */
    win_share: z.strictObject({ value: z.number(), low: z.number(), high: z.number() }).nullable(),
    verdict: z.enum(['won', 'tied', 'lost', 'too_few']),
    /** How many more graded requests it takes before the result is read. */
    still_needed: z.int().nonnegative(),
    live: shadowSideSchema,
    candidate: shadowSideSchema,
    cost_difference_micros: microsSchema.nullable(),
    ms_difference: z.int().nullable(),
  }),
  by_day: z.array(z.strictObject({ day: dateSchema, sampled: z.int().nonnegative() })),
  /** The newest first. */
  requests: z.array(shadowRequestSchema),
  /** Those where one answer was better, by the difference in cost and in time. */
  differed_most: z.array(shadowRequestSchema),
  /** Of a route that is not active. */
  promotion: promotionSchema.nullable(),
});

/** The organization whose own route it is. Left out: the platform's. */
const ownRouteOf = { org_id: idSchema.optional() };
const showsRoute = { result: { screen: 'AdminRoutes', params: { task: 'input.task' } } } as const;
const showsShadow = {
  result: { screen: 'AdminEvaluations', params: { task: 'data.task', shadow: 'data.id' } },
} as const;

export default adminContracts('model', {
  'model.list': operation({
    input: z.strictObject({
      provider: aiProviderKeySchema.optional(),
      tier: modelTierSchema.optional(),
    }),
    /** By provider, and of each the most capable first. */
    output: z.strictObject({ models: z.array(modelEntrySchema) }),
  }),

  'model.save': operation({
    input: z.strictObject({
      provider: aiProviderKeySchema,
      /** The provider's own id of the model. One that is there already is changed. */
      model: z.string().trim().min(1).max(200),
      tier: modelTierSchema,
      capabilities: modelCapabilitiesSchema,
    }),
    output: modelEntrySchema,
  }),

  'model.task_list': operation({
    input: z.strictObject({
      show: z.enum(['most_used', 'all', 'starting_guess', 'tuned', 'in_shadow']).default('all'),
      /** Left out: nine for `most_used`, and all of them for the others. */
      limit: z.int().min(1).max(100).optional(),
    }),
    output: z.strictObject({
      /** The most used in the last 24 hours first. */
      tasks: z.array(modelTaskEntrySchema),
      /** How many each filter shows. */
      counts: z.strictObject({
        all: z.int().nonnegative(),
        starting_guess: z.int().nonnegative(),
        tuned: z.int().nonnegative(),
        in_shadow: z.int().nonnegative(),
      }),
    }),
    show: { result: { screen: 'AdminRoutes', params: { show: 'input.show' } } },
  }),

  'model.task_update': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      ...ownRouteOf,
      /** Between a tenth of a second and ten minutes. */
      deadline_ms: z.int().min(100).max(600_000).optional(),
      /** How often a call is tried again on the same pair. */
      retries: z.int().min(0).max(5).optional(),
      /** Why. The history shows it. */
      note: typedReasonSchema,
    }),
    /** The new version of the route, which serves from now on with the same pairs. */
    output: routeVersionSchema,
    show: showsRoute,
  }),

  'model.route_get': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      ...ownRouteOf,
      /** Left out: the active one. */
      version: z.int().positive().optional(),
    }),
    output: z.strictObject({
      task: modelTaskFactsSchema,
      route: routeVersionSchema,
      /** The version that serves. Null: none does. */
      active_version: z.int().positive().nullable(),
      drafts: z.array(z.int().positive()),
      /** The shadow run of the task that is on. It is always beside the platform's route. */
      shadow: shadowRunRefSchema.nullable(),
      /** What stands against it, and what to know about it. */
      problems: z.array(routeProblemSchema),
      /** Of the last 7 days. */
      numbers: z.array(pairNumbersSchema),
      /** Of all the work of the task, also where the record does not say which pair did it. */
      signals: z.array(taskSignalSchema),
      /** What `model.route_set` would ask of this version. Null for the active one. */
      promotion: promotionSchema.nullable(),
    }),
    show: showsRoute,
  }),

  'model.route_history': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: the versions of every task. */
      task: modelTaskSchema.optional(),
      ...ownRouteOf,
      /** Two versions of the task to put side by side. It goes with `task`. */
      versions: z.tuple([z.int().positive(), z.int().positive()]).optional(),
      /** Only versions that serve and were promoted in the last 28 days. */
      on_watch: z.boolean().default(false),
    }),
    output: pageOf(historyItemSchema),
    show: showsRoute,
  }),

  'model.route_draft_save': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      ...ownRouteOf,
      /** A draft to change. Left out: a new version. One that a shadow run has tried is not changed any more. */
      version: z.int().positive().optional(),
      kind: routeKindSchema.default('fixed'),
      /** In order: the first is used, the next when it fails. */
      pairs: z.array(pairInputSchema).min(1).max(10),
      /** For the kind `rule`: the first that holds wins, and the first pair is the default. */
      rules: z.array(ruleInputSchema).max(20).default([]),
      /** Left out: as the version has it that serves, for a first own route the platform's. */
      deadline_ms: z.int().min(100).max(600_000).optional(),
      retries: z.int().min(0).max(5).optional(),
      /** What it changes and why. The history shows it. */
      note: typedReasonSchema,
    }),
    /** The draft, which serves nothing, with what to know about it. */
    output: routeVersionSchema.extend({
      problems: z.array(routeProblemSchema),
      promotion: promotionSchema,
    }),
    show: { result: { screen: 'AdminRoutes', params: { task: 'input.task', version: 'data.version' } } },
  }),

  'model.route_set': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      ...ownRouteOf,
      version: z.int().positive(),
      /** The passing run it stands on. Left out: the last whole run for each pair is looked up. */
      eval_run_id: idSchema.optional(),
      /** Only the owner: why it is made active without the gate. A case that must pass has no override. */
      override_reason: typedReasonSchema.optional(),
    }),
    output: z.strictObject({
      route: routeVersionSchema,
      /** The version whose place it took. */
      replaced: routeVersionRefSchema.nullable(),
      /** The shadow run that ended, because the route it was held against serves no more. */
      ended_shadow_run_id: idSchema.nullable(),
    }),
    show: showsRoute,
  }),

  'model.route_rollback': operation({
    input: z.strictObject({ task: modelTaskSchema, ...ownRouteOf, reason: typedReasonSchema }),
    output: z.strictObject({
      /** Null: the first own route of an organization went, and the platform's serves it again. */
      route: routeVersionSchema.nullable(),
      replaced: routeVersionRefSchema,
      ended_shadow_run_id: idSchema.nullable(),
    }),
    show: showsRoute,
  }),

  'model.shadow_start': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      /** A draft of the platform's route. One of this and `instruction_version_id` is given. */
      version: z.int().positive().optional(),
      /** A version of a platform layer that does not serve yet: the base of a role needs one (16 section 11.3). */
      instruction_version_id: idSchema.optional(),
      /** The part of the live calls to take. */
      live_share: z.number().min(0.001).max(1).default(0.2),
      /** It ends when it has spent this much of the platform's own budget. */
      cost_ceiling_micros: z.int().positive(),
      /** It ends after so many days (16 section 11.3). */
      days: z.int().min(1).max(7).default(7),
    }),
    output: shadowRunSchema,
    show: showsShadow,
  }),

  'model.shadow_stop': operation({
    input: z.strictObject({ shadow_run_id: idSchema }),
    output: shadowRunSchema,
    show: showsShadow,
  }),

  'model.shadow_get': operation({
    input: z.strictObject({
      shadow_run_id: idSchema.optional(),
      /** In place of the id: the last shadow run of a task. */
      task: modelTaskSchema.optional(),
      /** How many of the requests to list. The comparison is over all of them. */
      requests: z.int().min(1).max(500).default(200),
    }),
    output: shadowRunSchema,
    show: showsShadow,
  }),
});
