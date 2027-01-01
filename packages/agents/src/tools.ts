/**
 * The operations of a run as the tools of a model. Their schemas come from the contracts of the registry, and a
 * model cannot name anything that is not in its list. Chapter 22 section 1.1.
 */
import { type AnyContract, isBuiltContract } from '@superseo/api-contract/ops';
import { mainContractLoaders } from '@superseo/api-contract/ops/main';
import type { Answer } from '@superseo/api-contract/primitives';
import { type MainOperationName, mainOperation } from '@superseo/api-contract/registry';
import { detectInstructions, fence } from '@superseo/guardrails/outside';
import { type JsonSchema, shapeOf, type ToolDefinition } from '@superseo/llm';
import type { z } from 'zod';
import { type Quote, quoteSchema } from './define.ts';

/** Reads the contract of an operation. */
export type Contracts = (name: MainOperationName) => AnyContract | undefined;

/** The providers allow letters, digits, `_` and `-` in the name of a tool, and an operation has a dot. */
export const toolName = (operation: string): string => operation.replace('.', '__');
export const operationOf = (tool: string): string => tool.replace('__', '.');

const confirmField = {
  type: 'boolean',
  description: 'Without it the call only says what would happen. Set it to true to do it.',
} as const;

// Keep the distinction between answering a supervisor and asking the owner in the
// actual model tools. TypeScript field comments do not appear in their JSON schema.
const help: Partial<Record<MainOperationName, Record<string, string>>> = {
  'agent.directive_set': {
    answers:
      'ID of the open escalation in agent.list that this directive resolves. Only resolve requests within your authority. A directive never grants approval or account access.',
    replaces: 'ID of an existing hold or question being replaced, not the escalation being answered.',
    share:
      'The new absolute percentage for budget_share, not a delta. Check current allocations and free capacity before increasing another share.',
    weight: 'For focus only, the percentage of this product’s work to devote to it.',
    text: 'State the concrete focus, hold or question for this product.',
  },
  'chat.thread_open': {
    subject:
      'For platform agents, reuse the existing subject for the same need across products. A matching subject joins the open thread.',
    anchor:
      'The record the question concerns. For a product-level blocker, use the affected product as the anchor.',
    body: 'For a platform agent, explain what only the person can do, why, and when work will stop. Never request credentials in chat.',
  },
};

/** The tools of these operations. One whose contract is not built yet cannot be called, so it is left out. */
export function toolsFor(operations: readonly MainOperationName[], contracts: Contracts): ToolDefinition[] {
  return operations.flatMap((name) => {
    const contract = contracts(name);
    if (contract === undefined || !isBuiltContract(contract)) return [];
    const { sentence, effect, release } = mainOperation(name);
    const { schema } = shapeOf(contract.input);
    const asks = effect === 'DANGER' && release !== 'person';
    const properties = { ...(schema.properties as JsonSchema), ...(asks ? { confirm: confirmField } : {}) };
    for (const [key, description] of Object.entries(help[name] ?? {})) {
      const field = (properties as JsonSchema)[key];
      if (typeof field === 'object' && field !== null && !Array.isArray(field))
        Object.assign(properties, { [key]: { ...field, description } });
    }
    const waits =
      release === 'person' || release === 'by_state'
        ? ' It goes out only under a yes of a person: the answer says whether it was released or waits.'
        : '';
    return [
      {
        name: toolName(name),
        description: `${sentence}${waits}`,
        schema: { ...schema, type: 'object', properties },
      },
    ];
  });
}

/** Splits the input of a tool into that of the operation and the confirmation. */
export function inputOf(
  operation: string,
  given: unknown,
): { input: Record<string, unknown>; confirm: boolean } {
  const input = typeof given === 'object' && given !== null ? { ...(given as Record<string, unknown>) } : {};
  const { effect, release } = mainOperation(operation as MainOperationName);
  if (effect !== 'DANGER' || release === 'person') return { input, confirm: false };
  const { confirm, ...rest } = input;
  return { input: rest, confirm: confirm === true };
}

/** What a model reads, whether text from outside is in it, and what the detector says about that text. */
export interface Rendered {
  readonly text: string;
  readonly outside: boolean;
  readonly signs: readonly string[];
}

const answerCharacters = 60_000;

type Fencer = (block: { from: string; source: string; read_at: string; text: string }) => string;

/** Fences each block and remembers the signs. The word comes from the platform's random source. */
export function fencer(): { fenced: Fencer; signs: () => string[]; count: () => number } {
  const signs = new Set<string>();
  let count = 0;
  return {
    fenced({ from, source, read_at, text }) {
      count += 1;
      for (const sign of detectInstructions(text).signs) signs.add(sign.sign);
      return fence(text, { from, source, read_at: new Date(read_at) }).text;
    },
    signs: () => [...signs],
    count: () => count,
  };
}

/** Replaces each quote, at any depth, by its fenced text. */
export function withQuotesFenced(value: unknown, fenced: Fencer): unknown {
  const quote = quoteSchema.safeParse(value);
  if (quote.success) return fenced(blockOf(quote.data));
  if (Array.isArray(value)) return value.map((item) => withQuotesFenced(item, fenced));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, held]) => [key, withQuotesFenced(held, fenced)]),
  );
}
export const blockOf = ({ quote, from, source, read_at }: Quote) => ({ from, source, read_at, text: quote });

function cut(text: string): string {
  if (text.length <= answerCharacters) return text;
  const kept = text.slice(0, answerCharacters);
  // A fence that the cut left open is closed again, so that what follows is not read as text from outside.
  const open = [...kept.matchAll(/<<outside (\w+)/g)]
    .map((match) => match[1] ?? '')
    .filter((word) => !kept.includes(`<<end ${word}>>`))
    .map((word) => `<<end ${word}>>`);
  return [kept, ...open, `[Cut here: the answer has ${text.length} characters. Ask for less.]`].join('\n');
}

/** An answer of a route as a model reads it: the platform's own data as JSON, then what came from outside. */
export function renderAnswer(answer: Answer<unknown>): Rendered {
  const { outside = [], show: _show, event: _event, ...own } = answer;
  const { fenced, signs, count } = fencer();
  const data = JSON.stringify(withQuotesFenced(own, fenced));
  const blocks = outside.map((block) => fenced(block));
  return { text: [cut(data), ...blocks].join('\n\n'), outside: count() > 0, signs: signs() };
}

/** The result of a run for the run that started it. All of an own type's result is taken as from outside. */
export function renderResult(
  result: Readonly<Record<string, unknown>>,
  whole: { readonly source: string; readonly read_at: string } | null,
): Rendered {
  const { fenced, signs, count } = fencer();
  const text =
    whole === null
      ? JSON.stringify(withQuotesFenced(result, fenced))
      : `${JSON.stringify({ status: result.status, run_id: result.run_id })}\n\n${fenced({
          from: 'subagent',
          ...whole,
          text: JSON.stringify(result.result ?? null),
        })}`;
  return { text: cut(text), outside: count() > 0, signs: signs() };
}

/** Reads the contracts of the whole main registry, once, when a program starts. */
export async function loadMainContracts(): Promise<Contracts> {
  const groups = await Promise.all(Object.values(mainContractLoaders).map((load) => load()));
  const all = new Map<string, AnyContract>(
    groups.flatMap((group) => Object.entries(group.default.operations)),
  );
  return (name) => all.get(name);
}

/** The shape of a result, with its ceiling in tokens as a rule that the model is told when it breaks it. */
export function withCeiling<Value>(schema: z.ZodType<Value>, tokens: number): z.ZodType<Value> {
  return schema.refine((value) => JSON.stringify(value).length / 4 <= tokens, {
    error: `The result is longer than ${tokens} tokens. Keep what decides, and give evidence as pointers: an address, a file and line, a fact id.`,
  });
}
