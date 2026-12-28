import { describe, expect, test } from 'vitest';
import { composeMessage, wordsIn, writtenOver } from './text.ts';

const ann = { name: 'Ann Berg', lead_name: 'Studio One', personal_line: 'Your last piece was good.' };
const step = { position: 1, subject: 'For {{lead_name}}', body: 'Hi {{first_name}},\n\nWe make Pad.' };

describe('composeMessage', () => {
  test('fills the tags, and puts the sentence after the greeting and the opt-out line at the end', () => {
    expect(composeMessage(step, ann, 'Say no and I stop.')).toEqual({
      subject: 'For Studio One',
      body: 'Hi Ann,\n\nYour last piece was good.\n\nWe make Pad.\n\nSay no and I stop.',
    });
  });

  test('puts the sentence first when there is no greeting, and once when the text has it already', () => {
    expect(composeMessage({ ...step, body: 'We make Pad.' }, ann, null).body).toBe(
      'Your last piece was good.\n\nWe make Pad.',
    );
    const body = 'Hi,\n\nYour last piece was good. We make Pad.';
    expect(composeMessage({ ...step, body }, ann, null).body).toBe(body);
  });

  test('closes the gap of a sentence that nobody wrote, and of a name that nobody knows', () => {
    const body = 'Hi {{first_name}},\n\n{{personal_line}}\n\nWe make Pad.';
    expect(composeMessage({ ...step, body }, { ...ann, name: ' ', personal_line: null }, null).body).toBe(
      'Hi,\n\nWe make Pad.',
    );
  });

  test('keeps the sentence out of a later step, and an opt-out line that the text holds is not doubled', () => {
    const later = { position: 2, subject: null, body: 'Still there?\n\nSay no and I stop.' };
    expect(composeMessage(later, ann, 'Say no and I stop.')).toEqual({ subject: null, body: later.body });
  });

  test('takes a name as it is, whatever signs it holds', () => {
    const body = composeMessage(
      step,
      { ...ann, name: "$& O'Neil", personal_line: 'It costs $1.' },
      null,
    ).body;
    expect(body).toBe('Hi $&,\n\nIt costs $1.\n\nWe make Pad.');
  });
});

test('wordsIn counts words and not signs', () => {
  expect(wordsIn('One - two, three!\n\n—')).toBe(3);
});

test('writtenOver keeps the first text of an agent, and drops it when an agent writes again', () => {
  const agent = { kind: 'platform_agent', provider: 'gemini' } as const;
  const person = { kind: 'person', provider: null } as const;
  const held = { text: 'A', author_kind: 'platform_agent', author_provider: 'gemini', suggested: null };
  const mine = writtenOver(held, 'B', person);
  expect(mine).toEqual({ author_kind: 'person', author_provider: null, suggested: 'A' });
  expect(writtenOver({ ...mine, text: 'B' }, 'C', person).suggested).toBe('A');
  expect(writtenOver({ ...mine, text: 'B' }, 'B', agent)).toEqual(mine);
  expect(writtenOver({ ...mine, text: 'B' }, 'D', agent)).toEqual({
    author_kind: 'platform_agent',
    author_provider: 'gemini',
    suggested: null,
  });
});
