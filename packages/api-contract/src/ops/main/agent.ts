/** `agent` of the main registry: Agents, their types, notes and directives */
import { z } from 'zod';
import {
  agentTypeSchema,
  outsideTextFlags,
  outwardReachFlags,
  ownSubagentTypes,
  privateDataFlags,
} from '../../manifest/agents.ts';
import { modelTaskSchema, routeKindSchema } from '../../manifest/model-tasks.ts';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { material } from '../tags.ts';
import { runAgentTypeSchema, runRowSchema, runWaitKindSchema } from './run.ts';

/** A product as the screens of the agents name it. `key` is its part of an address. */
export const agentProductSchema = z.strictObject({ id: idSchema, key: z.string(), name: z.string() });

/** What the Orchestrator tells one supervisor (22 section 2). `payload` is what `agent.directive_set` was given. */
export const directiveKindSchema = z.enum(['budget_share', 'focus', 'hold', 'ask']);
export const directiveSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  kind: directiveKindSchema,
  /**
   * For a budget share `share` and `previous_share`, in percent, where the second is null for the first one. New words
   * for the same share leave `previous_share` and `created_at` as they were. For a
   * focus `text`, and `weight` in percent where one was given. For a hold and a question `text`.
   */
  payload: z.record(z.string(), z.unknown()),
  /** Null: it stands until it is replaced. */
  expires_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  /** The Orchestrator's run that set it. Null where a person did. */
  run_id: idSchema.nullable(),
  set_by: actorSchema.nullable(),
});

/** What a supervisor asked the Orchestrator to decide, and nobody has answered yet. */
export const escalationSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  question: z.string(),
  /** What it is about in one word, for the one thread on it. */
  subject: z.string().nullable(),
  created_at: timestampSchema,
  expires_at: timestampSchema.nullable(),
  run_id: idSchema.nullable(),
  asked_by: actorSchema.nullable(),
});

/** A run as the map of the agents shows it. */
export const agentWorkSchema = runRowSchema.pick({
  id: true,
  agent_type: true,
  agent_name: true,
  agent_id: true,
  parent_run_id: true,
  what: true,
  is_private: true,
  state: true,
  queued_for: true,
  paused_by: true,
  wait: true,
  now: true,
  steps_used: true,
  max_steps: true,
  cost_micros: true,
  cost_with_subagents_micros: true,
  budget_micros: true,
  created_at: true,
  started_at: true,
  active_ms: true,
});

/**
 * `waiting` where no model answers, and only then. A run that waits for a person, its own or a subagent's, holds that
 * one item: the agent goes on with the others and is `working`, `queued` or `idle`, and `waits_for_person` names it.
 */
export const agentStateSchema = z.enum(['working', 'queued', 'waiting', 'idle', 'paused']);

/** The Orchestrator, or the supervisor of a product, with its subagents. */
export const agentRowSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(['orchestrator', 'supervisor']),
  name: z.string(),
  product_id: idSchema.nullable(),
  product: agentProductSchema.nullable(),
  state: agentStateSchema,
  /** Since when it is so. Null for an agent that has never run. */
  since: timestampSchema.nullable(),
  /** The pause that lies over it: its own, or a wider one. */
  paused_by: z.enum(['platform', 'organization', 'product', 'agent']).nullable(),
  /** Its own pause. */
  pause: z.strictObject({ at: timestampSchema, by: actorSchema.nullable() }).nullable(),
  /** Its own runs that have not ended, the oldest first. */
  runs: z.array(agentWorkSchema),
  /** The runs of its subagents that have not ended. */
  subagents: z.array(agentWorkSchema),
  /** Its runs that wait for a person, with those of its subagents. */
  waits_for_person: z.array(
    z.strictObject({
      run_id: idSchema,
      for: runWaitKindSchema,
      record: z.strictObject({ kind: z.string(), id: z.string() }).nullable(),
      since: timestampSchema,
    }),
  ),
  /** The run that ended last, its own or a subagent's. */
  last_run: runRowSchema
    .pick({ id: true, agent_type: true, agent_name: true, what: true, state: true, finished_at: true })
    .nullable(),
  /** Since the day began in the organization's time zone, with its subagents. */
  today: z.strictObject({
    cost_micros: microsSchema,
    runs: z.int(),
    model_calls: z.int(),
    /** The budget of the day for the product, or for the agent itself. Null where none is set. The Orchestrator has one. */
    budget_micros: microsSchema.nullable(),
    /** Of this, what each type of its subagents did, the dearest first: also where its runs have ended. */
    subagents: z.array(
      z.strictObject({
        agent_type: runAgentTypeSchema,
        /** The own type. Null for one of the platform's. */
        agent_id: idSchema.nullable(),
        agent_name: z.string(),
        cost_micros: microsSchema,
        runs: z.int(),
        model_calls: z.int(),
      }),
    ),
  }),
  next_turn_at: timestampSchema.nullable(),
  directives: z.array(directiveSchema),
  escalations: z.array(escalationSchema),
});

/** The three flags of 22 section 1.5. */
export const safetySchema = z.strictObject({
  outside_text: z.enum(outsideTextFlags),
  private_data: z.enum(privateDataFlags),
  outward_reach: z.enum(outwardReachFlags),
  kept_to_two_by: z.string(),
});

export const heldOperationSchema = z.strictObject({
  name: z.string(),
  effect: z.enum(['READ', 'WRITE', 'DANGER']),
  release: z.enum(['none', 'confirm', 'person', 'by_state']),
  /** What it does, in the words of the registry. */
  sentence: z.string(),
});

const reachFields = { operations: z.array(heldOperationSchema), safety: safetySchema };

/** What one run of a type may use. */
export const agentBudgetSchema = z.strictObject({
  budget_micros: microsSchema,
  max_steps: z.int(),
  deadline_seconds: z.int(),
  unit: z.string(),
});

const ruleItemSchema = z.strictObject({ id: z.string(), text: z.string() });

/** An agent type with what it may call: one of the platform's, or one of the organization's own (22 section 15). */
export const shownAgentTypeSchema = z.strictObject({
  /** The own type. Null for one of the platform's, which is named by `type` alone. */
  id: idSchema.nullable(),
  type: runAgentTypeSchema,
  name: z.string(),
  is_own: z.boolean(),
  purpose: z.string().nullable(),
  /** The type whose permission set an own type was built from. */
  permission_set: agentTypeSchema.nullable(),
  /** What each mode may call. Empty for a type without modes. */
  modes: z.array(z.strictObject({ key: z.string(), when: z.string(), ...reachFields })),
  /** What it may call: in all of its modes together, for a type that has them. */
  ...reachFields,
  budget: agentBudgetSchema,
  /** Of an own type: the rules of its role layer, the shape of its result and the server it reads. */
  own: z
    .strictObject({
      instructions: z.array(ruleItemSchema),
      instructions_version: z.int().nullable(),
      /** Rules that were saved and that no run uses yet. `instruction.activate` makes them current (16 section 8). */
      draft: z
        .strictObject({ version_id: idSchema, version: z.int(), instructions: z.array(ruleItemSchema) })
        .nullable(),
      result_schema: z.record(z.string(), z.unknown()),
      mcp_server_url: z.string().nullable(),
      paused: z.boolean(),
      created_by: actorSchema.nullable(),
      created_at: timestampSchema,
      updated_at: timestampSchema,
      /** It starts no run any more. Its row stays for the runs that name it. */
      removed_at: timestampSchema.nullable(),
    })
    .nullable(),
  open_runs: z.int(),
  last_run_at: timestampSchema.nullable(),
});

const pairSchema = z.strictObject({ provider: z.string(), tier: z.string().nullable() });

/** One model task of an agent, with who answered it today. */
export const agentModelTaskSchema = z.strictObject({
  task: modelTaskSchema,
  does: z.string(),
  calls_today: z.int(),
  cost_today_micros: microsSchema,
  /** The providers and tiers that answered today, the most used first. */
  answered_by: z.array(pairSchema.extend({ calls: z.int(), cost_micros: microsSchema })),
  /** Why a call goes where it goes. The model's own id is never named. */
  route: material(
    { subject: 'model_routes', level: 'full' },
    z.strictObject({
      kind: routeKindSchema,
      version: z.int(),
      /** The first answers. The next one takes over when it cannot. */
      candidates: z.array(pairSchema),
      rules: z.array(z.strictObject({ when: z.record(z.string(), z.unknown()), candidate: z.int() })),
    }),
  ).nullable(),
});

/** The platform's own layers of 16 section 13.2. The locked ones and the organization's own are shown to all. */
const hiddenLayer = (layer: Readonly<Record<string, unknown>>) =>
  layer.is_platform !== true || layer.locked === true
    ? null
    : layer.layer === 3
      ? ('playbooks' as const)
      : ('base_instructions' as const);

/** One layer of the instructions that a run of the agent starts with (22 section 1.3). */
export const agentLayerSchema = z.strictObject({
  layer: z.int(),
  name: z.string(),
  written_by: z.string(),
  /** The platform's own can be read and not changed here. */
  is_platform: z.boolean(),
  locked: z.boolean(),
  /**
   * The stored versions in force. Empty for a layer nobody has written, and for one that each run brings. The versions
   * of the platform's hidden layers are for the level Full.
   */
  versions: material(
    { subject: ['base_instructions', 'playbooks'], level: 'full', of: hiddenLayer },
    z.array(
      z.strictObject({
        id: idSchema,
        instruction_id: idSchema,
        version: z.int(),
        items: z.int(),
        current_since: timestampSchema.nullable(),
      }),
    ),
  ),
});

const agentDetailSchema = z.strictObject({
  /** The row of the Orchestrator, of a supervisor or of an own type. Null for a type of the platform. */
  id: idSchema.nullable(),
  kind: z.enum(['orchestrator', 'supervisor', 'subagent', 'custom']),
  agent_type: runAgentTypeSchema,
  name: z.string(),
  product: agentProductSchema.nullable(),
  purpose: z.string().nullable(),
  started_by: z.array(z.string()),
  reads: z.string().nullable(),
  returns: z.array(z.strictObject({ name: z.string().nullable(), holds: z.string() })),
  never: z.array(z.string()),
  limits: z.array(z.string()),
  /** The subagent types it may start. */
  may_start: z.array(agentTypeSchema),
  /** What the map shows of it. Null for a subagent type, which has runs and no row there. */
  live: agentRowSchema.nullable(),
  /** The runs of a subagent type that have not ended. For the others they are in `live`. */
  open_runs: z.array(agentWorkSchema),
  type: shownAgentTypeSchema,
  model_tasks: z.array(agentModelTaskSchema),
  instruction_layers: z.array(agentLayerSchema),
  /** The newest first, at most ten. `run.list` has the rest. */
  recent_runs: z.array(runRowSchema),
});

/** A node of `agent.map`. It comes without a place: the page arranges it. */
export const agentNodeSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  detail: z.string(),
  kind: z.enum(['agent', 'person']),
  level: z.enum(['person', 'orchestrator', 'supervisor', 'subagent']),
  agent_id: idSchema.nullable(),
  agent_type: runAgentTypeSchema.nullable(),
  product_id: idSchema.nullable(),
  state: agentStateSchema.nullable(),
  open_runs: z.int(),
});

/** Work or words that one hands to the other. */
export const agentLinkSchema = z.strictObject({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  /**
   * `run`: a run that one started for the other. `directive`: what the Orchestrator told a supervisor.
   * `escalation`: what a supervisor asked it. `person`: a run that waits for a person.
   */
  kind: z.enum(['run', 'directive', 'escalation', 'person']),
  label: z.string(),
  /** Runs that have not ended, directives that stand, questions that are open. */
  open: z.int(),
  /** Runs since the day began. For the other kinds it is the same as `open`. */
  today: z.int(),
});

/** What the organization gives for one of its own types. Chapter 22 section 15. */
export const ownTypeFields = {
  name: z.string().trim().min(1).max(80),
  /** The type of the platform whose permission set it gets. It never holds a line that asks for a release. */
  permission_set: z.enum(ownSubagentTypes.permission_sets),
  /**
   * The role layer: one short rule each. Those of a new type are in force at once. Later ones are kept as a draft, which
   * changes no run until an admin makes it current with `instruction.activate`.
   */
  instructions: z.array(z.string().trim().min(1).max(2000)).min(1).max(50),
  /** A JSON Schema of an object: what a run returns. */
  result_schema: z.record(z.string(), z.unknown()),
  /** The organization's own MCP server, which it reads and never writes to. Every member can read the address. */
  mcp_server_url: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .refine((address) => {
      const url = URL.canParse(address) ? new URL(address) : null;
      return url === null || (url.username === '' && url.password === '');
    }, 'Leave the user name and the password out: every member can read this address')
    .nullable()
    .default(null),
};

/** Words between the agents: what a directive says, and what is asked. */
const wordsSchema = z.string().trim().min(1).max(2000);

/** One version of a note in the working memory of the Orchestrator or of a supervisor. */
export const agentNoteSchema = z.strictObject({
  note_id: idSchema,
  /** Every version is kept. To take a note back to an earlier one, save its words again. */
  version: z.int(),
  /** False for an earlier version, and for a note that was removed. */
  is_current: z.boolean(),
  /** In whose memory it is. This agent reads it at the beginning of each turn. */
  agent: z.strictObject({ id: idSchema, kind: z.enum(['orchestrator', 'supervisor']), name: z.string() }),
  product: agentProductSchema.nullable(),
  body: z.string(),
  /** Kept by the agent in its work, kept from a chat, or written by a person. */
  source: z.enum(['agent', 'chat', 'person']),
  /** The chat it was kept from. The title is null where the caller may not read that chat. */
  thread: z.strictObject({ id: idSchema, title: z.string().nullable() }).nullable(),
  written_by: actorSchema.nullable(),
  created_at: timestampSchema,
  removed_at: timestampSchema.nullable(),
});

export default mainContracts('agent', {
  'agent.list': operation({
    input: z.strictObject({ product_id: idSchema.optional() }),
    /** The Orchestrator, then the supervisor of each product that is not archived. There is one for each. */
    output: z.strictObject({
      items: z.array(agentRowSchema),
      day_started_at: timestampSchema,
      /** The time that the durations were read at. */
      read_at: timestampSchema,
    }),
    show: { result: { screen: 'Agents' } },
  }),

  'agent.get': operation({
    input: z.strictObject({
      /** The Orchestrator, a supervisor or an own subagent type. */
      agent_id: idSchema.optional(),
      /** Or a type of the platform. For a supervisor name its product too. */
      agent_type: agentTypeSchema.optional(),
      product_id: idSchema.optional(),
    }),
    output: agentDetailSchema,
    subjects: ['model_routes', 'base_instructions', 'playbooks'],
    show: { result: { screen: 'Agents', params: { agent: 'data.id' } } },
  }),

  'agent.map': operation({
    /** With a product: its supervisor and subagents, and the Orchestrator with what it hands to them. */
    input: z.strictObject({ product_id: idSchema.optional() }),
    output: z.strictObject({
      nodes: z.array(agentNodeSchema),
      links: z.array(agentLinkSchema),
      day_started_at: timestampSchema,
    }),
  }),

  'agent.type_list': operation({
    input: z.strictObject({}),
    /** The types of the platform in the order of the design, then the organization's own by name. */
    output: z.strictObject({ items: z.array(shownAgentTypeSchema) }),
  }),

  'agent.type_save': operation({
    input: z.strictObject({
      /** The own type to change. Left out, a new one is made. */
      agent_id: idSchema.optional(),
      ...ownTypeFields,
    }),
    output: shownAgentTypeSchema,
    show: { result: { screen: 'Agents', params: { agent: 'data.id' } } },
  }),

  'agent.type_remove': operation({
    input: z.strictObject({ agent_id: idSchema }),
    output: z.strictObject({ agent_id: idSchema, name: z.string(), removed_at: timestampSchema }),
    show: { result: { screen: 'Agents' } },
  }),

  'agent.pause': operation({
    input: z.strictObject({ agent_id: idSchema, reason: typedReasonSchema.optional() }),
    output: z.strictObject({
      agent_id: idSchema,
      name: z.string(),
      paused: z.literal(true),
      paused_at: timestampSchema,
      /** The runs that the pause holds. They keep their state and start no new step. */
      held_run_ids: z.array(idSchema),
    }),
    show: { result: { screen: 'Agents', params: { agent: 'data.agent_id' } } },
  }),

  'agent.resume': operation({
    input: z.strictObject({ agent_id: idSchema, reason: typedReasonSchema.optional() }),
    output: z.strictObject({
      agent_id: idSchema,
      name: z.string(),
      paused: z.literal(false),
      /** A wider pause that still lies over it. Its runs go on when that one is lifted. */
      still_paused_by: z.enum(['platform', 'organization', 'product']).nullable(),
      /** The runs that were held and go on now, each from its last stored step. */
      resumed_run_ids: z.array(idSchema),
    }),
    show: { result: { screen: 'Agents', params: { agent: 'data.agent_id' } } },
  }),

  /**
   * One share and one focus stand at a time for a product: a new one replaces it. Holds and questions can be
   * several, and `replaces` names the one that a new one takes the place of.
   */
  'agent.directive_set': operation({
    input: z.strictObject({
      product_id: idSchema,
      kind: directiveKindSchema,
      /** Of a budget share: the product's part of the organization's budget, in percent. */
      share: z.int().min(1).max(100).optional(),
      /** What the focus is on, what is held, or the question. For a share: why. */
      text: wordsSchema.optional(),
      /** Of a focus: how much of the product's work goes to it, in percent. */
      weight: z.int().min(1).max(100).optional(),
      /** Left out: it stands until it is replaced. */
      expires_at: timestampSchema.optional(),
      /** The hold or the question that this one takes the place of. */
      replaces: idSchema.optional(),
      /** Ends the share or the focus that stands, or the hold or question that `replaces` names, and sets nothing. */
      lift: z.boolean().default(false),
      /** The question of a supervisor that this decides: an id of `escalations` in `agent.list`. */
      answers: idSchema.optional(),
      reason: typedReasonSchema.optional(),
    }),
    output: z.strictObject({
      /** Null where one was lifted. */
      directive: directiveSchema.nullable(),
      /** What no longer stands. */
      ended_ids: z.array(idSchema),
      /** When the supervisor's next turn begins, which reads it. Null while a pause holds it. */
      read_at: timestampSchema.nullable(),
    }),
    show: { result: { screen: 'Control' } },
  }),

  'agent.note_list': operation({
    input: z.strictObject({
      ...pageFields,
      agent_id: idSchema.optional(),
      /** The notes of the product's supervisor. */
      product_id: idSchema.optional(),
      /** The notes that were kept from one chat. */
      thread_id: idSchema.optional(),
      source: agentNoteSchema.shape.source.optional(),
      /** All versions of one note, also of one that was removed. Left out: each note in its newest version. */
      note_id: idSchema.optional(),
    }),
    output: pageOf(agentNoteSchema),
  }),

  'agent.note_save': operation({
    input: z.strictObject({
      /** The note to change. Left out, a new one is made. */
      note_id: idSchema.optional(),
      /**
       * In whose memory a new note goes: the Orchestrator or a supervisor by its id, or the supervisor of a product.
       * With neither it is the Orchestrator's. An agent of the platform keeps notes for itself alone.
       */
      agent_id: idSchema.optional(),
      product_id: idSchema.optional(),
      body: z.string().trim().min(1).max(4000),
      /** The chat it is kept from. For an agent that answers in one, that one. */
      thread_id: idSchema.optional(),
    }),
    output: agentNoteSchema,
  }),

  'agent.note_remove': operation({
    input: z.strictObject({ note_id: idSchema }),
    output: z.strictObject({ note_id: idSchema, version: z.int(), removed_at: timestampSchema }),
  }),

  'agent.escalate': operation({
    input: z.strictObject({
      product_id: idSchema,
      question: wordsSchema,
      /** What it is about in one word. A new question on a subject that is open joins it. */
      subject: z.string().trim().min(1).max(200).optional(),
    }),
    output: z.strictObject({
      escalation: escalationSchema,
      /** There was an open question on the subject, and this joined it. */
      joined: z.boolean(),
      /** When the Orchestrator's next turn begins, which decides it. Null while a pause holds it. */
      read_at: timestampSchema.nullable(),
    }),
  }),
});
