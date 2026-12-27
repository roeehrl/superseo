/** Takes text from outside out of what a run stored, so that it reaches a reader as `outside` and not as ours. */
import { quoteSchema } from '@superseo/agents/define';
import type { OutsideText } from '../../context.ts';

const fenced =
  /<<outside (\w+) from="([^"\n]*)" source="([^"\n]*)" read="([^"\n]*)">>\n([\s\S]*?)\n?<<end \1>>/g;

export interface TakenOut<Value> {
  readonly value: Value;
  readonly outside: readonly OutsideText[];
}

const inPlaceOf = (from: string, source: string): string => `[Text from outside: ${from}, ${source}]`;

function readAt(text: string): string {
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? new Date(0).toISOString() : at.toISOString();
}

function fromText(text: string, outside: OutsideText[]): string {
  return text.replace(fenced, (_whole, _word, from: string, source: string, read: string, held: string) => {
    outside.push({ from, source, read_at: readAt(read), text: held });
    return inPlaceOf(from, source);
  });
}

function walk(value: unknown, outside: OutsideText[]): unknown {
  if (typeof value === 'string') return fromText(value, outside);
  if (Array.isArray(value)) return value.map((item) => walk(item, outside));
  if (typeof value !== 'object' || value === null) return value;
  const quote = quoteSchema.safeParse(value);
  if (quote.success) {
    const { quote: text, from, source, read_at } = quote.data;
    outside.push({ from, source, read_at, text });
    return { ...quote.data, quote: inPlaceOf(from, source) };
  }
  return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, walk(held, outside)]));
}

/** Each fenced block and each quote, at any depth, is replaced by a mark that names it. */
export function takeOutside(value: unknown): TakenOut<unknown> {
  const outside: OutsideText[] = [];
  return { value: walk(value, outside), outside };
}

export function takeOutsideOfText(text: string): TakenOut<string> {
  const outside: OutsideText[] = [];
  return { value: fromText(text, outside), outside };
}
