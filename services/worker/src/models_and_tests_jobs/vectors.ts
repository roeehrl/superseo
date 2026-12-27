/**
 * The suite of `embed.text`: 20 pairs of texts, of which what means the same lies nearer than what does not, every
 * time (chapter 26 section 7.3). The vectors are those of the model under test. `embed` of the layer takes the one of
 * the route, which is what serves now, so the provider is asked here, under the same budget and with the same ledger.
 */
import {
  CallFailed,
  type CandidateVersion,
  costOf,
  dayOf,
  type EvaluationCase,
  type EvaluationOptions,
  embeddingDimensions,
  loadModels,
  type ModelLayer,
  ProviderError,
  providerLeft,
} from '@superseo/llm';
import { writeCall } from '../../../../packages/llm/src/ledger.ts';
import type { JobContext } from '../context.ts';
import { extrasOf } from './case-input.ts';

const noUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
const deadlineMs = 30_000;

export async function compareVectors(
  ctx: JobContext,
  layer: ModelLayer,
  one: EvaluationCase,
  version: CandidateVersion,
  signal: NonNullable<EvaluationOptions['signal']>,
): Promise<{ passed: boolean; note: string; costMicros: number; ms: number }> {
  const { near, far } = extrasOf(one);
  if (near === undefined || far === undefined)
    throw new Error(`The case ${one.key} needs two texts that are near and one that is far`);
  const { provider, model } = version;
  const { known, left } = await ctx.asPlatform(async ({ trx }) => ({
    known: (await loadModels(trx)).get(`${provider}/${model}`),
    left: await providerLeft(trx, provider),
  }));
  const adapter = layer.provider(provider);
  if (known === undefined || !known.capabilities.embeddings || adapter?.embed === undefined)
    throw new Error(`${provider}/${model} is no model of this platform that makes vectors`);
  const texts = [...near, far];
  const moment = { isBatch: false, day: dayOf(ctx.clock.now()) };
  const input = Math.ceil(texts.reduce((sum, text) => sum + text.length, 0) / 3.5);
  const estimate = costOf(known.prices, { ...noUsage, input }, moment);
  if (estimate === null) throw new Error(`${provider}/${model} has no price, so it cannot be charged for`);
  const none = { costMicros: 0, callId: null, callAt: null };
  if (left !== null && left < Math.max(1, estimate))
    throw new CallFailed(
      'budget',
      `The budget of the platform at ${provider} does not hold another call`,
      none,
    );

  const at = ctx.clock.now();
  const id = ctx.ids.next();
  const record = (
    end: Pick<
      Parameters<typeof writeCall>[1],
      'usage' | 'costMicros' | 'ms' | 'outcome' | 'detail' | 'requestId'
    >,
  ) =>
    ctx.asPlatform(({ trx }) =>
      writeCall(trx, {
        id,
        at,
        call: { task: 'embed.text', orgId: null, system: [], messages: [] },
        provider,
        model,
        tier: known.tier,
        route: { version: version.route_version ?? null, kind: null, reason: null },
        attempt: 1,
        isShadow: false,
        isBatch: false,
        ...end,
      }),
    );
  let made: Awaited<ReturnType<NonNullable<typeof adapter.embed>>>;
  try {
    made = await adapter.embed({ model, texts, dimensions: embeddingDimensions, deadlineMs, signal });
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    const usage = error.usage ?? noUsage;
    const costMicros = costOf(known.prices, usage, moment) ?? 0;
    const ms = ctx.clock.now().getTime() - at.getTime();
    const { kind, message: detail, requestId } = error;
    await record({ usage, costMicros, ms, outcome: kind, detail, requestId });
    // A request that this model does not take is its own fault. A provider that is down says nothing about it.
    if (kind === 'bad_request' || kind === 'too_long' || kind === 'refused')
      return { passed: false, note: `${kind}: ${detail}`, costMicros, ms };
    if (kind === 'cancelled') throw error;
    throw new CallFailed(kind, detail, { costMicros, callId: id, callAt: at });
  }
  const { vectors, usage, requestId, ms } = made;
  const costMicros = costOf(known.prices, usage, moment) ?? 0;
  await record({ usage, costMicros, ms, outcome: 'ok', detail: null, requestId });

  const [a = [], b = [], c = []] = vectors;
  const dot = (x: readonly number[], y: readonly number[]) =>
    x.reduce((sum, value, place) => sum + value * (y[place] ?? 0), 0);
  const likeness = (x: readonly number[], y: readonly number[]) =>
    dot(x, y) / Math.sqrt(dot(x, x) * dot(y, y));
  const [same, other] = [likeness(a, b), likeness(a, c)];
  return {
    passed: same > other,
    note: `${same.toFixed(3)} for the two, ${other.toFixed(3)} for the other`,
    costMicros,
    ms,
  };
}
