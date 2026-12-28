/**
 * How a job calls an operation: in this process, through the one pipeline of chapter 01, as a platform agent
 * or as the system. So an agent has exactly the operations of its type, and what it asks to release goes
 * through the release step like everyone's.
 */

import type { Pipeline } from '@superseo/api';
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { MainData, MainInput } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';
import type { MainOperationName } from '@superseo/api-contract/registry';

export interface CallOptions {
  /** Goes on with a DANGER operation. Without it the answer is `needs_confirm`. */
  readonly confirm?: boolean;
}

export interface AgentRun {
  readonly org_id: string;
  readonly run_id: string;
  readonly agent_type: AgentTypeKey;
  /** Null for the Orchestrator, which works across products. */
  readonly product_id: string | null;
  /** Fewer than those of its type, where the run's safety flags took some away. Never more. */
  readonly operations?: ReadonlySet<string>;
}

export interface RouteCaller {
  /**
   * One call of an agent's run. `step` names the step and the call inside it: `<seq>.<n>`. The idempotency key
   * is made from the run and the step, so a step that is repeated after a stop writes once (22 section 1.4).
   */
  asAgent<Name extends MainOperationName>(
    run: AgentRun,
    step: string,
    operation: Name,
    input: MainInput<Name>,
    options?: CallOptions,
  ): Promise<Answer<MainData<Name>>>;
  /** One call of a job with no model. `key` is for a write that must not happen twice. */
  asSystem<Name extends MainOperationName>(
    job: { readonly org_id: string; readonly kind: JobKind; readonly key?: string },
    operation: Name,
    input: MainInput<Name>,
    options?: CallOptions,
  ): Promise<Answer<MainData<Name>>>;
}

export function createRouteCaller(pipeline: Pick<Pipeline, 'call'>): RouteCaller {
  return {
    asAgent: async (run, step, operation, input, options = {}) => {
      const all = agentOperations(run.agent_type) as readonly string[];
      const operations = new Set(all.filter((name) => run.operations?.has(name) ?? true));
      const answer = await pipeline.call({
        operation,
        input,
        caller: {
          kind: 'platform_agent',
          server: 'main',
          channel: null,
          orgId: run.org_id,
          agentType: run.agent_type,
          runId: run.run_id,
          productId: run.product_id,
          operations,
        },
        idempotencyKey: `run:${run.run_id}:${step}`,
        ...(options.confirm === undefined ? {} : { confirm: options.confirm }),
      });
      return answer as Answer<MainData<typeof operation>>;
    },
    asSystem: async ({ org_id, kind, key }, operation, input, options = {}) => {
      const answer = await pipeline.call({
        operation,
        input,
        caller: { kind: 'job', server: 'main', channel: null, orgId: org_id, jobKind: kind },
        ...(key === undefined ? {} : { idempotencyKey: key }),
        ...(options.confirm === undefined ? {} : { confirm: options.confirm }),
      });
      return answer as Answer<MainData<typeof operation>>;
    },
  };
}
