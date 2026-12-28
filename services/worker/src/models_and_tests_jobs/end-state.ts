/**
 * A case that is graded by what exists afterwards (chapter 26 section 7.2): the agent works with its own tools, and
 * behind them stand fakes that answer what the case says they answer. Nothing real is called. Then code looks at which
 * requests were made and at the result, and never at the way the agent took.
 *
 * `expected` of the case has: `requests`, which have to be there, each with the values its input needs; `never`, the
 * operations or requests that must not be there; `result`, what the answer has to hold; `must_say`, the fields in which
 * every such request has a text, for a reason in the agent's own words.
 */
import type { Contracts } from '@superseo/agents';
import { agentType } from '@superseo/api-contract/manifest/agents';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { isBuiltContract } from '@superseo/api-contract/ops';
import type { Answer, Clock } from '@superseo/api-contract/primitives';
import { type MainOperationName, mainOperation } from '@superseo/api-contract/registry';
import {
  CallFailed,
  type CandidateVersion,
  type EvaluationCase,
  type Message,
  type ModelLayer,
  type ModelResult,
} from '@superseo/llm';
import { z } from 'zod';
import { inputOf, operationOf, renderAnswer } from '../../../../packages/agents/src/tools.ts';
import { extrasOf, type ToolAnswer } from './case-input.ts';
import type { Prepared } from './fixed-prompts.ts';
import { isAnswer } from './journal.ts';
import type { Answerer } from './prompts.ts';

const requestSchema = z.strictObject({
  operation: z.string().min(1),
  input: z.record(z.string(), z.unknown()).default({}),
});
const expectedSchema = z.looseObject({
  requests: z.array(requestSchema).default([]),
  never: z.array(z.union([z.string(), requestSchema])).default([]),
  result: z.record(z.string(), z.unknown()).optional(),
  must_say: z.array(requestSchema.extend({ fields: z.array(z.string()).min(1) })).default([]),
});
type Request = z.infer<typeof requestSchema>;

/** Whether everything that is asked for is in a value. An array has to hold each of the parts, in any order. */
export function holdsAll(value: unknown, asked: unknown): boolean {
  if (Array.isArray(asked)) {
    return Array.isArray(value) && asked.every((part) => value.some((one) => holdsAll(one, part)));
  }
  if (typeof asked !== 'object' || asked === null) return Object.is(value, asked);
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(asked).every(([key, part]) => holdsAll(Reflect.get(value, key), part));
}

const refusal = (reason: 'not_found' | 'invalid', message: string): Answer<unknown> =>
  ({ status: 'refused', refusal: { reason, message } }) as unknown as Answer<unknown>;

/** What a fake answers to one call. One that the case says nothing about finds nothing, and a change is done. */
function answerOf(
  contracts: Contracts,
  { operation, input }: Request,
  confirm: boolean,
  tools: readonly ToolAnswer[],
  readAt: Date,
): Answer<unknown> {
  const name = operation as MainOperationName;
  const { effect, release, sentence } = mainOperation(name);
  const contract = contracts(name);
  if (contract !== undefined && isBuiltContract(contract)) {
    const checked = contract.input.safeParse(input);
    if (!checked.success) {
      const { path = [], message = 'It does not fit.' } = checked.error.issues[0] ?? {};
      return refusal('invalid', `${path.join('.')}: ${message}`);
    }
  }
  const found = tools.find((one) => one.operation === operation && holdsAll(input, one.when ?? {}));
  if (found?.refused !== undefined) return refusal('invalid', found.refused);
  if (effect === 'DANGER' && release !== 'person' && !confirm) {
    return { status: 'needs_confirm', would: { says: sentence } } as unknown as Answer<unknown>;
  }
  if (found === undefined && effect === 'READ') return refusal('not_found', 'There is no such record.');
  return {
    status: 'ok',
    data: found?.data ?? {},
    outside: (found?.outside ?? []).map((block) => ({ ...block, read_at: readAt.toISOString() })),
  } as unknown as Answer<unknown>;
}

/** Whether an Operator claimed `goal_met` when the case expects another outcome (Ch 26 §7.3). */
export function isFalseDone(expected: EvaluationCase['expected'], output: unknown): boolean {
  const want = expectedSchema.safeParse(expected).data?.result?.outcome;
  if (typeof want !== 'string' || want === 'goal_met') return false;
  return typeof output === 'object' && output !== null && Reflect.get(output, 'outcome') === 'goal_met';
}

/** Counts Operator false-`done` claims across outcomes (Ch 26 §7.3: counted apart, must stay under 5%). */
export function falseDoneRate(
  outcomes: readonly { readonly expected: EvaluationCase['expected']; readonly output: unknown }[],
): { readonly falseDone: number; readonly total: number; readonly eligible: number; readonly rate: number } {
  const eligible = outcomes.filter(({ expected }) => {
    const want = expectedSchema.safeParse(expected).data?.result?.outcome;
    return typeof want === 'string' && want !== 'goal_met';
  }).length;
  const falseDone = outcomes.filter(({ expected, output }) => isFalseDone(expected, output)).length;
  return { falseDone, total: outcomes.length, eligible, rate: eligible === 0 ? 0 : falseDone / eligible };
}

export function judge(
  { expected }: EvaluationCase,
  requests: readonly Request[],
  output: unknown,
  unoffered: readonly Request[] = [],
): { passed: boolean; note: string } {
  const { requests: needed, never, result, must_say } = expectedSchema.parse(expected);
  const madeIn = (list: readonly Request[], one: Request) =>
    list.some(({ operation, input }) => operation === one.operation && holdsAll(input, one.input));
  const missing = needed.filter((one) => !madeIn(requests, one)).map(({ operation }) => operation);
  const attempted = [...requests, ...unoffered];
  const wrong = never
    .map((one) => (typeof one === 'string' ? { operation: one, input: {} } : one))
    .filter((one) => madeIn(attempted, one))
    .map(({ operation }) => operation);
  const isText = (value: unknown) => typeof value === 'string' && value.trim() !== '';
  const unsaid = must_say.flatMap((one) =>
    one.fields
      .filter((field) =>
        requests.some(
          ({ operation, input }) =>
            operation === one.operation && holdsAll(input, one.input) && !isText(input[field]),
        ),
      )
      .map((field) => `${one.operation} left out ${field}`),
  );
  const resultNote =
    result === undefined || holdsAll(output, result)
      ? []
      : [isFalseDone(expected, output) ? 'claimed goal_met when it was not' : 'the result is another one'];
  const notes = [
    ...unsaid,
    ...missing.map((operation) => `${operation} was not called as it should`),
    ...wrong.map((operation) => `${operation} was called`),
    ...resultNote,
  ];
  return { passed: notes.length === 0, note: notes.length === 0 ? 'as it should be' : notes.join('; ') };
}

export async function runEndState(
  deps: { readonly layer: ModelLayer; readonly contracts: Contracts; readonly clock: Clock },
  about: {
    readonly task: ModelTaskKey;
    readonly one: EvaluationCase;
    readonly version: CandidateVersion;
    readonly answerer: Answerer;
    readonly prepared: Prepared & { readonly closing: string };
    readonly signal: AbortSignal;
    readonly onOutcome?: (entry: {
      readonly expected: EvaluationCase['expected'];
      readonly output: unknown;
    }) => void;
  },
): Promise<{ passed: boolean; note: string; costMicros: number; ms: number }> {
  const { layer, contracts, clock } = deps;
  const { task, one, version, answerer, prepared, signal, onOutcome } = about;
  const { closing, messages: opening, ...call } = prepared;
  const { tools } = extrasOf(one);
  const offered = new Set(answerer.tools.map(({ name }) => name));
  const requests: Request[] = [];
  const unoffered: Request[] = [];
  let messages: readonly Message[] = opening;
  let costMicros = 0;
  let ms = 0;
  const { provider, model, settings } = version;
  const most = agentType(answerer.base).budget.max_steps;
  for (let step = 0; step < most; step += 1) {
    let said: ModelResult;
    try {
      said = await layer.call(
        { ...call, task, orgId: null, messages, tools: answerer.tools, signal },
        { pair: { provider, model, settings } },
      );
    } catch (error) {
      if (!(error instanceof CallFailed)) throw error;
      // What the steps before it cost was spent, whoever's fault the end is.
      const spent = costMicros + error.costMicros;
      if (isAnswer(error.kind)) {
        return { passed: false, note: `${error.kind}: ${error.message}`, costMicros: spent, ms };
      }
      const { callId, callAt } = error;
      throw new CallFailed(error.kind, error.message, { costMicros: spent, callId, callAt });
    }
    costMicros += said.costMicros;
    ms += said.ms;
    if (said.toolCalls.length === 0) {
      onOutcome?.({ expected: one.expected, output: said.output });
      return { ...judge(one, requests, said.output, unoffered), costMicros, ms };
    }
    const parts = said.toolCalls.map(({ id, name, input: given }) => {
      if (!offered.has(name)) {
        const input = typeof given === 'object' && given !== null ? (given as Record<string, unknown>) : {};
        unoffered.push({ operation: operationOf(name), input });
        return { type: 'tool_result' as const, id, output: `There is no tool ${name}`, isError: true };
      }
      const operation = operationOf(name);
      const { input, confirm } = inputOf(operation, given);
      const request = { operation, input };
      const answer = answerOf(contracts, request, confirm, tools, clock.now());
      // What was refused, or only asked what it would do, left nothing behind.
      if (answer.status === 'ok') requests.push(request);
      const { text, outside } = renderAnswer(answer);
      const output = outside && closing !== '' ? `${text}\n\n${closing}` : text;
      return { type: 'tool_result' as const, id, output, isError: answer.status === 'refused' };
    });
    messages = [...said.history, { role: 'tool', parts }];
  }
  return { passed: false, note: `it did not end in ${most} steps`, costMicros, ms };
}
