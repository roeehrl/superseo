/**
 * The definition format of an agent type. Chapter 22 sections 1.1 to 1.6.
 *
 * What the design fixes for a type (its level, its role, its operations, whether it works for one product, its
 * budget, its steps, its deadline, its modes, its safety profile and its layers) is read from the manifest and
 * never said again here. A definition adds what only code can hold: the shape of the brief, the text of the job,
 * what is read before the model is asked, the model tasks in their order, the shapes of the results and how the
 * supervisor records them. It lives in src/types/<type>/index.ts and is made by `defineAgentType`.
 *
 * Every function here is run again from its beginning when a worker takes a run up again. A call through the kit
 * that was made before is answered from the trace, so a function must make the same calls in the same order: it
 * reads no clock, no random number and nothing outside its arguments.
 */
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import { type AgentTypeKey, agentType } from '@superseo/api-contract/manifest/agents';
import type { EventName } from '@superseo/api-contract/manifest/events';
import type { JudgeQuestionKey, ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import type { MainInput } from '@superseo/api-contract/ops';
import { type Answer, idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { Effort } from '@superseo/llm';
import { z } from 'zod';

export type AgentKey = AgentTypeKey | 'custom';
export type AgentManifest = ReturnType<typeof agentType>;

/**
 * Text that was copied from outside, inside a result. An agent that quotes a page puts the quote in this shape
 * and nowhere else: the engine finds it at any depth and fences it wherever the result is read by another agent.
 */
export const quoteSchema = z.strictObject({
  quote: z.string(),
  /** What it is: "reply", "thread", "page". */
  from: z.string(),
  /** Where it was read: an address, a file and line, a stored record. */
  source: z.string(),
  read_at: timestampSchema,
});
export type Quote = z.infer<typeof quoteSchema>;

/** One block of layer 9: what the platform or the person wrote, so the agent may rest on it. */
export interface Reference {
  readonly title: string;
  readonly text: string;
  /** Items of the knowledge base: the platform's own material, which a level can hide. */
  readonly isKnowledge?: boolean;
  /** What records that belong to this block quote from outside. It is fenced, and stands with layer 10. */
  readonly quotes?: readonly Quote[];
}

/** One block of layer 10. */
export interface OutsideBlock {
  readonly from: string;
  readonly source: string;
  readonly read_at: string;
  readonly text: string;
}

/** What code may do in a run. Each call is a step of the trace. */
type KeysOf<Input> = Input extends unknown ? keyof Input : never;
/**
 * The fields that an operation takes, by their names. What stands in one comes from a model or from an answer whose shape
 * nobody promised, so the operation itself parses it: a test of a type holds each call to the contract.
 */
export type InputFields<Name extends MainOperationName> = {
  readonly [Field in KeysOf<MainInput<Name>>]?: unknown;
};

export interface RunKit {
  /**
   * Calls an operation as this agent, and in `record` as the supervisor. A refusal is an answer. A DANGER line
   * needs `confirm`. A run started here goes on by itself: its end comes back as an event.
   *
   * In `record` a refusal ends the run as failed, since its result was not kept. `mayRefuse` is for one of many
   * records, where the others are kept all the same.
   */
  call<Name extends MainOperationName>(
    operation: Name,
    input: InputFields<Name>,
    options?: { readonly confirm?: boolean; readonly mayRefuse?: boolean },
  ): Promise<Answer<unknown>>;
  /** Asks a model for one choice of a closed list, for what code cannot tell (22 section 16.5). */
  judge(
    question: JudgeQuestionKey,
    /** What the choice rests on. Text from outside is a quote, and is fenced here. */
    material: string | { readonly text: string; readonly quotes: readonly Quote[] },
  ): Promise<{ choice: string | null; reason: string }>;
}

export interface Gathered {
  readonly reference?: readonly Reference[];
  /** Refused for a type whose spec does not give it layer 10. */
  readonly outside?: readonly OutsideBlock[];
  /**
   * For a reader of a text: the provider of the model that wrote it, as its record says. Another one is asked
   * where one can serve. Empty where the record names none: the route keeps its order, and the trace says so.
   */
  readonly notProviders?: readonly string[];
  /** Results that code already found, such as the kind of a delivery report. No model is asked. */
  readonly settled?: Readonly<Record<string, unknown>>;
  /** The parts of the run, where what was read decides them and not the brief: a place that takes no prose. */
  readonly phases?: readonly Phase[];
  /** What is recorded where the model step fails, such as the findings that code made. The run says it is partial. */
  readonly withoutModel?: Readonly<Record<string, unknown>>;
  /**
   * What code holds a result to, by what was gathered. The first time the problems go back to the model. After
   * that `value` is taken, which holds the parts that passed. `read` is what the tools of the run answered, as the
   * model saw it: a quote has to stand there. `called` is what those tools were asked and did answer.
   */
  check?(result: string, value: unknown, read: string, called: readonly Called[]): Checked;
}

/** A call of the model that was answered and not refused. */
export interface Called {
  readonly operation: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** The data of the ok answer, where a check needs what the route returned (such as a redirect address). */
  readonly data?: unknown;
  /** What the model read of the answer, fenced. */
  readonly text?: string;
}

export interface Checked {
  readonly problems: readonly string[];
  readonly value: unknown;
}

/** What a run was started with, for the functions of its definition. */
export interface RunAbout {
  readonly runId: string;
  readonly orgId: string;
  readonly productId: string | null;
  readonly campaignId: string | null;
  readonly parentRunId: string | null;
  readonly mode: string | null;
  /** What the parent said the result becomes. */
  readonly becomes: string | null;
  /** What it was started with, for a recorder that needs a record the result does not name. Null in a turn. */
  readonly brief: unknown;
}

/** One part of a run: a model task that is asked until it answers without calling a tool. */
export interface Phase {
  readonly task: ModelTaskKey;
  /** The tools of the agent that this part is offered. `all` when nothing is said. */
  readonly tools?: 'all' | 'none' | readonly MainOperationName[];
  /** The result that this part ends with. Left out: its text stays in the conversation. */
  readonly result?: string;
  /** What opens the part, after the job or after the part before. */
  readonly start?: string;
  readonly effort?: Effort;
  readonly maxOutputTokens?: number;
  /**
   * Whether a shadow run may send these calls to another model. Never for a run that holds anything from a
   * mailbox (22 section 16.8). No when nothing is said.
   */
  readonly mayShadow?: boolean;
}

export interface ResultDefinition<Result = unknown> {
  readonly schema: z.ZodType<Result>;
  /** The ceiling, where a spec names another than the 2,000 tokens of 22 section 1.4. */
  readonly tokens?: number;
  /**
   * Records the result, as the product's supervisor. Runs once the result fits its shape. A call that is refused
   * fails the run, because a result that was not recorded is not done. `all` holds the results of the other parts,
   * as they were given: a recorder reads one with its schema.
   */
  record?(
    result: Result,
    about: RunAbout,
    kit: RunKit,
    all: Readonly<Record<string, unknown>>,
  ): Promise<void>;
}

/** An event as a turn and a rule read it. */
export interface TurnEvent {
  readonly number: number;
  readonly name: string;
  readonly record: { readonly kind: string; readonly id: string };
  readonly product_id: string | null;
  readonly state_before: string | null;
  readonly state_after: string | null;
  readonly params: Readonly<Record<string, unknown>>;
  /** The run that caused it, where an agent did. */
  readonly run_id: string | null;
  readonly at: string;
}

export interface Turn {
  readonly trigger: 'event' | 'schedule' | 'person' | 'parent' | 'rule';
  /** The name of the schedule, such as `daily`. */
  readonly schedule: string | null;
  /** The events that no rule settled. */
  readonly events: readonly TurnEvent[];
}

/** `settled`: nothing more to do. `model`: the turn asks its model task about it. */
export type RuleVerdict = 'settled' | 'model';
export type Rule = (event: TurnEvent, about: RunAbout, kit: RunKit) => Promise<RuleVerdict>;

/** The turns of the Orchestrator and of a supervisor. Chapter 22 section 1.2. */
export interface TurnDefinition {
  /**
   * The rule table: event kind to fixed action. An event that is not in it is not listened to. A change with no
   * event of its own in the manifest is written under the name of its operation, such as `source.add`.
   */
  readonly rules: Readonly<Partial<Record<EventName | MainOperationName, Rule>>>;
  /** What a scheduled turn does by rule before its model is asked, or instead of it. */
  readonly scheduled?: (schedule: string, about: RunAbout, kit: RunKit) => Promise<RuleVerdict>;
  readonly gather?: (turn: Turn, about: RunAbout, kit: RunKit) => Promise<Gathered>;
  /** Layer 8 of a turn. */
  job(turn: Turn, about: RunAbout): string;
  phases(turn: Turn): readonly Phase[];
}

/** A start with no model deciding: the Sorter on an inbound message, the Listener on a ready batch. */
export interface StartOn {
  readonly event: EventName;
  /** The brief of the run, or null when this event starts none. */
  brief(event: TurnEvent): { readonly brief: unknown; readonly mode?: string } | null;
}

export interface AgentDefinition<Brief = unknown> {
  readonly key: AgentTypeKey;
  /** Layer 2: how this type works, its result format, its effort rules. The seed stores it as version 1. */
  readonly base: { readonly items: readonly string[]; readonly summary: string };
  readonly brief: z.ZodType<Brief>;
  /** Layer 8. Text from outside never goes in here: it is gathered as `outside`. */
  job(brief: Brief, about: RunAbout): string;
  gather?(brief: Brief, about: RunAbout, kit: RunKit): Promise<Gathered>;
  phases(brief: Brief, about: RunAbout): readonly Phase[];
  readonly results: Readonly<Record<string, ResultDefinition>>;
  readonly turn?: TurnDefinition;
  readonly startsOn?: readonly StartOn[];
  /** What the run waits for after an operation, where its answer says that the work only began. */
  waitAfter?(
    operation: string,
    input: Readonly<Record<string, unknown>>,
    answer: Answer<unknown>,
  ): {
    readonly events: readonly EventName[];
    readonly record: { kind: string; id: string };
    /** Other records whose events end the wait too: a session that is stopped takes its hand-off with it. */
    readonly also?: readonly { kind: string; id: string }[];
    readonly most_seconds?: number;
  } | null;
  /** Ends a run that finished no step for this long: 180 for the Operator. */
  readonly noProgressSeconds?: number;
}

/** A definition whose functions take the brief as it is stored. */
export type AnyAgentDefinition = AgentDefinition<unknown>;

/** Keeps the type of the result between its schema and its recorder. */
export function resultOf<Result>(definition: ResultDefinition<Result>): ResultDefinition {
  const { schema, tokens, record } = definition;
  return {
    schema,
    ...(tokens === undefined ? {} : { tokens }),
    ...(record === undefined
      ? {}
      : { record: (value, about, kit, all) => record(schema.parse(value), about, kit, all) }),
  };
}

/** Holds a definition to its manifest entry, and forgets the type of its brief. */
export function defineAgentType<Brief>(definition: AgentDefinition<Brief>): AnyAgentDefinition {
  const { key, brief, gather, job, phases, turn, ...rest } = definition;
  const manifest = agentType(key);
  const tasks = new Set<string>(manifest.model_tasks);
  const held = new Set<string>(agentOperations(key));
  if (manifest.level === 'subagent' && turn !== undefined) throw new Error(`${key} has no turns`);
  const checked = (list: readonly Phase[]): readonly Phase[] => {
    if (list.length === 0) throw new Error(`${key} has a run with no model task`);
    for (const { task, tools, result } of list) {
      if (!tasks.has(task)) throw new Error(`${key} does not run ${task}`);
      if (result !== undefined && !(result in definition.results))
        throw new Error(`${key} has no result ${result}`);
      for (const name of typeof tools === 'object' ? tools : []) {
        if (!held.has(name)) throw new Error(`${key} does not hold ${name}`);
      }
    }
    return list;
  };
  return {
    ...rest,
    key,
    brief,
    job: (given, about) => job(brief.parse(given), about),
    ...(gather === undefined
      ? {}
      : {
          async gather(given: unknown, about: RunAbout, kit: RunKit) {
            const gathered = await gather(brief.parse(given), about, kit);
            if (gathered.phases !== undefined) checked(gathered.phases);
            return gathered;
          },
        }),
    phases: (given, about) => checked(phases(brief.parse(given), about)),
    ...(turn === undefined
      ? {}
      : { turn: { ...turn, phases: (given: Turn) => checked(turn.phases(given)) } }),
  };
}

/** Every agent type that this program can run. */
export interface AgentCatalog {
  get(key: AgentTypeKey): AnyAgentDefinition;
  readonly all: readonly AnyAgentDefinition[];
}

export function createCatalog(definitions: readonly AnyAgentDefinition[]): AgentCatalog {
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
  if (byKey.size !== definitions.length) throw new Error('An agent type is defined twice');
  return {
    all: definitions,
    get(key) {
      const definition = byKey.get(key);
      if (definition === undefined) throw new Error(`The agent type ${key} has no definition`);
      return definition;
    },
  };
}

/** The brief of an organization's own subagent type (22 section 15). */
export const ownTypeBriefSchema = z.strictObject({
  /** What is asked for, in the supervisor's words. */
  job: z.string().min(1),
  /** Records it is about. */
  records: z.array(z.strictObject({ kind: z.string(), id: idSchema })).default([]),
});
