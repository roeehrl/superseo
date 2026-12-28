/** Routes: which pairs serve a task, in which order, and which of them a call starts on. 22 section 16.4. */
import { type ModelNeed, type ModelTaskKey, modelTask } from '@superseo/api-contract/manifest/model-tasks';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { hasPrice, type PriceRow } from './prices.ts';
import { type Effort, efforts, type ModelCapabilities } from './provider.ts';

export const pairSchema = z.strictObject({
  provider: z.string().min(1),
  model: z.string().min(1),
  settings: z
    .strictObject({ effort: z.enum(efforts).optional(), max_output_tokens: z.int().positive().optional() })
    .default({}),
});
export type Pair = z.infer<typeof pairSchema>;

/** One condition of a route of the kind `rule`. All that `when` names has to hold. */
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
    .partial()
    .refine((when) => Object.keys(when).length > 0, 'A rule names at least one condition'),
  /** The place of the pair in the route's list, the first one 0. */
  pair: z.int().nonnegative(),
});
export type RouteRule = z.infer<typeof routeRuleSchema>;

export interface Route {
  id: string;
  task: ModelTaskKey;
  /** Null for the platform's route. */
  org_id: string | null;
  version: number;
  kind: 'fixed' | 'rule' | 'decision';
  pairs: Pair[];
  rules: RouteRule[];
  deadline_ms: number;
  retries: number;
}

export interface KnownModel {
  provider: string;
  model: string;
  tier: string;
  providerEnabled: boolean;
  /** When its provider last passed a check. Null where the last one failed or none was made. */
  checkedAt: Date | null;
  capabilities: ModelCapabilities;
  prices: PriceRow[];
}

export const pairKey = (pair: { provider: string; model: string }) => `${pair.provider}/${pair.model}`;
export type KnownModels = ReadonlyMap<string, KnownModel>;

const capabilitiesSchema = z.object({
  tools: z.boolean().default(false),
  strict_tools: z.boolean().default(false),
  structured_output: z.boolean().default(false),
  images: z.boolean().default(false),
  prompt_cache: z.boolean().default(false),
  context_tokens: z.int().positive(),
  max_output_tokens: z.int().nonnegative().default(0),
  effort_levels: z.array(z.string()).default([]),
  embeddings: z.boolean().default(false),
  batch: z.boolean().default(false),
});

/** The column `models.capabilities`. */
export function capabilitiesFrom(stored: unknown): ModelCapabilities {
  const read = capabilitiesSchema.parse(stored);
  return {
    tools: read.tools,
    strictTools: read.strict_tools,
    structuredOutput: read.structured_output,
    images: read.images,
    promptCache: read.prompt_cache,
    contextTokens: read.context_tokens,
    maxOutputTokens: read.max_output_tokens,
    effortLevels: read.effort_levels.filter((level): level is Effort => efforts.includes(level as Effort)),
    embeddings: read.embeddings,
    batch: read.batch,
  };
}

export function capabilitiesTo(capabilities: ModelCapabilities): z.input<typeof capabilitiesSchema> {
  return {
    tools: capabilities.tools,
    strict_tools: capabilities.strictTools,
    structured_output: capabilities.structuredOutput,
    images: capabilities.images,
    prompt_cache: capabilities.promptCache,
    context_tokens: capabilities.contextTokens,
    max_output_tokens: capabilities.maxOutputTokens,
    effort_levels: [...capabilities.effortLevels],
    embeddings: capabilities.embeddings,
    batch: capabilities.batch,
  };
}

/** Every model of the platform with its prices. */
export async function loadModels(trx: Trx): Promise<KnownModels> {
  const models = await trx
    .selectFrom('models')
    .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
    .select([
      'models.id',
      'models.key',
      'models.tier',
      'models.capabilities',
      'ai_providers.key as provider',
      'ai_providers.is_enabled',
      'ai_providers.checked_at',
      'ai_providers.check_ok',
    ])
    .execute();
  const prices = await trx
    .selectFrom('prices')
    .select([
      'model_id',
      'token_kind',
      'is_batch',
      'starts_on',
      'from_input_tokens',
      'price_per_million_micros',
    ])
    .where('replaced_at', 'is', null)
    .execute();
  return new Map(
    models.map((row) => [
      pairKey({ provider: row.provider, model: row.key }),
      {
        provider: row.provider,
        model: row.key,
        tier: row.tier,
        providerEnabled: row.is_enabled,
        checkedAt: row.check_ok ? row.checked_at : null,
        capabilities: capabilitiesFrom(row.capabilities),
        prices: prices.filter((price) => price.model_id === row.id),
      },
    ]),
  );
}

const columns = [
  'id',
  'task',
  'org_id',
  'version',
  'kind',
  'pairs',
  'rules',
  'deadline_ms',
  'retries',
] as const;

function readRoute(row: {
  id: string;
  task: string;
  org_id: string | null;
  version: number;
  kind: string;
  pairs: unknown;
  rules: unknown;
  deadline_ms: number;
  retries: number;
}): Route {
  return {
    ...row,
    task: row.task as ModelTaskKey,
    kind: row.kind as Route['kind'],
    pairs: z.array(pairSchema).parse(row.pairs),
    rules: z.array(routeRuleSchema).parse(row.rules),
  };
}

/** The active route of a task: the organization's own where it was given one, and else the platform's. */
export async function loadRoute(trx: Trx, task: ModelTaskKey, orgId: string | null): Promise<Route | null> {
  const rows = await trx
    .selectFrom('model_routes')
    .select(columns)
    .where('task', '=', task)
    .where('active', '=', true)
    .where((row) =>
      orgId === null
        ? row('org_id', 'is', null)
        : row.or([row('org_id', 'is', null), row('org_id', '=', orgId)]),
    )
    .execute();
  const row = rows.find((one) => one.org_id !== null) ?? rows[0];
  return row === undefined ? null : readRoute(row);
}

export async function loadRouteById(trx: Trx, id: string): Promise<Route | null> {
  const row = await trx.selectFrom('model_routes').select(columns).where('id', '=', id).executeTakeFirst();
  return row === undefined ? null : readRoute(row);
}

/** `planner.plan` and the readers of whole repositories. No model of the first three tiers has less. */
const largeContext = 200_000;

const covers: Readonly<Record<ModelNeed, (can: ModelCapabilities) => boolean>> = {
  tools: (can) => can.tools,
  structuredOutput: (can) => can.structuredOutput,
  images: (can) => can.images,
  contextTokens: (can) => can.contextTokens >= largeContext,
  effortLevels: (can) => can.effortLevels.includes('high'),
  embeddings: (can) => can.embeddings,
};

/** What a task needs and the model does not offer. */
export function missingNeeds(task: ModelTaskKey, can: ModelCapabilities): ModelNeed[] {
  return modelTask(task).needs.filter((need) => !covers[need](can));
}

export interface RouteProblem {
  /** The pair it is about, or null for the route as a whole. */
  pair: number | null;
  /** A route with one of these cannot be saved. Any other is a warning beside it. */
  refuses: boolean;
  why: string;
}

/** What is wrong with a route, for `model.route_draft_save` and `model.route_set`. */
export function checkRoute(
  route: Pick<Route, 'task' | 'kind' | 'pairs' | 'rules'>,
  models: KnownModels,
  day: string,
): RouteProblem[] {
  const problems: RouteProblem[] = [];
  const refuse = (pair: number | null, why: string) => problems.push({ pair, refuses: true, why });
  const warn = (pair: number | null, why: string) => problems.push({ pair, refuses: false, why });
  if (route.pairs.length === 0) refuse(null, 'A route names at least one pair');
  route.pairs.forEach((pair, index) => {
    const model = models.get(pairKey(pair));
    if (model === undefined) {
      refuse(index, `${pairKey(pair)} is not among the models of the platform`);
      return;
    }
    if (!hasPrice(model.prices, day, model.capabilities.embeddings)) {
      refuse(index, `${pairKey(pair)} has no price, and no call is made at an unknown price`);
    }
    const missing = missingNeeds(route.task, model.capabilities);
    if (missing.length > 0) {
      const why = `${pairKey(pair)} does not offer what the task needs: ${missing.join(', ')}`;
      if (index === 0) refuse(index, why);
      else warn(index, `${why}. It is passed over`);
    }
    if (!model.providerEnabled) warn(index, `${pair.provider} is switched off. The pair is passed over`);
  });
  const providers = new Set(route.pairs.map((pair) => pair.provider));
  if (modelTask(route.task).provider_rule === 'always_other_than_the_writers') {
    if (providers.size === 1)
      refuse(null, 'This task needs pairs of two providers: it never runs on the writer’s');
  } else if (route.task === 'embed.text') {
    if (route.pairs.length > 1)
      refuse(null, 'Vectors of two models cannot be compared, so this task has one pair');
  } else if (providers.size === 1) {
    warn(null, 'One provider only: nothing takes over while it is down');
  }
  if (route.kind !== 'rule' && route.rules.length > 0)
    refuse(null, 'Only a route of the kind rule has rules');
  if (route.kind === 'decision' && route.task === 'decide.route') {
    refuse(null, 'The task that picks a pair cannot itself be routed by a decision');
  }
  for (const rule of route.rules) {
    if (rule.pair >= route.pairs.length)
      refuse(null, `A rule names the pair ${rule.pair}, which is not there`);
  }
  return problems;
}

/** What a rule may look at. */
export interface RouteFacts {
  inputTokens: number;
  hasImages: boolean;
  language: string | null;
  plan: string | null;
  /** From 0 to 1. Null without a budget. */
  budgetLeft: number | null;
  attempt: number;
}

export function ruleHolds({ when }: RouteRule, facts: RouteFacts): boolean {
  const language = facts.language?.toLowerCase().split('-')[0];
  return (
    (when.input_tokens_from === undefined || facts.inputTokens >= when.input_tokens_from) &&
    (when.input_tokens_below === undefined || facts.inputTokens < when.input_tokens_below) &&
    (when.has_images === undefined || facts.hasImages === when.has_images) &&
    (when.languages === undefined ||
      (language !== undefined &&
        when.languages.some((one) => one.toLowerCase().split('-')[0] === language))) &&
    (when.plans === undefined || (facts.plan !== null && when.plans.includes(facts.plan))) &&
    (when.budget_left_below === undefined ||
      (facts.budgetLeft !== null && facts.budgetLeft < when.budget_left_below)) &&
    (when.attempt_from === undefined || facts.attempt >= when.attempt_from)
  );
}

/** The place of the pair the rules name. The first pair is the default. */
export function pairByRules(route: Pick<Route, 'rules'>, facts: RouteFacts): number {
  return route.rules.find((rule) => ruleHolds(rule, facts))?.pair ?? 0;
}
