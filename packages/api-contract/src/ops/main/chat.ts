/** `chat` of the main registry: Threads with the orchestrator and the supervisors */
import { z } from 'zod';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { material } from '../tags.ts';
import { agentProductSchema } from './agent.ts';
import { runAgentTypeSchema, runRowSchema, runStepSchema } from './run.ts';

/**
 * The records a thread can be about, by the kind that events and links name them with. "Discuss this" stands on
 * a draft, a plan item, an insight, a lead and a revision (05 section 5, 18a); the rest are what an agent asks
 * about when it opens a thread itself.
 */
export const anchorKinds = [
  'product',
  'draft',
  'plan_item',
  'campaign',
  'revision',
  'task',
  'insight',
  'reading',
  'lead',
  'fact',
  'audience',
  'org_lesson',
  'placement',
  'approval',
  'standing_approval',
  'run',
] as const;
export const anchorKindSchema = z.enum(anchorKinds);

/** The record that a thread is about, as a caller names it. */
export const anchorSchema = z.strictObject({ kind: anchorKindSchema, id: idSchema });

/** The same in an answer. The name is null for one that came from outside, and where the record is gone. */
export const shownAnchorSchema = anchorSchema.extend({ name: z.string().nullable() });

export const threadAgentSchema = z.strictObject({
  /** The Orchestrator, the supervisor or the own subagent type. Null for a subagent type of the platform. */
  id: idSchema.nullable(),
  type: runAgentTypeSchema,
  name: z.string(),
});

export const messageAuthorSchema = z.enum(['person', 'agent', 'system']);

/** One thread as the list shows it. */
export const threadRowSchema = z.strictObject({
  id: idSchema,
  /** Empty until something was said in a thread that was opened without a title. */
  title: z.string(),
  agent: threadAgentSchema,
  product: agentProductSchema.nullable(),
  anchor: shownAnchorSchema.nullable(),
  owner: actorSchema.nullable(),
  is_mine: z.boolean(),
  /** Everybody of the organization reads it. Only its owner writes in it. */
  is_shared: z.boolean(),
  /** An agent opened it, since it needed something. */
  opened_by_agent: z.boolean(),
  /** Of a thread that an agent opened: when its owner first answered. Null while the question is open. */
  answered_at: timestampSchema.nullable(),
  last_message: z
    .strictObject({
      id: idSchema,
      author: messageAuthorSchema,
      /** Its beginning, on one line. */
      line: z.string(),
      at: timestampSchema,
    })
    .nullable(),
  message_count: z.int(),
  /** What is older than its newest messages reaches the agent as a summary. */
  is_summarized: z.boolean(),
  created_at: timestampSchema,
  last_at: timestampSchema,
  archived_at: timestampSchema.nullable(),
});

const messageSchema = z.strictObject({
  id: idSchema,
  author: messageAuthorSchema,
  /** The person who wrote it, "via" their coding agent. Null for an agent and for the platform. */
  by: actorSchema.nullable(),
  /** For a person's message the run that answers it, and else the run that wrote it. */
  run_id: idSchema.nullable(),
  body: z.string(),
  /** The records it names. */
  refs: z.array(z.record(z.string(), z.unknown())),
  created_at: timestampSchema,
});

const changedSchema = z.strictObject({
  operation: z.string(),
  record: z.strictObject({ kind: z.string(), id: idSchema, name: z.string().nullable() }),
  at: timestampSchema,
});

const trace = <Schema extends z.ZodType>(schema: Schema) =>
  material({ subject: 'run_trace', level: 'summaries' }, schema);

/** A run that answers in the thread: whether it still works, what it did, and at what cost. */
const threadRunSchema = runRowSchema
  .pick({
    id: true,
    state: true,
    state_reason: true,
    queued_for: true,
    paused_by: true,
    wait: true,
    now: true,
    subagents: true,
    cost_with_subagents_micros: true,
    created_at: true,
    finished_at: true,
    active_ms: true,
  })
  .extend({
    /** The operations it called and the runs it started, in order. `run.get` has the whole run. */
    did: trace(
      z.array(
        z.strictObject({
          seq: z.int(),
          operation: z.string(),
          effect: z.enum(['READ', 'WRITE', 'DANGER']).nullable(),
          state: runStepSchema.shape.state,
          line: z.string().nullable(),
          child_run_id: idSchema.nullable(),
        }),
      ),
    ),
    /** The records that it changed, or that a subagent of it did. */
    changed: z.array(changedSchema),
  });

/** A compact snapshot of what is currently visible on the user's open screen, sent with a Companion message. */
export const chatPageContextSchema = z.strictObject({
  headings: z.array(z.string().max(300)).max(40).optional(),
  fields: z
    .array(z.strictObject({ label: z.string().max(200), value: z.string().max(1_000) }))
    .max(50)
    .optional(),
  tables: z
    .array(
      z.strictObject({
        label: z.string().max(200),
        columns: z.array(z.string().max(200)).max(20),
        rows: z.array(z.array(z.string().max(400)).max(20)).max(40),
      }),
    )
    .max(10)
    .optional(),
});

/** Live screen and record context sent optionally with `chat.send` from the in-app Companion. */
export const chatContextSchema = z.strictObject({
  screen: z.string().trim().min(1).max(100).optional(),
  address: z.string().trim().min(1).max(1_000).optional(),
  title: z.string().trim().max(300).optional(),
  product_id: idSchema.optional(),
  anchor: shownAnchorSchema.optional(),
  view_id: idSchema.optional(),
  page: chatPageContextSchema.optional(),
});

/** `chat.thread_open`. A caller names an agent, a record, or both. */
export const threadOpenInputSchema = z.strictObject({
  /** Left out: the supervisor where a product is named or the record has one, and else the Orchestrator. */
  agent_type: runAgentTypeSchema.optional(),
  /** The Orchestrator, a supervisor or an own subagent type, by its id. */
  agent_id: idSchema.optional(),
  product_id: idSchema.optional(),
  /** The record it is about, whole or in the two fields below. */
  anchor: anchorSchema.optional(),
  /** One of `anchorKinds`. Any other kind is refused with the list of them. */
  anchor_kind: z.string().trim().min(1).max(40).optional(),
  anchor_id: idSchema.optional(),
  title: z.string().trim().max(200).optional(),
  /** For an agent of the platform: what it needs, in one word. One open thread for each: a new need joins it. */
  subject: z.string().trim().min(1).max(200).optional(),
  /** For an agent of the platform: what it says first. A person writes with `chat.send`. */
  body: z.string().trim().min(1).max(20_000).optional(),
});

export default mainContracts('chat', {
  'chat.thread_list': operation({
    input: z.strictObject({
      ...pageFields,
      agent_id: idSchema.optional(),
      agent_type: runAgentTypeSchema.optional(),
      product_id: idSchema.optional(),
      /** Words of the title or of a message. */
      search: z.string().trim().min(1).max(200).optional(),
      /** Left out: the caller's own and the shared ones. */
      whose: z.enum(['mine', 'shared']).optional(),
      opened_by: z.enum(['person', 'agent']).optional(),
      archived: z.boolean().default(false),
    }),
    output: pageOf(threadRowSchema),
    show: { result: { screen: 'Chats' } },
  }),

  'chat.thread_get': operation({
    input: z.strictObject({ thread_id: idSchema }),
    output: threadRowSchema.extend({
      /** The caller may write in it. */
      may_write: z.boolean(),
      /** The pause that keeps its agent from answering. */
      paused_by: z.enum(['platform', 'organization', 'product', 'agent']).nullable(),
      /** The first one first. */
      messages: z.array(messageSchema),
      runs: z.array(threadRunSchema),
      cost_micros: microsSchema,
      /** What an answer in it is written with. */
      loaded: z.strictObject({
        product: agentProductSchema.extend({ profile_version: z.int().nullable() }).nullable(),
        facts: z.int(),
        never_say: z.int(),
        /** The routes that its runs read with, the most used first. */
        reads: trace(z.array(z.strictObject({ operation: z.string(), times: z.int() }))),
      }),
      /** What the agent kept from it, each note in its newest version. */
      notes: z.array(
        z.strictObject({
          note_id: idSchema,
          version: z.int(),
          body: z.string(),
          created_at: timestampSchema,
        }),
      ),
    }),
    subjects: ['run_trace'],
    show: { result: { screen: 'Chats', params: { thread: 'input.thread_id' } } },
  }),

  'chat.thread_open': operation({
    input: threadOpenInputSchema,
    output: z.strictObject({
      thread_id: idSchema,
      title: z.string(),
      agent: threadAgentSchema,
      product_id: idSchema.nullable(),
      anchor: shownAnchorSchema.nullable(),
      /** There was an open thread on the subject, and this joined it. */
      joined: z.boolean(),
      /** The message of an agent that opened it. */
      message_id: idSchema.nullable(),
    }),
    show: { result: { screen: 'Chats', params: { thread: 'data.thread_id' } } },
  }),

  'chat.send': operation({
    input: z.strictObject({
      thread_id: idSchema,
      body: z.string().trim().min(1).max(20_000),
      /** Optional live screen and focused-record context from the in-app Companion. */
      context: chatContextSchema.optional(),
    }),
    output: z.strictObject({
      thread_id: idSchema,
      message_id: idSchema,
      /** The run that answers. For a message of an agent: the run that wrote it. */
      run_id: idSchema,
      sent_at: timestampSchema,
    }),
    show: { result: { screen: 'Chats', params: { thread: 'input.thread_id' } } },
  }),

  'chat.thread_share': operation({
    input: z.strictObject({ thread_id: idSchema }),
    /** Everybody of the organization reads it now. Only its owner writes in it. */
    output: z.strictObject({ thread_id: idSchema, is_shared: z.literal(true) }),
    show: { result: { screen: 'Chats', params: { thread: 'input.thread_id' } } },
  }),

  'chat.thread_unshare': operation({
    input: z.strictObject({ thread_id: idSchema }),
    output: z.strictObject({ thread_id: idSchema, is_shared: z.literal(false) }),
    show: { result: { screen: 'Chats', params: { thread: 'input.thread_id' } } },
  }),

  'chat.thread_archive': operation({
    input: z.strictObject({ thread_id: idSchema }),
    output: z.strictObject({ thread_id: idSchema, archived_at: timestampSchema }),
    show: { result: { screen: 'Chats' } },
  }),

  'chat.thread_delete': operation({
    input: z.strictObject({ thread_id: idSchema }),
    output: z.strictObject({
      thread_id: idSchema,
      deleted_at: timestampSchema,
      messages: z.int(),
      /** The runs that were still answering in it, with the runs they had started. */
      stopped_run_ids: z.array(idSchema),
    }),
    show: { result: { screen: 'Chats' } },
  }),
});
