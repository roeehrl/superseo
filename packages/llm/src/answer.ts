/** The check every answer goes through, whoever gave it. Chapter 22 section 16.2. */
import type { GenerateResult, Message, ToolCallPart, ToolDefinition } from './provider.ts';
import { ProviderError } from './provider.ts';
import { checkJson, type OutputShape, readJson } from './schema.ts';

export interface ReadAnswer<Output> {
  text: string;
  output: Output | undefined;
  toolCalls: ToolCallPart[];
}

export const textOf = (result: Pick<GenerateResult, 'parts'>) =>
  result.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');

/** Throws `refused` or `invalid_output`, so that no half-formed answer is ever used. */
export function readAnswer<Output>(
  result: GenerateResult,
  asked: { tools?: readonly ToolDefinition[] | undefined; output?: OutputShape<Output> | undefined },
): ReadAnswer<Output> {
  const spent = { usage: result.usage, requestId: result.requestId };
  const invalid = (why: string) => new ProviderError('invalid_output', why, spent);
  if (result.stop === 'refused') throw new ProviderError('refused', 'The model refused the request', spent);

  const text = textOf(result);
  const toolCalls = result.parts.filter((part) => part.type === 'tool_call');
  if (result.stop === 'length' && (toolCalls.length > 0 || asked.output !== undefined)) {
    throw invalid('The answer was cut off at its largest size. Give a shorter one');
  }
  for (const call of toolCalls) {
    const tool = asked.tools?.find((one) => one.name === call.name);
    if (tool === undefined) throw invalid(`There is no tool named ${call.name}`);
    const fit = checkJson(tool.schema, call.input);
    if (!fit.ok) throw invalid(`The input of ${call.name} does not fit its schema:\n${fit.error}`);
  }
  if (toolCalls.length > 0) return { text, output: undefined, toolCalls };
  if (asked.output === undefined) {
    if (text.trim() === '') throw invalid('The answer is empty');
    return { text, output: undefined, toolCalls };
  }
  const json = readJson(text);
  if (!json.ok) throw invalid(json.error);
  const fit = asked.output.check(json.value);
  if (!fit.ok) throw invalid(`The answer does not fit its shape:\n${fit.error}`);
  return { text, output: fit.value, toolCalls };
}

/** What is added to the conversation so that the model mends its own answer. */
export function correction(result: GenerateResult, why: string): Message[] {
  const calls = result.parts.filter((part) => part.type === 'tool_call');
  const answer: Message[] = result.parts.length === 0 ? [] : [{ role: 'assistant', parts: result.parts }];
  if (calls.length > 0) {
    const output = `Not run. ${why}`;
    return [
      ...answer,
      {
        role: 'tool',
        parts: calls.map((call) => ({ type: 'tool_result', id: call.id, output, isError: true })),
      },
    ];
  }
  const text = `Your last answer cannot be used. ${why}\nAnswer again, as you were first asked to.`;
  return [...answer, { role: 'user', parts: [{ type: 'text', text }] }];
}
