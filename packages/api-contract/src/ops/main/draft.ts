/** `draft` of the main registry: Drafts, their versions and their checks */
import { z } from 'zod';
import { agentTypeSchema } from '../../manifest/agents.ts';
import { checkOutcomes, guardrailCheckSchema } from '../../manifest/guardrails.ts';
import { approvalRequestStateSchema } from '../../manifest/machines/approval_request.ts';
import { checkResultStateSchema } from '../../manifest/machines/check_result.ts';
import { draftStateSchema } from '../../manifest/machines/draft.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { languageSchema, placeRefSchema, taskRouteSchema } from './task.ts';

const draftKindSchema = z.enum(['text', 'brief']);
export const versionCheckStateSchema = z.enum(['checking', 'passed', 'flagged', 'not_run']);

/** One thing that a check found. */
export const draftProblemSchema = z.strictObject({
  /** Names the flag for `draft.check_override`. Null: a dry run, which stores none. */
  id: z.string().nullable(),
  flag: z.string(),
  /** The words it points at, as they stand in the text. */
  words: z.string(),
  /** The rule behind it. Null: a dry run. */
  rule: z.string().nullable(),
  reason: z.string(),
  level: z.enum(['warn', 'fail', 'not_run']),
  can_override: z.boolean(),
  /** A person accepted it. */
  accepted: z
    .strictObject({ by: actorSchema.nullable(), at: timestampSchema, reason: z.string() })
    .nullable(),
});

/** The result of one of the eight checks on one version. */
export const draftCheckSchema = z.strictObject({
  key: guardrailCheckSchema,
  /** Its place among the eight. */
  number: z.int(),
  name: z.string(),
  state: checkResultStateSchema,
  problems: z.array(draftProblemSchema),
  ran_at: timestampSchema.nullable(),
  /** Why it could not run, or why its result no longer holds. */
  why: z.string().nullable(),
  /** When it is tried again. */
  retry_at: timestampSchema.nullable(),
});

/** One saved version of a draft. It never changes: only its checks finish. */
export const draftVersionSchema = z.strictObject({
  id: idSchema,
  version: z.int(),
  /** The one that is waiting, approved or sent, or else the newest. */
  is_current: z.boolean(),
  author_kind: z.enum(['person', 'person_agent', 'platform_agent']),
  author: actorSchema.nullable(),
  author_agent_type: z.string().nullable(),
  author_provider: z.string().nullable(),
  run_id: idSchema.nullable(),
  /** What the run that wrote it has cost. Null: a person or their coding agent wrote it, or the run is not kept any more. */
  cost_micros: microsSchema.nullable(),
  language: z.string().nullable(),
  body: z.string().nullable(),
  /** One value for each field of the place. */
  fields: z.record(z.string(), z.unknown()).nullable(),
  /** The files of a pull request. */
  change_set: z.array(z.unknown()).nullable(),
  /** Structure, timing, what not to do, gates, and why there is no text. */
  brief: z.record(z.string(), z.unknown()).nullable(),
  /** Knowledge item backing this brief, when one exists, so the screen can read its source via `knowledge.get`. */
  knowledge_item_id: idSchema.nullable(),
  note: z.string().nullable(),
  facts_used: z.array(
    z.strictObject({
      claim: z.string().nullable(),
      fact_id: idSchema.nullable(),
      lead_fact_id: idSchema.nullable(),
    }),
  ),
  /** The parts that only the person can supply. */
  open_slots: z.array(z.unknown()),
  /** The claims that no confirmed fact holds, and that were left out. */
  claims_left_out: z.array(
    z.strictObject({ claim: z.string(), why: z.string().nullable(), question_id: z.string().nullable() }),
  ),
  has_disclosure: z.boolean().nullable(),
  asset_ids: z.array(idSchema),
  check_state: versionCheckStateSchema,
  checked_at: timestampSchema.nullable(),
  /** In their order. */
  checks: z.array(draftCheckSchema),
  created_at: timestampSchema,
});

/** A request for a yes, or a release under a standing approval, as a draft names it. */
export const draftRequestSchema = z.strictObject({
  id: idSchema,
  draft_version_id: idSchema,
  state: approvalRequestStateSchema,
  waits_because: z.string().nullable(),
  waits_check: z.string().nullable(),
  second_reader: z.enum(['agreed', 'disagreed', 'not_run']).nullable(),
  second_reader_reason: z.string().nullable(),
  /** It left, or leaves, under this standing approval. */
  standing_approval_id: idSchema.nullable(),
  leaves_at: timestampSchema.nullable(),
  decided: z
    .strictObject({ by: actorSchema.nullable(), at: timestampSchema, note: z.string().nullable() })
    .nullable(),
  created_at: timestampSchema,
});

const draftFields = {
  id: idSchema,
  product_id: idSchema,
  campaign_id: idSchema.nullable(),
  task_id: idSchema.nullable(),
  venue_id: idSchema,
  venue: placeRefSchema,
  account_id: idSchema.nullable(),
  mailbox_id: idSchema.nullable(),
  route: taskRouteSchema.nullable(),
  kind: draftKindSchema,
  /** The kind of text that a standing approval names, such as a weekly note. */
  text_kind: z.string().nullable(),
  title: z.string(),
  language: z.string().nullable(),
  state: draftStateSchema,
  /** What changed since it was checked. */
  stale_reason: z.string().nullable(),
  /** The newest version. Null: the first one is still being written. */
  version: z.int().nullable(),
  version_id: idSchema.nullable(),
  check_state: versionCheckStateSchema.nullable(),
  author: actorSchema.nullable(),
  /** The request that is open for one of its versions. */
  waiting_approval_id: idSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
};

/** A draft in a list. */
export const draftSchema = z.strictObject(draftFields);

/** A draft or a brief with its versions. */
export const draftFullSchema = draftSchema.extend({
  /** The address of what it answers. */
  answers_url: z.string().nullable(),
  mail_thread_id: idSchema.nullable(),
  lead_id: idSchema.nullable(),
  lead_person_id: idSchema.nullable(),
  link_id: idSchema.nullable(),
  /** How often the second reading of the platform sent it back to be written again. */
  review_rounds: z.int(),
  /** The note of the last person who sent it back. Null: it is not sent back. */
  sent_back_note: z.string().nullable(),
  /** The number of the version that is waiting, approved or sent, or else of the newest. */
  current_version: z.int().nullable(),
  /** The oldest first. */
  versions: z.array(draftVersionSchema),
  /** The newest first. */
  requests: z.array(draftRequestSchema),
  sent_at: timestampSchema.nullable(),
  discarded: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
});

const checkOutcomeSchema = z.enum(checkOutcomes.map(({ key }) => key));

/** One file of a pull request. */
const changedFileSchema = z.strictObject({
  path: z.string().trim().min(1).max(1000),
  /** Null: a new file. */
  before: z.string().max(1_000_000).nullable(),
  /** Null: the file is removed. */
  after: z.string().max(1_000_000).nullable(),
  /** The address and the language of the page that it makes. */
  url: z.string().max(2000).nullable().optional(),
  language: languageSchema.nullable().optional(),
  page_set_id: idSchema.nullable().optional(),
  /** Hosts whose links on this page are paid for. */
  paid_hosts: z.array(z.string().max(253)).max(100).optional(),
});

/** One point, on one line. A paragraph to paste would be the text that a brief takes the place of. */
const pointSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .regex(/^[^\r\n]*$/, 'A brief holds points of one line each, and no prose');

/**
 * What a person needs to write the text themselves. Chapter 23 section 3: a brief is facts, structure and
 * timing, and the platform stores no prose for it. The facts are in `facts_used`.
 */
export const briefSchema = z
  .strictObject({
    /** What each part of the person's own text is about, in its order. */
    structure: z.array(pointSchema).min(1).max(30).optional(),
    /** The best time to post, and why. */
    timing: pointSchema.optional(),
    /** The rules of the place that matter. */
    do_not: z.array(pointSchema).max(30).optional(),
    /** What has to hold before it is posted. */
    gates: z.array(pointSchema).max(30).optional(),
    /** Why there is no draft. */
    why: pointSchema.optional(),
    /** Optional knowledge item whose guidance backs this brief. */
    knowledge_item_id: idSchema.nullable().optional(),
  })
  .refine(
    (brief) => Object.keys(brief).some((key) => key !== 'knowledge_item_id'),
    'Give the brief: structure, timing, what not to do',
  );

/** A fact alone stands for its own words. A claim names the fact it rests on, or one about the recipient. */
const citedFactSchema = z.union([
  idSchema,
  z.strictObject({
    claim: z.string().trim().min(1).max(2000),
    fact_id: idSchema.nullable().optional(),
    lead_fact_id: idSchema.nullable().optional(),
  }),
]);

/** Which text or brief a call saves, and what it is for. */
const savedForFields = {
  /** The draft that gets a new version. Left out or null: the open one of the task, or else a new draft. */
  draft_id: idSchema.nullable().optional(),
  task_id: idSchema.nullable().optional(),
  /** Left out: that of the draft or of the task. */
  product_id: idSchema.optional(),
  campaign_id: idSchema.nullable().optional(),
  /** Left out: that of the task, of the store it is about, or of the kind of lead. */
  venue_id: idSchema.optional(),
  /** The account it goes out from. Left out: that of the task. */
  account_id: idSchema.nullable().optional(),
  /** For a mail. Left out: the mailbox that wrote to the person before, or the only one there is. */
  mailbox_id: idSchema.nullable().optional(),
  /** A mail to the first person of this lead, or to `lead_person_id`. */
  lead_id: idSchema.optional(),
  lead_person_id: idSchema.optional(),
  /** The thread that the mail answers. */
  mail_thread_id: idSchema.optional(),
  /** Left out: that of the task, or of the place. */
  route: taskRouteSchema.optional(),
  /** The kind of text that a standing approval names. Left out: that of the task. */
  text_kind: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,60}$/, 'One word, such as weekly_note')
    .optional(),
  /** The address of what it answers. Left out: that of the conversation of the task. */
  answers_url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .nullable()
    .optional(),
  /** The one tagged link that it carries. */
  link_id: idSchema.nullable().optional(),
};

export default mainContracts('draft', {
  'draft.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      venue_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      task_id: idSchema.optional(),
      kind: draftKindSchema.optional(),
      /** Left out: every state except `discarded`. */
      states: z.array(draftStateSchema).min(1).optional(),
    }),
    /** The newest first. */
    output: pageOf(draftSchema),
  }),

  'draft.get': operation({
    input: z
      .strictObject({
        draft_id: idSchema.optional(),
        /** The draft that this version is one of. */
        draft_version_id: idSchema.optional(),
      })
      .refine(
        ({ draft_id, draft_version_id }) => (draft_id === undefined) !== (draft_version_id === undefined),
        {
          message: 'Give draft_id or draft_version_id',
          path: ['draft_id'],
        },
      ),
    output: draftFullSchema,
  }),

  'draft.summary': operation({
    input: z.strictObject({
      /** The type of the agent that wrote them. Left out: every agent. */
      role: agentTypeSchema.optional(),
      product_id: idSchema.optional(),
      /** How many days back, today included. */
      days: z.int().min(1).max(366).default(28),
    }),
    output: z.strictObject({
      role: agentTypeSchema.nullable(),
      from: dateSchema,
      to: dateSchema,
      /** Drafts that the role began in the period. The counts below are of these. */
      drafts: z.int(),
      /** A person said yes to the words of the agent. */
      approved_as_written: z.int(),
      /** A person said yes after a person, or the person's own agent, had changed the words. */
      edited: z.int(),
      /** Sent back at least once. Such a draft may have been approved later, and is then in both counts. */
      sent_back: z.int(),
      released_under_standing: z.int(),
      /** How many of the drafts each check stopped at least once, in the order of the eight. */
      checks: z.array(
        z.strictObject({ key: guardrailCheckSchema, number: z.int(), name: z.string(), stopped: z.int() }),
      ),
      /** The reading before a release under a standing approval. */
      second_reader: z.strictObject({ read: z.int(), stopped: z.int() }),
    }),
  }),

  'draft.check': operation({
    input: z.strictObject({
      /** Gives what the others leave out, and the suggestion that the text is compared with. */
      draft_id: idSchema.optional(),
      task_id: idSchema.optional(),
      product_id: idSchema.optional(),
      venue_id: idSchema.optional(),
      title: z.string().max(1000).optional(),
      body: z.string().max(200_000).optional(),
      /** One value for each field, for a place that takes several. */
      fields: z.record(z.string().min(1).max(100), z.unknown()).optional(),
      language: languageSchema.optional(),
    }),
    output: z.strictObject({
      /** No check of code found something that has to change. */
      passes: z.boolean(),
      problems: z.array(draftProblemSchema.extend({ check: guardrailCheckSchema })),
      checks: z.array(
        z.strictObject({
          check: guardrailCheckSchema,
          number: z.int(),
          name: z.string(),
          state: checkOutcomeSchema,
          /** Why it could not run. */
          why: z.string().nullable(),
          /** `code_part`: a model reads the text too, once the version is saved. */
          coverage: z.enum(['all', 'code_part']),
        }),
      ),
    }),
  }),

  /**
   * What a new version leaves out is as in the version before it, and null or an empty list empties it. `note`
   * and `has_disclosure` say something of one version only, and are never taken over.
   */
  'draft.save': operation({
    input: z.strictObject({
      ...savedForFields,
      /** Left out: a brief when `brief` is given, and otherwise a text. */
      kind: draftKindSchema.optional(),
      title: z.string().trim().max(1000).optional(),
      /** The text, exactly as it would go out. */
      body: z.string().max(200_000).nullable().optional(),
      /** One value for each field, for a place that takes several. */
      fields: z.record(z.string().min(1).max(100), z.unknown()).nullable().optional(),
      /** The files of a pull request, with `body` as its description. */
      change_set: z.array(changedFileSchema).max(500).nullable().optional(),
      brief: briefSchema.optional(),
      language: languageSchema.nullable().optional(),
      asset_ids: z.array(idSchema).max(50).optional(),
      /** What changed and why, for the person who reads it. */
      note: z.string().trim().max(4000).nullable().optional(),
      facts_used: z.array(citedFactSchema).max(200).optional(),
      /** The parts that only the person can supply. */
      open_slots: z
        .array(z.record(z.string().min(1).max(100), z.unknown()))
        .max(50)
        .optional(),
      claims_left_out: z
        .array(
          z.strictObject({
            claim: z.string().trim().min(1).max(2000),
            why: z.string().trim().max(2000).nullable().optional(),
            /** The question of the product's profile that would settle it. Left out: the one with this claim. */
            question_id: z.string().max(100).nullable().optional(),
          }),
        )
        .max(100)
        .optional(),
      /** Whether the text says that the writer makes the product. */
      has_disclosure: z.boolean().nullable().optional(),
      /** For an agent of the platform: the run that wrote it. Left out: its own. */
      run_id: idSchema.optional(),
    }),
    output: draftFullSchema,
    show: { result: { screen: 'Draft', params: { draft: 'data.id', version: 'data.version' } } },
  }),

  'draft.recheck': operation({
    input: z.strictObject({ draft_id: idSchema }),
    output: draftFullSchema,
  }),

  'draft.check_override': operation({
    input: z.strictObject({
      /** The version that has the flag, which is the newest one of its draft. */
      draft_version_id: idSchema,
      check: guardrailCheckSchema,
      /** The `id` of the problem in `draft.get`. */
      flag_id: z.string().min(1).max(200),
      /** It is shown to whoever approves the text. */
      reason: typedReasonSchema,
    }),
    output: draftFullSchema,
  }),

  'draft.discard': operation({
    input: z.strictObject({ draft_id: idSchema }),
    output: draftFullSchema,
  }),
});
