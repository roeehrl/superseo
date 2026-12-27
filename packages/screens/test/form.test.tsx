/** A form over the contract of its operation. Chapter 18a section 6, chapter 05 section 3. */

import { fixedId } from '@superseo/testing/ids';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createWords } from '../src/answer/words.ts';
import { problemsOf } from '../src/form/problems.ts';
import { broken, ok, refused } from '../src/testing/index.ts';
import { product, renderScreen } from './sample.tsx';

const entry = (value: string) => ({
  id: fixedId('entry', 'one'),
  product_id: product,
  kind: 'phrase' as const,
  value,
  reason: '',
  state: 'confirmed' as const,
  from_outside: false,
  proposed: { by: null, at: '2027-01-11T09:00:00.000Z' },
  confirmed: null,
});
const list = (value?: string) =>
  ok({
    items: value === undefined ? [] : [entry(value)],
    next_cursor: null,
    names: { own_names: [], other_products: [] },
    trademarks: [],
  });
const text = () => document.body.textContent ?? '';
const draw = (answers: object, saved?: string) =>
  renderScreen('Onboard3Profile', {
    params: { product },
    answers: { 'fact.never_say_list': list(saved), ...answers },
  });

describe('a form', () => {
  it('sends what fits, with the act of its button, and is clean again', async () => {
    const { api, press, user, settle, engine } = await draw({
      'fact.never_say_add': ok({ entry: entry('world class'), drafts_checked_again: 0 }),
    });
    expect(text()).toContain('as saved');
    await user.type(page.getByRole('textbox'), 'world class');
    await settle();
    expect(text()).toContain('has edits');
    expect(engine.holds.has('dirty')).toBe(true);
    await press('Add the phrase');
    expect(api.callsOf('fact.never_say_add')).toMatchObject([
      { input: { kind: 'phrase', value: 'world class' } },
    ]);
    expect(text()).toContain('as saved');
    expect(engine.holds.has('dirty')).toBe(false);
    // What the act changed is read again.
    expect(api.callsOf('fact.never_say_list')).toHaveLength(2);
  });

  it('says at the field what the contract does not allow, and sends nothing', async () => {
    const { api, press, user, settle } = await draw({});
    await press('Add the phrase');
    expect(page.getByRole('textbox').getAttribute('aria-invalid')).toBe('true');
    expect(text()).toContain('Give either entry_id');
    expect(api.callsOf('fact.never_say_add')).toEqual([]);
    await user.type(page.getByRole('textbox'), 'x');
    await settle();
    expect(text()).not.toContain('Give either entry_id');
  });

  it('puts the sentence of the server at the field that it names', async () => {
    const { press, user } = await draw({
      'fact.never_say_add': refused('invalid', 'This phrase is in the list already.', { field: 'value' }),
    });
    await user.type(page.getByRole('textbox'), 'world class');
    await press('Add the phrase');
    const field = page.getByRole('textbox');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(text().split('This phrase is in the list already.')).toHaveLength(2);
  });

  it('keeps the edits when the server fails', async () => {
    const { press, user } = await draw({ 'fact.never_say_add': broken });
    await user.type(page.getByRole('textbox'), 'world class');
    await press('Add the phrase');
    expect((page.getByRole('textbox') as HTMLInputElement).value).toBe('world class');
    expect(text()).toContain('has edits');
  });

  it('asks before the person leaves with edits, and before the tab closes', async () => {
    const { engine, press, user, settle, address, platform } = await draw({});
    const here = address();
    await user.type(page.getByRole('textbox'), 'half');
    expect(platform.wouldAskBeforeLeaving()).toBe(true);
    engine.go('/today');
    await settle();
    expect(address()).toBe(here);
    expect(page.getByRole('alertdialog').textContent).toContain('Leave without saving?');
    await press('Stay here');
    expect(address()).toBe(here);
    engine.go('/today');
    await settle();
    await press('Leave without saving');
    expect(address()).toBe('/today');
  });
});

describe('a record that changes under a form', () => {
  it('is taken when nothing was edited', async () => {
    const { api, event } = await draw({}, 'best');
    api.answer({ 'fact.never_say_list': list('best ever') });
    await event('product.planned');
    expect((page.getByRole('textbox') as HTMLInputElement).value).toBe('best ever');
    expect(text()).toContain('as saved');
  });

  it('never overwrites an edit, shows both, and takes theirs or keeps mine', async () => {
    const { api, event, user, press } = await draw({}, 'best');
    const field = page.getByRole('textbox') as HTMLInputElement;
    await user.type(field, ' of all');
    api.answer({ 'fact.never_say_list': list('best ever') });
    await event('product.planned');
    expect(field.value).toBe('best of all');
    expect(text()).toContain('Dana changed this while you were editing');
    expect(text()).toContain('best ever');
    await press('Keep mine');
    expect(text()).not.toContain('changed this while you were editing');
    expect(field.value).toBe('best of all');

    api.answer({ 'fact.never_say_list': list('best by far') });
    await event('product.planned');
    await press('Take theirs');
    expect(field.value).toBe('best by far');
    expect(text()).toContain('as saved');
  });
});

describe('the words of a problem', () => {
  const words = createWords('en', 'UTC');
  const said = (schema: z.ZodType, value: unknown) => {
    const { error } = schema.safeParse(value);
    return error === undefined ? null : problemsOf(error, value, words);
  };
  it('are ours, for each rule of a contract', () => {
    const schema = z.strictObject({
      name: z.string().min(1),
      code: z.string().min(4),
      note: z.string().max(3),
      count: z.number().max(5),
      tags: z.array(z.string()).min(1),
      mail: z.email(),
      link: z.url(),
      day: z.enum(['one']),
      items: z.array(z.strictObject({ url: z.url() })),
    });
    const found = said(schema, {
      name: '',
      code: 'ab',
      note: 'long',
      count: 9,
      tags: [],
      mail: 'no',
      link: 'no',
      day: 'two',
      items: [{ url: 'no' }],
      more: 1,
    });
    expect(Object.keys(found ?? {}).sort()).toEqual([
      'code',
      'count',
      'day',
      'items.0.url',
      'link',
      'mail',
      'more',
      'name',
      'note',
      'tags',
    ]);
    expect(Object.values(found ?? {}).join(' ')).not.toMatch(/invalid|expected|string|Zod/i);
    expect(found?.name).toBe('Fill this in');
  });

  it('keep the sentence of a rule that the contract wrote by hand', () => {
    const schema = z
      .strictObject({ a: z.string() })
      .refine(() => false, { path: ['a'], error: 'Give one of the two' });
    expect(said(schema, { a: 'x' })).toEqual({ a: 'Give one of the two' });
  });
});
