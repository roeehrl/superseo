/** How much is written to each kind of lead. Chapter 14 section 6.2. An admin can only tighten these, in the rulebook. */
import type { z } from 'zod';
import type { leadKindSchema } from '../shared.ts';

type LeadKind = z.infer<typeof leadKindSchema>;

interface Limits {
  readonly messages: number;
  /** Words of one message. The shorter follow-ups have no lower edge. */
  readonly words: readonly [least: number, most: number];
  readonly gap_days: readonly [least: number, most: number];
  readonly said: string;
}

const limits = (
  messages: number,
  words: Limits['words'],
  gap: Limits['gap_days'],
  length: string,
): Limits => ({
  messages,
  words,
  gap_days: gap,
  said: `At most ${messages} messages, the first included. ${length} ${gap[0]} to ${gap[1]} days between two.`,
});

const cold = limits(3, [50, 80], [3, 7], '50 to 80 words each.');
const editor = limits(2, [0, 200], [3, 7], 'Under 200 words each.');
const newsletter = limits(3, [0, 150], [7, 7], 'Under 150 words each.');

const byKind: Partial<Record<LeadKind, Limits>> = {
  buyer: cold,
  partner: cold,
  creator: limits(2, [0, 80], [5, 7], 'Under 80 words, about three sentences and the terms.'),
  reviewer: limits(2, [0, 150], [3, 7], 'Under 150 words each.'),
};

/** They get no email from the platform: a person writes, in the place that they keep. */
export const noEmailTo: ReadonlySet<LeadKind> = new Set(['curator', 'maintainer', 'contributor']);

export const limitsFor = (kind: LeadKind, editorType: string | null): Limits =>
  byKind[kind] ?? (editorType?.includes('newsletter') === true ? newsletter : editor);

interface Email {
  readonly subject: string | null;
  readonly body: string;
  readonly opt_out_line: string;
  readonly follow_ups: readonly { readonly body: string; readonly wait_days: number }[];
}

const wordsIn = (text: string): number =>
  text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
const linksIn = (text: string): string[] => text.match(/https?:\/\/[^\s<>)]+/gi) ?? [];
const markup = /<\s*(?:img|a|html|table|style)\b|!\[[^\]]*\]\(/i;

/** `null` limits are those of an answer, which has only the rules of every message. */
export function emailProblems(
  { subject, body, opt_out_line, follow_ups }: Email,
  held: Limits | null,
): string[] {
  const problems: string[] = [];
  const messages = [body, ...follow_ups.map((one) => one.body)];
  for (const [index, text] of messages.entries()) {
    const name = index === 0 ? 'The message' : `Follow-up ${index}`;
    if (markup.test(text)) problems.push(`${name} is not plain text.`);
    if (linksIn(text).length > 1) problems.push(`${name} has more than one link.`);
    if (held === null) continue;
    const words = wordsIn(text.replace(opt_out_line, ''));
    const [least, most] = held.words;
    if (words > most || (index === 0 && words < least))
      problems.push(`${name} has ${words} words. ${held.said}`);
  }
  if (held === null)
    return follow_ups.length === 0 ? problems : [...problems, 'An answer has no follow-ups.'];
  if (messages.length > held.messages) problems.push(`There are ${messages.length} messages. ${held.said}`);
  const [least, most] = held.gap_days;
  if (follow_ups.some(({ wait_days }) => wait_days < least || wait_days > most))
    problems.push(`A wait is off. ${held.said}`);
  if (opt_out_line.trim() === '' || messages.some((text) => !text.includes(opt_out_line))) {
    problems.push('A message lacks the opt-out line.');
  }
  // A first message that looks like a reply says something that is not true.
  if (subject !== null && /^\s*(?:re|fwd?)\s*:/i.test(subject))
    problems.push('The subject of a first message starts like a reply.');
  return problems;
}
