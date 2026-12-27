/** What the code of a definition may do in a run: calls as steps, under keys of their place in the code. */
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import type { Answer } from '@superseo/api-contract/primitives';
import type { RunKit } from './define.ts';
import { type CallAs, failRun, type Session } from './session.ts';
import { blockOf, fencer } from './tools.ts';

/** Calls that the platform's own code makes keep to the type's whole list: no text from outside chose them. */
export const fullReach = (type: AgentTypeKey, runId: string): CallAs => ({
  type,
  runId,
  operations: agentOperations(type),
  byCode: true,
});

/** Calls of an earlier run under the same keys, with what they were answered. They are not made again. */
export type DoneCalls = ReadonlyMap<string, { readonly operation: string; readonly answer: Answer<unknown> }>;

export function kitFor(
  session: Session,
  prefix: string,
  as: CallAs,
  mustPass: boolean,
  done: DoneCalls = new Map(),
): RunKit {
  let calls = 0;
  let judged = 0;
  return {
    async call(operation, input, { confirm = false, mayRefuse = false } = {}): Promise<Answer<unknown>> {
      const key = `${prefix}:${calls}`;
      calls += 1;
      const before = done.get(key);
      if (before?.operation === operation) return before.answer;
      const { answer } = await session.callOperation(key, {
        operation,
        input,
        confirm,
        as: { ...as, byCode: true },
      });
      if (answer === null) throw new Error(`${operation} was stored without its answer`);
      if (mustPass && !mayRefuse && (answer.status === 'refused' || answer.status === 'needs_confirm')) {
        const why = answer.status === 'refused' ? answer.refusal.reason : 'it needs a confirmation';
        const next = answer.status === 'refused' ? (answer.refusal.next?.text ?? '') : '';
        throw failRun(`The result was not recorded. ${operation}: ${why}. ${next}`.trim());
      }
      return answer;
    },
    async judge(question, material) {
      const key = `${prefix}:judge:${judged}`;
      judged += 1;
      if (typeof material === 'string') return session.judge(key, question, material, { byCode: true });
      const { fenced } = fencer();
      const quotes = material.quotes.map((quote) => fenced(blockOf(quote)));
      return session.judge(key, question, [material.text, ...quotes].join('\n\n'), { byCode: true });
    },
  };
}
