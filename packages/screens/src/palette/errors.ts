/** What the contract says against an input, at the fields of the form that wrote it. */
import type { z } from 'zod';
import type { Words } from '../answer/words.ts';
import { problemsOf } from '../form/problems.ts';
import { type FieldPlan, optionOf } from './schema.ts';

type Issue = z.core.$ZodIssue;

/** A shape that another word tells apart is not the one that was chosen. */
const isOther = (issues: readonly Issue[]) =>
  issues.some(
    ({ code, path }) => path.length <= 1 && (code === 'invalid_value' || code === 'unrecognized_keys'),
  );

/** Of a choice of shapes, what is wrong with the one that comes nearest: the contract tries them all. */
function opened(issue: Issue): readonly Issue[] {
  if (issue.code !== 'invalid_union') return [issue];
  const [nearest] = issue.errors
    .filter((issues) => issues.length > 0)
    .toSorted((one, other) => Number(isOther(one)) - Number(isOther(other)) || one.length - other.length);
  if (nearest === undefined) return [issue];
  return nearest.flatMap((one) => opened({ ...one, path: [...issue.path, ...one.path] } as Issue));
}

const heldAt = (value: unknown, part: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, part) : undefined;

/** The nearest part of the form to a path: a field that the form does not draw has no place of its own. */
function placeOf(plan: FieldPlan, value: unknown, path: readonly string[]): readonly string[] {
  const [part, ...rest] = path;
  switch (plan.kind) {
    case 'or_none':
      return placeOf(plan.plan, value, path);
    case 'one_of': {
      const option = plan.options[optionOf(plan, value) ?? -1];
      return option === undefined ? [] : placeOf(option.plan, value, path);
    }
    default:
  }
  if (part === undefined) return [];
  const inside =
    plan.kind === 'group'
      ? plan.fields.find(({ name }) => name === part)?.plan
      : plan.kind === 'list'
        ? plan.item
        : plan.kind === 'pairs'
          ? plan.value
          : undefined;
  return inside === undefined ? [] : [part, ...placeOf(inside, heldAt(value, part), rest)];
}

/** One sentence for each part of the form with something wrong in it. `''` is what is wrong with the whole. */
export function problemsIn(
  error: z.ZodError,
  plan: FieldPlan,
  input: unknown,
  words: Words,
): Readonly<Record<string, string>> {
  const said = problemsOf({ issues: error.issues.flatMap(opened) } as unknown as z.ZodError, input, words);
  const found: Record<string, string> = {};
  for (const [path, text] of Object.entries(said))
    found[placeOf(plan, input, path === '' ? [] : path.split('.')).join('.')] ??= text;
  return found;
}
