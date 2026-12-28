/** Every operation of both servers has a form in the command box that gives back what its contract takes. 18b 4.5. */
import { fieldTag } from '@superseo/api-contract/ops';
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { walkSchema } from '@superseo/api-contract/ops/walk';
import { adminOperations, mainOperations, type OperationEntry } from '@superseo/api-contract/registry';
import { Button } from '@superseo/ui';
import { fireEvent, screen as page } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { holdsSecret, withoutSecrets } from '../src/call/print.ts';
import { type AppDefinition, contractOf } from '../src/define/app.ts';
import { estimateFor } from '../src/palette/estimate.tsx';
import { type FieldPlan, filledIn, planOf, SchemaForm } from '../src/palette/index.ts';
import { addressNear } from '../src/palette/search.ts';
import { admin, adminApp, main, mainApp, pages } from './frames.tsx';
import { fill, type Input, inputsOf, ownInputs, schemaIn, shapesOf } from './palette-inputs.ts';

const servers = [
  ['main', mainApp, main, mainOperations],
  ['admin', adminApp, admin, adminOperations],
] as const;

/** Where a person does it is no page that this app can open: another server's, a tool on the server, or the bar. */
const barOnly = [
  'gui.view_register',
  'gui.view_state_put',
  'gui.view_result_post',
  'gui.showing_stop',
  'gui.showing_resume',
];
const noPage = {
  main: ['sample.verdict_set', 'mcp.login_approve', 'mcp.login_refuse', ...barOnly],
  admin: [
    'staff.invite',
    'staff.role_set',
    'staff.remove',
    'mcp.login_approve',
    'mcp.login_refuse',
    ...barOnly,
  ],
} as const;

interface Form {
  readonly name: string;
  readonly plan: FieldPlan;
  readonly begin: Input;
  readonly wanted: Input;
  /** Null for an input that is there for its fields alone: a rule of the contract may be against all of them at once. */
  readonly contract: z.ZodType | null;
}

async function inputOf(app: AppDefinition, name: string): Promise<z.ZodType> {
  const contract = await contractOf(app, name);
  if (!isBuiltContract(contract)) throw new Error(`${name} has no contract`);
  return contract.input;
}

afterEach(() => {
  delete pages.SignIn;
});

describe.each(servers)('on the %s server', (server, app, tests, operations) => {
  it('each form gives back what a person fills in, and the contract takes it', async () => {
    const forms: Form[] = [];
    const [untold, elsewhere]: [string[], string[]] = [[], []];
    for (const { name } of operations) {
      const contract = await inputOf(app, name);
      const schema = schemaIn(contract);
      // Nobody types a secret into the box: the next test follows those to their screen.
      if (holdsSecret(schema)) {
        elsewhere.push(name);
        continue;
      }
      const taken = inputsOf(schema, contract, ownInputs[server][name]);
      if (taken.length === 0) untold.push(name);
      const form = { name, plan: planOf(schema), begin: filledIn(schema, {}) };
      for (const wanted of taken) forms.push({ ...form, wanted, contract });
      for (const wanted of shapesOf(schema)) forms.push({ ...form, wanted, contract: null });
    }
    expect(untold, 'give an input of these in ownInputs').toEqual([]);
    expect(new Set(forms.map(({ name }) => name)).size + elsewhere.length).toBe(operations.length);

    let held: Input = {};
    const One = ({ form }: { form: Form }) => {
      const [value, setValue] = useState(form.begin);
      held = value;
      return (
        <fieldset data-testid="form">
          <SchemaForm
            plan={form.plan}
            value={value}
            onChange={setValue}
            errors={{}}
            known={{}}
            onSubmit={() => {}}
          />
        </fieldset>
      );
    };
    pages.SignIn = () => {
      const [place, setPlace] = useState(-1);
      const here = forms[place];
      return (
        <>
          <Button label="Next form" onPress={() => setPlace(place + 1)} />
          {here === undefined ? null : <One key={place} form={here} />}
        </>
      );
    };
    const drawn = await (tests as typeof main).renderScreen('SignIn', { person: null });
    const zone = drawn.platform.device.timeZone;
    for (const { name, plan, wanted, contract } of forms) {
      fireEvent.click(page.getByText('Next form'));
      fill(page.getByTestId('form'), plan, '', wanted, zone);
      expect(held, name).toEqual(wanted);
      if (contract !== null) expect(contract.safeParse(held).error?.issues, name).toBeUndefined();
    }
  }, 300_000);

  it('what does not run in the box opens a page of this app, but for what the page calls by itself', async () => {
    const lost: string[] = [];
    for (const line of operations as readonly OperationEntry[]) {
      const isSecret = holdsSecret(schemaIn(await inputOf(app, line.name)));
      if (line.agents !== 'never' && !isSecret) continue;
      const screen = line.agents === 'never' ? line.never.screen : line.screen;
      if (addressNear(app, screen, {}) === null) lost.push(line.name);
    }
    expect(lost).toEqual(noPage[server]);
  });

  it('no printed call holds a secret, in whatever shape it was typed', async () => {
    const checked: string[] = [];
    for (const { name } of operations) {
      const schema = schemaIn(await inputOf(app, name));
      if (!holdsSecret(schema)) continue;
      checked.push(name);
      const typed = shapesOf(schema, 'hunter2').filter((one) => JSON.stringify(one).includes('hunter2'));
      expect(typed.length, name).toBeGreaterThan(0);
      for (const input of typed) {
        const printed = JSON.stringify(withoutSecrets(input, schema, 'typed by you'));
        expect(printed, name).not.toContain('hunter2');
        expect(printed, name).toContain('typed by you');
      }
    }
    expect(checked.length).toBeGreaterThan(0);
  });

  it('no reading answers a secret, or a value that is shown once: the panel prints what a page read', async () => {
    for (const { name, effect } of operations) {
      if (effect !== 'READ') continue;
      const contract = await contractOf(app, name);
      if (!isBuiltContract(contract)) throw new Error(name);
      walkSchema(contract.output, ({ schema, path }) =>
        expect(['secret', 'shown_once'], `${name} ${path.join('.')}`).not.toContain(fieldTag(schema)?.kind),
      );
    }
  });

  it('a cost is asked for only where a reading of the group takes the same fields', async () => {
    const found: string[] = [];
    for (const { name } of operations) {
      const estimate = await estimateFor(app, name);
      if (estimate !== null) found.push(`${name} by ${estimate}`);
    }
    expect(found).toEqual(server === 'main' ? ['sample.run by sample.estimate'] : []);
  });
});
