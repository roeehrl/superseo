/** Several operations in one answer. */

import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import { isFields, textAt } from './read.ts';
import type { CallOptions, ToolRun } from './tool.ts';

/** An operation inside a tool gives all it can. The tool's own answer is cut after it. */
export const whole = { characters: codingAgentRates.answer_characters_most };

type Extras = Pick<Answer<unknown>, 'outside' | 'placeholder'>;

export interface Gathered<Key extends string> {
  readonly data: { readonly [Name in Key]?: unknown };
  /** The parts that were refused or could not be read, each with why. The rest of the answer is whole. */
  readonly missing: Readonly<Record<string, unknown>>;
  /** The parts that were longer than one answer may be. */
  readonly shortened: readonly string[];
  readonly extras: Extras;
}

/** Outside text and placeholders of several answers, in one list each. */
export function extrasOf(answers: readonly Answer<unknown>[]): Extras {
  const outside = answers.flatMap((answer) => answer.outside ?? []);
  const placeholder = answers.flatMap((answer) => answer.placeholder ?? []);
  return {
    ...(outside.length === 0 ? {} : { outside }),
    ...(placeholder.length === 0 ? {} : { placeholder }),
  };
}

export const dataOf = (answer: Answer<unknown>): unknown => ('data' in answer ? answer.data : undefined);

/** Reads several things at once. One that fails is named in `missing`, and the others stand. */
export async function gather<Key extends string>(
  run: ToolRun,
  reads: Readonly<Record<Key, () => Promise<Answer<unknown>>>>,
): Promise<Gathered<Key>> {
  const names = Object.keys(reads) as Key[];
  const data: { [Name in Key]?: unknown } = {};
  const missing: Record<string, unknown> = {};
  const shortened: string[] = [];
  const answers = await Promise.all(
    names.map(async (name) => {
      try {
        return await reads[name]();
      } catch (error) {
        run.signal.throwIfAborted();
        run.host.fault(error, run.tool);
        return undefined;
      }
    }),
  );
  names.forEach((name, index) => {
    const answer = answers[index];
    if (answer === undefined) missing[name] = { text: 'This part could not be read just now.' };
    else if (answer.status === 'refused') missing[name] = answer.refusal;
    else {
      data[name] = dataOf(answer);
      if (answer.part !== undefined) shortened.push(name);
    }
  });
  return { data, missing, shortened, extras: extrasOf(answers.filter((answer) => answer !== undefined)) };
}

/** Why nothing could be read, when every part was refused: a pause of all agents, or too many calls. */
export function refusedWhole(found: Gathered<string>): Answer<never> | undefined {
  const refusals = Object.values(found.missing).filter(isRefusal);
  const first = refusals[0];
  return Object.keys(found.data).length === 0 && first !== undefined
    ? { status: 'refused', refusal: first }
    : undefined;
}

const isRefusal = (value: unknown): value is Refusal => isFields(value) && typeof value.reason === 'string';

/** `missing` and `shortened` in an answer, only where there is something to say. */
export const gaps = (found: Pick<Gathered<string>, 'missing' | 'shortened'>): Record<string, unknown> => ({
  ...(Object.keys(found.missing).length === 0 ? {} : { missing: found.missing }),
  ...(found.shortened.length === 0 ? {} : { shortened: found.shortened }),
});

/** So many pages of one list are read for one answer. What is left then is said, and never left out in silence. */
const pagesMost = 50;

/** Two readings of one record: its lists follow each other, and what both readings repeat stands once. */
function joined(before: unknown, after: unknown): unknown {
  if (!isFields(before) || !isFields(after)) return after;
  return Object.fromEntries(
    Object.entries({ ...before, ...after }).map(([key, value]) => {
      const held = before[key];
      if (!Array.isArray(held) || !Array.isArray(value)) return [key, value];
      const seen = new Set(held.map((entry) => JSON.stringify(entry)));
      return [key, [...held, ...value.filter((entry) => !seen.has(JSON.stringify(entry)))]];
    }),
  );
}

/**
 * A list to its last page, as one answer. For what is only right when nothing is missing, such as the words that must
 * never be said. A page that is longer than one answer may be is read part by part.
 */
export async function everyPage(
  read: (page: { readonly cursor?: string }, options: CallOptions) => Promise<Answer<unknown>>,
): Promise<Answer<unknown>> {
  const answers: Answer<unknown>[] = [];
  let data: unknown;
  let cursor: string | undefined;
  for (let page = 0; page < pagesMost; page += 1) {
    const at = cursor === undefined ? {} : { cursor };
    let next: string | undefined;
    for (let part = 1, of = 1; part <= of; part += 1) {
      const answer = await read(at, { ...whole, ...(part === 1 ? {} : { part }) });
      if (answer.status !== 'ok') return answer;
      answers.push(answer);
      data = data === undefined ? answer.data : joined(data, answer.data);
      next ??= textAt(answer.data, 'next_cursor');
      of = answer.part?.of ?? 1;
    }
    cursor = next;
    if (cursor === undefined) break;
  }
  const left = cursor === undefined ? { next_cursor: null } : { next_cursor: cursor, more: true };
  return { status: 'ok', data: isFields(data) ? { ...data, ...left } : data, ...extrasOf(answers) };
}
