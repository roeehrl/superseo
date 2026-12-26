import { readdirSync } from 'node:fs';
import { idSchema } from '@superseo/api-contract/primitives';
import { describe, expect, it } from 'vitest';
import { fakeEdgeSchema } from '../src/fakes/index.ts';
import { createTestIds, fixedId } from '../src/index.ts';

describe('ids', () => {
  it('are fixed by their words, and valid', () => {
    expect(fixedId('product', 'pad')).toBe(fixedId('product', 'pad'));
    expect(fixedId('product', 'pad')).not.toBe(fixedId('product', 'mrfix'));
    expect(idSchema.safeParse(fixedId('product', 'pad')).success).toBe(true);
  });

  it('come in a known order from a source', () => {
    const ids = createTestIds();
    expect([ids.next(), ids.next()]).toEqual([
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ]);
    expect(ids.given).toHaveLength(2);
    expect(idSchema.safeParse(createTestIds(3).next()).success).toBe(true);
  });
});

describe('the folder of fakes', () => {
  it('holds one file for one edge of chapter 26 section 2, and nothing else', () => {
    const files = readdirSync(new URL('../src/fakes', import.meta.url))
      .filter((name) => name.endsWith('.ts') && name !== 'index.ts')
      .map((name) => name.slice(0, -3));
    for (const file of files) expect(fakeEdgeSchema.options).toContain(file);
  });
});
