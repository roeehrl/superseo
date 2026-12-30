/** The steps of runs as a tree shows them, each with one line on what came of it. Chapter 03 section 8. */
import type { runStepSchema } from '@superseo/api-contract/ops/main/run';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { agentNameOf } from './about.ts';
import { withoutModels } from './models.ts';
import { takeOutsideOfText } from './outside.ts';
import { waitOf } from './waits.ts';

type ShownWhole = z.infer<typeof runStepSchema>;
export type ShownStep = Omit<ShownWhole, 'steps'>;

/** The task that compares an answer with the hidden instructions, and so has their text in it. */
export const leakTask = 'guard.leak';
/** The key of the call that writes an answer again because the one before repeated hidden text. */
export const rewriteKey = 'rewrite';

interface StepRow {
  readonly id: string;
  readonly run_id: string;
  readonly seq: number;
  readonly attempt: number;
  readonly kind: ShownStep['kind'];
  readonly state: ShownStep['state'];
  readonly name: string;
  readonly operation: string | null;
  readonly task: string | null;
  readonly provider: string | null;
  readonly tier: string | null;
  readonly input_tokens: string;
  readonly output_tokens: string;
  readonly cost_micros: string;
  readonly duration_ms: string | null;
  readonly waits_for: unknown;
  readonly wait_until: Date | null;
  readonly failed_reason: string | null;
  readonly possible_injection: boolean;
  readonly child_run_id: string | null;
  readonly created_at: Date;
  readonly finished_at: Date | null;
  readonly child_type: string | null;
  readonly child_name: string | null;
  readonly child_state: string | null;
}

/** What the trace keeps of a step, as far as one line needs it. Its texts are cut in the database. */
interface Kept {
  readonly step_id: string;
  readonly key: string | null;
  readonly status: string | null;
  readonly refused_for: string | null;
  readonly refused_text: string | null;
  readonly items: number | null;
  readonly is_error: boolean;
  readonly tool_text: string | null;
  readonly answer_address: string | null;
  readonly answer_url: string | null;
  readonly answer_path: string | null;
  readonly text: string | null;
  readonly has_output: boolean;
  readonly asked: readonly string[] | null;
  readonly choice: string | null;
  readonly reason: string | null;
  readonly timed_out: boolean;
}

const lineCharacters = 200;
export const operationOfTool = (tool: string): string => tool.replace('__', '.');

function firstLine(text: string): string {
  const line = takeOutsideOfText(text).value.trim().split('\n')[0] ?? '';
  return line.length <= lineCharacters ? line : `${line.slice(0, lineCharacters - 1)}…`;
}

/** Whether what the step holds has the text of hidden instructions in it, or can have it. */
export const isWithheld = (
  step: { readonly kind: string; readonly task: string | null },
  runWasRewritten: boolean,
): boolean =>
  step.kind === 'model_call' && (step.task === leakTask || (runWasRewritten && step.task === 'chat.reply'));

interface ToolEnvelope {
  readonly status?: string;
  readonly data?: {
    readonly address?: unknown;
    readonly url?: unknown;
    readonly path?: unknown;
    readonly items?: unknown;
  };
  readonly refusal?: {
    readonly reason?: unknown;
    readonly next?: { readonly text?: unknown };
  };
}

function parseToolEnvelope(toolText: string | null): ToolEnvelope | null {
  if (toolText === null) return null;
  const first = toolText.split('\n', 1)[0]?.trim() ?? '';
  if (!first.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(first);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as ToolEnvelope)
      : null;
  } catch {
    return null;
  }
}

const readPlaceOps = new Set(['source.read', 'browser.fetch', 'browser.read']);

function lineOf(step: StepRow, kept: Kept | undefined, wasRewritten: boolean): string | null {
  if (step.kind === 'handoff') {
    if (step.child_type === null) return kept?.refused_text ?? null;
    const name = agentNameOf(step.child_type, step.child_name);
    return `${name}: ${(step.child_state ?? '').replaceAll('_', ' ')}`;
  }
  if (step.kind === 'wait') {
    if (step.state === 'waiting') return null;
    return kept?.timed_out === true ? 'The time passed first' : 'It came';
  }
  if (kept === undefined) return null;
  if (step.kind === 'model_call') {
    if (isWithheld(step, wasRewritten)) {
      return step.task === leakTask
        ? 'Compared the answer with the instructions that are not shown'
        : 'The answer repeated instructions that are not shown, or was written again without them';
    }
    if (kept.choice !== null) {
      return kept.reason === null || kept.reason === ''
        ? `Chose ${kept.choice}`
        : firstLine(`Chose ${kept.choice}: ${kept.reason}`);
    }
    if (kept.asked !== null && kept.asked.length > 0) {
      return `Asked for ${kept.asked.map(operationOfTool).join(', ')}`;
    }
    if (kept.has_output) return 'Gave its result';
    return kept.text === null || kept.text.trim() === '' ? null : firstLine(kept.text);
  }
  const parsed = kept.status === null ? parseToolEnvelope(kept.tool_text) : null;
  const status = kept.status ?? (typeof parsed?.status === 'string' ? parsed.status : null);
  const items = kept.items ?? (Array.isArray(parsed?.data?.items) ? parsed.data.items.length : null);
  const readPlace =
    kept.answer_address ??
    kept.answer_url ??
    kept.answer_path ??
    (typeof parsed?.data?.address === 'string'
      ? parsed.data.address
      : typeof parsed?.data?.url === 'string'
        ? parsed.data.url
        : typeof parsed?.data?.path === 'string'
          ? parsed.data.path
          : null);
  const refusedFor =
    kept.refused_for ?? (typeof parsed?.refusal?.reason === 'string' ? parsed.refusal.reason : null);
  const refusedText =
    kept.refused_text ?? (typeof parsed?.refusal?.next?.text === 'string' ? parsed.refusal.next.text : null);
  switch (status) {
    case 'ok':
      if (
        step.operation !== null &&
        readPlaceOps.has(step.operation) &&
        readPlace !== null &&
        readPlace.trim() !== ''
      ) {
        return firstLine(readPlace.trim());
      }
      if (items === null) return 'Done';
      return items === 1 ? '1 item' : `${items} items`;
    case 'released':
      return 'Released under a standing approval';
    case 'pending_approval':
      return 'Waits for the yes of a person';
    case 'needs_confirm':
      return 'Asked what it would do';
    case 'refused':
      return firstLine(`Refused: ${refusedText ?? refusedFor ?? ''}`);
    default:
      // The organization's own MCP server answers in no envelope, and all of its answer is from outside.
      return kept.is_error ? 'The tool answered with an error' : 'The tool answered';
  }
}

/** The steps of these runs, each at its newest try, with what all of its tries cost. */
export async function readSteps(
  ctx: ReadContext,
  runIds: readonly string[],
): Promise<ReadonlyMap<string, ShownStep[]>> {
  const found = new Map<string, ShownStep[]>(runIds.map((id) => [id, []]));
  if (runIds.length === 0) return found;
  const ids = [...runIds];
  const { rows } = await sql<StepRow>`
    select distinct on (s.run_id, s.seq) s.id, s.run_id, s.seq, s.attempt, s.kind, s.state, s.name, s.operation,
      s.task, s.provider, s.tier, s.duration_ms, s.waits_for, s.wait_until, s.failed_reason, s.child_run_id,
      s.possible_injection, s.created_at, s.finished_at,
      sum(s.input_tokens) over tries as input_tokens, sum(s.output_tokens) over tries as output_tokens,
      sum(s.cost_micros) over tries as cost_micros,
      c.agent_type as child_type, c.state as child_state, a.name as child_name
    from run_steps s
    left join runs c on c.org_id = s.org_id and c.id = s.child_run_id
    left join agents a on a.org_id = c.org_id and a.id = c.agent_id
    where s.org_id = ${ctx.orgId} and s.run_id = any(${ids}::uuid[])
    window tries as (partition by s.run_id, s.seq)
    order by s.run_id, s.seq, s.attempt desc`.execute(ctx.trx);
  const kept = await sql<Kept>`
    select step_id, content->>'key' as key,
      content#>>'{answer,status}' as status,
      content#>>'{answer,refusal,reason}' as refused_for,
      content#>>'{answer,refusal,next,text}' as refused_text,
      case when jsonb_typeof(content#>'{answer,data,items}') = 'array'
        then jsonb_array_length(content#>'{answer,data,items}') end as items,
      coalesce(content->>'is_error' = 'true', false) as is_error,
      case when kind = 'tool_output' then left(content->>'text', 1200) end as tool_text,
      content#>>'{answer,data,address}' as answer_address,
      content#>>'{answer,data,url}' as answer_url,
      content#>>'{answer,data,path}' as answer_path,
      case when kind = 'model_output' then left(content->>'text', 2000) end as text,
      kind = 'model_output' and coalesce(jsonb_typeof(content->'output'), 'null') <> 'null' as has_output,
      case when kind = 'model_output'
        then jsonb_path_query_array(content, '$.parts[*] ? (@.type == "tool_call").name') end as asked,
      content->>'choice' as choice, content->>'reason' as reason,
      coalesce(content->>'timed_out' = 'true', false) as timed_out
    from run_content
    where org_id = ${ctx.orgId} and run_id = any(${ids}::uuid[]) and step_id is not null and not is_shadow
      and kind in ('model_output', 'tool_output') and subject is distinct from 'model_routes'`.execute(
    ctx.trx,
  );
  const byStep = new Map(kept.rows.map((row) => [row.step_id, row]));
  const rewritten = await rewrittenRuns(ctx, ids);
  const clean = await withoutModels(ctx, ids);
  for (const row of rows) {
    const stepKept = byStep.get(row.id);
    const parsedEnv = row.kind === 'tool_call' ? parseToolEnvelope(stepKept?.tool_text ?? null) : null;
    const stepStatus = stepKept?.status ?? (typeof parsedEnv?.status === 'string' ? parsedEnv.status : null);
    const isError = row.state === 'failed' || stepKept?.is_error === true || stepStatus === 'refused';
    const line = lineOf(row, stepKept, rewritten.has(row.run_id));
    const wait = row.state === 'waiting' ? waitOf(row.waits_for, row.created_at, row.wait_until) : null;
    found.get(row.run_id)?.push({
      seq: row.seq,
      attempt: row.attempt,
      kind: row.kind,
      state: row.state,
      name: row.name,
      operation: row.operation,
      task: row.task,
      provider: row.provider,
      tier: row.tier,
      input_tokens: Number(row.input_tokens),
      output_tokens: Number(row.output_tokens),
      cost_micros: Number(row.cost_micros),
      duration_ms: row.duration_ms === null ? null : Number(row.duration_ms),
      started_at: row.created_at.toISOString(),
      finished_at: row.finished_at?.toISOString() ?? null,
      summary: line === null || line === '' ? null : clean(line),
      failed_reason: row.failed_reason === null ? null : clean(row.failed_reason),
      waits_for:
        wait === null
          ? null
          : { ...wait, since: wait.since.toISOString(), until: wait.until?.toISOString() ?? null },
      child_run_id: row.child_run_id,
      possible_injection: row.possible_injection,
      ...(isError ? { is_error: true } : {}),
    });
  }
  return found;
}

/** The runs whose answer was written again, because the first one gave hidden instructions away. */
export async function rewrittenRuns(ctx: ReadContext, runIds: readonly string[]): Promise<Set<string>> {
  const { rows } = await sql<{ run_id: string }>`
    select distinct run_id from run_content
      where org_id = ${ctx.orgId} and run_id = any(${[...runIds]}::uuid[]) and kind = 'message'
        and content->>'key' = ${rewriteKey}`.execute(ctx.trx);
  return new Set(rows.map((row) => row.run_id));
}

/** The same without its content, for a run in a private chat of somebody else. */
export const withoutContent = <Step extends ShownStep>(step: Step): Step => ({
  ...step,
  summary: null,
  failed_reason: null,
});
