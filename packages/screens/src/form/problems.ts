/** What is wrong with a field, in our own words: the messages of Zod are English, for a developer, and are not used. */
import type { z } from 'zod';
import type { Words } from '../answer/words.ts';

type Issue = z.core.$ZodIssue;

export const pathOf = (path: readonly PropertyKey[]): string => path.map(String).join('.');

const lowest = (issue: Extract<Issue, { code: 'too_small' }>, words: Words): string => {
  const count = Number(issue.minimum);
  if (issue.origin === 'string')
    return count <= 1 ? words('form.needed') : words('form.too_short_text', { count });
  if (issue.origin === 'array' || issue.origin === 'set') return words('form.too_few', { count });
  return words('form.too_short', { count });
};

const highest = (issue: Extract<Issue, { code: 'too_big' }>, words: Words): string => {
  const count = Number(issue.maximum);
  if (issue.origin === 'string') return words('form.too_long_text', { count });
  if (issue.origin === 'array' || issue.origin === 'set') return words('form.too_many', { count });
  return words('form.too_long', { count });
};

export function wordsOf(issue: Issue, value: unknown, words: Words): string {
  switch (issue.code) {
    case 'invalid_type':
      return value === undefined || value === null || value === ''
        ? words('form.needed')
        : words('form.wrong');
    case 'too_small':
      return lowest(issue, words);
    case 'too_big':
      return highest(issue, words);
    case 'invalid_format':
      if (value === '') return words('form.needed');
      if (issue.format === 'email') return words('form.email');
      if (issue.format === 'url') return words('form.address');
      return words('form.wrong');
    case 'custom':
      // A rule that the contract wrote by hand has a sentence of its own.
      return issue.message === '' || issue.message === 'Invalid input' ? words('form.wrong') : issue.message;
    default:
      return words('form.wrong');
  }
}

export const valueAt = (values: unknown, path: readonly PropertyKey[]): unknown =>
  path.reduce<unknown>(
    (held, part) => (typeof held === 'object' && held !== null ? Reflect.get(held, part) : undefined),
    values,
  );

/** The first thing that is wrong with each field, by its path. */
export function problemsOf(error: z.ZodError, values: unknown, words: Words): Record<string, string> {
  const found: Record<string, string> = {};
  for (const issue of error.issues) {
    const at = issue.code === 'unrecognized_keys' ? [...issue.path, issue.keys[0] ?? ''] : issue.path;
    const text =
      issue.code === 'unrecognized_keys' ? words('form.unknown') : wordsOf(issue, valueAt(values, at), words);
    found[pathOf(at)] ??= text;
  }
  return found;
}
