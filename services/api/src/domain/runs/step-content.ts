/**
 * What went into a step and what came out. Everything is stored whole; here it is taken apart, so that each
 * part goes to where its rule holds: the trace, the shared knowledge, the prompt's blocks, the route, and text
 * from outside. Chapter 16 section 13, chapter 23 section 6.
 */
import { loadMainContracts } from '@superseo/agents';
import { type ObservabilitySubject, observabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import { filterByLevel, isBuiltContract } from '@superseo/api-contract/ops';
import type { runStepFullSchema } from '@superseo/api-contract/ops/main/run';
import { isMainOperation } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { OutsideText, ReadContext } from '../../context.ts';
import { type Levels, levelsOf } from './level.ts';
import { takeOutside } from './outside.ts';
import { isWithheld, leakTask, operationOfTool, rewriteKey, rewrittenRuns, type ShownStep } from './steps.ts';

type Shown = z.infer<typeof runStepFullSchema>;
type Content = Readonly<Record<string, unknown>>;
type Withheld = NonNullable<Shown['withheld']>;

let contracts: ReturnType<typeof loadMainContracts> | undefined;

export const sees = (levels: Levels, subject: ObservabilitySubject, needed: 'summaries' | 'read'): boolean =>
  observabilityLevel(levels(subject)).rank >= observabilityLevel(needed).rank;

const hiddenText = ['base_instructions', 'playbooks', 'shared_knowledge'] as const;

const objectOf = (value: unknown): Content =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Content) : {};
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** One part of a message. A provider's own reasoning is for the model that wrote it alone. */
function partOf(part: unknown): unknown[] {
  const { type, text, name, input, id, file, isError } = objectOf(part);
  switch (type) {
    case 'text':
      return [{ text }];
    case 'tool_call':
      return [{ asks_for: operationOfTool(String(name)), input }];
    case 'image':
      return [{ file_id: file }];
    // The answer itself is the output of its own step, where the rule of its subject holds.
    case 'tool_result':
      return [{ answer_to: id, is_error: isError === true }];
    default:
      return [];
  }
}

function messagesOf(input: Content): unknown[] {
  // The first message begins with the blocks of the prompt, which `prompt` shows one by one.
  const opens = input.key === 'model:0:0';
  return listOf(input.messages).map((message, at) => {
    const { role, parts } = objectOf(message);
    return {
      role,
      parts: listOf(parts)
        .slice(opens && at === 0 ? 1 : 0)
        .flatMap(partOf),
    };
  });
}

interface StoredStep {
  readonly ids: readonly string[];
  readonly input: Content | null;
  readonly output: Content | null;
  readonly output_subject: string | null;
  readonly route: Content | null;
}

async function readStored(ctx: ReadContext, runId: string, seq: number): Promise<StoredStep> {
  const steps = await ctx.trx
    .selectFrom('run_steps')
    .select(['id', 'waits_for'])
    .where('org_id', '=', ctx.orgId)
    .where('run_id', '=', runId)
    .where('seq', '=', seq)
    .orderBy('attempt', 'desc')
    .execute();
  const [newest] = steps;
  const rows =
    newest === undefined
      ? []
      : await ctx.trx
          .selectFrom('run_content')
          .select(['direction', 'kind', 'subject', 'content'])
          .where('org_id', '=', ctx.orgId)
          .where('step_id', '=', newest.id)
          .where('is_shadow', '=', false)
          .orderBy('seq')
          .execute();
  const input = rows.find(({ kind }) => kind === 'message' || kind === 'tool_input');
  const output = rows.find(({ direction, subject }) => direction === 'output' && subject !== 'model_routes');
  const route = rows.find(({ subject }) => subject === 'model_routes');
  return {
    ids: steps.map(({ id }) => id),
    input: input === undefined ? (newest?.waits_for as Content | null) : objectOf(input.content),
    output: output === undefined ? null : objectOf(output.content),
    output_subject: output?.subject ?? null,
    route: route === undefined ? null : objectOf(route.content),
  };
}

/** The answer an agent got, as the caller of now may see it: an agent of the platform is held to no level. */
async function answerFor(levels: Levels, operation: string | null, output: Content) {
  const answer = objectOf(output.answer);
  const { data, outside, placeholder: _placeholder, ...rest } = answer;
  const texts = listOf(outside) as OutsideText[];
  if (data === undefined || operation === null || !isMainOperation(operation)) {
    return { value: { ...rest, ...(data === undefined ? {} : { data }) }, texts };
  }
  contracts ??= loadMainContracts();
  const contract = (await contracts)(operation);
  const shown =
    contract !== undefined && isBuiltContract(contract)
      ? filterByLevel(contract.output, data, levels).data
      : data;
  return { value: { ...rest, data: shown }, texts };
}

type Parts = Pick<Shown, 'input' | 'output' | 'knowledge' | 'withheld' | 'prompt' | 'route' | 'facts'>;
const nothing: Parts = {
  input: null,
  output: null,
  knowledge: null,
  withheld: null,
  prompt: [],
  route: null,
  facts: [],
};

/** The content of one step. Its texts from outside go to `ctx.outside`, where the level shows them. */
export async function readStepContent(
  ctx: ReadContext,
  runId: string,
  step: ShownStep,
  clean: (text: string) => string,
): Promise<Parts & { readonly step_ids: readonly string[] }> {
  const stored = await readStored(ctx, runId, step.seq);
  const { input, output } = stored;
  const levels = await levelsOf(ctx);
  const showsTrace = sees(levels, 'run_trace', 'summaries');
  const texts: OutsideText[] = [];
  const taken = (value: unknown): unknown => {
    const { value: left, outside } = takeOutside(value);
    texts.push(...outside);
    return left;
  };
  const parts: { -readonly [Key in keyof Parts]: Parts[Key] } = { ...nothing };
  const key = String(input?.key ?? '');

  if (step.kind === 'model_call') {
    const wasRewritten = (await rewrittenRuns(ctx, [runId])).size > 0;
    const isHeld = isWithheld(step, wasRewritten);
    const said =
      output === null
        ? null
        : 'choice' in output
          ? { choice: output.choice, reason: output.reason, confidence: output.confidence }
          : {
              text: output.text,
              asks_for: listOf(output.parts)
                .flatMap(partOf)
                .filter((part) => 'asks_for' in objectOf(part)),
              result: output.output ?? null,
              stopped_for: output.stop ?? null,
            };
    const asked =
      input === null
        ? null
        : 'question' in input
          ? { question: input.question }
          : {
              tools: listOf(input.tools).map((tool) => operationOfTool(String(tool))),
              messages: messagesOf(input),
            };
    if (input !== null && typeof input.material === 'string') {
      texts.push({
        from: 'what was judged',
        source: `run ${runId}, step ${step.seq}`,
        read_at: step.started_at,
        text: input.material,
      });
    }
    if (isHeld) {
      const isLeak = step.task === leakTask;
      const hidden = hiddenText.find((subject) => !sees(levels, subject, 'read'));
      const content = taken(isLeak ? { input: asked, output: said } : { output: said });
      parts.withheld = { subject: hidden ?? 'base_instructions', content: content as Withheld['content'] };
      // The rest of an answer that was written again is what any call has.
      if (!isLeak) parts.input = taken(asked);
      if (hidden !== undefined) texts.length = 0;
    } else {
      parts.input = taken(asked);
      parts.output = taken(said);
    }
    if (key.startsWith('model:') || key === rewriteKey) {
      const { blocks, outside } = await readPrompt(ctx, runId);
      parts.prompt = blocks;
      texts.push(...outside);
    }
    parts.route = await readRoute(ctx, step.task, stored, clean);
  } else if (step.kind === 'wait') {
    const { key: _key, ...waited } = input ?? {};
    parts.input = input === null ? null : waited;
    parts.output = output === null ? null : taken(output);
  } else {
    const { input: given, confirm } = input ?? {};
    parts.input =
      input === null ? null : taken({ ...objectOf(given), ...(confirm === true ? { confirm } : {}) });
    if (output !== null) {
      const { answer, text } = output;
      if (answer === null || answer === undefined) {
        // The organization's own MCP server: every word of its answer is from outside.
        parts.output = { is_error: output.is_error === true };
        const own = takeOutside(String(text ?? ''));
        texts.push(
          ...(own.outside.length > 0
            ? own.outside
            : [{ from: 'tool', source: step.name, read_at: step.started_at, text: String(text ?? '') }]),
        );
      } else {
        const { value, texts: found } = await answerFor(levels, step.operation, output);
        texts.push(...found);
        if (stored.output_subject === 'shared_knowledge') parts.knowledge = taken(value);
        else parts.output = taken(value);
      }
    }
  }
  if (showsTrace) {
    for (const text of texts) ctx.outside(text);
    parts.facts = await factsIn(ctx, [parts.input, parts.output]);
  }
  return { ...parts, step_ids: stored.ids };
}

/** The blocks that the run's prompt was put together from, in the order the agent reads them. */
async function readPrompt(ctx: ReadContext, runId: string) {
  const rows = await ctx.trx
    .selectFrom('run_content')
    .select(['kind', 'layer', 'subject', 'content'])
    .where('org_id', '=', ctx.orgId)
    .where('run_id', '=', runId)
    .where('step_id', 'is', null)
    .where('is_shadow', '=', false)
    .where('layer', 'is not', null)
    .orderBy('layer')
    .orderBy('seq')
    .execute();
  const outside: OutsideText[] = [];
  const blocks = rows.flatMap((row): Shown['prompt'] => {
    const content = objectOf(row.content);
    if (row.kind === 'outside_text') {
      const { from, source, read_at, text } = content;
      const taken = takeOutside(String(text ?? '')).outside;
      outside.push(
        ...(taken.length > 0
          ? taken
          : [
              {
                from: String(from),
                source: String(source),
                read_at: String(read_at),
                text: String(text ?? ''),
              },
            ]),
      );
      return [];
    }
    const { value, outside: quoted } = takeOutside(String(content.text ?? ''));
    outside.push(...quoted);
    return [
      {
        kind: row.kind as 'instructions' | 'job' | 'reference',
        layer: row.layer,
        subject: row.subject as Shown['prompt'][number]['subject'],
        title: String(content.title ?? ''),
        summary: typeof content.summary === 'string' && content.summary !== '' ? content.summary : null,
        text: value as string,
      },
    ];
  });
  return { blocks, outside };
}

/** Why this pair: the kind and the version of the route, its rules and what it chose among, by provider and tier. */
async function readRoute(
  ctx: ReadContext,
  task: string | null,
  stored: StoredStep,
  clean: (text: string) => string,
): Promise<Shown['route']> {
  if (stored.route === null || task === null) return null;
  const { route, changed_from, not_providers } = stored.route;
  const { kind, version, reason } = objectOf(route);
  const { rows } = await sql<{ pairs: { provider: string; tier: string | null }[]; rules: unknown }>`
    select r.rules, (
      select jsonb_agg(jsonb_build_object('provider', p.pair->>'provider', 'tier', m.tier) order by p.place)
      from jsonb_array_elements(r.pairs) with ordinality as p (pair, place)
      left join ai_providers a on a.key = p.pair->>'provider'
      left join models m on m.provider_id = a.id and m.key = p.pair->>'model'
    ) as pairs
    from model_routes r
    where r.task = ${task} and r.version = ${typeof version === 'number' ? version : null}::int
      and (r.org_id = ${ctx.orgId} or r.org_id is null)
    order by r.org_id nulls last limit 1`.execute(ctx.trx);
  const [found] = rows;
  const from = objectOf(changed_from).provider;
  return {
    kind: (kind ?? null) as 'fixed' | 'rule' | 'decision' | null,
    version: typeof version === 'number' ? version : null,
    reason: typeof reason === 'string' ? clean(reason) : null,
    candidates: found?.pairs ?? [],
    rules: listOf(found?.rules).map((rule) => ({
      when: { ...objectOf(objectOf(rule).when) },
      candidate: Number(objectOf(rule).pair),
    })),
    changed_from_provider: typeof from === 'string' ? from : null,
    not_providers: listOf(not_providers).map(String),
  };
}

const uuids = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** The facts whose ids are in what is shown. */
async function factsIn(ctx: ReadContext, shown: readonly unknown[]): Promise<Shown['facts']> {
  const ids = [...new Set(JSON.stringify(shown).match(uuids) ?? [])];
  if (ids.length === 0) return [];
  let query = ctx.trx
    .selectFrom('facts')
    .select(['id', 'statement', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', ids)
    .orderBy('created_at')
    .orderBy('id');
  if (ctx.productId !== null) query = query.where('product_id', '=', ctx.productId);
  return query.execute();
}
