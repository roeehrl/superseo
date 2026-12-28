/** What a call costs: its tokens times the price of each kind, in millionths of a dollar. 22 section 16.7. */
import type { Trx } from '@superseo/db';
import type { TokenKind } from './catalogue.ts';
import { noUsage, type Usage } from './provider.ts';

export interface PriceRow {
  token_kind: string;
  is_batch: boolean;
  /** A day, as 2027-01-12. */
  starts_on: string;
  from_input_tokens: number;
  price_per_million_micros: number;
}

export interface PriceMoment {
  isBatch: boolean;
  day: string;
}

export const dayOf = (at: Date) => at.toISOString().slice(0, 10);

/** The kind whose price holds where a model has none of its own for this one. */
const standsInFor: Partial<Record<TokenKind, TokenKind>> = {
  cache_read: 'input',
  cache_write: 'input',
  reasoning: 'output',
};

function priceFor(
  rows: readonly PriceRow[],
  kind: TokenKind,
  promptTokens: number,
  { isBatch, day }: PriceMoment,
): number | null {
  const holds = rows.filter(
    (row) => row.token_kind === kind && row.starts_on <= day && row.from_input_tokens <= promptTokens,
  );
  // A batch is charged like any call where the provider has no lower price for one.
  const ofKind = holds.filter((row) => row.is_batch === isBatch);
  const best = (ofKind.length > 0 ? ofKind : holds.filter((row) => !row.is_batch)).sort(
    (a, b) => b.from_input_tokens - a.from_input_tokens || b.starts_on.localeCompare(a.starts_on),
  );
  // The largest step the prompt reaches, and of that step the newest date.
  const newest = best[0];
  if (newest !== undefined) return newest.price_per_million_micros;
  const other = standsInFor[kind];
  return other === undefined ? null : priceFor(rows, other, promptTokens, { isBatch, day });
}

/** Null where a kind of token that was used has no price: a call at an unknown price is never made. */
export function costOf(rows: readonly PriceRow[], usage: Usage, moment: PriceMoment): number | null {
  const promptTokens = usage.input + usage.cacheRead + usage.cacheWrite;
  const counts: readonly [TokenKind, number][] = [
    ['input', usage.input],
    ['output', usage.output],
    ['cache_read', usage.cacheRead],
    ['cache_write', usage.cacheWrite],
    ['reasoning', usage.reasoning],
  ];
  // Whole numbers all the way, so that the ledger comes out the same when it is computed again.
  let total = 0n;
  for (const [kind, tokens] of counts) {
    if (tokens === 0) continue;
    const price = priceFor(rows, kind, promptTokens, moment);
    if (price === null) return null;
    total += BigInt(tokens) * BigInt(price);
  }
  return Number((total + 500_000n) / 1_000_000n);
}

/**
 * How many tokens of answer this much money pays for after a prompt of this size, reasoning among them. So a
 * call that is given no more room than that cannot cost more than is left. Null where a price is missing.
 */
export function outputFor(
  rows: readonly PriceRow[],
  inputTokens: number,
  micros: number,
  moment: PriceMoment,
): number | null {
  const input = costOf(rows, { ...noUsage, input: inputTokens }, moment);
  const output = priceFor(rows, 'output', inputTokens, moment);
  const reasoning = priceFor(rows, 'reasoning', inputTokens, moment);
  if (input === null || output === null || reasoning === null) return null;
  const dearest = Math.max(output, reasoning);
  if (dearest === 0 || micros === Infinity) return Infinity;
  return Math.max(0, Math.floor(((micros - input) * 1_000_000) / dearest));
}

/** Whether the model can be charged for on this day: a price for what goes in and, but for vectors, comes out. */
export function hasPrice(rows: readonly PriceRow[], day: string, embeddings: boolean): boolean {
  const moment = { isBatch: false, day };
  return (
    priceFor(rows, 'input', 0, moment) !== null &&
    (embeddings || priceFor(rows, 'output', 0, moment) !== null)
  );
}

/**
 * Computes the cost of stored calls again, for the time when a price was entered wrongly. It reaches the
 * calls the transaction may write: those of one organization, or the platform's own on the admin app.
 */
export async function recomputeCosts(
  trx: Trx,
  which: { provider: string; model: string; from: Date; until: Date; orgId?: string | null },
): Promise<{ calls: number; changed: number; differenceMicros: number }> {
  const rows = await trx
    .selectFrom('prices')
    .innerJoin('models', 'models.id', 'prices.model_id')
    .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
    .select([
      'prices.token_kind',
      'prices.is_batch',
      'prices.starts_on',
      'prices.from_input_tokens',
      'prices.price_per_million_micros',
    ])
    .where('ai_providers.key', '=', which.provider)
    .where('models.key', '=', which.model)
    .where('prices.replaced_at', 'is', null)
    .execute();
  let query = trx
    .selectFrom('model_calls')
    .select([
      'id',
      'created_at',
      'input_tokens',
      'output_tokens',
      'cache_read_tokens',
      'cache_write_tokens',
      'reasoning_tokens',
      'cost_micros',
      'is_batch',
    ])
    .where('provider', '=', which.provider)
    .where('model', '=', which.model)
    .where('created_at', '>=', which.from)
    .where('created_at', '<', which.until);
  if (which.orgId === null) query = query.where('org_id', 'is', null);
  else if (which.orgId !== undefined) query = query.where('org_id', '=', which.orgId);
  const calls = await query.execute();
  let changed = 0;
  let differenceMicros = 0;
  for (const call of calls) {
    const usage = {
      input: call.input_tokens,
      output: call.output_tokens,
      cacheRead: call.cache_read_tokens,
      cacheWrite: call.cache_write_tokens,
      reasoning: call.reasoning_tokens,
    };
    const cost = costOf(rows, usage, { isBatch: call.is_batch, day: dayOf(call.created_at) });
    if (cost === null || cost === call.cost_micros) continue;
    await trx
      .updateTable('model_calls')
      .set({ cost_micros: cost })
      .where('id', '=', call.id)
      .where('created_at', '=', call.created_at)
      .execute();
    changed += 1;
    differenceMicros += cost - call.cost_micros;
  }
  return { calls: calls.length, changed, differenceMicros };
}
