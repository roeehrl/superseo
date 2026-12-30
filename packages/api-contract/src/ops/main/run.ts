/** `run` of the main registry: Runs and their steps */
import { z } from 'zod';
import { agentTypeKeys } from '../../manifest/agents.ts';
import { autonomyRowSchema, breakpointSchema, type ObservabilitySubject } from '../../manifest/guardrails.ts';
import { approvalRequestStateSchema } from '../../manifest/machines/approval_request.ts';
import { runStateSchema, runStepStateSchema } from '../../manifest/machines/run.ts';
import { routeKindSchema } from '../../manifest/model-tasks.ts';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { material, secret } from '../tags.ts';

/** The type of a run: one of the platform's, or `custom` for an own subagent type of the organization. */
export const runAgentTypeSchema = z.enum([...agentTypeKeys, 'custom']);

/** Who started a run: an agent, a schedule or an event, a button in the page, or a person's coding agent. */
export const runStarterSchema = z.enum(['supervisor', 'page', 'coding_agent']);

/** What a waiting run or step waits for. */
export const runWaitKindSchema = z.enum([
  'approval',
  'handoff',
  'question',
  'post_by_hand',
  'subagent',
  'no_model',
  'event',
]);

export const runWaitSchema = z.strictObject({
  for: runWaitKindSchema,
  /** Null where no model answers. */
  record: z.strictObject({ kind: z.string(), id: z.string() }).nullable(),
  since: timestampSchema,
  until: timestampSchema.nullable(),
  /** How it ends, in one sentence. */
  ends: z.string(),
});

/**
 * The last time that a breakpoint, or a row of the autonomy table that an admin tightened, made this run ask a
 * person. It stays when the run goes on. Chapter 18 section 7, "The last stops".
 */
export const runBreakpointStopSchema = z.strictObject({
  caught_by: z.union([breakpointSchema, autonomyRowSchema]),
  approval_id: idSchema,
  /** What the run asked to do. */
  operation: z.string(),
  at: timestampSchema,
  /** The state of the request: `pending` while it waits, and then how it ended. */
  state: approvalRequestStateSchema,
  /** The person who said yes or sent it back. Null while nobody has. */
  decided: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
});

const productRefSchema = z.strictObject({ id: idSchema, name: z.string() });

const agentRefSchema = z.strictObject({
  run_id: idSchema,
  agent_type: runAgentTypeSchema,
  agent_name: z.string(),
  state: runStateSchema,
});

const stepNowSchema = z.strictObject({
  seq: z.int(),
  name: z.string(),
  provider: z.string().nullable(),
  tier: z.string().nullable(),
  started_at: timestampSchema,
});

/** One run as a list shows it. */
export const runRowSchema = z.strictObject({
  id: idSchema,
  agent_type: runAgentTypeSchema,
  /** The name of the type, or of the organization's own subagent type. */
  agent_name: z.string(),
  /** The Orchestrator, the supervisor or the own subagent type. Null for a subagent of the platform. */
  agent_id: idSchema.nullable(),
  product: productRefSchema.nullable(),
  /** What it is for, in one sentence. Null in a private chat of somebody else, and where it is no longer kept. */
  what: z.string().nullable(),
  /** It works in a private chat of another person, so its content is left out. */
  is_private: z.boolean(),
  state: runStateSchema,
  /** Why it failed or stopped. For `stopped_budget`: the budget that stopped it. */
  state_reason: z.string().nullable(),
  /** Why a `queued` run has not started. */
  queued_for: z.enum(['a_worker', 'a_free_place']).nullable(),
  /** The pause that lies over a run that has not ended. Its state stays, and it starts no new step. */
  paused_by: z.enum(['platform', 'organization', 'product', 'agent']).nullable(),
  trigger: z.enum(['event', 'schedule', 'person', 'parent', 'rule']),
  started: z.strictObject({ from: runStarterSchema, by: actorSchema.nullable() }),
  parent_run_id: idSchema.nullable(),
  /** The run it was made from, for a retry, a replay or a fork. */
  source: z
    .strictObject({
      run_id: idSchema,
      kind: z.enum(['retry', 'replay', 'fork']),
      step: z.int().nullable(),
    })
    .nullable(),
  /** The runs it started, the oldest first. */
  subagents: z.array(agentRefSchema),
  wait: runWaitSchema.nullable(),
  breakpoint_stop: runBreakpointStopSchema.nullable(),
  /** The step that is worked now. */
  now: stepNowSchema.nullable(),
  steps_used: z.int(),
  max_steps: z.int(),
  /** The run's own model calls. A subagent's calls count to its own run. */
  cost_micros: microsSchema,
  cost_with_subagents_micros: microsSchema,
  budget_micros: microsSchema,
  /** It ended before it was finished, and kept what it had. */
  partial: z.boolean(),
  created_at: timestampSchema,
  started_at: timestampSchema.nullable(),
  finished_at: timestampSchema.nullable(),
  /** From its start until its end, or until now, with the time it waited left out. */
  active_ms: z.int(),
});

/** Whether what went in and came out can be read: it is kept apart, for a shorter time than the run. */
export const runContentStateSchema = z.enum(['kept', 'no_longer_kept', 'private']);

const traceText = <Schema extends z.ZodType>(schema: Schema) =>
  material({ subject: 'run_trace', level: 'summaries' }, schema);

const stepFields = {
  seq: z.int(),
  /** Which try of the step this is. The tries before it are in its cost. */
  attempt: z.int(),
  kind: z.enum(['model_call', 'tool_call', 'handoff', 'wait']),
  state: runStepStateSchema,
  name: z.string(),
  operation: z.string().nullable(),
  task: z.string().nullable(),
  provider: z.string().nullable(),
  tier: z.string().nullable(),
  input_tokens: z.int(),
  output_tokens: z.int(),
  cost_micros: microsSchema,
  duration_ms: z.int().nullable(),
  started_at: timestampSchema,
  finished_at: timestampSchema.nullable(),
  /** What came of it, in one line. Null where nothing is kept or nothing came yet. */
  summary: traceText(z.string()).nullable(),
  failed_reason: traceText(z.string()).nullable(),
  waits_for: runWaitSchema.nullable(),
  /** The run that a hand-off started. */
  child_run_id: idSchema.nullable(),
  /** Text it read holds signs of instructions to the agent. */
  possible_injection: z.boolean(),
  /** True when the step failed or a tool returned an error or refused envelope. */
  is_error: z.boolean().optional(),
};

/** A step of a run, with the steps of the subagent below a hand-off. No subagent starts another. */
export const runStepSchema = z.strictObject({
  ...stepFields,
  steps: z.array(z.strictObject(stepFields)),
});

const recordRefSchema = z.strictObject({ kind: z.string(), id: idSchema, name: z.string().nullable() });

/** One run with everything around it. */
export const runSchema = runRowSchema.extend({
  content: runContentStateSchema,
  /** What it was asked. Null for a private chat, and where it is no longer kept. */
  request: z
    .strictObject({
      kind: z.enum(['job', 'turn', 'chat']),
      brief: z.unknown(),
      mode: z.string().nullable(),
      becomes: z.string().nullable(),
      campaign_id: idSchema.nullable(),
    })
    .nullable(),
  /** The result, in the shape of its agent type. Null where there is none or it is no longer kept. */
  result: z.unknown(),
  /** The records that code made of the result. */
  recorded: z.array(z.unknown()),
  steps: z.array(runStepSchema),
  steps_by_state: z.strictObject({
    running: z.int(),
    done: z.int(),
    failed: z.int(),
    waiting: z.int(),
  }),
  /** With those of its subagents. */
  usage: z.strictObject({
    model_calls: z.int(),
    input_tokens: z.int(),
    cached_tokens: z.int(),
    output_tokens: z.int(),
    by_provider: z.array(
      z.strictObject({
        provider: z.string(),
        tier: z.string().nullable(),
        model_calls: z.int(),
        cost_micros: microsSchema,
      }),
    ),
  }),
  deadline_at: timestampSchema.nullable(),
  waited_ms: z.int(),
  stopped_by: actorSchema.nullable(),
  /** The instruction versions its prompt was put together from. */
  instruction_versions: z.array(
    z.strictObject({ id: idSchema, layer: z.string(), version: z.int(), is_platform: z.boolean() }),
  ),
  /** The items of the shared knowledge it read, each in the version it read. */
  knowledge_items: z.array(
    z.strictObject({
      id: idSchema,
      version: z.int(),
      title: material({ subject: 'shared_knowledge', level: 'summaries' }, z.string()).nullable(),
    }),
  ),
  /** What it works for: the records that its brief names. */
  serves: z.array(recordRefSchema),
  parent: agentRefSchema.nullable(),
  /** Retries, replays and forks of this run. */
  copies: z.array(
    z.strictObject({
      run_id: idSchema,
      kind: z.enum(['retry', 'replay', 'fork']),
      state: runStateSchema,
      created_at: timestampSchema,
    }),
  ),
  /** What it asked a person's yes for, or released under a standing approval. */
  approvals: z.array(
    z.strictObject({
      id: idSchema,
      operation: z.string(),
      state: z.string(),
      standing_approval_id: idSchema.nullable(),
      created_at: timestampSchema,
      expires_at: timestampSchema.nullable(),
    }),
  ),
  /** How many rows of the audit log it wrote. */
  audit_rows: z.int(),
  /** The id that joins it to a coding agent's own trace. */
  trace_id: z.string(),
});

const blockSubjects = [
  'safety_layers',
  'base_instructions',
  'playbooks',
  'shared_knowledge',
  'run_trace',
] as const satisfies readonly ObservabilitySubject[];
const withheldSubjects = ['base_instructions', 'playbooks', 'shared_knowledge'] as const;
const inFullFromRead: readonly string[] = withheldSubjects;

const subjectOf = (record: Readonly<Record<string, unknown>>) =>
  (record.subject ?? null) as ObservabilitySubject | null;
/** The safety layers and the organization's own words are shown at every level. */
const hiddenBelowRead = (record: Readonly<Record<string, unknown>>) => {
  const subject = subjectOf(record);
  return subject !== null && inFullFromRead.includes(subject) ? subject : null;
};
const hiddenBelowSummaries = (record: Readonly<Record<string, unknown>>) => {
  const subject = subjectOf(record);
  return subject === 'safety_layers' ? null : subject;
};

/** One block of the prompt. `subject` null is the organization's own. */
const promptBlockSchema = z.strictObject({
  kind: z.enum(['instructions', 'job', 'reference']),
  layer: z.int().nullable(),
  subject: z.enum(blockSubjects).nullable(),
  title: z.string(),
  /** The stored summary, where the level shows no more. */
  summary: material(
    {
      subject: ['base_instructions', 'playbooks', 'shared_knowledge', 'run_trace'],
      level: 'summaries',
      of: hiddenBelowSummaries,
    },
    z.string(),
  ).nullable(),
  text: material(
    { subject: ['base_instructions', 'playbooks', 'shared_knowledge'], level: 'read', of: hiddenBelowRead },
    z.string(),
  ),
});

/** The content of a step: a knowledge answer is the platform's own material, and shows from Read on. */
const stepContent = (subject: 'run_trace' | 'shared_knowledge') =>
  material({ subject, level: subject === 'run_trace' ? 'summaries' : 'read' }, z.unknown());

export const runStepFullSchema = runStepSchema.extend({
  run_id: idSchema,
  content: runContentStateSchema,
  /** For a model call: what was said to it since the call before. For a tool call or a hand-off: its input. */
  input: stepContent('run_trace').nullable(),
  /** For a model call: what it answered. For a tool call: the answer. Text from outside is in `outside`. */
  output: stepContent('run_trace').nullable(),
  /** The answer of the shared knowledge base, in place of `output`. */
  knowledge: stepContent('shared_knowledge').nullable(),
  /**
   * What holds the text of hidden instructions: the check of an answer against them, and an answer that failed
   * it. It shows where that text itself does.
   */
  withheld: z
    .strictObject({
      subject: z.enum(withheldSubjects),
      content: material({ subject: withheldSubjects, level: 'read', of: subjectOf }, z.unknown()),
    })
    .nullable(),
  /** What came back from a hand-off. */
  handed_back: z
    .strictObject({
      run_id: idSchema,
      agent_type: runAgentTypeSchema,
      state: runStateSchema,
      partial: z.boolean(),
      result: traceText(z.unknown()).nullable(),
    })
    .nullable(),
  /** The prompt of a model call, block by block in the order the agent reads it. */
  prompt: z.array(promptBlockSchema),
  /** The facts of the organization that went in or came out. */
  facts: z.array(z.strictObject({ id: idSchema, statement: z.string(), state: z.string() })),
  usage: z
    .strictObject({
      input_tokens: z.int(),
      cached_tokens: z.int(),
      output_tokens: z.int(),
      cost_micros: microsSchema,
    })
    .nullable(),
  /** The tries of a model call that did not answer, before one did. */
  tries: z.array(
    z.strictObject({
      provider: z.string(),
      tier: z.string().nullable(),
      outcome: z.string(),
      at: timestampSchema,
    }),
  ),
  /** Why this provider and tier: at the level Full. The model's own id is never shown. */
  route: material(
    { subject: 'model_routes', level: 'full' },
    z.strictObject({
      kind: routeKindSchema.nullable(),
      version: z.int().nullable(),
      reason: z.string().nullable(),
      /** What the route could choose among, in its order. */
      candidates: z.array(z.strictObject({ provider: z.string(), tier: z.string().nullable() })),
      /** For a route by rule: each condition, and the place in `candidates` that it leads to. */
      rules: z.array(z.strictObject({ when: z.record(z.string(), z.unknown()), candidate: z.int() })),
      /** The provider that was to answer first, where another took over. */
      changed_from_provider: z.string().nullable(),
      not_providers: z.array(z.string()),
    }),
  ).nullable(),
});

/** What a copy or a start answers. */
export const runStartedSchema = z.strictObject({
  run_id: idSchema,
  state: runStateSchema,
  agent_type: runAgentTypeSchema,
  product_id: idSchema.nullable(),
  budget_micros: microsSchema,
});

/** Where the traces of an organization go. Its header is never in an answer. */
export const traceDestinationSchema = z.strictObject({
  url: z.string(),
  carries: z.enum(['time_and_cost', 'content']),
  header_set_at: timestampSchema.nullable(),
  set_by: actorSchema.nullable(),
  set_at: timestampSchema,
});

const newRun = {
  while: { screen: 'RunDetail', params: { run: 'data.run_id' } },
  result: { screen: 'RunDetail', params: { run: 'data.run_id' } },
} as const;
const thisRun = { result: { screen: 'RunDetail', params: { run: 'input.run_id' } } } as const;

const aStep = z.int().min(0);
const aNote = z.string().trim().min(1).max(4000);

export default mainContracts('run', {
  'run.list': operation({
    input: z.strictObject({
      ...pageFields,
      states: z.array(runStateSchema).optional(),
      agent_types: z.array(runAgentTypeSchema).optional(),
      /** The Orchestrator, one supervisor or one own subagent type. */
      agent_id: idSchema.optional(),
      product_id: idSchema.optional(),
      started_from: runStarterSchema.optional(),
      started_after: timestampSchema.optional(),
      started_before: timestampSchema.optional(),
      /** The runs that one run started. */
      parent_run_id: idSchema.optional(),
      /** Leaves out the runs that another run started. */
      top_level: z.boolean().optional(),
      min_cost_micros: microsSchema.min(0).optional(),
      /** The beginning of a run's id, or a word of what it was asked or why it stopped. */
      search: z.string().trim().min(1).max(200).optional(),
      /** The runs that a breakpoint made ask a person, those that ended at a budget, or both. */
      stopped_by: z
        .array(z.enum(['breakpoint', 'budget']))
        .min(1)
        .optional(),
      /** `last_stop`: the runs that `stopped_by` holds, or all that were stopped, by when that last happened. */
      order: z.enum(['newest', 'cost', 'last_stop']).default('newest'),
    }),
    output: pageOf(runRowSchema).extend({
      /** How many runs the filters hold in each state, whatever `states` says. */
      counts: z.record(runStateSchema, z.int()),
      total: z.strictObject({ runs: z.int(), cost_micros: microsSchema }),
    }),
    show: { result: { screen: 'Runs' } },
  }),
  'run.get': operation({
    input: z.strictObject({ run_id: idSchema }),
    output: runSchema,
    subjects: ['run_trace', 'shared_knowledge'],
    show: thisRun,
  }),
  'run.step_get': operation({
    input: z.strictObject({ run_id: idSchema, seq: aStep }),
    output: runStepFullSchema,
    subjects: ['base_instructions', 'playbooks', 'shared_knowledge', 'run_trace', 'model_routes'],
    show: thisRun,
  }),
  'run.activity': operation({
    input: z.strictObject({
      product_id: idSchema.optional(),
      /** The last two hours, when it is left out. */
      from: timestampSchema.optional(),
      to: timestampSchema.optional(),
      /** Chosen from the length of the range, when it is left out. */
      interval_minutes: z.int().min(1).max(1440).optional(),
    }),
    output: z.strictObject({
      from: timestampSchema,
      to: timestampSchema,
      interval_minutes: z.int(),
      /** Every interval of the range, the empty ones too. */
      intervals: z.array(z.strictObject({ at: timestampSchema, tool_calls: z.int(), model_calls: z.int() })),
      /** Where a run stopped for a person, stopped at its budget or failed. */
      marks: z.array(
        z.strictObject({
          at: timestampSchema,
          run_id: idSchema,
          agent_type: runAgentTypeSchema,
          mark: z.enum(['approval', 'handoff', 'question', 'post_by_hand', 'budget', 'failed']),
        }),
      ),
      /** There were more marks than a chart can show, and only the newest are here. */
      marks_cut: z.boolean(),
      total: z.strictObject({
        runs: z.int(),
        steps: z.int(),
        model_calls: z.int(),
        cost_micros: microsSchema,
      }),
    }),
    show: { result: { screen: 'Runs' } },
  }),
  'run.start': operation({
    input: z.strictObject({
      agent_type: runAgentTypeSchema,
      /** For `custom`: the organization's own subagent type. */
      own_type_id: idSchema.optional(),
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      /** The run it works for. An agent's own run is always the parent of what the agent starts. */
      parent_run_id: idSchema.optional(),
      /** In the shape that the agent type takes. A wrong one is refused with what it takes. */
      brief: z.unknown().optional(),
      mode: z.string().max(100).optional(),
      /** What the result becomes. */
      becomes: z.string().trim().min(1).max(500).optional(),
      /** The operations that the brief needs. A type that does not hold one is refused. */
      needs: z.array(z.string().max(100)).max(50).optional(),
      /** The place it reads, for a type that reads one place. */
      venue_id: idSchema.optional(),
      /** The most it may cost. It never gets more than its type and the budgets leave. */
      budget_micros: microsSchema.min(1).optional(),
    }),
    output: runStartedSchema,
    show: newRun,
  }),
  'run.stop': operation({
    input: z.strictObject({ run_id: idSchema, reason: z.string().trim().min(3).max(1000).optional() }),
    output: z.strictObject({
      run_id: idSchema,
      state: runStateSchema,
      /** With the runs that it had started. */
      stopped_run_ids: z.array(idSchema),
    }),
    show: thisRun,
  }),
  'run.retry': operation({
    input: z.strictObject({ run_id: idSchema }),
    output: runStartedSchema,
    show: newRun,
  }),
  'run.replay': operation({
    input: z.strictObject({
      run_id: idSchema,
      seq: aStep,
      /**
       * For a tool call: the input it gets instead. For a hand-off too, where the brief, what it becomes and its
       * budget can differ: the subagent then runs as a replay.
       */
      input: z.record(z.string(), z.unknown()).optional(),
      /** For a model call: what is added to what it is told. */
      note: aNote.optional(),
    }),
    output: runStartedSchema,
    show: newRun,
  }),
  'run.fork': operation({
    input: z.strictObject({
      run_id: idSchema,
      /** The last step that the new run takes over. */
      seq: aStep,
      /** Said to the agent at its next model call. */
      note: aNote.optional(),
    }),
    output: runStartedSchema,
    show: newRun,
  }),
  'run.trace_export': operation({
    input: z.strictObject({
      run_ids: z.array(idSchema).min(1).max(50),
      to: z.enum(['file', 'destination']).default('file'),
    }),
    output: z.strictObject({
      to: z.enum(['file', 'destination']),
      /** One for each run. Each is listed on `Data`, and is ready a moment later. */
      files: z.array(
        z.strictObject({ run_id: idSchema, file_id: idSchema, expires_at: timestampSchema.nullable() }),
      ),
      /** The address they are sent to. */
      destination: z.string().nullable(),
    }),
    show: { result: { screen: 'Data', params: { part: 'traces' } } },
  }),
  'run.trace_destination_get': operation({
    input: z.strictObject({}),
    /** Null: none is set, and an export is a file. */
    output: z.strictObject({ destination: traceDestinationSchema.nullable() }),
    show: { result: { screen: 'Data', params: { part: 'traces' } } },
  }),
  'run.trace_destination_set': operation({
    input: z.strictObject({
      /** Null clears the destination with its header. */
      url: z.string().trim().min(1).max(2000).nullable(),
      carries: z.enum(['time_and_cost', 'content']).optional(),
      /** `Name: value`, or a value for `Authorization`. Null removes it, and leaving it out keeps it. */
      header: secret(z.string().trim().min(1).max(4000)).nullable().optional(),
    }),
    output: z.strictObject({ destination: traceDestinationSchema.nullable() }),
    show: { result: { screen: 'Data', params: { part: 'traces' } } },
  }),
});
