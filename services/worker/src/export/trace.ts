/**
 * One run's trace in the OTLP form of OpenTelemetry, by one version of its conventions for AI. Chapter 03
 * section 8. What a step cost and how long it took is always there. The content is there only when it was
 * asked for, and the platform's own material in it only as far as the organization's level shows it (16
 * section 13). A model's own id is never there: an organization sees the provider and the tier.
 */
import type { ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { isWithheld, rewriteKey } from '../api.ts';
import { readLevel } from './level.ts';

const schemaUrl = 'https://opentelemetry.io/schemas/1.37.0';
const hiddenText = ['base_instructions', 'playbooks', 'shared_knowledge'] as const;

type Value = { stringValue: string } | { intValue: string } | { boolValue: boolean };
interface Attribute {
  readonly key: string;
  readonly value: Value;
}
type Fields = Readonly<Record<string, string | number | bigint | boolean | null | undefined>>;

function attributes(fields: Fields): Attribute[] {
  return Object.entries(fields).flatMap(([key, value]): Attribute[] => {
    if (value === null || value === undefined || value === '') return [];
    if (typeof value === 'boolean') return [{ key, value: { boolValue: value } }];
    if (typeof value === 'string') return [{ key, value: { stringValue: value } }];
    return [{ key, value: { intValue: String(value) } }];
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Removes exact model identifiers from `model_routes` payloads (16 section 13.2). */
function redactRoute(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const { model: _model, changed_from, failed_tries, ...rest } = value;
  const out: Record<string, unknown> = { ...rest };
  if (changed_from !== undefined) {
    out.changed_from = isRecord(changed_from)
      ? Object.fromEntries(Object.entries(changed_from).filter(([key]) => key !== 'model'))
      : changed_from;
  }
  if (Array.isArray(failed_tries)) {
    out.failed_tries = failed_tries.map((entry) =>
      isRecord(entry) ? Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'model')) : entry,
    );
  }
  return out;
}

/** Strips provider reasoning parts from message arrays and model outputs. */
function withoutReasoning(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = { ...value };
  if (Array.isArray(out.messages)) {
    out.messages = out.messages.map((message) => {
      if (!isRecord(message) || !Array.isArray(message.parts)) return message;
      return {
        ...message,
        parts: message.parts.filter((part) => !isRecord(part) || part.type !== 'reasoning'),
      };
    });
  }
  if (Array.isArray(out.parts)) {
    out.parts = out.parts.filter((part) => !isRecord(part) || part.type !== 'reasoning');
  }
  return out;
}

const nanos = (at: Date): string => `${at.getTime()}000000`;
const hex = (id: string): string => id.replaceAll('-', '');
/** The second half of an id. The first half of ours is the time, which two steps can share. */
const spanId = (id: string): string => hex(id).slice(16);

export type Carries = 'time_and_cost' | 'content';

/** Null when the organization has no such run. */
export async function readTrace(
  trx: Trx,
  about: { readonly orgId: string; readonly runId: string; readonly carries: Carries; readonly now: Date },
): Promise<string | null> {
  const { orgId, runId, carries, now } = about;
  const run = await trx
    .selectFrom('runs')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  if (run === undefined) return null;
  const steps = await trx
    .selectFrom('run_steps')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .orderBy('seq')
    .orderBy('attempt')
    .execute();
  const shows = await readLevel(trx, orgId);
  const showsTrace = carries === 'content' && shows('run_trace');
  const hidden = hiddenText.find((subject) => !shows(subject));
  const modelRows = await trx
    .selectFrom('model_calls')
    .select('model')
    .distinct()
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .execute();
  const modelNames = modelRows
    .map(({ model }) => model)
    .filter((name) => name !== '')
    .sort((a, b) => b.length - a.length);
  const clean = (text: string): string =>
    modelNames.reduce((left, name) => left.replaceAll(name, 'the model'), text);

  const rewritten =
    carries === 'time_and_cost'
      ? false
      : (
          await sql<{ found: boolean }>`
            select exists (
              select 1 from run_content
              where org_id = ${orgId} and run_id = ${runId} and kind = 'message'
                and content->>'key' = ${rewriteKey}
            ) as found`.execute(trx)
        ).rows[0]?.found === true;
  const stepsById = new Map(steps.map((step) => [step.id, step]));

  const content =
    carries === 'time_and_cost'
      ? []
      : await trx
          .selectFrom('run_content')
          .select(['step_id', 'direction', 'kind', 'content', 'subject', 'created_at'])
          .where('org_id', '=', orgId)
          .where('run_id', '=', runId)
          .where('is_shadow', '=', false)
          .orderBy('seq')
          .execute();
  const events = (stepId: string | null) =>
    content
      .filter(({ step_id }) => step_id === stepId)
      .map((row) => {
        const step = row.step_id === null ? undefined : stepsById.get(row.step_id);
        const withheld =
          hidden !== undefined &&
          step !== undefined &&
          isWithheld(step, rewritten) &&
          (step.task === 'guard.leak' || row.direction === 'output');
        const aboveLevel = row.subject !== null && !shows(row.subject as ObservabilitySubject);
        const hiddenAs = aboveLevel ? row.subject : withheld ? hidden : null;
        const body =
          row.subject === 'model_routes' ? redactRoute(row.content) : withoutReasoning(row.content);
        return {
          timeUnixNano: nanos(row.created_at),
          name: row.direction === 'input' ? 'superseo.input' : 'superseo.output',
          attributes: attributes({
            'superseo.kind': row.kind,
            // A block above the level or withheld for hidden instructions stays as a placeholder.
            ...(hiddenAs === null
              ? { 'superseo.content': clean(JSON.stringify(body)) }
              : { 'superseo.hidden': hiddenAs }),
          }),
        };
      });

  // A coding agent's own trace goes on into the run that it started.
  const joined = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-/.exec(run.trace_context ?? '');
  const traceId = joined?.[1] ?? hex(run.id);
  const started = run.started_at ?? run.created_at;
  const status = (state: string, message: string | null) =>
    state === 'failed' ? { code: 2, ...(message === null ? {} : { message: clean(message) }) } : { code: 0 };
  const operations: Readonly<Record<string, string>> = { model_call: 'chat', tool_call: 'execute_tool' };

  const spans = [
    {
      traceId,
      spanId: spanId(run.id),
      ...(joined === null ? {} : { parentSpanId: joined[2] }),
      name: `invoke_agent ${run.agent_type}`,
      kind: 1,
      startTimeUnixNano: nanos(started),
      endTimeUnixNano: nanos(run.finished_at ?? now),
      attributes: attributes({
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': run.agent_type,
        'gen_ai.agent.id': run.agent_id,
        'superseo.run.id': run.id,
        'superseo.run.parent_id': run.parent_run_id,
        'superseo.product.id': run.product_id,
        'superseo.run.state': run.state,
        'superseo.run.trigger': run.trigger,
        'superseo.cost_micros': run.spent_micros,
      }),
      events: events(null),
      status: status(run.state, showsTrace ? run.state_reason : null),
    },
    ...steps.map((step) => ({
      traceId,
      spanId: spanId(step.id),
      parentSpanId: spanId(run.id),
      name: `${operations[step.kind] ?? step.kind} ${step.name}`.trim(),
      kind: step.kind === 'model_call' ? 3 : 1,
      startTimeUnixNano: nanos(step.created_at),
      endTimeUnixNano: nanos(
        step.finished_at ?? new Date(step.created_at.getTime() + Number(step.duration_ms ?? 0)),
      ),
      attributes: attributes({
        'gen_ai.operation.name': operations[step.kind],
        'gen_ai.provider.name': step.provider,
        'superseo.model.tier': step.tier,
        'gen_ai.usage.input_tokens': step.kind === 'model_call' ? step.input_tokens : null,
        'gen_ai.usage.output_tokens': step.kind === 'model_call' ? step.output_tokens : null,
        'gen_ai.tool.name':
          step.kind === 'tool_call' ? ((shows('run_trace') ? step.operation : null) ?? step.name) : null,
        'superseo.step.seq': step.seq,
        'superseo.step.attempt': step.attempt,
        'superseo.step.state': step.state,
        'superseo.task': step.task,
        'superseo.cost_micros': step.cost_micros,
        'superseo.child_run.id': step.child_run_id,
      }),
      events: events(step.id),
      status: status(step.state, showsTrace ? step.failed_reason : null),
    })),
  ];
  return JSON.stringify({
    resourceSpans: [
      {
        resource: {
          attributes: attributes({ 'service.name': 'superseo', 'superseo.organization.id': orgId }),
        },
        scopeSpans: [{ scope: { name: 'superseo.agents' }, spans }],
        schemaUrl,
      },
    ],
  });
}
