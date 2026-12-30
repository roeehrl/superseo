/** `product` of the main registry: Registered products and their profiles */
import { z } from 'zod';
import { factStateSchema } from '../../manifest/machines/fact.ts';
import { productStateSchema } from '../../manifest/machines/product.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { agentRowSchema } from './agent.ts';
import { givenWrittenFromSchema, writtenFromSchema } from './audience.ts';
import { daysSchema, metricValueSchema, namedWindows } from './metric.ts';
import { runRowSchema } from './run.ts';
import { recognizedLinkSchema, sourceSchema } from './source.ts';

const actSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

/** The days that a window of two days names, or null where one of them is no day. */
export function daysOfWindow(window: string) {
  const [from = '', to = '', ...more] = window.split('_');
  const days = daysSchema.safeParse({ from, to });
  return days.success && more.length === 0 && from <= to ? days.data : null;
}

/** A listed window, or its first and its last day in one text, such as `2026-12-15_2027-01-11`. */
export const productWindowSchema = z.union([
  z.enum(namedWindows),
  z.string().refine((text) => daysOfWindow(text) !== null, 'Give two days as 2026-12-15_2027-01-11.'),
]);
export type ProductWindow = z.infer<typeof productWindowSchema>;

// ----------------------------------------------------------------------------------------------- the product

/** 02 section 4, 18a section 2.2. */
export const productTypeSchema = z.enum([
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'open_source',
  'appliance',
  'business_platform',
]);
export type ProductType = z.infer<typeof productTypeSchema>;

/** Where a product is found: the six engines that bring people, and its own site. */
export const productSurfaceSchema = z.enum([
  'search',
  'answers',
  'stores',
  'oss',
  'communities',
  'outreach',
  'site',
]);
export type ProductSurface = z.infer<typeof productSurfaceSchema>;

/** A language tag such as `en` or `pt-BR`. */
const languageTagSchema = z.string().regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/, {
  error: 'A language tag such as "en" or "pt-BR"',
});

/** The step of the onboarding that a product opens in place of its own screens. 18a section 7. */
export const onboardingStepSchema = z.enum(['learning', 'profile', 'plan']);

export const productRowSchema = z.strictObject({
  id: idSchema,
  /** Its name in addresses, as in `/p/<key>`. It never changes. */
  key: z.string(),
  name: z.string(),
  /** Null until a person picks it or confirms the one that the Learner proposed. */
  type: productTypeSchema.nullable(),
  /** From the newest confirmed profile, or from the newest one while none is confirmed. Null before the first. */
  one_line: z.string().nullable(),
  state: productStateSchema,
  /** Why it is where it is, such as a pause that holds the learning. */
  state_reason: z.string().nullable(),
  state_changed_at: timestampSchema,
  /** Null: the onboarding is over. */
  onboarding: onboardingStepSchema.nullable(),
  /** Its own pause. A pause is no state. An archived product is paused too, so that nothing is decided for it. */
  paused: z.boolean(),
  /** Who paused it (name or label) and when, when paused. */
  paused_by: z.string().nullable(),
  paused_at: timestampSchema.nullable(),
  /** What waits for a person. A thing that waits in two ways is counted once. */
  waits: z.strictObject({
    tasks: z.int(),
    approvals: z.int(),
    handoffs: z.int(),
    /** Questions about the product. No other work waits for one. */
    questions: z.int(),
    /**
     * What is proposed and waits for a yes: the profile, plan items, campaigns, audiences, revisions, lessons and
     * versions of the prompt set. `decision.list` has each but the profile, with what happens if nobody answers.
     */
    decisions: z.int(),
    total: z.int(),
  }),
  created_at: timestampSchema,
});
export type ProductRow = z.infer<typeof productRowSchema>;

/** One product as every change of it answers. `product.get` has the readings too. */
export const productSchema = productRowSchema.extend({
  /** Pricing, where it runs, how it is distributed, its licence. From the profile that `one_line` is from. */
  traits: z.array(z.string()),
  /** The surfaces that its type has a screen for. */
  surfaces: z.array(productSurfaceSchema),
  /** Its own languages. Empty: those of the organization. */
  languages: z.array(z.string()),
  /** The minutes a week a person can give it. */
  weekly_minutes: z.int(),
  /** The day of the week on which its sample rounds open. */
  sample_day: z.string(),
  pause: actSchema.nullable(),
  /** While a profile is proposed: when the person is reminded, and when the plan goes on without a yes. */
  profile_reminder_at: timestampSchema.nullable(),
  profile_go_on_at: timestampSchema.nullable(),
  sources: z.int(),
  supervisor: agentRowSchema
    .pick({ id: true, name: true, state: true, since: true, paused_by: true, next_turn_at: true })
    .nullable(),
  /** The run of the Learner that began last. */
  learner_run: runRowSchema.pick({ id: true, state: true, created_at: true, finished_at: true }).nullable(),
  created_by: actorSchema.nullable(),
});
export type Product = z.infer<typeof productSchema>;

/** One petal of the exposure rose. 18a section 9.1. */
export const surfaceReadingSchema = z.strictObject({
  surface: productSurfaceSchema,
  name: z.string(),
  /** The reading that the petal shows, in the unit of `reading`. Null: an empty petal. */
  value: z.number().nullable(),
  /** Why there is no value, or what to know of the one there is. */
  why: z.string().nullable(),
  /** The petal's own number. For a product in several stores one for each store, and `value` is their sum. */
  readings: z.array(metricValueSchema),
  /** What is read beside it, such as the impressions beside the clicks. */
  beside: z.array(metricValueSchema),
});
export type SurfaceReading = z.infer<typeof surfaceReadingSchema>;

// ----------------------------------------------------------------------------------------------- the profile

/** An open question about the product. 27 section 3, 21 section 26. */
export const productQuestionSchema = z.strictObject({
  id: z.string(),
  question: z.string(),
  /** The claim that the answer would settle. */
  claim: z.string().nullable(),
  place: z.string().nullable(),
  choices: z.array(z.string()),
  /**
   *   open       nobody has answered
   *   went_on    `answer_by` has passed: drafts are written without the claim, and it can still be answered
   *   answered   a person answered it
   */
  state: z.enum(['open', 'went_on', 'answered']),
  asked_at: timestampSchema.nullable(),
  answer_by: timestampSchema.nullable(),
  answer: z.string().nullable(),
  answered: actSchema.nullable(),
});
export type ProductQuestion = z.infer<typeof productQuestionSchema>;

const profileStateSchema = z.enum(['proposed', 'confirmed']);

const profileVersionSchema = z.strictObject({
  id: idSchema,
  version: z.int(),
  state: profileStateSchema,
  /** Who saved it, and when. */
  saved: actSchema,
  run_id: idSchema.nullable(),
  confirmed: actSchema.nullable(),
});

/** One version of the profile. What its claims quote from the sources stands in `outside`. */
export const productProfileSchema = profileVersionSchema.extend({
  one_line: z.string(),
  one_line_from: writtenFromSchema,
  description: z.string(),
  description_from: writtenFromSchema,
  proposed_type: productTypeSchema.nullable(),
  type_reasons: z.string(),
  /** The name is also an ordinary word, so a match in an answer is unclear. */
  name_is_ambiguous: z.boolean(),
  /** Empty where no source says it. */
  pricing: z.string(),
  surfaces: z.array(z.string()),
  traits: z.array(z.string()),
  claims: z.array(
    z.strictObject({
      /** From 1. The quote behind it is in `outside`, with the source `claim <n>`. */
      n: z.int(),
      claim: z.string(),
      source_id: idSchema.nullable(),
      /** The address, or the file and line. */
      place: z.string().nullable(),
      has_quote: z.boolean(),
    }),
  ),
  /** What no source says. */
  gaps: z.array(z.string()),
  /** Others in the same space. */
  alternatives: z.array(
    z.strictObject({
      name: z.string(),
      how_it_differs: z.string().nullable(),
      /** How many public threads name it. */
      named_in: z.int().nullable(),
    }),
  ),
  confidence: z.number().nullable(),
  questions: z.array(productQuestionSchema),
});
export type ProductProfile = z.infer<typeof productProfileSchema>;

// ---------------------------------------------------------------------------------------------- the diagrams

export const diagramKindSchema = z.enum(['strategy', 'flow', 'relationships', 'keywords', 'communities']);
export type DiagramKind = z.infer<typeof diagramKindSchema>;

const recordSchema = z.strictObject({ kind: z.string(), id: idSchema });

/** A box, a bubble or a point. 18b section 2.6. */
export const diagramNodeSchema = z.strictObject({
  /** The id of its record. What is no record has an id that stays the same from call to call. */
  id: idSchema,
  /** Null for words from outside: they stand in `outside`, with this node's id as their source. */
  title: z.string().nullable(),
  detail: z.string().nullable(),
  /** Who acts in it, or what it is. */
  kind: z.enum(['platform', 'agent', 'person', 'outside', 'stored', 'refused', 'decision']),
  /** The id of its column, where the drawing has columns. */
  column: z.string().nullable(),
  route: z.enum(['api', 'browser', 'by_hand', 'pull_request']).nullable(),
  text_tier: z.enum(['brief_only', 'assisted_draft', 'draft_ok']).nullable(),
  state: z.enum(['waits_for_person', 'agent_works', 'held', 'planned', 'done']).nullable(),
  /** How many it stands for. */
  holds: z.int().nullable(),
  /** Its number is too small to read, and is drawn hollow. */
  too_small: z.boolean(),
  /** Its source is not connected. It is labelled so, and never empty or zero. */
  not_connected: z.boolean(),
  record: recordSchema.nullable(),
  /** The keyword map. */
  keyword: z
    .strictObject({
      /** The id of its cluster. */
      cluster: z.string(),
      position: z.number(),
      impressions: z.int(),
      clicks: z.int(),
    })
    .nullable(),
  /** The community map. Null in a field: nobody has looked. */
  community: z
    .strictObject({
      /** From 0 to 1. */
      fit: z.number().nullable(),
      /** From 0, a place that bans makers, to 1, one that welcomes them. */
      openness: z.number().nullable(),
      /** `part`: we take part. `none`: we do not. `ours`: our own place. */
      taking: z.enum(['part', 'none', 'ours']),
    })
    .nullable(),
});
export type DiagramNodeRow = z.infer<typeof diagramNodeSchema>;

export const diagramLinkSchema = z.strictObject({
  id: z.string(),
  from: idSchema,
  to: idSchema,
  label: z.string().nullable(),
  /** Whose way it is. */
  tone: z.enum(['plain', 'person', 'agent', 'refused']),
  dashed: z.boolean(),
});
export type DiagramLinkRow = z.infer<typeof diagramLinkSchema>;

const diagramNumberSchema = z.strictObject({
  name: z.string(),
  value: z.number().nullable(),
  unit: z.string(),
  /** The metric, where it is one of the catalog: `metric.lineage` opens it. */
  metric: z.string().nullable(),
  source: z.string(),
  /** The last day it covers. */
  as_of: dateSchema.nullable(),
  /** Why there is none, or what to know of it. */
  why: z.string().nullable(),
});

export const productDiagramSchema = z.strictObject({
  product_id: idSchema,
  diagram: diagramKindSchema,
  /** False: no plan item was accepted yet, so the drawing has what is known without one. */
  has_plan: z.boolean(),
  /** What the numbers cover. Null where the drawing has none. */
  window: daysSchema.nullable(),
  /** The Monday to the Sunday whose tasks are drawn. Null where the drawing has none. */
  week: daysSchema.nullable(),
  columns: z.array(z.strictObject({ id: z.string(), name: z.string(), nodes: z.int() })),
  /** The groups of queries of the keyword map. */
  clusters: z.array(z.strictObject({ id: z.string(), name: z.string() })),
  nodes: z.array(diagramNodeSchema),
  links: z.array(diagramLinkSchema),
  /** The parts that a source would fill which is not connected, or has said nothing yet. */
  missing: z.array(z.strictObject({ part: z.string(), why: z.string() })),
  /** The node that was asked for. */
  chosen: z
    .strictObject({
      node_id: idSchema,
      /** What it is, in one or two sentences. Null where there is no more to say than its title. */
      what: z.string().nullable(),
      numbers: z.array(diagramNumberSchema),
      plan_items: z.array(z.strictObject({ id: idSchema, title: z.string(), state: z.string() })),
      /** The records it was drawn from, with an address where they have one. */
      sources: z.array(recordSchema.extend({ name: z.string(), url: z.string().nullable() })),
    })
    .nullable(),
});
export type ProductDiagram = z.infer<typeof productDiagramSchema>;

// -------------------------------------------------------------------------------------------- the operations

const linksSchema = z.array(z.string().trim().min(1).max(2000)).min(1).max(20);
const nameSchema = z.string().trim().min(1).max(100);
const learning = { screen: 'Onboard2Learning' } as const;

const learningSchema = z.strictObject({
  product_id: idSchema,
  run_id: idSchema,
  /** The sources that the run reads. */
  source_ids: z.array(idSchema),
  state: productStateSchema,
  /** A run that reads them was under way, and this is that run. */
  was_running: z.boolean(),
});

/** Words that were copied from a source. An answer gives them back in `outside` alone. */
const quoteSchema = z.strictObject({
  quote: z.string().max(4000),
  /** What it is: a page, a file. */
  from: z.string().max(200),
  /** Where it was read: an address, or a file and line. */
  source: z.string().max(2000),
  read_at: timestampSchema,
});

const newClaimSchema = z.strictObject({
  claim: z.string().trim().min(1).max(2000),
  /** A source of the product. The claim keeps its place alone where it is none of them. */
  source_id: idSchema.nullable().default(null),
  /** The address, or the file and line. */
  place: z.string().trim().max(2000).nullable().default(null),
  evidence: quoteSchema.optional(),
});

const newQuestionSchema = z.strictObject({
  question: z.string().trim().min(1).max(2000),
  /** The claim that the answer would settle. Drafts are written without it until then. */
  claim: z.string().trim().max(2000).nullable().default(null),
  choices: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
  place: z.string().trim().max(2000).optional(),
  evidence: quoteSchema.optional(),
});

const entriesSchema = z.array(z.string().trim().min(1).max(2000)).max(100);

/** What the confirmation takes with it. */
const countsSchema = z.strictObject({ facts: z.int(), never_say: z.int(), audiences: z.int() });

const ofProduct = z.strictObject({ product_id: idSchema });
const ofProductWithReason = ofProduct.extend({ reason: typedReasonSchema.optional() });

export default mainContracts('product', {
  'product.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: every state but `archived`. */
      states: z.array(productStateSchema).min(1).optional(),
      /** The one product with this key. */
      key: z.string().max(200).optional(),
    }),
    output: pageOf(productRowSchema),
  }),

  'product.get': operation({
    input: z.strictObject({ product_id: idSchema, window: productWindowSchema.default('28d') }),
    output: productSchema.extend({
      window: daysSchema,
      readings: z.array(surfaceReadingSchema),
      /** The first day with a whole window behind it. Null: it is there, or nothing is connected yet. */
      first_reading_on: dateSchema.nullable(),
    }),
  }),

  'product.register': operation({
    input: z.strictObject({
      name: nameSchema,
      /** As they were pasted. `github.com/owner/name` is enough. */
      links: linksSchema,
      /** Left out: the Learner proposes it. */
      type: productTypeSchema.optional(),
      languages: z.array(languageTagSchema).max(20).optional(),
      /** What the links do not say, for the Learner. It is taken as the person's word, and no fact rests on it. */
      note: z.string().trim().min(1).max(4000).optional(),
    }),
    output: z.strictObject({
      product_id: idSchema,
      product: productSchema,
      sources: z.array(sourceSchema),
      /** The run of the Learner. Null: it could not start, and `product.state_reason` says why. */
      run_id: idSchema.nullable(),
    }),
    show: { while: learning, result: learning },
  }),

  'product.links_check': operation({
    input: z.strictObject({ links: linksSchema }),
    output: z.strictObject({
      /** One for each link, in their order. */
      items: z.array(
        z.strictObject({
          /** As it was pasted. */
          given: z.string(),
          /** Null: this is no address of the public web. */
          link: recognizedLinkSchema.nullable(),
          reachable: z.boolean(),
          /** Why not. */
          reason: z.string().nullable(),
        }),
      ),
      /** The type that the links point to. Null: they do not say. */
      likely_type: productTypeSchema.nullable(),
      likely_because: z.string().nullable(),
    }),
  }),

  'product.diagram_get': operation({
    input: z.strictObject({
      product_id: idSchema,
      diagram: diagramKindSchema.default('strategy'),
      /** A node of the drawing: what it is, its numbers and what is behind it. */
      node: idSchema.optional(),
      window: productWindowSchema.default('28d'),
      /** A day of the week whose tasks are drawn. Left out: today. */
      week: dateSchema.optional(),
    }),
    output: productDiagramSchema,
  }),

  'product.update': operation({
    /** What is left out stays as it is. */
    input: z.strictObject({
      product_id: idSchema,
      name: nameSchema.optional(),
      type: productTypeSchema.optional(),
      /** Empty: those of the organization. */
      languages: z.array(languageTagSchema).max(20).optional(),
      weekly_minutes: z
        .int()
        .min(0)
        .max(7 * 24 * 60)
        .optional(),
    }),
    output: productSchema,
  }),

  'product.learn': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** Reads this one again. Left out: every source. */
      source_id: idSchema.optional(),
    }),
    output: learningSchema,
    show: { while: learning, result: { screen: 'Onboard3Profile' } },
  }),

  'product.profile_get': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** Left out: the newest. */
      version: z.int().min(1).optional(),
    }),
    output: z.strictObject({
      product_id: idSchema,
      product_state: productStateSchema,
      /** What the person who registered it wrote for the Learner. Their word, and no source of a fact. */
      note_for_learner: z.string().nullable(),
      /** Null before the first profile. */
      profile: productProfileSchema.nullable(),
      /** That of the profile. */
      one_line: z.string().nullable(),
      /** The newest first. */
      versions: z.array(profileVersionSchema),
      /** The questions of the newest version that nobody has answered, whichever version was asked for. */
      open_questions: z.array(productQuestionSchema),
      /** The questions of the newest version that have been answered. */
      answered_questions: z.array(productQuestionSchema).optional(),
      /** What the confirmation would take with it, unless the person takes it out. */
      proposed: countsSchema.extend({
        /** Stands for exactly what waits now. `product.profile_confirm` takes it back. */
        fingerprint: z.string(),
      }),
    }),
  }),

  'product.profile_save': operation({
    /**
     * What is left out stays as the newest version has it. The first version needs `one_line`. The claims are
     * proposed as facts and the audiences as audiences, each once.
     */
    input: z.strictObject({
      product_id: idSchema,
      /** The run whose result this is. Only the platform's agents name one. */
      run_id: idSchema.optional(),
      one_line: z.string().trim().min(1).max(500).optional(),
      /** Where it was read. Left out with a new line: it is the caller's own wording. So with the description. */
      one_line_from: givenWrittenFromSchema.optional(),
      description: z.string().trim().max(20_000).optional(),
      description_from: givenWrittenFromSchema.optional(),
      proposed_type: productTypeSchema.optional(),
      type_reasons: z.string().trim().max(4000).optional(),
      /** The second likeliest type, where the sources leave it open. It is told with the reasons. */
      other_type: productTypeSchema.nullable().optional(),
      name_is_ambiguous: z.boolean().optional(),
      pricing: z.string().trim().max(4000).optional(),
      surfaces: entriesSchema.optional(),
      traits: entriesSchema.optional(),
      claims: z.array(newClaimSchema).max(500).optional(),
      gaps: entriesSchema.optional(),
      alternatives: z
        .array(
          z.strictObject({
            name: z.string().trim().min(1).max(200),
            how_it_differs: z.string().trim().max(2000).nullable().default(null),
            named_in: z.int().min(0).nullable().default(null),
          }),
        )
        .max(50)
        .optional(),
      /**
       * New questions. One that was asked before keeps its answer or its time, and one that is open stays open
       * though it is not here.
       */
      questions: z.array(newQuestionSchema).max(7).optional(),
      confidence: z.number().min(0).max(1).optional(),
      audiences: z
        .array(
          z.strictObject({
            name: z.string().trim().min(1).max(200),
            description: z.string().trim().max(2000).default(''),
            written_from: givenWrittenFromSchema.optional(),
          }),
        )
        .max(30)
        .optional(),
      /** What the run read, and what it could not, for the audit log. A profile rests on one source or more. */
      sources_read: z.array(idSchema).min(1).max(100).optional(),
      not_read: z
        .array(z.strictObject({ source: z.string().max(2000), why: z.string().max(2000) }))
        .max(500)
        .optional(),
    }),
    output: z.strictObject({
      product_id: idSchema,
      product_state: productStateSchema,
      profile: productProfileSchema,
      /** What this version proposed beside itself. What was there already is not proposed again. */
      proposed: z.strictObject({ facts: z.int(), audiences: z.int() }),
      /** The task that asks a person to confirm it, where the product was past its first profile. */
      task_id: idSchema.nullable(),
    }),
  }),

  'product.question_answer': operation({
    input: z.strictObject({
      product_id: idSchema,
      question_id: z.string().min(1).max(200),
      /** One of its choices, or the person's own words. */
      answer: z.string().trim().min(1).max(4000),
      /**
       * The answer as a statement that a draft may make, such as "It runs on Windows, as experimental". It is
       * proposed as a fact. Left out: the answer makes none, such as "Never make this claim".
       */
      fact: z.string().trim().min(1).max(1000).optional(),
    }),
    output: z.strictObject({
      product_id: idSchema,
      question: productQuestionSchema,
      /** The proposed fact, or the one that said the same already. */
      fact: z.strictObject({ id: idSchema, statement: z.string(), state: factStateSchema }).nullable(),
      /** The questions that nobody has answered yet. */
      still_open: z.int(),
    }),
  }),

  'product.profile_confirm': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** The version that the person read. A newer one refuses it. */
      version: z.int().min(1),
      /**
       * `proposed.fingerprint` of the `product.profile_get` that the person read. It is refused when something
       * else waits by now, so that nobody confirms a fact they did not see.
       */
      fingerprint: z.string().min(1).max(100),
      /** Proposed facts that the person took out. They become rejected, and the rest is confirmed. */
      without_fact_ids: z.array(idSchema).max(500).default([]),
      /** Proposed never-say entries that the person took out. */
      without_never_say_ids: z.array(idSchema).max(500).default([]),
    }),
    output: z.strictObject({
      product: productSchema,
      profile: profileVersionSchema,
      confirmed: countsSchema,
      rejected: z.strictObject({ facts: z.int(), never_say: z.int() }),
      /** Questions stay open, and hold nothing. */
      open_questions: z.int(),
    }),
    show: { result: { screen: 'Onboard4Plan' } },
  }),

  'product.pause': operation({
    input: ofProductWithReason,
    output: z.strictObject({
      product: productSchema,
      /** Runs that stand still, and go on from their last step after the pause. */
      runs_held: z.int(),
      /** Tasks that wait with the reason, and are planned again after the pause. */
      tasks_held: z.int(),
      /** Approved items that have not left. They are kept. */
      items_waiting: z.int(),
    }),
  }),

  'product.resume': operation({
    input: ofProductWithReason,
    output: z.strictObject({
      product: productSchema,
      runs_resumed: z.int(),
      tasks_released: z.int(),
      items_waiting: z.int(),
      /** What still holds its runs or its outbound work, such as a pause of the organization. Null: nothing. */
      still_stopped: z.string().nullable(),
    }),
  }),

  'product.archive': operation({
    input: ofProductWithReason,
    output: z.strictObject({
      product: productSchema,
      runs_stopped: z.int(),
      tasks_cancelled: z.int(),
      /** Requests that waited for a yes, and approved items that had not left. */
      requests_withdrawn: z.int(),
      standing_approvals_ended: z.int(),
    }),
  }),

  'product.restore': operation({ input: ofProduct, output: productSchema }),

  'product.delete': operation({
    input: ofProductWithReason,
    output: z.strictObject({
      product_id: idSchema,
      key: z.string(),
      name: z.string(),
      /** How much went with it. */
      deleted: z.array(z.strictObject({ kind: z.string(), count: z.int() })),
      /** The placements that stay, without their product. */
      placements_kept: z.int(),
    }),
  }),
});
