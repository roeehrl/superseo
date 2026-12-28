/** What the callers of the model layer say and get. */

import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { ModelError, type ModelErrorKind } from '@superseo/api-contract/ports';
import type {
  AssistantPart,
  Effort,
  GenerateRequest,
  Message,
  StopReason,
  StreamPart,
  SystemBlock,
  ToolCallPart,
  ToolDefinition,
  Usage,
} from './provider.ts';
import type { Pair } from './routes.ts';
import type { OutputShape } from './schema.ts';

export interface ModelCall<Output = unknown> {
  task: ModelTaskKey;
  /** Whose work it is, and who pays. Null for the platform's own. */
  orgId: string | null;
  productId?: string | null;
  campaignId?: string | null;
  agentType?: string | null;
  runId?: string | null;
  stepId?: string | null;
  system: readonly SystemBlock[];
  /** Text from outside is fenced by the caller. */
  messages: readonly Message[];
  tools?: readonly ToolDefinition[];
  output?: OutputShape<Output>;
  effort?: Effort;
  maxOutputTokens?: number;
  /** Gets the answer as it is written. After a `restart` everything before it is void. */
  stream?: (part: StreamPart | { type: 'restart' }) => void;
  signal?: AbortSignal;
  /** Not after this moment, whatever the task's own deadline is: the deadline of the run. */
  deadlineAt?: Date;
  /** Providers that must not answer, such as the writer's own for a reader of its text. */
  notProviders?: readonly string[];
  /** The language of the content, for routes that look at it. */
  language?: string;
  /** The job in the platform's own words, for a route that a model decides. Never text from outside. */
  job?: string;
  /** Which try of the caller this is, for a route that starts small and moves up. */
  attempt?: number;
  /**
   * Whether a shadow run may send this call again to another model. The caller says yes only for a call
   * that holds nothing from a mailbox, and without a word the answer is no.
   */
  mayShadow?: boolean;
}

/** Where a call goes that does not follow the active route: a shadow run, a suite, the router itself. */
export interface Placement {
  /** Only this pair, with its retries and without a fallback. */
  pair?: Pair;
  /** A draft in place of the active route. */
  routeId?: string;
  isShadow?: boolean;
  /** One try on the first pair, and nothing more. */
  once?: boolean;
  /** Whose files the images are, where the platform pays for a call on an organization's data. */
  imagesOf?: string | null;
}

export interface ModelResult<Output = unknown> {
  parts: AssistantPart[];
  text: string;
  /** The checked value, where a shape was asked for and the model called no tool. Undefined otherwise. */
  output: Output | undefined;
  /** Their inputs fit the schemas of their tools. */
  toolCalls: ToolCallPart[];
  stop: StopReason;
  provider: string;
  model: string;
  tier: string;
  route: { version: number | null; kind: 'fixed' | 'rule' | 'decision' | null; reason: string | null };
  /** The pair the run was on before, where another took over in this call. */
  changedFrom: { provider: string; model: string } | null;
  /**
   * The conversation to go on with, this answer included. It differs from what the caller sent where it was
   * too long and was cut, so the caller goes on from here and not from its own copy.
   */
  history: Message[];
  /** Whether anything was cut to make it fit. */
  trimmed: boolean;
  usage: Usage;
  /** Of every try, of the choice of the pair and of the cutting. */
  costMicros: number;
  /** The row of `model_calls` of the answer. */
  callId: string;
  callAt: Date;
  ms: number;
}

/** Thrown when no pair of the route answered. What was spent on the way is in it. */
export class CallFailed extends ModelError {
  readonly costMicros: number;
  /** The row of `model_calls` of the last try. Null where none was made. */
  readonly callId: string | null;
  readonly callAt: Date | null;

  constructor(
    kind: ModelErrorKind,
    message: string,
    spent: { costMicros: number; callId: string | null; callAt: Date | null },
  ) {
    super(kind, message);
    this.name = 'CallFailed';
    this.costMicros = spent.costMicros;
    this.callId = spent.callId;
    this.callAt = spent.callAt;
  }
}

/** Thrown when the caller's signal stopped the call. What was used is in the ledger. */
export class CallCancelled extends Error {
  readonly costMicros: number;

  constructor(costMicros: number) {
    super('The model call was cancelled');
    this.name = 'CallCancelled';
    this.costMicros = costMicros;
  }
}

const noModelKinds: readonly ModelErrorKind[] = ['no_route', 'overloaded', 'rate_limited', 'timeout', 'auth'];

/** Whether a run waits as "no model" and tries again later, and does not fail. 22 section 16.6. */
export const isNoModel = (error: unknown): boolean =>
  error instanceof ModelError && noModelKinds.includes(error.kind);

/** The neutral request of a call to one pair. */
export function requestOf(
  call: ModelCall,
  pair: Pair,
  more: Pick<GenerateRequest, 'capabilities' | 'deadlineMs'> & {
    messages?: readonly Message[];
    maxOutputTokens?: number | undefined;
    signal?: AbortSignal;
    stream?: GenerateRequest['stream'];
    imagesOf?: string | null | undefined;
  },
): GenerateRequest {
  return {
    model: pair.model,
    capabilities: more.capabilities,
    system: call.system,
    messages: more.messages ?? call.messages,
    tools: call.tools,
    output: call.output?.schema,
    effort: pair.settings.effort ?? call.effort,
    maxOutputTokens: more.maxOutputTokens,
    stream: more.stream,
    signal: more.signal,
    deadlineMs: more.deadlineMs,
    trace: {
      organization: more.imagesOf === undefined ? call.orgId : more.imagesOf,
      run: call.runId ?? null,
      step: call.stepId ?? null,
      task: call.task,
    },
  };
}
