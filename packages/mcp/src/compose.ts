/** Several operations in one answer. */

import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import { isFields } from './read.ts';
import type { ToolRun } from './tool.ts';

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
