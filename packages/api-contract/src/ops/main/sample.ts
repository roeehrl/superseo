/**
 * `sample` of the main registry: the prompt set, the rounds that ask it, what the answers named and cited, and the
 * tracked search queries. Chapter 10 sections 4, 5 and 7, chapter 09 section 7, chapter 15 section 8, chapter 21
 * section 18.
 */
import { z } from 'zod';
import { promptStateSchema } from '../../manifest/machines/prompt.ts';
import { promptSetStateSchema } from '../../manifest/machines/prompt_set.ts';
import { sampleStateSchema } from '../../manifest/machines/sample.ts';
import { sampleRoundStateSchema } from '../../manifest/machines/sample_round.ts';
import { answerEngineSchema, answerSampling, sampleKinds } from '../../manifest/metrics.ts';
import { taskKindSchema } from '../../manifest/task-kinds.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { rowsFileSchema, rowsFormatSchema } from './file.ts';
import { changeSchema } from './metric.ts';

const count = z.int().nonnegative();

export const promptKindSchema = z.enum([
  'best_of',
  'alternative',
  'comparison',
  'how_to',
  'problem',
  'feature',
  'fit',
  'brand',
]);
export type PromptKind = z.infer<typeof promptKindSchema>;

/** Where a prompt came from: the table of chapter 10 section 5.1. */
export const promptOriginSchema = z.enum([
  'search_query',
  'bing_grounding',
  'ai_query_group',
  'engine_search',
  'customer_words',
  'community_question',
  'named_product',
  'person',
]);

/** Which people the answers are for. Answers of two countries are never in one figure. */
export const sampleSettingSchema = z.strictObject({
  /** Two letters, as in US. */
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  /** As in en, or pt-BR. */
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}(-[A-Z]{2})?$/),
});
const shownSettingSchema = z.strictObject({
  country: z.string().nullable(),
  language: z.string().nullable(),
});

const weekdaySchema = z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
/** 2 is the usual number, and 3 or 4 is for a share near the middle (chapter 10 section 7.3). */
const runsSchema = z.int().min(1).max(4);

export const pacingSchema = z.strictObject({
  conversations_per_account_per_hour: z.int().min(1).max(answerSampling.conversations_per_account_per_hour),
  hours_between_runs_of_a_prompt: z.int().min(answerSampling.hours_between_runs_of_a_prompt).max(24),
});

const promptRunsSchema = z
  .array(z.strictObject({ prompt_id: idSchema, runs: runsSchema }))
  .max(answerSampling.prompts_per_product_max);

/**
 * The window that a share covers: the last four closed rounds, the four before them, or six windows of four. Two
 * days in one text, such as `2026-12-15_2027-01-11`, take the rounds that opened between them, both included. It is
 * written as `metric.query` takes it, so one window goes to both.
 */
export const sampleWindowSchema = z.union([
  z.enum(['28d', 'prev', '6w']),
  z.string().regex(/^\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d$/, { error: 'Two days, as 2026-12-15_2027-01-11' }),
]);
/** `setting`: left out, that of the newest version of the prompt set. */
const ofProduct = { product_id: idSchema, setting: sampleSettingSchema.optional() };
const askedWindow = { window: sampleWindowSchema.default('28d') };

/** What was read, with where it came from. No round of it is closed: the days are null. */
export const readWindowSchema = z.strictObject({
  from: dateSchema.nullable(),
  to: dateSchema.nullable(),
  round_ids: z.array(idSchema),
  source: z.literal('sampled_answers'),
  /** The last day of which an answer is in it. */
  last_day: dateSchema.nullable(),
  /** The level of every range. */
  level: z.literal(answerSampling.range_level),
});

/** A count out of the answers, with its range where there are enough of them. */
export const answerShareSchema = z.strictObject({
  /** The answers that were read. Runs that failed or are not read yet are not among them. */
  answers: count,
  named: count,
  named_first: count,
  failed: count,
  /** Read, and nobody can say yet whether they name the product. They are not in `answers`. */
  not_read: count,
  /** Those of `answers` whose names the reader has not listed yet: nobody knows who is named first in them. */
  names_not_read: count,
  /** From 0 to 1, as every share of `metric.query`, and so are both ends of its range. Null: too few answers. */
  value: z.number().nullable(),
  low: z.number().nullable(),
  high: z.number().nullable(),
  thin: z.boolean(),
});

export const engineShareSchema = answerShareSchema.extend({
  engine: z.string(),
  name: z.string(),
  interface: z.enum(['consumer', 'api']),
  /** Whether it counts in the figure across the assistants. */
  pooled: z.boolean(),
  /** How many of the answers came with a search. */
  searched: count,
  /** The engine has had a new model since this day, and only the answers after it are counted. */
  new_model_since: dateSchema.nullable(),
});

const namedCountSchema = z.strictObject({
  named_product_id: idSchema,
  name: z.string(),
  is_ours: z.boolean(),
  named: count,
  named_first: count,
});

export const promptSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  text: z.string(),
  /** What is wanted, shared by the wordings of one need. */
  need: z.string(),
  kind: promptKindSchema,
  /** One of the origins that `sample.prompt_add` takes. */
  origin: z.string(),
  origin_ref: z.string().nullable(),
  state: promptStateSchema,
  /**
   * False for a pilot, a prompt that is asked no more and one that names the product: it is not in the headline. A
   * prompt that was retired in the next version stays in it until that version is released.
   */
  in_headline: z.boolean(),
  added_by: actorSchema.nullable(),
  added_at: timestampSchema,
  retired_at: timestampSchema.nullable(),
  /** In the version that is asked now. */
  in_released: z.boolean(),
  /** In the version that is being written or waits. Without one: as `in_released`. */
  in_next: z.boolean(),
});

export const promptWithShareSchema = promptSchema.extend({
  share: answerShareSchema,
  previous: answerShareSchema,
  /** Answers that name another product and not this one: what there is to gain. */
  others_only: count,
  /** The products named most, ours left out. */
  others: z.array(namedCountSchema),
  /** One square for each run, by engine. */
  runs: z.array(
    z.strictObject({
      sample_id: idSchema,
      engine: z.string(),
      /** An API reading is a series of its own, and is not in `share` or `others_only`. */
      interface: z.enum(['consumer', 'api']),
      state: z.enum(['named_first', 'named', 'absent', 'failed', 'not_read']),
    }),
  ),
});

/** False: the price of a call to an engine that is read through its API is not known, and is not in the cost. */
const costIsWhole = z.boolean();

const setVersionSchema = z.strictObject({
  id: idSchema,
  version: z.int().positive(),
  state: promptSetStateSchema,
  engines: z.array(z.string()),
  /** The engines of these that are read through their API, as a series of their own. */
  api_engines: z.array(z.string()),
  runs_per_round: z.int().positive(),
  /** The prompts with other runs a round. */
  prompt_runs: z.array(z.strictObject({ prompt_id: idSchema, runs: z.int().positive() })),
  pacing: pacingSchema,
  prompt_count: count,
  /** The day it ends. From that day no round opens with it. */
  ends_on: dateSchema.nullable(),
  created_by: actorSchema.nullable(),
  created_at: timestampSchema,
  release: z.strictObject({
    approval_id: idSchema.nullable(),
    requested_at: timestampSchema.nullable(),
    /** Until then a person may answer, and then the default is taken. Null: nothing was asked. */
    answer_by: timestampSchema.nullable(),
    default_action: z.enum(['release', 'wait']),
    released_at: timestampSchema.nullable(),
    /** Set when nobody answered and it was released by default. */
    defaulted_at: timestampSchema.nullable(),
    can_undo: z.boolean(),
    /** The words with which it was sent back. */
    return_note: z.string().nullable(),
  }),
  /** What one round of it costs. */
  round_cost_micros: microsSchema,
  cost_is_whole: costIsWhole,
});

const promptChangeSchema = z.strictObject({ id: idSchema, text: z.string() });
/** What a version changes in the one before it. */
const setChangesSchema = z.strictObject({
  added: z.array(promptChangeSchema),
  retired: z.array(promptChangeSchema),
  engines_added: z.array(z.string()),
  engines_removed: z.array(z.string()),
  /** The runs, the pacing or the way an engine is read. */
  reading_changed: z.boolean(),
  /** What it adds to the cost of a round. Below zero: it costs less. */
  cost_change_micros: microsSchema,
});

const nextVersionSchema = setVersionSchema.extend({ changes: setChangesSchema });

const engineReadySchema = z.strictObject({
  engine: answerEngineSchema,
  name: z.string(),
  on: z.boolean(),
  interface: z.enum(['consumer', 'api']),
  /** Whether it is read signed in, with an account that is kept for it. */
  needs_account: z.boolean(),
  /** Whether a round that opened now would read it. */
  ready: z.boolean(),
  why_not: z.enum(['no_account', 'account_paused', 'needs_sign_in']).nullable(),
  account_id: idSchema.nullable(),
});

/**
 * `measured`: what its answers have cost until now. `planning_figure`: reading an answer, as the platform plans with
 * it. `price_list`: that, and the engine's own price for a call. `not_known`: that alone, because the engine's price
 * for a call is not known.
 */
const costFrom = z.enum(['measured', 'planning_figure', 'price_list', 'not_known']);
const budgetFitSchema = z.strictObject({
  id: idSchema,
  subject: z.enum(['organization', 'product']),
  period: z.enum(['day', 'month']),
  amount_micros: microsSchema,
  left_micros: microsSchema,
  fits: z.boolean(),
});

export const roundEstimateSchema = z.strictObject({
  prompts: count,
  /** The answers that would be asked for, on the engines that are ready. */
  answers: count,
  cost_micros: microsSchema,
  /** Four rounds. */
  window_cost_micros: microsSchema,
  cost_is_whole: costIsWhole,
  /** How long it takes from the first question to the last, at the pacing of the set. */
  hours: count,
  engines: z.array(
    z.strictObject({
      engine: answerEngineSchema,
      name: z.string(),
      interface: z.enum(['consumer', 'api']),
      answers: count,
      cost_micros: microsSchema,
      cost_from: costFrom,
      ready: z.boolean(),
      why_not: engineReadySchema.shape.why_not,
    }),
  ),
  budgets: z.array(budgetFitSchema),
  /** Whether each of these budgets has room for it. */
  fits: z.boolean(),
});

export const sampleRoundSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  prompt_set_id: idSchema,
  set_version: z.int().positive(),
  setting: shownSettingSchema,
  trigger: z.enum(['schedule', 'person']),
  /** An extra round of one kind of prompt or of one prompt. Both null: the whole set. */
  only_kind: promptKindSchema.nullable(),
  only_prompt: promptChangeSchema.nullable(),
  asked_by: actorSchema.nullable(),
  state: sampleRoundStateSchema,
  /** Why it was skipped or stopped. */
  state_reason: z.string().nullable(),
  opens_at: timestampSchema,
  opened_at: timestampSchema.nullable(),
  closed_at: timestampSchema.nullable(),
  planned: count,
  read: count,
  failed: count,
  estimated_cost_micros: microsSchema,
  cost_micros: microsSchema,
  /** It was ended part-way. */
  is_partial: z.boolean(),
  /** False for an extra round, whose answers never enter the figure of a window. */
  in_headline: z.boolean(),
  /** The scheduled round before it asked another version of the set. */
  set_changed: z.boolean(),
  /** The engines left out, each with its reason. */
  skipped_engines: z.array(z.strictObject({ engine: z.string(), name: z.string(), reason: z.string() })),
});

const roundScope = {
  /** Only the prompts of one kind. */
  kind: promptKindSchema.optional(),
  /** Only one prompt. */
  prompt_id: idSchema.optional(),
};

const scheduleSchema = z.strictObject({
  product_id: idSchema,
  product_paused: z.boolean(),
  /** A round opens on this day at 00:00 UTC. */
  day: weekdaySchema,
  setting: shownSettingSchema.nullable(),
  /** The version whose runs and engines these are. Null: none runs, and they are those of the next one or the last. */
  released_version: z.int().positive().nullable(),
  runs_per_round: z.int().positive(),
  prompt_runs: setVersionSchema.shape.prompt_runs,
  pacing: pacingSchema,
  engines: z.array(engineReadySchema),
  next_round: z.strictObject({
    opens_at: timestampSchema,
    /** The version it would ask. */
    version: z.int().positive().nullable(),
    answers: count,
    cost_micros: microsSchema,
    cost_is_whole: costIsWhole,
    will_open: z.boolean(),
    /** `set_ends`: its release ended, or does before that day. */
    why_not: z
      .enum(['product_archived', 'product_paused', 'not_released', 'set_ends', 'no_account', 'budget'])
      .nullable(),
  }),
  window_cost_micros: microsSchema,
  budgets: z.array(budgetFitSchema),
  /** Runs and engines that count once the next version is released. Null: nothing waits. */
  waits_for_release: z
    .strictObject({
      prompt_set_id: idSchema,
      version: z.int().positive(),
      state: promptSetStateSchema,
      runs_per_round: z.int().positive(),
      prompt_runs: setVersionSchema.shape.prompt_runs,
      engines: z.array(z.string()),
      api_engines: z.array(z.string()),
      round_cost_micros: microsSchema,
      cost_is_whole: costIsWhole,
    })
    .nullable(),
});

/** The version that a change went into. */
const changedVersionSchema = z.strictObject({
  prompt_set_id: idSchema,
  version: z.int().positive(),
  prompt_count: count,
  round_cost_micros: microsSchema,
  cost_is_whole: costIsWhole,
  changes: setChangesSchema,
  /** Its release was asked for and is withdrawn by the change. Ask for it again. */
  withdrew_request: z.boolean(),
});

/** Everything that the yes for a prompt set covers. The collector types no other text. */
export const promptSetPayloadSchema = z.strictObject({
  prompt_set_id: idSchema,
  product_id: idSchema,
  version: z.int().positive(),
  setting: shownSettingSchema,
  prompts: z.array(z.strictObject({ id: idSchema, text: z.string(), runs: z.int().positive() })),
  engines: z.array(
    z.strictObject({
      engine: z.string(),
      interface: z.enum(['consumer', 'api']),
      /** The accounts that read it signed in. */
      accounts: z.array(z.strictObject({ id: idSchema, handle: z.string() })),
    }),
  ),
  runs_per_round: z.int().positive(),
  pacing: pacingSchema,
  ends_on: dateSchema,
  /** Against the version that runs now, or the last one that ran. Null: it is the first. */
  changes_from: z
    .strictObject({
      version: z.int().positive(),
      added: z.array(z.string()),
      retired: z.array(z.string()),
      ends_on: dateSchema.nullable(),
    })
    .nullable(),
});
export type PromptSetPayload = z.infer<typeof promptSetPayloadSchema>;

// --------------------------------------------------------------------------------------- shares with their range

/**
 * What a share may be read as. 10 section 7.2.
 *   ok          it is shown, with its range
 *   incomplete  shown with that word: over a fifth of the cells of the engine are thin
 *   thin        fewer than six answers in each cell: the counts alone
 *   few_needs   fewer than ten needs, so there is no range over them
 *   no_answers  nothing was read
 */
const shareReadSchema = z.enum(['ok', 'incomplete', 'thin', 'few_needs', 'no_answers']);

/** Shares are from 0 to 1. */
const shareFields = {
  /** How many of the `base` answers it is. */
  count,
  base: count,
  value: z.number().nullable(),
  low: z.number().nullable(),
  high: z.number().nullable(),
  state: shareReadSchema,
};
const plainShareSchema = z.strictObject(shareFields);

/** Against as many rounds before, on the prompts that both have. */
const comparedFields = {
  previous: z.number().nullable(),
  previous_count: count.nullable(),
  previous_base: count.nullable(),
  difference: z.number().nullable(),
  difference_low: z.number().nullable(),
  difference_high: z.number().nullable(),
  /** `up` and `down` only where the range of the difference leaves out zero. Null: nothing was compared. */
  change: changeSchema.nullable(),
  /** The kind of the mark between the two, such as `engine_release`, or `no_earlier_data`. */
  not_compared_because: z.string().nullable(),
};

/** How the range was found, so that anyone can find it again. */
const methodSchema = z.strictObject({
  level: z.literal(answerSampling.range_level),
  /** How often the needs were drawn, with replacement. One prompt has a Wilson score interval. */
  draws: z.literal(answerSampling.range_draws),
  seed: z.int(),
});

/**
 * The two ways in which a product comes to be named (18a section 10.4): the engine searches and names what it
 * reads, or it answers from what the model knows.
 */
const mechanismSchema = z.strictObject({
  key: z.enum(['searched_and_cites_us', 'searched_without_us', 'from_memory', 'not_known']),
  /** The part of all the answers that came this way. */
  of_answers: z.number(),
  ...shareFields,
});

export const sampleShareSchema = z.strictObject({
  product_id: idSchema,
  /** The metric of the catalog that it is a value of. */
  metric: z.enum(['answers.named', 'answers.others']),
  unit: z.literal('share'),
  /** The product that is counted. Null as an id: ours. */
  named_product_id: idSchema.nullable(),
  name: z.string(),
  /** Null: across the four assistants, without AI Overviews and without what is read through an API. */
  engine: z.string().nullable(),
  engine_name: z.string().nullable(),
  interface: z.enum(['consumer', 'api']),
  /** What it is a part of, where shares by prompt, need or kind were asked for. */
  prompt_id: idSchema.nullable(),
  need: z.string().nullable(),
  kind: promptKindSchema.nullable(),
  setting: shownSettingSchema.nullable(),
  window: readWindowSchema,
  /** The versions of the prompt set that its rounds asked. More than one: the set changed inside it. */
  set_versions: z.array(z.int().positive()),
  ...shareFields,
  /** The state in one sentence. Null: there is nothing to say. */
  state_text: z.string().nullable(),
  named_first: plainShareSchema,
  failed: count,
  /** Read, and nobody can say yet whether they name the product. They are in no share. */
  not_read: count,
  /**
   * Answers whose names the reader has not listed yet. They tell whether ours is named and nothing else, so they are
   * in no share of another product and not in `named_first`.
   */
  names_not_read: count,
  prompts: count,
  needs: count,
  /** Cells of one prompt on one engine with fewer than six answers. They are in no share. */
  thin_cells: count,
  /** Engines that are left out of the figure across them, since too many of their cells are thin. */
  engines_left_out: z.array(z.string()),
  mechanisms: z.array(mechanismSchema),
  ...comparedFields,
  /** The engines, in one line. */
  source: z.string(),
  last_day: dateSchema.nullable(),
  /** For `metric.lineage`. Null where the catalog has no such split. */
  lineage: z.string().nullable(),
});

// --------------------------------------------------------------------------------------------- the observations

/** One product that one answer names, by its place in the answer. */
const nameSchema = z.strictObject({ named_product_id: idSchema, name: z.string(), is_ours: z.boolean() });

/** One observation: an AI answer, or one reading of a results page. 15 section 3. */
export const sampleSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  kind: z.enum(sampleKinds),
  state: sampleStateSchema,
  failed_reason: z.string().nullable(),
  engine: z.string(),
  engine_name: z.string(),
  setting: z.strictObject({
    country: z.string().nullable(),
    language: z.string().nullable(),
    device: z.string().nullable(),
    signed_in: z.boolean().nullable(),
    plan: z.string().nullable(),
    /** The model as the interface showed it. */
    model: z.string().nullable(),
  }),
  planned_at: timestampSchema,
  asked_at: timestampSchema.nullable(),
  cost_micros: microsSchema,
  /** Null for a reading of a results page. */
  answer: z
    .strictObject({
      prompt_id: idSchema,
      prompt: z.string(),
      round_id: idSchema,
      run_no: z.int().positive(),
      interface: z.enum(['consumer', 'api']),
      searched: z.enum(['yes', 'no', 'unknown']).nullable(),
      /** Null: not read yet. */
      named: z.boolean().nullable(),
      named_first: z.boolean().nullable(),
      /** What decided it: the plain match, the reader or a person. */
      named_by: z.enum(['match', 'reader', 'person']).nullable(),
      in_headline: z.boolean(),
      is_extra: z.boolean(),
      names: z.array(nameSchema),
      sources: count,
      /** How many of these sources are the product's own pages. */
      own_sources: count,
    })
    .nullable(),
  /** Null for an answer. */
  rank: z
    .strictObject({
      tracked_query_id: idSchema,
      query: z.string(),
      in_top10: z.boolean().nullable(),
      /** On a page of a web search only from 1 to 10. */
      position: z.int().positive().nullable(),
      result_url: z.string().nullable(),
      ai_overview_shown: z.boolean().nullable(),
      /** Seen on two separate days. Until then it is no change. */
      confirmed: z.boolean(),
      low_confidence: z.boolean(),
      approximate: z.boolean(),
      /** Search Console says otherwise, and wins. */
      flagged: z.boolean(),
    })
    .nullable(),
});

// ------------------------------------------------------------------------------- cited sources, named products

export const citedSourceKindSchema = z.enum([
  'own_page',
  'review_directory',
  'community_thread',
  'comparison_article',
  'list_article',
  'news',
  'documentation',
  'video',
  'store_page',
  'other_product',
  'other',
]);
export const wayInSchema = z.enum(['form', 'author', 'thread', 'pull_request', 'ours', 'none']);
/** A page that could not be read is `unknown`, and never `no`. */
const namesUsSchema = z.enum(['yes', 'no', 'unknown']);

export const citedSourceSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  url: z.string(),
  host: z.string(),
  kind: citedSourceKindSchema,
  names_us: namesUsSchema,
  /** When it was last read. Null: it was not. */
  checked_at: timestampSchema.nullable(),
  way_in: wayInSchema,
  venue: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  /** The answers that cite it, out of all of them. */
  ...shareFields,
  /** At least 3% of the answers cite it, and it does not name the product. */
  is_gap: z.boolean(),
  engines: z.array(z.strictObject({ engine: z.string(), name: z.string(), count, base: count })),
  /** Every cited page of the same site together. Runs agree better on a site than on an address. */
  site: z.strictObject({ pages: count, count, base: count }),
});

/** Which sources are asked for. */
const sourceFilter = {
  ...ofProduct,
  ...askedWindow,
  engine: answerEngineSchema.optional(),
  /** Only what the answers to one prompt cited. */
  prompt_id: idSchema.optional(),
  kind: citedSourceKindSchema.optional(),
  names_us: namesUsSchema.optional(),
  way_in: wayInSchema.optional(),
  gaps_only: z.boolean().default(false),
  /** Words of the address. */
  search: z.string().trim().min(1).max(200).optional(),
};

const namedProductFields = {
  id: idSchema,
  product_id: idSchema,
  name: z.string(),
  aliases: z.array(z.string()),
  is_ours: z.boolean(),
  is_competitor: z.boolean(),
  /** Null: an answer named it and nobody has said what it is. Such a product may not exist. */
  confirmed_at: timestampSchema.nullable(),
  confirmed_by: actorSchema.nullable(),
  first_seen_at: timestampSchema,
};

// ---------------------------------------------------------------------------------------- tracked search queries

const placeReadSchema = z.strictObject({
  sample_id: idSchema,
  read_at: timestampSchema,
  in_top10: z.boolean(),
  /** From 1 to 10. Below that no place is told. */
  position: z.int().min(1).max(10).nullable(),
  result_url: z.string().nullable(),
  ai_overview_shown: z.boolean().nullable(),
});

export const trackedQuerySchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  text: z.string(),
  engine: z.string(),
  setting: z.strictObject({
    country: z.string().nullable(),
    language: z.string().nullable(),
    device: z.string().nullable(),
  }),
  group: z.strictObject({ id: idSchema, label: z.string() }).nullable(),
  state: z.enum(['active', 'removed']),
  added: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  removed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** The last reading that is confirmed. Null: there is none yet. */
  reading: placeReadSchema.nullable(),
  /** The confirmed reading before it that said something else, with which it is compared. */
  before: placeReadSchema.nullable(),
  /** A newer reading that differs. It is taken again the next day, and counts once two days say so. */
  unconfirmed: placeReadSchema.nullable(),
  /** The last try, when it failed. */
  failed: z.strictObject({ at: timestampSchema, reason: z.string() }).nullable(),
});

export default mainContracts('sample', {
  'sample.set_get': operation({
    /** `setting`: left out, the one of the newest version. */
    input: z.strictObject({ ...ofProduct, version: z.int().positive().optional() }),
    output: z.strictObject({
      product_id: idSchema,
      setting: shownSettingSchema.nullable(),
      /** The settings that have a set. */
      settings: z.array(shownSettingSchema),
      /** The version asked for, or else the one that is asked now. Null: none was released, or its release ended. */
      current: setVersionSchema.nullable(),
      /** The version that is being written or waits for its release. */
      next: nextVersionSchema.nullable(),
      versions: z.array(
        z.strictObject({
          id: idSchema,
          version: z.int().positive(),
          state: promptSetStateSchema,
          prompt_count: count,
          released_at: timestampSchema.nullable(),
          ends_on: dateSchema.nullable(),
        }),
      ),
      /** Of `current`, or else of `next`, or of the last version that ran. */
      counts: z.strictObject({
        needs: count,
        by_kind: z.array(z.strictObject({ kind: promptKindSchema, prompts: count })),
        by_origin: z.array(z.strictObject({ origin: z.string(), prompts: count })),
      }),
      prompts_max: z.literal(answerSampling.prompts_per_product_max),
    }),
  }),

  'sample.prompt_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      /** Only the prompts of the set of this setting. */
      setting: sampleSettingSchema.optional(),
      /** Left out: those that are not retired, and those that the released version asks until the next one is. */
      state: promptStateSchema.optional(),
      kind: promptKindSchema.optional(),
      origin: z.string().min(1).optional(),
      /** Words of the prompt or of its need. */
      search: z.string().trim().min(1).max(200).optional(),
      ...askedWindow,
      engine: answerEngineSchema.optional(),
      sort: z.enum(['most_to_gain', 'share', 'newest', 'text']).default('most_to_gain'),
    }),
    output: pageOf(promptWithShareSchema).extend({ total: count, window: readWindowSchema }),
  }),

  'sample.prompt_get': operation({
    input: z.strictObject({ prompt_id: idSchema, ...askedWindow }),
    output: z.strictObject({
      prompt: promptSchema,
      window: readWindowSchema,
      /** Across the four assistants, in the consumer interface. */
      share: answerShareSchema,
      previous: answerShareSchema,
      /** One row of the grid for each engine and interface. */
      engines: z.array(
        engineShareSchema.extend({
          runs: z.array(
            z.strictObject({
              sample_id: idSchema,
              round_id: idSchema,
              run_no: z.int().positive(),
              asked_at: timestampSchema.nullable(),
              state: z.enum(['planned', 'ok', 'retrying', 'failed']),
              failed_reason: z.string().nullable(),
              searched: z.enum(['yes', 'no', 'unknown']).nullable(),
              /** Null: not read yet. */
              named: z.boolean().nullable(),
              named_first: z.boolean().nullable(),
              /** The products in the order in which the answer names them. */
              names: z.array(nameSchema),
              /** Of an extra round: it is shown and not counted. */
              is_extra: z.boolean(),
            }),
          ),
        }),
      ),
      /** Every product in the counted answers, the most named first. */
      named: z.array(namedCountSchema),
      /** How many different lists of names the counted answers gave. */
      distinct_lists: count,
      /** Counted answers that name no product. The reader has read them: see `share.names_not_read`. */
      no_product: count,
      /** Counted answers that came without a search. */
      from_memory: count,
      /** What one more round of this prompt costs. */
      rerun_cost_micros: microsSchema,
      rerun_cost_is_whole: costIsWhole,
    }),
  }),

  'sample.prompt_add': operation({
    input: z.strictObject({
      ...ofProduct,
      /** As a person would type it. */
      text: z.string().trim().min(3).max(500),
      need: z.string().trim().min(3).max(300),
      kind: promptKindSchema,
      origin: promptOriginSchema.default('person'),
      /** The query, the thread or the address it was made from. */
      origin_ref: z.string().trim().min(1).max(1000).optional(),
    }),
    output: z.strictObject({ prompt: promptSchema, next: changedVersionSchema }),
  }),

  'sample.prompt_retire': operation({
    input: z.strictObject({ prompt_id: idSchema }),
    output: z.strictObject({ prompt: promptSchema, next: changedVersionSchema }),
  }),

  'sample.set_release': operation({
    input: z.strictObject({
      ...ofProduct,
      /** Left out: the version that is being written, or the one that runs, to renew it. */
      prompt_set_id: idSchema.optional(),
      engines: z.array(answerEngineSchema).min(1).optional(),
      runs_per_round: runsSchema.optional(),
      pacing: pacingSchema.optional(),
      /** Left out: the day of the version that runs, or for a first set and a renewal six windows from now. */
      ends_on: dateSchema.optional(),
      /** Why it is asked. The person sees it beside the set. */
      note: z.string().trim().min(1).max(1000).optional(),
    }),
    output: z.strictObject({ set: setVersionSchema, first_round_at: timestampSchema }),
  }),

  'sample.schedule_get': operation({
    input: z.strictObject(ofProduct),
    output: scheduleSchema,
  }),

  'sample.schedule_set': operation({
    input: z.strictObject({
      ...ofProduct,
      /** Counts from the next such day on. No round opens for a day that was before the change. */
      day: weekdaySchema.optional(),
      /** This and what follows count once the next version of the set is released. */
      runs_per_round: runsSchema.optional(),
      /** Prompts with other runs a round. It replaces the list. */
      prompt_runs: promptRunsSchema.optional(),
      engines: z.array(answerEngineSchema).min(1).optional(),
      /** The paid readings: engines that are read through their API, because their own screen cannot be. */
      api_engines: z.array(answerEngineSchema).optional(),
    }),
    output: scheduleSchema,
  }),

  'sample.estimate': operation({
    /** Of the released version, or else of the next one, or of the last one that ran. */
    input: z.strictObject({ ...ofProduct, prompt_set_id: idSchema.optional(), ...roundScope }),
    output: roundEstimateSchema.extend({
      product_id: idSchema,
      prompt_set_id: idSchema,
      version: z.int().positive(),
    }),
  }),

  'sample.run': operation({
    input: z.strictObject({ ...ofProduct, ...roundScope }),
    output: z.strictObject({ round: sampleRoundSchema, estimate: roundEstimateSchema }),
  }),

  'sample.round_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      state: sampleRoundStateSchema.optional(),
      trigger: z.enum(['schedule', 'person']).optional(),
      /** The rounds that asked one prompt alone. */
      prompt_id: idSchema.optional(),
      /** Opened on these days, both included. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
    }),
    output: pageOf(sampleRoundSchema),
  }),

  'sample.round_get': operation({
    input: z.strictObject({ round_id: idSchema }),
    output: z.strictObject({
      round: sampleRoundSchema,
      engines: z.array(
        z.strictObject({
          engine: z.string(),
          name: z.string(),
          interface: z.enum(['consumer', 'api']),
          planned: count,
          answered: count,
          /** Asked and stored, and nobody can say yet whether it names the product. */
          not_read: count,
          failed: count,
          named: count,
          cost_micros: microsSchema,
          failed_reasons: z.array(z.strictObject({ reason: z.string(), runs: count })),
        }),
      ),
      /** What its version changed, where the scheduled round before it asked another one. */
      changes: setChangesSchema.nullable(),
    }),
  }),

  'sample.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      kind: z.enum(sampleKinds).optional(),
      prompt_id: idSchema.optional(),
      tracked_query_id: idSchema.optional(),
      engine: z.string().min(1).max(100).optional(),
      round_id: idSchema.optional(),
      state: sampleStateSchema.optional(),
      /** Answers that name the product, or that do not. */
      named: z.boolean().optional(),
      /** Answers that name this one of the products named. */
      named_product_id: idSchema.optional(),
      /** Answers that cite this source. */
      source_id: idSchema.optional(),
      /** Planned on these days, both included. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
    }),
    output: pageOf(sampleSchema),
  }),

  'sample.get': operation({
    input: z.strictObject({ sample_id: idSchema }),
    /**
     * What was said is text from outside, in blocks of the answer whose `source` names what each is: the whole
     * text as `sample:<id>`, the sentence of a mention as `mention:<id>`, the title of a source as
     * `citation:<id>`, and a search that the engine made as `search:<id>:<n>`.
     */
    output: z.strictObject({
      sample: sampleSchema,
      /** `missing`: the answer was read and its file is not there. `none`: there was no answer. */
      text: z.enum(['whole', 'cut', 'missing', 'none']),
      set_version: z.int().positive().nullable(),
      mentions: z.array(
        nameSchema.extend({
          id: idSchema,
          order: z.int().positive(),
          is_competitor: z.boolean(),
          stance: z.enum(['recommended', 'listed', 'in_passing', 'advised_against']),
          described: z.enum(['accurate', 'incomplete', 'outdated', 'wrong', 'mixed_up']).nullable(),
        }),
      ),
      sources: z.array(
        z.strictObject({
          id: idSchema,
          position: z.int().positive(),
          url: z.string(),
          host: z.string(),
          /** The page among the cited sources. Null: it was not sorted yet. */
          source_id: idSchema.nullable(),
          kind: citedSourceKindSchema.nullable(),
          names_us: namesUsSchema.nullable(),
          is_ours: z.boolean(),
        }),
      ),
      /** How many searches the engine showed. */
      searches: count,
      capture: z.strictObject({
        /** `deleted`: the files are kept for 13 months and are gone. `none`: none was made. */
        state: z.enum(['kept', 'deleted', 'none']),
        screenshot_link: z.url().nullable(),
        /** The accessibility tree of the page. */
        tree_link: z.url().nullable(),
        links_expire_at: timestampSchema.nullable(),
        deleted_at: timestampSchema.nullable(),
      }),
      /** The session it was read in, with its recording. */
      browser_session_id: idSchema.nullable(),
      duration_ms: count.nullable(),
      adapter_version: z.string().nullable(),
      reader_version: z.string().nullable(),
    }),
  }),

  'sample.share': operation({
    input: z.strictObject({
      /** Left out: every product. */
      product_id: idSchema.optional(),
      setting: sampleSettingSchema.optional(),
      ...askedWindow,
      engine: answerEngineSchema.optional(),
      prompt_id: idSchema.optional(),
      /** `brand` prompts are in no other figure: ask for them by their kind. */
      kind: promptKindSchema.optional(),
      /** The share of another product that the answers name. Left out: ours. */
      named_product_id: idSchema.optional(),
      /**
       * `engine`: the figure across the assistants, and each engine. `window`: the last six windows of four rounds,
       * the newest first, whatever `window` says.
       */
      by: z.enum(['engine', 'prompt', 'need', 'kind', 'window']).default('engine'),
      compare: z.enum(['previous', 'none']).default('previous'),
    }),
    output: z.strictObject({ items: z.array(sampleShareSchema), method: methodSchema }),
  }),

  'sample.source_list': operation({
    input: z.strictObject({ ...pageFields, ...sourceFilter }),
    /** The one that most answers cite first. The title of each is a block from outside, `cited_source:<id>`. */
    output: pageOf(citedSourceSchema).extend({
      total: count,
      window: readWindowSchema,
      method: methodSchema,
      summary: z.strictObject({
        answers: count,
        /** Only an answer that searched cites anything. */
        searched: count,
        from_memory: count,
        citations: count,
        /** Of all the sources in the window: how many there are, and how many name the product. */
        sources: count,
        naming_us: count,
        /** The answers that cite at least one page that names the product. */
        answers_naming_us: plainShareSchema,
        /** Of each engine's citations, those of the product's own pages, and how they split by the kind of page. */
        own: z.array(
          z.strictObject({
            engine: z.string(),
            name: z.string(),
            citations: count,
            ours: count,
            /** The most cited kind first. An own page is `own_page`. Null: pages that were not sorted yet. */
            by_kind: z.array(z.strictObject({ kind: citedSourceKindSchema.nullable(), citations: count })),
          }),
        ),
        /** Citations whose page was not sorted into a source yet. */
        unsorted: count,
      }),
    }),
  }),

  'sample.source_get': operation({
    input: z.strictObject({ source_id: idSchema, setting: sampleSettingSchema.optional(), ...askedWindow }),
    output: z.strictObject({
      source: citedSourceSchema,
      window: readWindowSchema,
      /** What would put the product there, or keep it there. 10 section 5.3. */
      way_in: z.strictObject({
        way: wayInSchema,
        says: z.string(),
        /** The kind of task that does it. Null: there is nothing to do. */
        task_kind: taskKindSchema.nullable(),
        /** The routes that such a task has, or of a place that is known its own one. */
        routes: z.array(z.string()),
        text_tiers: z.array(z.string()),
        effort: z.string().nullable(),
        venue: z
          .strictObject({
            id: idSchema,
            name: z.string(),
            network: z.string(),
            post_route: z.string(),
            reply_route: z.string(),
            text_tier: z.string(),
          })
          .nullable(),
        /** The product's listing in that place. */
        listing: z.strictObject({ id: idSchema, state: z.string(), url: z.string().nullable() }).nullable(),
      }),
      /** The prompts whose answers cite it. */
      prompts: z.array(z.strictObject({ prompt_id: idSchema, text: z.string(), count, base: count })),
      /** The newest answers that cite it. */
      answers: z.array(
        z.strictObject({
          sample_id: idSchema,
          engine: z.string(),
          engine_name: z.string(),
          asked_at: timestampSchema.nullable(),
          named: z.boolean().nullable(),
          position: z.int().positive(),
        }),
      ),
    }),
  }),

  'sample.source_check': operation({
    input: z.strictObject({ source_id: idSchema }),
    /** The page is read in a moment. Until then the source says what it said. */
    output: z.strictObject({
      source_id: idSchema,
      url: z.string(),
      reading: z.literal('queued'),
      names_us: namesUsSchema,
      checked_at: timestampSchema.nullable(),
    }),
  }),

  'sample.source_export': operation({
    input: z.strictObject({ ...sourceFilter, format: rowsFormatSchema.default('csv') }),
    output: rowsFileSchema,
  }),

  'sample.named_list': operation({
    input: z.strictObject({
      ...pageFields,
      ...ofProduct,
      ...askedWindow,
      engine: answerEngineSchema.optional(),
      /** `unconfirmed`: nobody has said what it is. */
      is: z.enum(['ours', 'competitor', 'other', 'unconfirmed']).optional(),
      /** Words of the name, or of another spelling of it. */
      search: z.string().trim().min(1).max(200).optional(),
    }),
    /** The one that most answers name first. The shares overlap, because one answer can name several. */
    output: pageOf(
      z.strictObject({
        ...namedProductFields,
        ...shareFields,
        named_first: plainShareSchema,
        ...comparedFields,
        /** How the answers speak of it. */
        stances: z.strictObject({
          recommended: count,
          listed: count,
          in_passing: count,
          advised_against: count,
        }),
        /** The cited pages on its own site: for another product, a site that carries its name. */
        cited_pages: count,
      }),
    ).extend({
      total: count,
      window: readWindowSchema,
      method: methodSchema,
      /** The answers that name no product at all. */
      no_product: plainShareSchema.extend(comparedFields),
      /** Answers whose names the reader has not listed yet. They count for ours, and in no other share here. */
      names_not_read: count,
    }),
  }),

  'sample.named_update': operation({
    /** One of the two: `is_competitor` says what it is, and `merge_into` makes it another name of that one. */
    input: z.strictObject({
      named_product_id: idSchema,
      is_competitor: z.boolean().optional(),
      merge_into: idSchema.optional(),
    }),
    output: z.strictObject({
      /** After a merge: the one that stays. */
      product: z.strictObject(namedProductFields),
      merged: z
        .strictObject({
          id: idSchema,
          name: z.string(),
          /** The answers that named it. They count for the one that stays. */
          answers: count,
        })
        .nullable(),
    }),
  }),

  'sample.tracked_query_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      group_id: idSchema.optional(),
      state: z.enum(['active', 'removed']).default('active'),
      search: z.string().trim().min(1).max(200).optional(),
    }),
    output: pageOf(trackedQuerySchema),
  }),

  'sample.tracked_query_add': operation({
    input: z.strictObject({
      product_id: idSchema,
      text: z.string().trim().min(1).max(300),
      ...sampleSettingSchema.shape,
      device: z.enum(['desktop', 'phone']).default('desktop'),
      /** Left out: the group that this query is in already. */
      group_id: idSchema.optional(),
    }),
    output: trackedQuerySchema,
  }),

  'sample.tracked_query_remove': operation({
    input: z.strictObject({ tracked_query_id: idSchema }),
    output: trackedQuerySchema,
  }),

  'sample.verdict_set': operation({
    input: z.strictObject({
      sample_id: idSchema,
      named: z.boolean(),
      named_first: z.boolean(),
      note: z.string().trim().max(500).optional(),
    }),
    output: z.strictObject({
      sample_id: idSchema,
      named: z.boolean(),
      named_first: z.boolean(),
      named_by: z.literal('person'),
    }),
    show: { result: { screen: 'AnswerPrompt', params: {} } },
  }),
});
