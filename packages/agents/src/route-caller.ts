/**
 * The one way out of a run. A tool call is a route call in this process, as the agent. Chapter 22 section 1.1.
 * The role, the scope, the switches, the limits, the audit row and the event are the route's own work.
 */
import type { JobCaller, PersonAgentCaller, PlatformAgentCaller } from '@superseo/api-contract/ports';
import type { Answer } from '@superseo/api-contract/primitives';

export interface RouteCall {
  readonly operation: string;
  readonly input: unknown;
  readonly caller: PlatformAgentCaller | JobCaller | PersonAgentCaller;
  readonly confirm?: boolean;
  /** From the run and the step, so a step that is tried again changes things once. */
  readonly idempotencyKey?: string;
}

/** The pipeline of the main server fits: `{ call: (request) => pipeline.call(request) }`. */
export interface RouteCaller {
  /** A refusal is an answer. It throws only for a fault of the platform. */
  call(request: RouteCall): Promise<Answer<unknown>>;
}
