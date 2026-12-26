/** Which live calls a shadow run takes, and what it keeps of one until it is graded. 22 section 16.8. */
import { createHash } from 'node:crypto';
import type { IdSource } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { ModelCall, ModelResult } from './call.ts';
import type { AssistantPart, Effort, JsonSchema, Message, SystemBlock, ToolDefinition } from './provider.ts';
import { withoutPrivate } from './trim.ts';

/** The payload of the job `eval.shadow`. */
export interface ShadowJob {
  org_id: string;
  shadow_run_id: string;
  model_call_id: string;
}

/** The request as it is kept: whatever a candidate has to be asked again. */
export interface KeptRequest {
  task: string;
  system: readonly SystemBlock[];
  messages: readonly Message[];
  tools: readonly ToolDefinition[];
  output: JsonSchema | null;
  effort: Effort | null;
  max_output_tokens: number | null;
  language: string | null;
  /** A reader of another's text is tried under the rule it works under. */
  not_providers: readonly string[] | null;
}

export interface KeptAnswer {
  parts: readonly AssistantPart[];
  cost_micros: number;
  ms: number;
  provider: string;
}

/** Any value for a jsonb column. */
export const stored = (value: unknown) => sql<string>`${JSON.stringify(value)}::jsonb`;

/** A number from 0 to 1 that is always the same for the same words. */
export const shareOf = (words: string) =>
  createHash('sha256').update(words).digest().readUInt32BE(0) / 2 ** 32;

/** Takes the call for a shadow run of its task, where one is on and the call falls in its share. */
export async function sampleCall(
  trx: Trx,
  live: {
    now: Date;
    ids: IdSource;
    orgId: string;
    runId: string;
    routeId: string;
    call: ModelCall;
    messages: readonly Message[];
    result: ModelResult;
    costMicros: number;
  },
): Promise<ShadowJob | null> {
  const { call, result, orgId, runId } = live;
  const shadow = await trx
    .selectFrom('shadow_runs')
    .select(['id', 'live_share', 'ends_at'])
    .where('task', '=', call.task)
    .where('ended_at', 'is', null)
    .where('ends_at', '>', live.now)
    .whereRef('spent_micros', '<', 'cost_ceiling_micros')
    .where((row) => row.or([row('live_route_id', 'is', null), row('live_route_id', '=', live.routeId)]))
    .orderBy('started_at')
    .executeTakeFirst();
  if (shadow === undefined) return null;
  if (shareOf(`${shadow.id}:${result.callId}`) >= Number(shadow.live_share)) return null;

  const id = live.ids.next();
  await trx
    .insertInto('shadow_calls')
    .values({
      id,
      shadow_run_id: shadow.id,
      org_id: orgId,
      live_call_id: result.callId,
      live_call_at: result.callAt,
    })
    .execute();
  const request: KeptRequest = {
    task: call.task,
    system: call.system,
    messages: withoutPrivate(live.messages),
    tools: call.tools ?? [],
    output: call.output?.schema ?? null,
    effort: call.effort ?? null,
    max_output_tokens: call.maxOutputTokens ?? null,
    language: call.language ?? null,
    not_providers: call.notProviders ?? null,
  };
  const answer: KeptAnswer = {
    parts: result.parts.filter((part) => part.type !== 'private'),
    cost_micros: live.costMicros,
    ms: Math.round(result.ms),
    provider: result.provider,
  };
  const kept = {
    org_id: orgId,
    run_id: runId,
    step_id: call.stepId ?? null,
    is_shadow: true,
    shadow_call_id: id,
    shadow_expires_at: shadow.ends_at,
  };
  await trx
    .insertInto('run_content')
    .values([
      { ...kept, id: live.ids.next(), direction: 'input', kind: 'message', seq: 0, content: stored(request) },
      {
        ...kept,
        id: live.ids.next(),
        direction: 'output',
        kind: 'model_output',
        seq: 1,
        content: stored(answer),
      },
    ])
    .execute();
  return { org_id: orgId, shadow_run_id: shadow.id, model_call_id: result.callId };
}
