/** What a locale's catalog lacks or gets wrong, beside the first one. */
import { type Message, placesOf } from '../message.ts';

export function catalogProblems(
  first: Readonly<Record<string, Message>>,
  other: Readonly<Record<string, Message>>,
): string[] {
  const problems: string[] = [];
  for (const [key, message] of Object.entries(first)) {
    const theirs = Object.hasOwn(other, key) ? other[key] : undefined;
    if (theirs === undefined) {
      problems.push(`${key}: missing`);
      continue;
    }
    const wanted = placesOf(message).join(', ');
    const found = placesOf(theirs).join(', ');
    if (wanted !== found) problems.push(`${key}: has places for {${found}}, and needs {${wanted}}`);
  }
  for (const key of Object.keys(other)) if (!Object.hasOwn(first, key)) problems.push(`${key}: unknown`);
  return problems;
}

function closingBrace(text: string, from: number): number {
  let depth = 1;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '{') depth += 1;
    else if (text[at] === '}') depth -= 1;
    if (depth === 0) return at;
  }
  throw new Error(`A brace is not closed: ${text}`);
}

function collectIcuPlaces(text: string, found: Set<string>): void {
  let at = 0;
  while (at < text.length) {
    const openAt = text.indexOf('{', at);
    if (openAt === -1) return;
    const closeAt = closingBrace(text, openAt + 1);
    const inner = text.slice(openAt + 1, closeAt);
    const parts = inner.split(',');
    const name = parts[0]?.trim() ?? '';
    if (name !== '') found.add(name);
    const kind = parts[1]?.trim();
    if (kind === 'plural' || kind === 'select') {
      const rest = parts.slice(2).join(',');
      let pos = 0;
      for (;;) {
        const branchOpen = rest.indexOf('{', pos);
        if (branchOpen === -1) break;
        const branchClose = closingBrace(rest, branchOpen + 1);
        collectIcuPlaces(rest.slice(branchOpen + 1, branchClose), found);
        pos = branchClose + 1;
      }
    }
    at = closeAt + 1;
  }
}

/** Argument names used by an ICU MessageFormat message, ignoring select/plural branch keys. */
export function icuPlacesOf(text: string): string[] {
  const found = new Set<string>();
  collectIcuPlaces(text, found);
  return [...found].sort();
}

/** What an ICU MessageFormat catalog lacks or gets wrong, beside the first one. */
export function icuCatalogProblems(
  first: Readonly<Record<string, string>>,
  other: Readonly<Record<string, string>>,
): string[] {
  const problems: string[] = [];
  for (const [key, message] of Object.entries(first)) {
    const theirs = Object.hasOwn(other, key) ? other[key] : undefined;
    if (theirs === undefined) {
      problems.push(`${key}: missing`);
      continue;
    }
    const wanted = icuPlacesOf(message).join(', ');
    const found = icuPlacesOf(theirs).join(', ');
    if (wanted !== found) problems.push(`${key}: has places for {${found}}, and needs {${wanted}}`);
  }
  for (const key of Object.keys(other)) if (!Object.hasOwn(first, key)) problems.push(`${key}: unknown`);
  return problems;
}
