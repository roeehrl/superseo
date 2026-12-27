/** A form for any operation, from the schema of its input. 18b section 4.5. */
import { mainOperations } from '@superseo/api-contract/registry';
import { Button } from '@superseo/ui';
import { fireEvent, screen as page } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonSchema } from '../src/call/print.ts';
import { SchemaForm } from '../src/palette/index.ts';
import {
  beginningOf,
  changed,
  dayAndTimeOf,
  type FieldPlan,
  filledIn,
  hasUnread,
  labelOf,
  momentOf,
  optionOf,
  planOf,
} from '../src/palette/schema.ts';
import { main, mrfix, pages, schemaOf } from './frames.tsx';

/** Something in every part of a plan, so that every field of it is drawn. */
function sampleOf(plan: FieldPlan): unknown {
  switch (plan.kind) {
    case 'fixed':
      return plan.value;
    case 'choice':
      return plan.values[0];
    case 'number':
      return 1;
    case 'yes_no':
      return true;
    case 'date':
      return '2027-01-12';
    case 'moment':
      return '2027-01-12T09:00:00.000Z';
    case 'list':
      return [sampleOf(plan.item)];
    case 'group':
      return Object.fromEntries(plan.fields.map((one) => [one.name, sampleOf(one.plan)]));
    case 'pairs':
      return { [plan.names?.[0] ?? 'one']: sampleOf(plan.value) };
    case 'one_of':
      return sampleOf(plan.options[0]?.plan ?? { kind: 'any' });
    case 'or_none':
      return sampleOf(plan.plan);
    case 'any':
      return { any: 1 };
    default:
      return 'a';
  }
}

function choicesIn(plan: FieldPlan): readonly Extract<FieldPlan, { kind: 'one_of' }>[] {
  switch (plan.kind) {
    case 'one_of':
      return [plan, ...plan.options.flatMap((one) => choicesIn(one.plan))];
    case 'group':
      return plan.fields.flatMap((one) => choicesIn(one.plan));
    case 'list':
      return choicesIn(plan.item);
    case 'pairs':
      return choicesIn(plan.value);
    case 'or_none':
      return choicesIn(plan.plan);
    default:
      return [];
  }
}

let held: Readonly<Record<string, unknown>> = {};
function show(schema: JsonSchema, begin: Readonly<Record<string, unknown>> = {}, errors = {}) {
  pages.SignIn = () => {
    const [value, setValue] = useState(begin);
    held = value;
    return (
      <SchemaForm
        plan={planOf(schema)}
        value={value}
        onChange={setValue}
        errors={errors}
        known={{ product_id: [{ value: mrfix, label: 'MrFix' }] }}
        onSubmit={() => {}}
      />
    );
  };
  return main.renderScreen('SignIn', { person: null });
}
afterEach(() => {
  delete pages.SignIn;
});
const object = (properties: Record<string, unknown>, required: readonly string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false }) as unknown as JsonSchema;

describe('the operations of the main app', () => {
  it('each have a form with every field of their input, and every choice is known again', async () => {
    let built = 0;
    const plans: { name: string; plan: FieldPlan }[] = [];
    for (const { name } of mainOperations) {
      const schema = await schemaOf(name);
      if (schema === null) continue;
      built += 1;
      const plan = planOf(schema);
      expect(['group', 'one_of'], name).toContain(plan.kind);
      expect(() => filledIn(schema, {}), name).not.toThrow();
      for (const one of choicesIn(plan))
        for (const [place, option] of one.options.entries())
          expect(optionOf(one, sampleOf(option.plan)), `${name}: ${option.name}`).toBe(place);
      plans.push({ name, plan });
    }
    expect(built).toBeGreaterThan(250);
    // They come with a press: the word of one of their choices is what a page says while it opens.
    pages.SignIn = () => {
      const [place, setPlace] = useState<number | null>(null);
      const here = place === null ? undefined : plans[place];
      return (
        <>
          <Button label="Next form" onPress={() => setPlace((place ?? -1) + 1)} />
          {here === undefined ? null : (
            <div key={here.name} data-testid="form">
              <SchemaForm
                plan={here.plan}
                value={sampleOf(here.plan) as Readonly<Record<string, unknown>>}
                onChange={() => {}}
                errors={{}}
                known={{}}
                onSubmit={() => {}}
              />
            </div>
          )}
        </>
      );
    };
    await main.renderScreen('SignIn', { person: null });
    for (const { name, plan } of plans) {
      fireEvent.click(page.getByText('Next form'));
      if (plan.kind !== 'group') continue;
      const text = page.getByTestId('form').textContent ?? '';
      for (const field of plan.fields) expect(text, `${name}.${field.name}`).toContain(labelOf(field.name));
    }
  }, 120_000);
});

describe('a form', () => {
  it('leaves out what is not given, and chooses a product by its name', async () => {
    const { user, settle } = await show(
      object(
        {
          product_id: { type: 'string', format: 'uuid' },
          title: { type: 'string' },
          count: { type: 'integer' },
        },
        ['product_id'],
      ),
    );
    await user.type(page.getByLabelText(/Title/), 'ab');
    await user.type(page.getByLabelText(/Count/), '12');
    expect(held).toEqual({ title: 'ab', count: 12 });
    await user.clear(page.getByLabelText(/Title/));
    expect(held).toEqual({ count: 12 });
    await user.selectOptions(page.getByRole('combobox', { name: /Product id/ }), 'MrFix');
    await settle();
    expect(held).toMatchObject({ product_id: mrfix });
  });

  it('adds and removes the rows of a list', async () => {
    const drawn = await show(object({ names: { type: 'array', items: { type: 'string' } } }));
    await drawn.press('Add Names');
    await drawn.user.type(page.getByLabelText('Names 1'), 'x');
    expect(held).toEqual({ names: ['x'] });
    await drawn.press('Remove Names 1');
    expect(held).toEqual({});
  });

  it('holds text that is not JSON yet, so that nothing is sent', async () => {
    const drawn = await show(object({ value: {} }));
    await drawn.user.type(page.getByLabelText(/Value/), '1');
    expect(held).toEqual({ value: 1 });
    await drawn.user.type(page.getByLabelText(/Value/), 'x');
    expect(hasUnread(held)).toBe(true);
    expect(page.getByText('This is not JSON yet.')).not.toBeNull();
  });

  it('tells none from not given', async () => {
    const drawn = await show(object({ note: { anyOf: [{ type: 'string' }, { type: 'null' }] } }));
    await drawn.press('Set Note to none');
    expect(held).toEqual({ note: null });
    await drawn.press('Give Note a value');
    expect(held).toEqual({});
  });

  it('asks which of several shapes, and keeps what tells them apart', async () => {
    const shape = (kind: string, name: string) =>
      object({ kind: { type: 'string', const: kind }, [name]: { type: 'string' } }, ['kind', name]);
    const { user, settle } = await show(
      object({ to: { oneOf: [shape('mail', 'address'), shape('phone', 'number')] } }),
    );
    await user.selectOptions(page.getByRole('combobox', { name: /Which To/ }), 'Phone');
    await settle();
    await user.type(page.getByLabelText('Number'), '1');
    expect(held).toEqual({ to: { kind: 'phone', number: '1' } });
  });

  it('puts what the contract says at its field', async () => {
    await show(object({ title: { type: 'string' } }, ['title']), {}, { title: 'Write a title.' });
    expect(page.getByText('Write a title.')).not.toBeNull();
  });
});

describe('what stands behind the form', () => {
  it('writes a moment where the person is, over the change of the clock too', () => {
    expect(momentOf('2027-01-12', '10:30', 'Europe/Berlin')).toBe('2027-01-12T09:30:00.000Z');
    expect(momentOf('2027-03-28', '12:00', 'Europe/Berlin')).toBe('2027-03-28T10:00:00.000Z');
    expect(momentOf('', '10:30', 'Europe/Berlin')).toBeUndefined();
    expect(dayAndTimeOf('2027-01-12T23:30:00.000Z', 'Europe/Berlin')).toEqual({
      day: '2027-01-13',
      time: '00:30',
    });
  });

  it('joins lists of words, and fills in what the page knows', () => {
    expect(planOf({ anyOf: [{ enum: ['a', 'b'] }, { const: 'c' }] } as unknown as JsonSchema)).toEqual({
      kind: 'choice',
      values: ['a', 'b', 'c'],
    });
    const schema = object({ product_id: { type: 'string' }, other_id: { type: 'string' } });
    expect(filledIn(schema, { product_id: 'p', lead_id: 'l' })).toEqual({ product_id: 'p' });
    expect(beginningOf(planOf(schema))).toEqual({});
    expect(changed({ a: 1, b: 2 }, 'a', undefined)).toEqual({ b: 2 });
  });
});
