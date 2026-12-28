/** What a change answered, as the command box shows it. Chapter 18b section 4.5: "a notice gives the result". */
import type { AnyContract } from '@superseo/api-contract/ops';
import { leaveOut, mapTagged } from '@superseo/api-contract/ops/walk';

export interface MadeResult {
  /** The values that the contract shows one time, by the name of their field. */
  readonly once: readonly { readonly name: string; readonly text: string }[];
  /** The answer without them. */
  readonly rest: unknown;
  readonly hasMore: boolean;
}

type Output = Extract<AnyContract, { readonly output: unknown }>['output'];

export function madeResult(output: Output, data: unknown): MadeResult {
  const once: { name: string; text: string }[] = [];
  const rest = mapTagged(output, data, ({ kind }, value, parent) => {
    if (kind === 'material') return value;
    if (kind === 'shown_once') {
      const name = Object.keys(parent).find((key) => parent[key] === value) ?? '';
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      once.push({ name: once.some((one) => one.name === name) ? `${name} ${once.length + 1}` : name, text });
    }
    return leaveOut;
  });
  const isEmpty =
    rest === null || rest === undefined || (typeof rest === 'object' && !Object.keys(rest).length);
  return { once, rest, hasMore: !isEmpty };
}
