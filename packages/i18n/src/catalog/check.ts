/** What a locale's catalog lacks or gets wrong, beside the first one. */
import { type Message, placesOf } from '../message.ts';

export function catalogProblems(
  first: Readonly<Record<string, Message>>,
  other: Readonly<Record<string, Message>>,
): string[] {
  const problems: string[] = [];
  for (const [key, message] of Object.entries(first)) {
    const theirs = other[key];
    if (theirs === undefined) {
      problems.push(`${key}: missing`);
      continue;
    }
    const wanted = placesOf(message).join(', ');
    const found = placesOf(theirs).join(', ');
    if (wanted !== found) problems.push(`${key}: has places for {${found}}, and needs {${wanted}}`);
  }
  for (const key of Object.keys(other)) if (first[key] === undefined) problems.push(`${key}: unknown`);
  return problems;
}
