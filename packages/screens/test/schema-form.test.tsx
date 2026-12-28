/** A form for any operation, from the schema of its input. 18b section 4.5. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mainOperations } from '@superseo/api-contract/registry';
import { Button } from '@superseo/ui';
import { fireEvent, screen as page, within } from '@testing-library/react';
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

/** What `pnpm --filter @superseo/api generate` wrote: the operations that nobody has built. */
const unbuilt = JSON.parse(
  readFileSync(join(process.cwd(), '../../services/api/src/routes/unbuilt.generated.json'), 'utf8'),
) as { readonly main: readonly string[] };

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

function Held({ plan }: { plan: FieldPlan }) {
  const [value, setValue] = useState(sampleOf(plan) as Readonly<Record<string, unknown>>);
  return (
    <SchemaForm plan={plan} value={value} onChange={setValue} errors={{}} known={{}} onSubmit={() => {}} />
  );
}

/** The one choice that a form of this test was made for. */
function choiceAlone(plan: FieldPlan): Extract<FieldPlan, { kind: 'one_of' }> | null {
  const [first] = plan.kind === 'group' ? plan.fields : [];
  return first?.name === 'which' && first.plan.kind === 'one_of' ? first.plan : null;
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
        page={{ product_id: mrfix }}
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
    const skipped: string[] = [];
    const plans: { name: string; plan: FieldPlan }[] = [];
    for (const { name } of mainOperations) {
      const schema = await schemaOf(name);
      if (schema === null) {
        skipped.push(name);
        continue;
      }
      const plan = planOf(schema);
      expect(['group', 'one_of'], name).toContain(plan.kind);
      expect(() => filledIn(schema, {}), name).not.toThrow();
      for (const one of choicesIn(plan))
        for (const [place, option] of one.options.entries())
          expect(optionOf(one, sampleOf(option.plan)), `${name}: ${option.name}`).toBe(place);
      plans.push({ name, plan });
      for (const [place, one] of choicesIn(plan).entries())
        plans.push({
          name: `${name}, choice ${place + 1}`,
          plan: one === plan ? one : { kind: 'group', fields: [{ name: 'which', plan: one, needed: true }] },
        });
    }
    // Exactly those without a contract: a group that this page cannot read is never passed over.
    expect(skipped.sort()).toEqual([...unbuilt.main].sort());
    // They come with a press: the word of one of their choices is what a page says while it opens.
    pages.SignIn = () => {
      const [place, setPlace] = useState<number | null>(null);
      const here = place === null ? undefined : plans[place];
      return (
        <>
          <Button label="Next form" onPress={() => setPlace((place ?? -1) + 1)} />
          {here === undefined ? null : (
            <div key={here.name} data-testid="form">
              <Held plan={here.plan} />
            </div>
          )}
        </>
      );
    };
    await main.renderScreen('SignIn', { person: null });
    let chosen = 0;
    for (const { name, plan } of plans) {
      fireEvent.click(page.getByText('Next form'));
      const form = page.getByTestId('form');
      const choice = plan.kind === 'one_of' ? plan : choiceAlone(plan);
      if (choice === null) {
        if (plan.kind !== 'group') throw new Error(`${name} has a form of no known kind`);
        for (const field of plan.fields)
          expect(form.textContent, `${name}.${field.name}`).toContain(labelOf(field.name));
        continue;
      }
      chosen += 1;
      const [which] = within(form).getAllByRole('combobox');
      if (which === undefined) throw new Error(`${name} asks for no shape`);
      for (const [place, option] of choice.options.entries()) {
        fireEvent.change(which, { target: { value: String(place) } });
        if (option.plan.kind !== 'group') continue;
        for (const { name: field, plan: of } of option.plan.fields)
          if (of.kind !== 'fixed')
            expect(form.textContent, `${name}, ${option.name}: ${field}`).toContain(labelOf(field));
      }
    }
    expect(chosen).toBeGreaterThan(0);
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

  it('bounds a fixed-length tuple list and guides the person', async () => {
    const drawn = await show(
      object(
        {
          versions: {
            type: 'array',
            prefixItems: [{ type: 'integer' }, { type: 'integer' }],
            items: false,
          },
        },
        ['versions'],
      ),
    );
    expect(page.getByText('Needs exactly 2 items.')).not.toBeNull();
    const add = page.getByRole('button', { name: 'Add Versions' });
    expect(add.getAttribute('aria-disabled')).not.toBe('true');
    await drawn.press('Add Versions');
    await drawn.press('Add Versions');
    expect(page.getByRole('button', { name: 'Add Versions' }).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByRole('button', { name: 'Remove Versions 1' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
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

  it('fills in what the page knows in the shape that is chosen, whole or in part', async () => {
    const shape = (kind: string, properties: Record<string, unknown>) =>
      object({ kind: { type: 'string', const: kind }, ...properties }, ['kind']);
    const product = { product_id: { type: 'string', format: 'uuid' } };
    const either = { oneOf: [shape('all', { why: { type: 'string' } }), shape('product', product)] };
    const whole = await show(either as unknown as JsonSchema);
    await whole.user.selectOptions(page.getByRole('combobox', { name: /Which/ }), 'Product');
    await whole.settle();
    expect(held).toEqual({ kind: 'product', product_id: mrfix });
    whole.unmount();
    const { user, settle } = await show(object({ of: either }));
    await user.selectOptions(page.getByRole('combobox', { name: /Which Of/ }), 'Product');
    await settle();
    expect(held).toEqual({ of: { kind: 'product', product_id: mrfix } });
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
    expect(planOf({ anyOf: [{ type: 'null' }] } as unknown as JsonSchema)).toEqual({
      kind: 'fixed',
      value: null,
    });
    const schema = object({ product_id: { type: 'string' }, other_id: { type: 'string' } });
    expect(filledIn(schema, { product_id: 'p', lead_id: 'l' })).toEqual({ product_id: 'p' });
    expect(beginningOf(planOf(schema))).toEqual({});
    expect(changed({ a: 1, b: 2 }, 'a', undefined)).toEqual({ b: 2 });
  });
});
