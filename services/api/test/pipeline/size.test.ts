import type { Answer } from '@superseo/api-contract/primitives';
import { expect, test } from 'vitest';
import { cutAnswer } from '../../src/pipeline/size.ts';

const ok = (data: unknown): Answer<unknown> => ({ status: 'ok', data });

test('an answer that fits stays as it is', () => {
  const answer = ok({ items: [1, 2, 3] });
  expect(cutAnswer(answer)).toBe(answer);
});

test('the parts of a list hold every item once, and each fits', () => {
  const items = Array.from({ length: 900 }, (_, n) => ({ n, text: 'x'.repeat(80) }));
  const first = cutAnswer(ok({ items }));
  const seen: unknown[] = [];
  for (let part = 1; part <= (first.part?.of ?? 0); part += 1) {
    const piece = cutAnswer(ok({ items }), { part });
    expect(JSON.stringify(piece).length).toBeLessThanOrEqual(20_000);
    seen.push(...(piece as { data: { items: unknown[] } }).data.items);
  }
  expect(seen).toEqual(items);
});

test('the parts of one long text are the text, whatever its characters', () => {
  const text = 'A "quoted" line\nwith \u{1F600} and more. '.repeat(2000);
  const first = cutAnswer(ok({ item: { text } }));
  let seen = '';
  for (let part = 1; part <= (first.part?.of ?? 0); part += 1) {
    const piece = cutAnswer(ok({ item: { text } }), { part });
    expect(JSON.stringify(piece).length).toBeLessThanOrEqual(20_000);
    seen += (piece as { data: { item: { text: string } } }).data.item.text;
  }
  expect(seen).toBe(text);
});

test('a caller may ask for 60,000 characters and no more', () => {
  const answer = ok({ text: 'x'.repeat(200_000) });
  expect(JSON.stringify(cutAnswer(answer, { characters: 1_000_000 })).length).toBeLessThanOrEqual(60_000);
  expect(cutAnswer(answer, { characters: 60_000 }).part?.of).toBe(4);
});

const partsOf = (answer: Answer<unknown>, characters?: number) => {
  const of = cutAnswer(answer, { characters }).part?.of ?? 1;
  return Array.from({ length: of }, (_, n) => cutAnswer(answer, { characters, part: n + 1 }));
};
const long = (words: string, length: number) =>
  Array.from({ length: Math.ceil(length / 12) }, (_, n) => `${words}${String(n).padStart(8, '0')} `)
    .join('')
    .slice(0, length);

test('three long texts are cut one after the other: each character is in one part alone', () => {
  const texts = { brief: long('bri', 40_000), body: long('bod', 40_000), notes: long('not', 40_000) };
  const started = performance.now();
  const parts = partsOf(ok({ id: 'one', ...texts, score: 3 }));
  expect(parts.length).toBe(7);
  expect(performance.now() - started).toBeLessThan(2000);
  const seen = { brief: '', body: '', notes: '' };
  for (const part of parts) {
    expect(JSON.stringify(part).length).toBeLessThanOrEqual(20_000);
    const { data } = part as { data: typeof seen & { id: string; score: number } };
    expect(data).toMatchObject({ id: 'one', score: 3 });
    for (const key of ['brief', 'body', 'notes'] as const) {
      seen[key] += data[key];
      expect(part.part?.narrow.includes(`data.${key}`), key).toBe(data[key] === '');
    }
  }
  expect(seen).toEqual(texts);
});

test('lists and texts beside each other each come once, and many short ones share a part', () => {
  const items = Array.from({ length: 700 }, (_, n) => ({ n, text: 'x'.repeat(60) }));
  const texts = Object.fromEntries(Array.from({ length: 60 }, (_, n) => [`text_${n}`, long('t', 900)]));
  const parts = partsOf(ok({ items, texts }));
  const seen = parts.map(
    (part) => (part as { data: { items: unknown[]; texts: Record<string, string> } }).data,
  );
  expect(seen.flatMap((data) => data.items)).toEqual(items);
  for (const [key, text] of Object.entries(texts)) {
    expect(seen.map((data) => data.texts[key]).join(''), key).toBe(text);
  }
  expect(parts.length).toBeLessThan(8);
  for (const part of parts) expect(JSON.stringify(part).length).toBeLessThanOrEqual(20_000);
});

test('eight long lists come one after the other, and their parts do not multiply', () => {
  const limit = 20_000;
  const lists = Object.fromEntries(
    Array.from({ length: 8 }, (_, list) => [
      `list_${list}`,
      Array.from({ length: 20 }, (_, n) => ({ id: `${list}-${n}`, text: long('w', 2500) })),
    ]),
  );
  const started = performance.now();
  const parts = partsOf(ok(lists));
  expect(performance.now() - started).toBeLessThan(2000);
  expect(parts.length).toBeLessThanOrEqual(Math.ceil(JSON.stringify(lists).length / limit) + 8);
  const seen = parts.flatMap((part) => {
    expect(JSON.stringify(part).length).toBeLessThanOrEqual(limit);
    return Object.values((part as { data: typeof lists }).data)
      .flat()
      .map((item) => item.id);
  });
  expect(seen).toEqual(
    Object.values(lists)
      .flat()
      .map((item) => item.id),
  );
});

test('one long item among others is cut itself, and keeps its short fields', () => {
  const items = [
    { id: 'a', text: 'short' },
    { id: 'b', text: long('b', 50_000) },
    { id: 'c', text: 'short' },
  ];
  const parts = partsOf(ok({ items }));
  let seen = '';
  for (const part of parts) {
    expect(JSON.stringify(part).length).toBeLessThanOrEqual(20_000);
    for (const item of (part as { data: { items: typeof items } }).data.items) {
      if (item.id === 'b') seen += item.text;
    }
  }
  expect(seen).toBe(items[1]?.text);
  expect(parts.flatMap((part) => (part as { data: { items: typeof items } }).data.items).at(-1)?.id).toBe(
    'c',
  );
});

test('a record of many fields is cut by its fields, whatever their names', () => {
  const held = Object.fromEntries(Array.from({ length: 20_000 }, (_, n) => [`field.${n}`, n]));
  for (const answer of [ok(held), ok({ id: 'one', counts: held })]) {
    const parts = partsOf(answer);
    const seen: Record<string, unknown> = {};
    for (const part of parts) {
      expect(JSON.stringify(part).length).toBeLessThanOrEqual(20_000);
      const { data } = part as { data: Record<string, unknown> };
      const own = ('counts' in data ? data.counts : data) as Record<string, unknown>;
      for (const key of Object.keys(own)) expect(key in seen).toBe(false);
      Object.assign(seen, own);
    }
    expect(seen).toEqual(held);
    expect(parts.length).toBeLessThan(25);
  }
});

test('what cannot be cut is refused with how to narrow the call, and never sent whole', () => {
  expect(cutAnswer(ok({ ['k'.repeat(100_000)]: 1 }))).toMatchObject({
    status: 'refused',
    refusal: { reason: 'limit', next: { text: expect.stringContaining('Narrow it') } },
  });
});

test('for a caller over HTTP the words name the header', () => {
  const { part } = cutAnswer(ok({ text: long('t', 60_000) }), { partHeader: 'x-part' });
  expect(part?.narrow).toContain('the header x-part: 2');
});

test('the smallest answer that a caller may ask for still fits', () => {
  const answer = ok({ id: 'one', text: long('t', 5000), list: Array.from({ length: 300 }, (_, n) => n) });
  for (const part of partsOf(answer, 1000)) expect(JSON.stringify(part).length).toBeLessThanOrEqual(1000);
});
