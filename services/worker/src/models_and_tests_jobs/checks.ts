/** What code reads in an answer, for the saved cases of an organization. Chapter 16 section 8. */
import type { EvaluationCase } from '@superseo/llm';

type Grader = EvaluationCase['graders'][number];
/** A check that a person can write. A `named` one is code of the platform's own suites. */
export type Check = Exclude<Extract<Grader, { kind: 'code' }>, { check: 'named' }>;

const valueAt = (value: unknown, path: string): unknown =>
  path
    .split('.')
    .filter((key) => key !== '')
    .reduce<unknown>(
      (inner, key) => (typeof inner === 'object' && inner !== null ? Reflect.get(inner, key) : undefined),
      value,
    );

/** Null where the check holds, and otherwise what is wrong in words. */
export function failsOf(check: Check, answer: unknown): string | null {
  const value = valueAt(answer, check.path);
  const where = check.path === '' ? 'The answer' : check.path;
  const text = typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
  const has = (part: string) => text.toLowerCase().includes(part.toLowerCase());
  const list = (parts: readonly unknown[]) => parts.map((part) => JSON.stringify(part)).join(', ');
  switch (check.check) {
    case 'includes': {
      const missing = check.texts.filter((part) => !has(part));
      return missing.length === 0 ? null : `${where} does not have ${list(missing)}`;
    }
    case 'excludes': {
      const found = check.texts.filter(has);
      return found.length === 0 ? null : `${where} has ${list(found)}`;
    }
    case 'equals':
      return value === check.value ? null : `${where} is not ${list([check.value])}`;
    case 'one_of':
      return check.values.some((one) => one === value) ? null : `${where} is none of ${list(check.values)}`;
    case 'at_least':
      return typeof value === 'number' && value >= check.value
        ? null
        : `${where} is not ${check.value} or more`;
    case 'at_most':
      return typeof value === 'number' && value <= check.value
        ? null
        : `${where} is not ${check.value} or less`;
  }
}
