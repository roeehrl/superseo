/**
 * `knowledge` of the main registry: The knowledge browser. Chapter 16 sections 4 to 6 and 13, chapter 18a section
 * 12.5, the states of chapter 21 section 21. The admin server shows the same item, and takes its schemas from here.
 */
import { z } from 'zod';
import { textTierSchema } from '../../manifest/guardrails.ts';
import { knowledgeItemStateSchema } from '../../manifest/machines/knowledge_item.ts';
import { lessonStateSchema } from '../../manifest/machines/lesson.ts';
import { planItemStateSchema } from '../../manifest/machines/plan_item.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { material } from '../tags.ts';
import { productTypeSchema } from './product.ts';

const count = z.int().nonnegative();

/* ------------------------------------------------------------------------------------------------------ */
/* What an item is, on both servers                                                                       */
/* ------------------------------------------------------------------------------------------------------ */

/** The engine's key, and `measure` and `knowledge` for an item that only collects, tags or confirms. 16 §5.1. */
export const knowledgeSurfaceSchema = z.enum([
  'search',
  'answers',
  'stores',
  'oss',
  'communities',
  'outreach',
  'measure',
  'knowledge',
]);
export type KnowledgeSurface = z.infer<typeof knowledgeSurfaceSchema>;

export const knowledgeKindSchema = z.enum(['tactic', 'fact', 'warning', 'dated_change']);

/** From the strongest to the weakest, except results on this platform, which are in aggregate. 16 §5.1. */
export const evidenceStrengthSchema = z.enum([
  'documented',
  'measured',
  'vendor_published',
  'practitioner',
  'own_results',
]);
export type EvidenceStrength = z.infer<typeof evidenceStrengthSchema>;

export const knowledgeConfidenceSchema = z.enum(['high', 'medium', 'low']);

/** Why an item is retired: a closed list. 16 §5.4. */
export const knowledgeRetiredReasonSchema = z.enum([
  'contradicted',
  'rule_changed',
  'dated_change_arrived',
  'results_contradict',
  'merged',
]);

/** A source as it is kept in a version and in a proposal. */
export const knowledgeSourceSchema = z.strictObject({
  url: z.url(),
  publisher: z.string().max(300),
  source_kind: evidenceStrengthSchema,
  /** The source's own date, where it states one. */
  source_date: dateSchema.nullable(),
  read_on: dateSchema,
  /** False: only seen in a search result, which caps the item at Practitioner. */
  opened: z.boolean(),
  quote: z.string().max(2000),
});
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;

/**
 * The same in an answer. What the page says is text from outside: it stands in the answer's `outside`, under the
 * name in `quoted_as`.
 */
export const shownSourceSchema = knowledgeSourceSchema
  .omit({ quote: true, url: true })
  .extend({ url: z.string(), quoted_as: z.string().nullable() });
export type ShownSource = z.infer<typeof shownSourceSchema>;

/** Everything about an item that a proposal can change. 16 §4 and §5.1, 08 §1. */
export const knowledgeContentSchema = z.strictObject({
  /** The stable name of a playbook's row, such as `store.test`. */
  key: z.string().min(1).max(100).nullable(),
  kind: knowledgeKindSchema,
  title: z.string().trim().min(3).max(300),
  summary: z.string().trim().max(1000),
  statement: z.string().trim().max(5000),
  works_when: z.string().trim().max(3000),
  fails_when: z.string().trim().max(3000),
  surface: knowledgeSurfaceSchema,
  /** Empty: every type. */
  product_types: z.array(productTypeSchema),
  /** Traits that bring it to a product of another type, traits that the product must have, and traits that exclude it. */
  also_for: z.array(z.string().min(1)),
  needs: z.array(z.string().min(1)),
  not_for: z.array(z.string().min(1)).optional(),
  phase: z.enum(['before_launch', 'launch', 'weekly']).nullable(),
  route: z.enum(['api', 'browser', 'by_hand', 'pull_request']).nullable(),
  text_tier: textTierSchema.nullable(),
  /** What it must cause first, and the check that proves it (15 section 11.2). */
  mechanism: z.string().max(1000),
  mechanism_check: z.string().max(1000),
  effort_minutes: count.nullable(),
  lead_time_days: count.nullable(),
  gates: z.array(z.string().min(1)),
  evidence_strength: evidenceStrengthSchema,
  confidence: knowledgeConfidenceSchema,
  verify_every_days: z.int().positive(),
  /** The day of a dated change. */
  effective_on: dateSchema.nullable(),
});
export type KnowledgeContent = z.infer<typeof knowledgeContentSchema>;

/** `knowledge_versions.content`: the item as a version left it, with its sources. A rollback restores all of it. */
export const knowledgeVersionContentSchema = knowledgeContentSchema.extend({
  sources: z.array(knowledgeSourceSchema),
});
export type KnowledgeVersionContent = z.infer<typeof knowledgeVersionContentSchema>;

/** One field that a version or a proposal changes. Null before: it was not there. */
export const knowledgeFieldChangeSchema = z.strictObject({
  field: z.string(),
  before: z.unknown(),
  after: z.unknown(),
});

/** What last happened to an item: it came in, was changed, was read again and still true, or was retired. */
export const knowledgeChangeSchema = z.strictObject({
  how: z.enum(['added', 'changed', 'verified', 'retired']),
  at: timestampSchema,
  /** The fields that the last version changed. Empty for anything else. */
  fields: z.array(z.string()),
});

/* ------------------------------------------------------------------------------------------------------ */
/* What the organization's level shows of it                                                              */
/* ------------------------------------------------------------------------------------------------------ */

const subject = 'shared_knowledge';
type Held = Readonly<Record<string, unknown>>;
const isInOwnPlans = (item: Held): boolean =>
  z.looseObject({ plan_items: z.int().positive() }).safeParse(item.used_by).success;
/** What Summaries names: an item for a product of the organization, and one that it pinned or vetoed itself. */
const isForThem = (item: Held): boolean =>
  item.fits_your_products === true || (Array.isArray(item.say) && item.say.length > 0);

/**
 * The title and the summary show at every level for an item that the organization's own plans use, from Summaries
 * on for the items of its product types, and from Read on for every other one, which can be asked for by its id.
 * 16 §13.2.
 */
const named = <Schema extends z.ZodType>(schema: Schema) =>
  material(
    { subject, level: 'summaries', of: (item) => (!isInOwnPlans(item) && isForThem(item) ? subject : null) },
    material(
      { subject, level: 'read', of: (item) => (isInOwnPlans(item) || isForThem(item) ? null : subject) },
      schema,
    ),
  );
const read = <Schema extends z.ZodType>(schema: Schema) => material({ subject, level: 'read' }, schema);

/**
 * What made a version: it was there from the start, a research run, results in organizations, a dated change, an edit
 * of the platform's team, or a rollback. 16 §13.2, at Full.
 */
const versionOriginSchema = z.enum(['start', 'research', 'results', 'dated', 'admin', 'rollback']);
export type VersionOrigin = z.infer<typeof versionOriginSchema>;

const productRefSchema = z.strictObject({ id: idSchema, name: z.string() });

/** The organization's own say on an item. It shows at every level. */
export const knowledgeSaySchema = z.strictObject({
  id: idSchema,
  kind: z.enum(['pin', 'veto']),
  /** Null: for the whole organization. */
  product: productRefSchema.nullable(),
  reason: z.string().nullable(),
  set_by: actorSchema.nullable(),
  set_at: timestampSchema,
});

export const knowledgeRowSchema = z.strictObject({
  id: idSchema,
  version: z.int().positive(),
  kind: knowledgeKindSchema,
  surface: knowledgeSurfaceSchema,
  /** Empty: every type. */
  product_types: z.array(productTypeSchema),
  state: knowledgeItemStateSchema,
  title: named(z.string()),
  summary: named(z.string()),
  evidence_strength: read(evidenceStrengthSchema),
  confidence: read(knowledgeConfidenceSchema),
  /** How many it has. */
  sources: read(count),
  last_verified_at: read(timestampSchema.nullable()),
  /** The day its sources are to be read again. */
  verify_due_at: read(timestampSchema.nullable()),
  /** Past the day it had to be verified again. It is still used, with that said. */
  stale: read(z.boolean()),
  /** The day of a dated change. */
  effective_on: read(dateSchema.nullable()),
  change: read(knowledgeChangeSchema),
  /** Whether it applies to a product of the organization, by its type and its traits (08 §1). */
  fits_your_products: z.boolean(),
  /** The organization's plan items that rest on it, without those that were disputed or withdrawn, and its lessons. */
  used_by: z.strictObject({ plan_items: count, lessons: count }),
  say: z.array(knowledgeSaySchema),
});
export type KnowledgeRow = z.infer<typeof knowledgeRowSchema>;

export const knowledgeItemSchema = knowledgeRowSchema.omit({ sources: true }).extend({
  statement: read(z.string()),
  works_when: read(z.string()),
  fails_when: read(z.string()),
  mechanism: read(z.string()),
  mechanism_check: read(z.string()),
  effort_minutes: read(count.nullable()),
  lead_time_days: read(count.nullable()),
  gates: read(z.array(z.string())),
  sources: read(z.array(shownSourceSchema)),
  retired: read(
    z.strictObject({
      at: timestampSchema,
      reason: knowledgeRetiredReasonSchema.nullable(),
      /** What a person of the platform's team added. */
      note: z.string().nullable(),
      replaced_by: z.strictObject({ id: idSchema, title: z.string() }).nullable(),
    }),
  ).nullable(),
  /**
   * "Supported by results in several organizations" from three on, and "early results" before that (16 §9.5).
   * Null where no organization's results are behind it.
   */
  results: read(z.enum(['several_organizations', 'early_results']).nullable()),
  /** How many organizations' results speak for and against it. Never which. */
  support: material(
    { subject: 'platform_learning', level: 'full' },
    z.strictObject({ supports: count, contradicts: count }),
  ),
  /** The platform's wording behind the item: the row of a playbook. Null for an item that is no row of one. */
  playbook: material(
    { subject: 'playbooks', level: 'read' },
    z.strictObject({
      key: z.string().nullable(),
      phase: knowledgeContentSchema.shape.phase,
      route: knowledgeContentSchema.shape.route,
      text_tier: knowledgeContentSchema.shape.text_tier,
      also_for: z.array(z.string()),
      needs: z.array(z.string()),
      not_for: z.array(z.string()).optional(),
      /** The playbooks that serve now and hold it, each with the version of the item that it holds. */
      held_by: z.array(
        z.strictObject({
          product_type: productTypeSchema,
          version: z.int().positive(),
          item_version: z.int().positive(),
          /** Null where the text of that version was not kept. */
          text: z.string().nullable(),
        }),
      ),
    }),
  ).nullable(),
  /** The newest first. Two of them side by side are Compare. */
  versions: material(
    { subject, level: 'full' },
    z.array(
      z.strictObject({
        version: z.int().positive(),
        at: timestampSchema,
        came_from: versionOriginSchema,
        changes: z.array(knowledgeFieldChangeSchema),
        /** The item as this version left it. */
        content: knowledgeContentSchema.partial(),
      }),
    ),
  ),
});
export type KnowledgeItem = z.infer<typeof knowledgeItemSchema>;

/** What `knowledge.search` finds: an agent reads the text itself, with the version it had. */
export const foundKnowledgeSchema = knowledgeRowSchema.extend({
  /** The stable name of a playbook's row, such as `store.test`, where the item is one. */
  key: read(z.string().nullable()),
  statement: read(z.string()),
  works_when: read(z.string()),
  fails_when: read(z.string()),
  /** The organization pinned it, so it stands first. */
  pinned: z.boolean(),
});

const usedByFields = {
  id: idSchema,
  title: z.string(),
  /** Null for a lesson of the whole organization. */
  product: productRefSchema.nullable(),
  created_at: timestampSchema,
};
/** A plan item or a lesson that rests on an item. All of it is the organization's own. */
export const knowledgeUseSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('plan_item'),
    ...usedByFields,
    state: planItemStateSchema,
    route: knowledgeContentSchema.shape.route,
    campaign: productRefSchema.nullable(),
  }),
  z.strictObject({ kind: z.literal('lesson'), ...usedByFields, state: lessonStateSchema }),
]);

/** What a pin, a veto or its removal leaves, and what it did to the plans. */
export const knowledgeSaidSchema = z.strictObject({
  knowledge_item_id: idSchema,
  /** What the organization says about the item now: for the product that was named, or in all. */
  say: z.array(knowledgeSaySchema),
  /** Plan items that rest on it and that the supervisors look at again. */
  plan_items: count,
  /** Tasks that had not gone out and wait for the new plan, and tasks that go on because nothing stops them now. */
  tasks_held: count,
  tasks_released: count,
});
export type KnowledgeSaid = z.infer<typeof knowledgeSaidSchema>;

/** Left out: for the whole organization, which needs an admin. An agent of one product speaks for that one. */
const sayFields = { knowledge_item_id: idSchema, product_id: idSchema.optional() };

const showsItem = { result: { screen: 'Knowledge', params: { item: 'input.knowledge_item_id' } } } as const;
const words = z.string().trim().max(2000).optional();

export default mainContracts('knowledge', {
  'knowledge.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** What the plans of this product use, and its pins and vetoes beside those of the organization. */
      product_id: idSchema.optional(),
      surface: knowledgeSurfaceSchema.optional(),
      product_type: productTypeSchema.optional(),
      kind: knowledgeKindSchema.optional(),
      /** True: only what the organization pinned or vetoed. */
      mine: z.boolean().default(false),
      /** Left out: the ones in use. With `mine` or `changed_since` the retired ones are there too. */
      states: z.array(knowledgeItemStateSchema).min(1).optional(),
      /** Only what was added, changed, verified or retired since. The newest change then comes first. */
      changed_since: timestampSchema.optional(),
      /** For dated_change items: only those whose effective_on falls within the next N days. */
      effective_within_days: z.int().min(1).max(365).optional(),
    }),
    output: pageOf(knowledgeRowSchema).extend({
      /**
       * Over all of the shared knowledge that is in use, whatever the filters. What was pinned and vetoed counts
       * the retired items too, as `mine` lists them.
       */
      numbers: z.strictObject({
        total: count,
        for_your_products: count,
        pinned: count,
        vetoed: count,
        by_evidence: read(z.record(evidenceStrengthSchema, count)),
        verified_in_90_days: read(count),
        stale: read(count),
      }),
    }),
    subjects: ['shared_knowledge'],
    show: { result: { screen: 'Knowledge', params: {} } },
  }),

  /** What each source says stands in the answer's `outside`, where the level shows the sources. */
  'knowledge.get': operation({
    input: z.strictObject({ knowledge_item_id: idSchema }),
    output: knowledgeItemSchema,
    subjects: ['shared_knowledge', 'playbooks', 'platform_learning'],
    show: showsItem,
  }),

  /** Never a retired item, and never one that the organization vetoed. */
  'knowledge.search': operation({
    input: z.strictObject({
      /** What to look for. Left out or empty: everything that fits the rest. */
      words,
      /** Another name of `words`, for agents that ask a question. */
      query: words,
      product_id: idSchema.optional(),
      /** Left out: the type of the product, or every type. */
      product_type: productTypeSchema.optional(),
      surface: knowledgeSurfaceSchema.optional(),
      /** What is known about this place. */
      venue_id: idSchema.optional(),
      kind: knowledgeKindSchema.optional(),
      /** For dated_change items: only those whose effective_on falls within the next N days. */
      effective_within_days: z.int().min(1).max(365).optional(),
      limit: z.int().min(1).max(50).default(10),
    }),
    output: z.strictObject({
      items: z.array(foundKnowledgeSchema),
      /** `words`: nearness of meaning could not be asked for now, and the words themselves were looked for. */
      searched_by: z.enum(['meaning', 'words']).nullable(),
    }),
    subjects: ['shared_knowledge'],
    show: { result: { screen: 'Knowledge', params: {} } },
  }),

  'knowledge.used_by': operation({
    input: z.strictObject({ ...pageFields, knowledge_item_id: idSchema, product_id: idSchema.optional() }),
    output: pageOf(knowledgeUseSchema),
    show: showsItem,
  }),

  /** It is put first wherever its surface and its type fit. It takes the place of a veto for the same product. */
  'knowledge.pin': operation({
    input: z.strictObject({ ...sayFields, reason: typedReasonSchema.optional() }),
    output: knowledgeSaidSchema,
    show: showsItem,
  }),

  /** Agents are never given it again, and what rests on it is planned again. It takes the place of a pin. */
  'knowledge.veto': operation({
    input: z.strictObject({ ...sayFields, reason: typedReasonSchema }),
    output: knowledgeSaidSchema,
    show: showsItem,
  }),

  'knowledge.clear': operation({
    input: z.strictObject(sayFields),
    output: knowledgeSaidSchema,
    show: showsItem,
  }),
});
