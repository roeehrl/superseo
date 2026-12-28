/** The ledger: one row of `model_calls` for every try, whatever came of it. Chapter 22 section 16.7. */
import type { Caller, Trx } from '@superseo/db';
import type { ModelCall } from './call.ts';
import type { ProviderErrorKind, Usage } from './provider.ts';

export interface LedgerRow {
  id: string;
  at: Date;
  call: ModelCall;
  provider: string;
  model: string;
  tier: string;
  route: { version: number | null; kind: string | null; reason: string | null };
  attempt: number;
  usage: Usage;
  costMicros: number;
  ms: number;
  outcome: 'ok' | ProviderErrorKind;
  detail: string | null;
  requestId: string | null;
  isShadow: boolean;
  isBatch: boolean;
}

/** Who the layer reads and writes as: a job of the organization, or of the platform where there is none. */
export const callerFor = (orgId: string | null): Caller =>
  orgId === null ? { kind: 'job', app: 'app' } : { kind: 'job', app: 'app', orgId };

/**
 * A row of the platform's own spending cannot be read back by the role that adds it, so it is written with
 * an id made here and nothing is returned.
 */
export async function writeCall(trx: Trx, row: LedgerRow): Promise<void> {
  const { call, usage } = row;
  const mine = call.orgId !== null;
  await trx
    .insertInto('model_calls')
    .values({
      id: row.id,
      created_at: row.at,
      org_id: call.orgId,
      run_id: mine ? (call.runId ?? null) : null,
      run_step_id: mine ? (call.stepId ?? null) : null,
      agent_type: call.agentType ?? null,
      product_id: mine ? (call.productId ?? null) : null,
      campaign_id: mine ? (call.campaignId ?? null) : null,
      task: call.task,
      provider: row.provider,
      model: row.model,
      tier: row.tier,
      route_version: row.route.version,
      route_kind: row.route.kind,
      route_reason: row.route.reason,
      attempt: row.attempt,
      input_tokens: usage.input,
      output_tokens: usage.output,
      cache_read_tokens: usage.cacheRead,
      cache_write_tokens: usage.cacheWrite,
      reasoning_tokens: usage.reasoning,
      cost_micros: row.costMicros,
      duration_ms: Math.max(0, Math.round(row.ms)),
      outcome: row.outcome,
      error_detail: row.detail === null ? null : row.detail.slice(0, 1000),
      provider_request_id: row.requestId,
      is_shadow: row.isShadow,
      is_batch: row.isBatch,
    })
    .execute();
}
