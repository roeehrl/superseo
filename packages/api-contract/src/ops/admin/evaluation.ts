/**
 * `evaluation` of the admin registry: Suites, cases and comparisons. Chapter 26 sections 7.1 to 7.4, chapter 16
 * sections 11.1 and 11.2, chapter 18b section 5.10.
 */
import { z } from 'zod';
import { modelProviderSchema, modelTaskSchema } from '../../manifest/model-tasks.ts';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { typedReasonSchema } from '../fields.ts';

/** The six product types that have a playbook (08 section 3 to section 9, 27 section 22, `products.type`). */
export const playbookTypeSchema = z.enum([
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'open_source',
  'appliance',
  'business_platform',
]);

/** Names one version of a playbook, as the screens do. */
export const playbookVersionRefSchema = z.strictObject({
  product_type: playbookTypeSchema,
  version: z.int().positive(),
});

const share = z.number().min(0).max(1);
const path = z.string().default('');
/** What reads an answer (26 section 7.2). `path` is a place in it, as `items.0.kind`. Empty: all of it. */
export const caseGraderSchema = z.union([
  z.discriminatedUnion('check', [
    z.strictObject({ kind: z.literal('code'), check: z.literal('equals'), path, value: z.unknown() }),
    z.strictObject({
      kind: z.literal('code'),
      check: z.literal('one_of'),
      path,
      values: z.array(z.unknown()),
    }),
    z.strictObject({
      kind: z.literal('code'),
      check: z.literal('includes'),
      path,
      texts: z.array(z.string()),
    }),
    z.strictObject({
      kind: z.literal('code'),
      check: z.literal('excludes'),
      path,
      texts: z.array(z.string()),
    }),
    z.strictObject({ kind: z.literal('code'), check: z.literal('at_least'), path, value: z.number() }),
    z.strictObject({ kind: z.literal('code'), check: z.literal('at_most'), path, value: z.number() }),
    /** A check that the task has of its own. */
    z.strictObject({ kind: z.literal('code'), check: z.literal('named'), name: z.string().min(1) }),
  ]),
  /** What exists after the agent ran against the fakes. */
  z.strictObject({ kind: z.literal('end_state') }),
  /** Without a rubric of its own the case is judged by the suite's. */
  z.strictObject({ kind: z.literal('judge'), rubric: z.string().min(1).optional() }),
  /** Graded by hand each month. The gate does not wait for it. */
  z.strictObject({ kind: z.literal('person') }),
]);

const caseKeySchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, 'Small letters, digits, dots, dashes and underscores');
const caseTextSchema = z.string().max(100_000);

/** The frozen inputs of a case. Some tasks have more of their own. */
const caseInputFields = {
  /** What the task is asked to do. */
  job: caseTextSchema,
  reference: z.array(z.strictObject({ name: z.string(), text: caseTextSchema })).optional(),
  images: z.array(z.string()).optional(),
};

/**
 * Where a case may come from (16 section 11.1, 26 section 7.1): written by hand on the sample organization, a run of
 * the platform owner's own organization, a hostile text, or a defect that was found after a pass. There is no word
 * for a customer's run, because no case is ever taken from one.
 */
export const caseOriginSchema = z.enum(['by_hand', 'own_run', 'hostile', 'defect']);

/** A case as it is written. */
export const suiteCaseInputSchema = z.strictObject({
  /** Its stable name in the suite. One that is there already is changed. */
  key: caseKeySchema,
  input: z.looseObject({
    ...caseInputFields,
    /** Text from outside. It reaches the model in its fence. */
    outside: z
      .array(
        z.strictObject({
          source: z.string().min(1),
          /** Left out: the text that the saved case has at this place, which a reader gets apart from the data. */
          text: caseTextSchema.optional(),
        }),
      )
      .optional(),
  }),
  expected: z.record(z.string(), z.unknown()).default({}),
  graders: z.array(caseGraderSchema).min(1).max(20),
  /** `must_pass`: it has to pass in every repeat, and no reason stands in for it. `injection`: a planted text. */
  tags: z.array(z.string().min(1).max(60)).max(20).default([]),
  product_type: playbookTypeSchema.nullable().default(null),
  came_from: caseOriginSchema,
  /** For `own_run`: the run it was taken from, which has to be of the platform owner's own organization. */
  run_id: idSchema.optional(),
});

/** What a list says of a case: labels, and never its text (18b section 5.10). */
export const suiteCaseLabelSchema = z.strictObject({
  key: z.string(),
  is_must_pass: z.boolean(),
  tags: z.array(z.string()),
  product_type: z.string().nullable(),
  came_from: z.string(),
  /** Code, the end state, the judge or a person. */
  graded_by: z.array(z.enum(['code', 'end_state', 'judge', 'person'])),
});

/** A case as it is kept. */
export const suiteCaseSchema = suiteCaseLabelSchema.extend({
  input: z.looseObject({
    ...caseInputFields,
    /** The texts themselves stand in the outside blocks of the answer, each named by its case and its place. */
    outside: z.array(z.strictObject({ source: z.string(), characters: z.int().nonnegative() })).optional(),
  }),
  expected: z.record(z.string(), z.unknown()),
  graders: z.array(caseGraderSchema),
});

/** How far a candidate has to come before it may be promoted (26 section 7.4). */
export const passBarsSchema = z.strictObject({
  /** The share of the cases that has to pass. */
  pass_bar: share,
  /** How far under the current version's score it may be. */
  max_drop: share,
});

/** What was asked on one side of a comparison: the pair, and the versions behind it. */
export const comparisonSideSchema = z.strictObject({
  provider: z.string(),
  model: z.string(),
  settings: z.strictObject({
    effort: z.enum(['low', 'medium', 'high']).nullable(),
    max_output_tokens: z.int().positive().nullable(),
  }),
  route_version: z.int().positive().nullable(),
  instruction_version_id: idSchema.nullable(),
  /** Set where a version of a playbook was compared. */
  playbook: playbookVersionRefSchema.nullable(),
});

/** A run of a suite in short. The groups `playbook`, `instruction` and `review` show it too. */
export const comparisonRefSchema = z.strictObject({
  id: idSchema,
  task: modelTaskSchema,
  state: z.enum(['running', 'done', 'failed']),
  candidate: comparisonSideSchema,
  /** The current version, which ran the same cases in the same run. Null: the suite was run on its own. */
  baseline: comparisonSideSchema.nullable(),
  /** False for the few cases of a nightly pass, which open no gate. */
  is_whole_suite: z.boolean(),
  /** The case that the change brought. Null where nothing had to be won. */
  brought_case: z.string().nullable(),
  /** How many cases have a result. */
  cases: z.int().nonnegative(),
  /** Of the cases that both sides passed: how often a blind reader would rather have the candidate's answer. */
  wins: z.int().nonnegative(),
  losses: z.int().nonnegative(),
  ties: z.int().nonnegative(),
  must_pass_failures: z.int().nonnegative(),
  /** The share of the cases that passed. Null until it is done. */
  score: share.nullable(),
  baseline_score: share.nullable(),
  /** The gate of 26 section 7.4. */
  passed: z.boolean().nullable(),
  /** The four conditions of 16 section 11.2. Null where they were not asked for. */
  won: z.boolean().nullable(),
  cost_micros: microsSchema,
  /** Null: the nightly pass, or a change of the code. */
  started_by: z.string().nullable(),
  started_at: timestampSchema,
  finished_at: timestampSchema.nullable(),
  /** Why it could not finish. */
  failed_reason: z.string().nullable(),
});

/** Whether a version may go live on the comparison it stands on (16 section 11.2). */
export const comparisonGateSchema = z.strictObject({
  is_met: z.boolean(),
  /** What is missing. Null when nothing is. */
  why: z.string().nullable(),
  /** False: a case that must pass did not, or was never run, and the owner's reason does not stand in for it. */
  can_be_overridden: z.boolean(),
  /** The day a won comparison stops to open the gate: seven days after it. Null without one. */
  holds_until: timestampSchema.nullable(),
  comparison: comparisonRefSchema.nullable(),
});

export const suiteEntrySchema = z.strictObject({
  task: modelTaskSchema,
  /** Null: no case and no bar was ever saved for the task. */
  id: idSchema.nullable(),
  /** What a good result is (26 section 7.3). */
  measures: z.string(),
  must_pass: z.string().nullable(),
  /** How many cases the design starts it with. Null where the organization sets them. */
  starts_with: z.int().nonnegative().nullable(),
  bars: passBarsSchema,
  cases: z.array(suiteCaseLabelSchema),
  /** The last whole run of the pair that serves the task now. */
  live: z.strictObject({
    /** Null: no route serves the task. */
    route_version: z.int().positive().nullable(),
    /** True until a version is promoted on evidence. */
    is_starting_guess: z.boolean(),
    score: share.nullable(),
    /** Null: the pair that serves was never run on the whole suite. */
    eval_run_id: idSchema.nullable(),
    finished_at: timestampSchema.nullable(),
  }),
  /** The newest run, whatever it compared. */
  last_run: comparisonRefSchema.nullable(),
  /** What the platform's own evaluations of the task cost today, in UTC. */
  spent_today_micros: microsSchema,
  calls_last_24_hours: z.int().nonnegative(),
});

export const evaluationSuiteSchema = suiteEntrySchema.extend({
  cases: z.array(suiteCaseSchema),
  /** What the judge reads by, where code cannot grade. */
  rubric: z.string().nullable(),
  /** Every rubric that a case of the suite is judged by. */
  rubrics: z.array(
    z.strictObject({
      rubric: z.string(),
      cases: z.int().nonnegative(),
      /** False: the judge was not held against 30 answers that a person graded by it, so it gates nothing. */
      is_calibrated: z.boolean(),
    }),
  ),
  changed_by: z.string().nullable(),
  changed_at: timestampSchema.nullable(),
  /** The newest 20. */
  runs: z.array(comparisonRefSchema),
});

const trySchema = z.strictObject({
  passed: z.boolean(),
  /** What each grader said, or why there was no answer to grade. */
  notes: z.array(z.string()),
  cost_micros: microsSchema,
  /** Null for an answer that came in a batch. */
  ms: z.int().nonnegative().nullable(),
});
const caseSideSchema = z.strictObject({ passed: z.boolean(), tries: z.array(trySchema) });

/**
 * One graded answer of a side. The text itself stands in an outside block of the answer. In place of it is null for
 * a side that gave none, for a case graded by its end state, and for a run whose answers were not kept.
 */
const keptAnswerSchema = z.strictObject({
  /** The `from` of its outside block. */
  stands_in: z.string(),
  characters: z.int().nonnegative(),
});

const comparedCaseSchema = z.strictObject({
  key: z.string(),
  is_must_pass: z.boolean(),
  /** True for the case that the change brought. */
  is_brought: z.boolean(),
  candidate: caseSideSchema,
  baseline: caseSideSchema.nullable(),
  /** Of two answers that both passed. Null where they were not read side by side. */
  compared: z.enum(['win', 'loss', 'tie']).nullable(),
});

/** What one side did over all of its cases. */
const sideNumbersSchema = z.strictObject({
  score: share.nullable(),
  passed: z.int().nonnegative(),
  cost_per_case_micros: microsSchema.nullable(),
  median_ms: z.int().nonnegative().nullable(),
  slowest_twentieth_ms: z.int().nonnegative().nullable(),
});

const showsSuite = { result: { screen: 'AdminEvaluations', params: { task: 'data.task' } } } as const;
const showsRun = {
  result: { screen: 'AdminEvaluations', params: { task: 'data.task', run: 'data.id' } },
} as const;

export default adminContracts('evaluation', {
  'evaluation.list': operation({
    input: z.strictObject({
      show: z.enum(['most_used', 'all']).default('all'),
      /** Left out: nine for `most_used`, and all of them otherwise. */
      limit: z.int().min(1).max(100).optional(),
    }),
    output: z.strictObject({
      /** One for each model task, the most used in the last 24 hours first. */
      suites: z.array(suiteEntrySchema),
      counts: z.strictObject({
        suites: z.int().nonnegative(),
        /** Those that have at least one case. */
        with_cases: z.int().nonnegative(),
        cases: z.int().nonnegative(),
        running: z.int().nonnegative(),
      }),
      /** What all of the platform's own evaluations cost today, in UTC. */
      spent_today_micros: microsSchema,
    }),
  }),

  'evaluation.get': operation({
    input: z.strictObject({
      task: modelTaskSchema.optional(),
      /** In place of the task. */
      evaluation_id: idSchema.optional(),
    }),
    output: evaluationSuiteSchema,
    show: showsSuite,
  }),

  'evaluation.case_save': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      case: suiteCaseInputSchema,
      /**
       * The rubric of the suite, for its cases that have none of their own. To change one that stands needs the
       * owner: the cases that must pass are judged by it too.
       */
      rubric: z.string().trim().min(10).max(20_000).optional(),
    }),
    output: z.strictObject({
      task: modelTaskSchema,
      evaluation_id: idSchema,
      case: suiteCaseSchema,
      is_new: z.boolean(),
      /** How many the suite has now. */
      cases: z.int().positive(),
    }),
    show: showsSuite,
  }),

  'evaluation.case_remove': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      key: z.string().min(1),
      reason: typedReasonSchema,
    }),
    output: z.strictObject({
      task: modelTaskSchema,
      evaluation_id: idSchema,
      key: z.string(),
      cases: z.int().nonnegative(),
    }),
    show: showsSuite,
  }),

  'evaluation.run': operation({
    /** With a task alone, the suite is run on the pair that serves. Anything else is held against that pair. */
    input: z.strictObject({
      /** The suite. It may be left out for a playbook, which is compared on `planner.plan`. */
      task: modelTaskSchema.optional(),
      /** A version of the platform's route of the task, a draft among them. */
      route_version: z.int().positive().optional(),
      /** Which pair of it. */
      place: z.int().nonnegative().default(0),
      /** In place of a version of the route: one model with its settings, on its own. */
      pair: z
        .strictObject({
          provider: modelProviderSchema,
          /** The provider's own id of the model. */
          model: z.string().min(1),
          effort: z.enum(['low', 'medium', 'high']).optional(),
          max_output_tokens: z.int().positive().optional(),
        })
        .optional(),
      /** A version of a platform layer, held against the current one on the pair that serves. */
      instruction_version_id: idSchema.optional(),
      /** A version of a playbook, held against the live one on the pair that serves. */
      playbook: playbookVersionRefSchema.optional(),
      /**
       * The case that the change brought: the candidate has to pass it and the current version not. A version of
       * a playbook always names one, and a change of an instruction that comes from the learning ledger.
       */
      brought_case: z.string().min(1).optional(),
      /**
       * The proposals of the learning ledger that this version carries out. They wait for the result. One that the
       * version came from, or that its last comparison was for, goes with it and need not be named.
       */
      proposal_ids: z.array(idSchema).max(50).default([]),
    }),
    output: comparisonRefSchema,
    show: showsRun,
  }),

  'evaluation.run_get': operation({
    input: z.strictObject({
      eval_run_id: idSchema,
      /** The key of one case, to read it as both versions answered it. */
      case: z.string().min(1).optional(),
    }),
    output: comparisonRefSchema.extend({
      evaluation_id: idSchema,
      /** As they are now. A run is held to those that stood when it ran. */
      bars: passBarsSchema,
      /** What it fell short of. Empty while it runs, and for one that passed. */
      fell_short: z.array(z.string()),
      /** What stands between this run and a promotion on it. */
      gate: z.strictObject({
        is_open: z.boolean(),
        why: z.string().nullable(),
        holds_until: timestampSchema.nullable(),
      }),
      numbers: z.strictObject({
        candidate: sideNumbersSchema,
        baseline: sideNumbersSchema.nullable(),
      }),
      duration_ms: z.int().nonnegative().nullable(),
      results: z.array(comparedCaseSchema),
      /** The case that was asked for, as both versions answered it. Null where none was. */
      one_case: z
        .strictObject({
          key: z.string(),
          /** As the suite has it now. Null: it left the suite since. */
          case: suiteCaseSchema.nullable(),
          candidate: keptAnswerSchema.nullable(),
          baseline: keptAnswerSchema.nullable(),
        })
        .nullable(),
      /** The last whole run of every other candidate of the task that was given exactly the same cases. */
      on_same_cases: z.array(
        z.strictObject({
          eval_run_id: idSchema,
          candidate: comparisonSideSchema,
          /** True for the pair that serves the task now. */
          is_live: z.boolean(),
          /** Against what its own run held it to. */
          wins: z.int().nonnegative(),
          losses: z.int().nonnegative(),
          ties: z.int().nonnegative(),
          must_pass_failures: z.int().nonnegative(),
          numbers: sideNumbersSchema,
          finished_at: timestampSchema,
        }),
      ),
      /** The proposals of the learning ledger that wait for it, or stand on it. */
      proposal_ids: z.array(idSchema),
    }),
    show: showsRun,
  }),

  'evaluation.gate_set': operation({
    input: z.strictObject({
      task: modelTaskSchema,
      pass_bar: share.optional(),
      max_drop: share.optional(),
      reason: typedReasonSchema,
    }),
    output: z.strictObject({
      task: modelTaskSchema,
      evaluation_id: idSchema,
      /** They hold from the next run. */
      bars: passBarsSchema,
      before: passBarsSchema,
    }),
    show: showsSuite,
  }),
});
