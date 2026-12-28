/** A model call by its task. Implemented by packages/llm, with its router, retries and cost rows (22 §16). */
import type { z } from 'zod';
import type { ModelTaskKey } from '../manifest/model-tasks.ts';

export interface ModelAsk<Output> {
  readonly task: ModelTaskKey;
  readonly org_id: string | null;
  readonly product_id?: string | null;
  readonly run_id?: string | null;
  readonly step_id?: string | null;
  /** The instructions, first to last. `cache` marks the end of a part that stays the same. */
  readonly system: readonly { readonly text: string; readonly cache?: boolean }[];
  /** Text from outside is fenced by the caller (24 section 9.1). */
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[];
  /** Images by the id of a row of `files`. */
  readonly images?: readonly string[];
  readonly output: z.ZodType<Output>;
  /** Providers that must not answer, such as the writer's own for a second reader. */
  readonly not_providers?: readonly string[];
}

export interface ModelAnswer<Output> {
  readonly output: Output;
  readonly provider: string;
  readonly cost_micros: number;
  /** The row of `model_calls`. */
  readonly call_id: string;
}

export const modelErrorKinds = [
  'rate_limited',
  'overloaded',
  'refused',
  'too_long',
  'bad_request',
  'auth',
  'timeout',
  'invalid_output',
  'no_route',
  'budget',
] as const;
export type ModelErrorKind = (typeof modelErrorKinds)[number];

/** Thrown when every pair of the route failed. */
export class ModelError extends Error {
  readonly kind: ModelErrorKind;

  constructor(kind: ModelErrorKind, message: string) {
    super(message);
    this.name = 'ModelError';
    this.kind = kind;
  }
}

export interface Embedded {
  /** The model that made them. Vectors of two models cannot be compared. Empty when no text was given. */
  readonly model: string;
  readonly vectors: number[][];
}

/**
 * A model call can take a minute, so no handler makes one while its transaction is open for a change: a
 * WRITE queues the job that does it. A READ may call it.
 */
export interface ModelPort {
  ask<Output>(request: ModelAsk<Output>): Promise<ModelAnswer<Output>>;
  /** Vectors of the task `embed.text`, one for each text. */
  embed(request: { org_id: string | null; texts: readonly string[] }): Promise<Embedded>;
}
