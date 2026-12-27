/** A form over the contract of its operation. Chapter 18a section 6, chapter 05 section 3. */

import { fixedId } from '@superseo/testing/ids';
import { act, screen as page, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createWords } from '../src/answer/words.ts';
import { contractOf } from '../src/define/app.ts';
import { EngineContext } from '../src/define/engine.ts';
import { problemsOf } from '../src/form/problems.ts';
import { type FormOptions, useFormOperation } from '../src/form/use-form.ts';
import {
  away,
  broken,
  ok,
  personOf,
  refused,
  released,
  signedInJustNow,
  waits,
} from '../src/testing/index.ts';
import { app, product, renderScreen } from './sample.tsx';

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
    items: value === undefined ? [] : [{ ...entry(value), stopped_28_days: 0 }],
    next_cursor: null,
    names: { own_names: [], other_products: [] },
    trademarks: [],
    stopped_28_days: 0,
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

type Options = FormOptions<Readonly<Record<string, unknown>>, unknown>;
/** A form of any operation, over the real contract. */
async function formOf(operation: string, initial: Options, answers: object) {
  const drawn = await renderScreen('Onboard3Profile', {
    params: { product },
    person: personOf('main', 'owner', signedInJustNow),
    answers: { 'fact.never_say_list': list(), ...answers } as never,
  });
  // The first test to need a contract reads its file, which takes longer than a turn.
  await contractOf(app, operation).catch(() => null);
  const { result, rerender } = renderHook((options: Options) => useFormOperation(operation, options), {
    initialProps: initial,
    wrapper: ({ children }) => <EngineContext value={drawn.engine}>{children}</EngineContext>,
  });
  await drawn.settle();
  return {
    ...drawn,
    form: () => result.current,
    async give(options: Options) {
      rerender(options);
      await drawn.settle();
    },
    async set(change: Readonly<Record<string, unknown>>) {
      act(() => result.current.set(change));
      await drawn.settle();
    },
    async submit() {
      act(() => result.current.submit());
      await drawn.settle();
    },
  };
}

describe('a secret in a form', () => {
  const secret = { url: 'https://traces.example', header: 'x-key: very-secret' };
  it('is found inside what may be left out, is not shown, and goes once it was sent', async () => {
    const { form, set, submit } = await formOf(
      'run.trace_destination_set',
      { initial: { url: null } },
      { 'run.trace_destination_set': waits() },
    );
    await set(secret);
    expect(JSON.stringify(form().shown)).not.toContain('very-secret');
    await submit();
    expect(form().act.now.state).toBe('waits');
    expect(JSON.stringify(form().values)).not.toContain('very-secret');
    expect(form().values.url).toBe(secret.url);
  });

  it('is treated as one while nobody can say which field it is', async () => {
    const read = vi.spyOn(app.contracts, 'run' as never).mockRejectedValue(new Error('No network') as never);
    const { form, set } = await formOf('run.trace_destination_set', { initial: { url: null } }, {});
    await set(secret);
    read.mockRestore();
    expect(form().shown).toEqual({});
  });
});

describe('what the server took', () => {
  it.each([
    ['waits for a yes', () => waits()],
    ['goes out by itself', () => released()],
  ])('is no unsaved edit when it %s', async (_, answer) => {
    const { form, set, submit } = await formOf(
      'product.update',
      { initial: { product_id: product, name: 'Pad' }, source: { name: 'Pad' } },
      { 'product.update': answer() },
    );
    await set({ name: 'Pad 2' });
    expect(form().isDirty).toBe(true);
    await submit();
    expect(form().isDirty).toBe(false);
    expect(form().values.name).toBe('Pad 2');
    // Typed after it: an edit again, and the record as it still is, is nobody's change.
    await set({ name: 'Pad 3' });
    expect(form().isDirty).toBe(true);
    expect(form().changed).toBeNull();
  });
});

describe('a form that leads to another page', () => {
  const operation = 'fact.never_say_add';
  const start = { initial: { product_id: product, kind: 'phrase', value: '', reason: '' } };
  const made = { entry: entry('best'), drafts_checked_again: 0 };
  const saved = { [operation]: ok(made) };

  it('goes there once it is clean, and nobody is asked about the edits', async () => {
    const here: { go: () => void } = { go: () => {} };
    const thenGo = vi.fn(() => here.go());
    const { set, submit, engine, address } = await formOf(operation, { ...start, thenGo }, saved);
    here.go = () => engine.go('/today');
    await set({ value: 'best' });
    expect(thenGo).not.toHaveBeenCalled();
    await submit();
    expect(thenGo).toHaveBeenCalledExactlyOnceWith(made, expect.objectContaining({ value: 'best' }));
    expect(page.queryByRole('alertdialog')).toBeNull();
    expect(address()).toBe('/today');
  });

  it('stays where something was typed after the send, and where it was not done', async () => {
    const thenGo = vi.fn();
    const { form, set, submit, api, settle } = await formOf(operation, { ...start, thenGo }, saved);
    await set({ value: 'best' });
    act(() => {
      form().submit();
      form().set({ value: 'best ever' });
    });
    await settle();
    expect(form().act.now.state).toBe('ok');
    expect(form().isDirty).toBe(true);
    api.answer({ [operation]: waits() } as never);
    await submit();
    expect(form().isDirty).toBe(false);
    expect(thenGo).not.toHaveBeenCalled();
  });
});

describe('the record of a form', () => {
  const other = fixedId('product', 'other');
  it('takes their fields, and leaves an edit of another one unsaved', async () => {
    const start = { name: 'Pad', weekly_minutes: 10 };
    const { form, set, give } = await formOf(
      'product.update',
      { initial: { product_id: product, ...start }, source: start },
      {},
    );
    await set({ weekly_minutes: 60 });
    await give({
      initial: { product_id: product, ...start },
      source: { name: 'Pad two', weekly_minutes: 10 },
    });
    act(() => form().changed?.takeTheirs());
    expect(form().values).toMatchObject({ name: 'Pad two', weekly_minutes: 60 });
    expect(form().isDirty).toBe(true);
    expect(form().changed).toBeNull();
  });

  it('is another one when its id changes, and nothing typed goes to it', async () => {
    const { form, set, give, submit, api } = await formOf(
      'product.update',
      { initial: { product_id: product, name: 'Pad' }, source: { name: 'Pad' } },
      { 'product.update': refused('state', 'It is archived.') },
    );
    await set({ name: 'An edit of Pad' });
    await submit();
    await give({ initial: { product_id: other, name: 'Other' }, source: { name: 'Other' } });
    expect(form().values).toEqual({ product_id: other, name: 'Other' });
    expect(form().isDirty).toBe(false);
    expect(form().act.now.state).toBe('idle');
    await submit();
    expect(api.callsOf('product.update').at(-1)?.input).toEqual({ product_id: other, name: 'Other' });
  });

  it('syncs a skipped source update once the form returns to clean', async () => {
    const start = { name: 'Pad', weekly_minutes: 10 };
    const { form, set, give, settle } = await formOf(
      'product.update',
      { initial: { product_id: product, ...start }, source: start },
      {},
    );
    await set({ name: 'Local edit' });
    await give({
      initial: { product_id: product, ...start },
      source: { name: 'Server update', weekly_minutes: 10 },
    });
    expect(form().values.name).toBe('Local edit');
    act(() => form().reset());
    await settle();
    expect(form().isDirty).toBe(false);
    expect(form().values.name).toBe('Server update');
  });

  it('does not overwrite submitted values with a stale source when onTaken makes the form clean', async () => {
    const start = { name: 'Pad' };
    const { form, set, submit } = await formOf(
      'product.update',
      { initial: { product_id: product, ...start }, source: start },
      { 'product.update': waits() },
    );
    await set({ name: 'Pad 2' });
    await submit();
    expect(form().isDirty).toBe(false);
    expect(form().values.name).toBe('Pad 2');
  });

  it('sends a field that was emptied, and says where it cannot be', async () => {
    const { form, set, submit, api } = await formOf(
      'member.profile_update',
      { initial: { name: 'Dana', locale: 'en', time_zone: 'UTC' } },
      { 'member.profile_update': away },
    );
    await set({ locale: '', time_zone: '' });
    await submit();
    expect(api.callsOf('member.profile_update').at(-1)?.input).toEqual({
      name: 'Dana',
      locale: null,
      time_zone: '',
    });
    await set({ name: '' });
    await submit();
    expect(api.callsOf('member.profile_update')).toHaveLength(1);
    expect(form().errors.name).toBe('Fill this in');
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
