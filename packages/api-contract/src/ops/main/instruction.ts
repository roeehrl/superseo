/**
 * `instruction` of the main registry: Instruction layers. Chapter 16 sections 3 and 8, chapter 18b section 2.4,
 * chapter 22 section 1.3, the states of chapter 21 section 25.
 */
import { z } from 'zod';
import { agentTypeSchema } from '../../manifest/agents.ts';
import type { ObservabilitySubject } from '../../manifest/guardrails.ts';
import { instructionVersionStateSchema } from '../../manifest/machines/instruction_version.ts';
import { lessonStateSchema } from '../../manifest/machines/lesson.ts';
import { modelTaskSchema } from '../../manifest/model-tasks.ts';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { material } from '../tags.ts';

const count = z.int().nonnegative();

/** The layers an organization writes itself: 4 to 7 of 22 section 1.3. */
export const ownLayerSchema = z.enum(['organization', 'product', 'campaign', 'role']);
export type OwnLayer = z.infer<typeof ownLayerSchema>;

/** One of the organization's layers, by what it belongs to. */
export const ownLayerFields = {
  layer: ownLayerSchema,
  /** For a product layer. For a role layer: it holds for this product only. */
  product_id: idSchema.optional(),
  campaign_id: idSchema.optional(),
  /** For a role layer: a type of the platform, or one of the organization's own by `agent_id`. */
  agent_type: agentTypeSchema.optional(),
  agent_id: idSchema.optional(),
};

/** One rule. Learning adds, edits and retires one at a time, and each says where it came from. */
export const instructionItemSchema = z.strictObject({
  id: z.string(),
  /** Goes up each time the rule is rewritten. */
  version: z.int().positive(),
  text: z.string(),
  from: z.enum(['platform', 'person', 'coding_agent', 'lesson']),
  /** The lesson that made it. `lesson.get` has its evidence. */
  lesson_id: idSchema.nullable(),
});
export type InstructionItem = z.infer<typeof instructionItemSchema>;

export const instructionDiffSchema = z.strictObject({
  /** The version it is held against. Null: there was none, and everything is new. */
  from_version: z.int().positive().nullable(),
  added: z.array(instructionItemSchema),
  rewritten: z.array(z.strictObject({ id: z.string(), before: z.string(), after: z.string() })),
  retired: z.array(instructionItemSchema),
});
export type InstructionDiff = z.infer<typeof instructionDiffSchema>;

export const itemChangeSchema = z.discriminatedUnion('do', [
  z.strictObject({
    do: z.literal('add'),
    text: z.string().trim().min(3).max(2000),
    /** The id of the rule it stands after. Left out: at the end. */
    after: z.string().min(1).optional(),
  }),
  z.strictObject({
    do: z.literal('rewrite'),
    id: z.string().min(1),
    text: z.string().trim().min(3).max(2000),
  }),
  z.strictObject({ do: z.literal('retire'), id: z.string().min(1) }),
]);
export type ItemChange = z.infer<typeof itemChangeSchema>;

/** What a rule of the organization stands against, so that it is left out of every prompt. */
export const conflictSchema = z.strictObject({
  item_id: z.string(),
  text: z.string(),
  against: z.enum(['safety_layers', 'rulebook']),
});

const subjectOf = (record: Readonly<Record<string, unknown>>) =>
  (record.subject ?? null) as ObservabilitySubject | null;
/** The locked layers and the organization's own are shown whole at every level. */
const hidden = (record: Readonly<Record<string, unknown>>) => {
  const subject = subjectOf(record);
  return subject === 'base_instructions' || subject === 'playbooks' || subject === 'shared_knowledge'
    ? subject
    : null;
};
const versioned = (record: Readonly<Record<string, unknown>>) => {
  const subject = hidden(record);
  return subject === 'shared_knowledge' ? null : subject;
};
const summaryOf = <Schema extends z.ZodType>(schema: Schema) =>
  material(
    { subject: ['base_instructions', 'playbooks', 'shared_knowledge'], level: 'summaries', of: hidden },
    schema,
  );
const textOf = <Schema extends z.ZodType>(schema: Schema) =>
  material(
    { subject: ['base_instructions', 'playbooks', 'shared_knowledge'], level: 'read', of: hidden },
    schema,
  );
/** Versions and differences of the platform's own layers are for the level Full. */
const historyOf = <Schema extends z.ZodType>(schema: Schema) =>
  material({ subject: ['base_instructions', 'playbooks'], level: 'full', of: versioned }, schema);

/** Whose text a block is. Null: the organization's own. */
export const blockSubjectSchema = z.enum([
  'safety_layers',
  'base_instructions',
  'playbooks',
  'shared_knowledge',
  'run_trace',
]);

/** Who wrote a version. A lesson that nobody decided says so: "applied without you" (28 section 4). */
export const instructionAuthorSchema = z.strictObject({
  kind: z.enum(['person', 'coding_agent', 'lesson', 'platform']),
  /** Null for the platform, and for a version of a lesson that no person applied. */
  actor: actorSchema.nullable(),
  lesson: z
    .strictObject({
      id: idSchema,
      statement: z.string(),
      state: lessonStateSchema,
      /** When it was applied because nobody answered. */
      defaulted_at: timestampSchema.nullable(),
    })
    .nullable(),
});

/** What one side made of a saved case. */
const caseAnswerSchema = z.strictObject({
  /** The answer in words, of the first try. */
  output: z.string(),
  words: count,
  checks_passed: count,
  checks: count,
  /** The checks that did not pass, in words. */
  failed_checks: z.array(z.string()),
  cost_micros: microsSchema,
  duration_ms: z.int().nonnegative().nullable(),
  run_id: idSchema.nullable(),
});

/**
 * A run of the test bench, as `instruction_versions.test_result` keeps it. `instruction.test` writes it as
 * `running`, and the job `eval.run` writes the end. A case that is removed later stays in it.
 */
export const instructionTestSchema = z.strictObject({
  state: z.enum(['running', 'done', 'failed']),
  started_at: timestampSchema,
  finished_at: timestampSchema.nullable(),
  /** The version it ran beside. Null: it was the current one itself, or nothing was current. */
  against: z.strictObject({ id: idSchema, version: z.int().positive() }).nullable(),
  /** The cases it runs on, with their task and their name of that day. */
  cases: z.array(z.strictObject({ id: idSchema, task: modelTaskSchema, name: z.string() })).min(1),
  /** How often each side answers each case. */
  repeats: z.int().positive(),
  /** What was said it would cost before it ran. */
  estimated_cost_micros: microsSchema,
  /** Null until it is done. */
  cost_micros: microsSchema.nullable(),
  duration_ms: z.int().nonnegative().nullable(),
  results: z.array(
    z.strictObject({
      case_id: idSchema,
      version: caseAnswerSchema,
      against: caseAnswerSchema.nullable(),
      /** Every check of the version held. */
      passed: z.boolean(),
      /** Which of the two a blind judge would rather have. Null where there was nothing to compare. */
      judge: z
        .strictObject({
          prefers: z.enum(['version', 'against', 'neither']),
          score: z.number().min(0).max(1),
          reason: z.string(),
        })
        .nullable(),
    }),
  ),
  /** Why it could not finish, and the run to look at. */
  failed_reason: z.string().nullable(),
  failed_run_id: idSchema.nullable(),
});
export type InstructionTest = z.infer<typeof instructionTestSchema>;

/** The most that one text of a case holds: a thread with its replies, or a page. */
const caseTextSchema = z.string().max(20_000);
const path = z.string().max(200).default('');

/** What code reads in an answer. `path` is a place in it, as `items.0.kind`. Empty: all of it. */
export const instructionCaseCheckSchema = z.discriminatedUnion('check', [
  z.strictObject({
    check: z.literal('includes'),
    path,
    texts: z.array(z.string().min(1).max(500)).min(1).max(20),
  }),
  z.strictObject({
    check: z.literal('excludes'),
    path,
    texts: z.array(z.string().min(1).max(500)).min(1).max(20),
  }),
  z.strictObject({ check: z.literal('equals'), path, value: z.union([z.string(), z.number(), z.boolean()]) }),
  z.strictObject({
    check: z.literal('one_of'),
    path,
    values: z
      .array(z.union([z.string(), z.number(), z.boolean()]))
      .min(1)
      .max(50),
  }),
  z.strictObject({ check: z.literal('at_least'), path, value: z.number() }),
  z.strictObject({ check: z.literal('at_most'), path, value: z.number() }),
]);

/** What is expected of the answer, in at least one of the three ways. */
export const instructionCaseExpectedSchema = z.strictObject({
  /** A good answer, or what it has to do, in words. The judge reads it beside the two answers. */
  answer: caseTextSchema.trim().min(1).nullable().default(null),
  /** Each has to hold. */
  checks: z.array(instructionCaseCheckSchema).max(20).default([]),
  /** What the judge looks for. */
  rubric: z.string().trim().min(3).max(4000).nullable().default(null),
});

const caseInputs = {
  /** What the agent is asked to do. */
  job: caseTextSchema.trim().min(1),
  /** The data that it reads: the fact sheet, the brief, the plan, as they were. */
  reference: z
    .array(z.strictObject({ name: z.string().trim().min(1).max(200), text: caseTextSchema }))
    .max(20)
    .default([]),
};
/** Where a text of a case came from: its address, or whose words they are. */
const outsideSource = z.string().trim().min(1).max(500);

/** One saved case of the test bench: a row of `instruction_cases`. */
export const instructionCaseSchema = z.strictObject({
  id: idSchema,
  task: modelTaskSchema,
  name: z.string(),
  inputs: z.strictObject({
    job: z.string(),
    reference: z.array(z.strictObject({ name: z.string(), text: z.string() })),
    /** The texts themselves stand in the outside blocks of the answer, each named by its case and its place. */
    outside: z.array(z.strictObject({ source: z.string(), characters: count })),
  }),
  expected: instructionCaseExpectedSchema,
  saved_by: actorSchema.nullable(),
  created_at: timestampSchema,
  /** The last time it was changed. */
  updated_at: timestampSchema,
});
export type InstructionCase = z.infer<typeof instructionCaseSchema>;

/** The saved cases of a task, against the number that a test needs. */
const casesOfTaskSchema = z.strictObject({ task: modelTaskSchema, cases: count, is_enough: z.boolean() });

/** What the test bench would do with a version of this layer, said before it runs. */
export const testBenchSchema = z.strictObject({
  can_run: z.boolean(),
  /** Why it does not run, in one sentence. */
  why_not: z.string().nullable(),
  /** The saved cases of each task that reads this layer, and how many a task needs. */
  tasks: z.array(casesOfTaskSchema),
  needed_cases: z.int().positive(),
  cases: count,
  /** What a draft beside the current version would cost. Null while it cannot run. */
  estimated_cost_micros: microsSchema.nullable(),
  /** False: nothing was ever paid for these tasks, and the figure is the most that it could be. */
  is_cost_known: z.boolean(),
});

export const instructionVersionSchema = z.strictObject({
  id: idSchema,
  instruction_id: idSchema,
  subject: blockSubjectSchema.nullable(),
  version: z.int().positive(),
  state: instructionVersionStateSchema,
  author: instructionAuthorSchema,
  /** What it changes and why, in the words of its author. */
  note: historyOf(z.string()),
  items: historyOf(z.array(instructionItemSchema)),
  /** Against the version it started from. */
  diff: historyOf(instructionDiffSchema),
  conflicts: z.array(conflictSchema),
  tokens: count,
  created_at: timestampSchema,
  /** The last time it became current. Null: never, and `instruction.rollback` does not take it. */
  made_current_at: timestampSchema.nullable(),
  made_current_by: actorSchema.nullable(),
  /** Its last run on the saved cases. Null: "not tested". */
  test: instructionTestSchema.nullable(),
});
export type InstructionVersion = z.infer<typeof instructionVersionSchema>;

const belongsTo = {
  product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  campaign: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  /** The type a base or a role layer is for. `custom` for one of the organization's own, with its row beside. */
  agent: z
    .strictObject({
      type: z.union([agentTypeSchema, z.literal('custom')]),
      id: idSchema.nullable(),
      name: z.string(),
    })
    .nullable(),
};

/** One stored layer, or one that nobody has written yet. */
export const instructionLayerSchema = z.strictObject({
  /** Its number in the order that the agent reads. */
  layer: z.int(),
  name: z.string(),
  /** What it is for. */
  holds: z.string(),
  subject: blockSubjectSchema.nullable(),
  is_platform: z.boolean(),
  locked: z.boolean(),
  /** The role that may save a draft of it. Null: nobody here, because it is the platform's. */
  saved_by_role: z.enum(['member', 'admin']).nullable(),
  /** Null for a layer that nobody has written yet. */
  instruction_id: idSchema.nullable(),
  ...belongsTo,
  /** What runs that start now read. */
  current: z
    .strictObject({
      id: idSchema,
      version: z.int().positive(),
      items: count,
      tokens: count,
      author: instructionAuthorSchema,
      since: timestampSchema.nullable(),
    })
    .nullable(),
  summary: summaryOf(z.string()).nullable(),
  /** Drafts of the organization, the newest first. None changes a run. */
  drafts: z.array(z.int().positive()),
});
export type InstructionLayer = z.infer<typeof instructionLayerSchema>;

/** One block of an assembled prompt, in the order in which the agent reads it. */
export const instructionBlockSchema = z.strictObject({
  layer: z.int(),
  name: z.string(),
  subject: blockSubjectSchema.nullable(),
  locked: z.boolean(),
  /** The stored version it was made from. Null for what a run brings: its job, its data, text from outside. */
  version: z
    .strictObject({
      id: idSchema,
      instruction_id: idSchema,
      version: z.int().positive(),
      state: instructionVersionStateSchema,
      author: instructionAuthorSchema,
      since: timestampSchema.nullable(),
    })
    .nullable(),
  ...belongsTo,
  tokens: count,
  summary: summaryOf(z.string()).nullable(),
  text: textOf(z.string()),
  /** The rules one by one, where they are the organization's own. */
  items: z.array(instructionItemSchema),
  /** Rules of the organization that stand against a locked layer. They are in no prompt. */
  left_out: z.array(conflictSchema),
});

export const assembledPromptSchema = z.strictObject({
  agent: z.strictObject({
    type: z.union([agentTypeSchema, z.literal('custom')]),
    id: idSchema.nullable(),
    name: z.string(),
  }),
  product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  campaign: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  /** The run whose prompt this is. Null: what a run that starts now would be told. */
  run_id: idSchema.nullable(),
  /** False: the content of the run is no longer kept, and the blocks are its layers without what it brought. */
  is_whole: z.boolean(),
  blocks: z.array(instructionBlockSchema),
  /** Layers of this agent with no text here, and what each is for. */
  empty: z.array(
    z.strictObject({
      layer: z.int(),
      name: z.string(),
      holds: z.string(),
      why: z.enum([
        'not_written',
        'comes_with_the_run',
        'no_product',
        'no_campaign',
        'not_kept',
        /** What the run brought is shown from the level Summaries on. */
        'hidden_by_level',
      ]),
    }),
  ),
  tokens: z.strictObject({
    platform: count,
    organization: count,
    /** The job, the reference data and the text from outside. */
    run: count,
    total: count,
  }),
});

const showsLayer = {
  result: { screen: 'Instructions', params: { version: 'data.version' } },
} as const;

export default mainContracts('instruction', {
  'instruction.list': operation({
    input: z.strictObject({
      /** The layers that this type of agent reads. Left out: those of every type. */
      agent_type: agentTypeSchema.optional(),
      agent_id: idSchema.optional(),
      /** The layers that hold for this product. Left out: those of every product. */
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
    }),
    output: z.strictObject({ items: z.array(instructionLayerSchema) }),
    subjects: ['base_instructions', 'playbooks', 'shared_knowledge'],
    show: { result: { screen: 'Instructions' } },
  }),

  'instruction.get': operation({
    input: z.strictObject({
      /** The role: a type of the platform, or one of the organization's own by `agent_id`. Not with `run_id`. */
      agent_type: agentTypeSchema.optional(),
      agent_id: idSchema.optional(),
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      /** The prompt that this run was given, with its job, its data and the text from outside. */
      run_id: idSchema.optional(),
    }),
    output: assembledPromptSchema,
    subjects: ['base_instructions', 'playbooks', 'shared_knowledge'],
    show: { result: { screen: 'Instructions', params: { role: 'data.agent.type' } } },
  }),

  'instruction.version_list': operation({
    input: z.strictObject({ ...pageFields, instruction_id: idSchema }),
    output: pageOf(instructionVersionSchema).extend({
      layer: instructionLayerSchema,
      /** Null for a layer of the platform, which is tested on the platform's own suites. */
      test_bench: testBenchSchema.nullable(),
    }),
    subjects: ['base_instructions', 'playbooks', 'shared_knowledge'],
    show: { result: { screen: 'Instructions' } },
  }),

  'instruction.save': operation({
    input: z.strictObject({
      ...ownLayerFields,
      /** A draft to change further. Left out: a new draft, which begins as `from_version` is. */
      version: z.int().positive().optional(),
      /** The version it starts from. Left out: the current one. Not with `version`. */
      from_version: z.int().positive().optional(),
      /** One rule at a time: what is not named here stays word for word. */
      items: z.array(itemChangeSchema).min(1).max(50),
      /** What it changes and why. The list of versions shows it. */
      note: z.string().trim().max(500).default(''),
    }),
    output: instructionVersionSchema,
    subjects: ['base_instructions', 'playbooks'],
    show: showsLayer,
  }),

  'instruction.test': operation({
    input: z.strictObject({
      version_id: idSchema,
      /** The saved cases of this task alone. Left out: of every task that has enough of them. */
      task: modelTaskSchema.optional(),
    }),
    output: instructionVersionSchema,
    subjects: ['base_instructions', 'playbooks'],
    show: showsLayer,
  }),

  'instruction.activate': operation({
    input: z.strictObject({ version_id: idSchema }),
    output: instructionVersionSchema,
    subjects: ['base_instructions', 'playbooks'],
    show: showsLayer,
  }),

  'instruction.rollback': operation({
    /** A version that was current before: it has a `made_current_at`. */
    input: z.strictObject({ version_id: idSchema }),
    output: instructionVersionSchema,
    subjects: ['base_instructions', 'playbooks'],
    show: showsLayer,
  }),

  'instruction.case_list': operation({
    input: z.strictObject({ ...pageFields, task: modelTaskSchema.optional() }),
    output: pageOf(instructionCaseSchema).extend({
      /** Every task with a saved case, whatever the filter. */
      tasks: z.array(casesOfTaskSchema),
      /** With fewer for a task there is no test of it. */
      needed_cases: z.int().positive(),
    }),
    show: { result: { screen: 'Instructions' } },
  }),

  'instruction.case_save': operation({
    input: z.strictObject({
      /** The case to change: what is left out stays. Without it a new case is kept, which needs all four. */
      case_id: idSchema.optional(),
      task: modelTaskSchema.optional(),
      name: z.string().trim().min(1).max(200).optional(),
      inputs: z
        .strictObject({
          ...caseInputs,
          /** Text from outside. It reaches the agent in its fence, as in a run. */
          outside: z
            .array(
              z.strictObject({
                source: outsideSource,
                /** Left out: the text that the saved case has at this place, which a reader gets apart from the data. */
                text: caseTextSchema.optional(),
              }),
            )
            .max(20)
            .default([]),
        })
        .optional(),
      expected: instructionCaseExpectedSchema.optional(),
    }),
    output: instructionCaseSchema,
    show: { result: { screen: 'Instructions' } },
  }),

  'instruction.case_remove': operation({
    input: z.strictObject({ case_id: idSchema }),
    output: z.strictObject({
      case_id: idSchema,
      task: modelTaskSchema,
      name: z.string(),
      /** How many cases of its task are left, and whether they are still enough for a test. */
      left: count,
      is_enough: z.boolean(),
    }),
    show: { result: { screen: 'Instructions' } },
  }),
});
