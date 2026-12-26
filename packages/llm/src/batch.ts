/** Calls nobody waits for, sent together at the provider's lower price. Chapter 22 section 16.2. */
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { readAnswer } from './answer.ts';
import { estimateInput, holds, type MoneyLeft, usualOutputTokens } from './budget.ts';
import { CallCancelled, CallFailed, type ModelCall, requestOf } from './call.ts';
import type { LedgerRow } from './ledger.ts';
import { costOf, dayOf } from './prices.ts';
import {
  type AssistantPart,
  type BatchOutcome,
  type ModelProvider,
  noUsage,
  ProviderError,
  type ProviderErrorKind,
  providerErrorOf,
} from './provider.ts';
import { type KnownModels, type Pair, pairKey } from './routes.ts';

const pollMs = 60_000;
/** Both providers finish or give up on a batch within a day. */
const longestMs = 25 * 3_600_000;
/** How long a cancelled batch is asked what became of its calls. */
const closingMs = 10 * 60_000;
/** The provider could not be asked just now, which says nothing about the batch. */
const passing: readonly ProviderErrorKind[] = ['overloaded', 'timeout', 'rate_limited'];

export interface BatchCall {
  /** Letters, digits, `_` and `-`, at most 64. */
  id: string;
  call: ModelCall;
  pair: Pair;
}

export type BatchAnswer =
  | { ok: true; parts: AssistantPart[]; text: string; output: unknown; costMicros: number }
  | { ok: false; kind: ProviderErrorKind; detail: string; costMicros: number };

export interface BatchParts {
  clock: Clock;
  ids: IdSource;
  adapters: ReadonlyMap<string, ModelProvider>;
  readModels(): Promise<KnownModels>;
  moneyLeft(call: ModelCall, provider: string): Promise<MoneyLeft>;
  record(row: LedgerRow): Promise<void>;
}

/** Whether both the adapter and the model take a batch. */
export const takesBatch = (pair: Pair, models: KnownModels, adapters: BatchParts['adapters']) =>
  adapters.get(pair.provider)?.batch !== undefined && models.get(pairKey(pair))?.capabilities.batch === true;

/**
 * Sends the calls of one pair as one batch and waits for it. One that stops waiting cancels the batch. What
 * the provider had done by then is charged for, so it is written to the ledger, and the cost is in the error.
 */
export async function sendBatch(
  parts: BatchParts,
  calls: readonly BatchCall[],
  signal?: AbortSignal,
): Promise<Map<string, BatchAnswer>> {
  const answers = new Map<string, BatchAnswer>();
  const groups = new Map<string, BatchCall[]>();
  for (const one of calls) groups.set(pairKey(one.pair), [...(groups.get(pairKey(one.pair)) ?? []), one]);
  const models = await parts.readModels();
  await Promise.all(
    [...groups.values()].map(async (group) => {
      for (const [id, answer] of await sendGroup(parts, models, group, signal)) answers.set(id, answer);
    }),
  );
  return answers;
}

async function sendGroup(
  { clock, ids, adapters, moneyLeft, record }: BatchParts,
  models: KnownModels,
  group: readonly BatchCall[],
  signal: AbortSignal | undefined,
): Promise<Map<string, BatchAnswer>> {
  const { pair, call: first } = group[0] as BatchCall;
  const model = models.get(pairKey(pair));
  const batch = adapters.get(pair.provider)?.batch;
  if (model === undefined || batch === undefined || !model.capabilities.batch) {
    throw new ProviderError('bad_request', `${pairKey(pair)} takes no batches`);
  }
  const at = clock.now();
  const moment = { isBatch: true, day: dayOf(at) };
  const roomOf = (call: ModelCall) =>
    Math.min(
      pair.settings.max_output_tokens ?? call.maxOutputTokens ?? usualOutputTokens,
      model.capabilities.maxOutputTokens,
    );
  // The calls run side by side, so nothing can be stopped halfway: all of them have to fit, each at its longest.
  const estimate = group.reduce((sum, { call }) => {
    const input = estimateInput({ ...call, output: call.output?.schema });
    return sum + (costOf(model.prices, { ...noUsage, input, output: roomOf(call) }, moment) ?? 0);
  }, 0);
  const left = await moneyLeft(first, pair.provider);
  if (!holds(left, estimate)) {
    throw new CallFailed('budget', left.refusal, { costMicros: 0, callId: null, callAt: null });
  }

  const name = await batch.submit(
    group.map(({ id, call }) => ({
      id,
      request: requestOf(call, pair, {
        capabilities: model.capabilities,
        deadlineMs: longestMs,
        maxOutputTokens: roomOf(call),
      }),
    })),
  );
  const since = (moment: Date) => clock.now().getTime() - moment.getTime();
  /** Null while it is worked on, and also while the provider cannot be asked. */
  const read = async (): Promise<ReadonlyMap<string, BatchOutcome> | null> => {
    try {
      return await batch.read(name);
    } catch (error) {
      const known = providerErrorOf(error);
      if (known === null || !passing.includes(known.kind)) throw error;
      return null;
    }
  };
  let outcomes: ReadonlyMap<string, BatchOutcome> | null = null;
  let ended: { error: unknown } | null = null;
  try {
    while (outcomes === null) {
      await clock.wait(pollMs, signal);
      outcomes = await read();
      if (outcomes === null && since(at) > longestMs) {
        throw new ProviderError('timeout', 'The batch was not done within a day');
      }
    }
  } catch (error) {
    ended = { error };
    const from = clock.now();
    await batch.cancel(name).catch(() => {});
    // A batch that is being cancelled says what became of each call only once it has come to rest.
    while (outcomes === null && since(from) <= closingMs) {
      outcomes = await read().catch(() => null);
      if (outcomes === null) await clock.wait(pollMs);
    }
  }

  const answers = new Map<string, BatchAnswer>();
  for (const { id, call } of group) {
    const outcome: BatchOutcome = outcomes?.get(id) ?? {
      ok: false,
      kind: ended === null ? 'overloaded' : 'cancelled',
      detail: 'The batch holds no answer for it',
      usage: noUsage,
    };
    const usage = outcome.ok ? outcome.result.usage : outcome.usage;
    const costMicros = costOf(model.prices, usage, moment) ?? 0;
    let answer: BatchAnswer;
    if (outcome.ok) {
      try {
        const { text, output } = readAnswer(outcome.result, call);
        answer = { ok: true, parts: outcome.result.parts, text, output, costMicros };
      } catch (error) {
        const { kind, message } = error as ProviderError;
        answer = { ok: false, kind, detail: message, costMicros };
      }
    } else {
      answer = { ok: false, kind: outcome.kind, detail: outcome.detail, costMicros };
    }
    await record({
      id: ids.next(),
      at: clock.now(),
      call,
      provider: pair.provider,
      model: pair.model,
      tier: model.tier,
      route: { version: null, kind: null, reason: null },
      attempt: 1,
      usage,
      costMicros,
      ms: clock.now().getTime() - at.getTime(),
      outcome: answer.ok ? 'ok' : answer.kind,
      detail: answer.ok ? null : answer.detail,
      requestId: outcome.ok ? outcome.result.requestId : null,
      isShadow: false,
      isBatch: true,
    });
    answers.set(id, answer);
  }
  if (ended === null) return answers;
  const costMicros = [...answers.values()].reduce((sum, answer) => sum + answer.costMicros, 0);
  if (signal?.aborted) throw new CallCancelled(costMicros);
  const known = providerErrorOf(ended.error);
  if (known === null || known.kind === 'cancelled') throw ended.error;
  throw new CallFailed(known.kind, known.message, { costMicros, callId: null, callAt: null });
}
