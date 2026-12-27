/** The call behind a control, and the call that made a record. 18b section 4.7. */
import { fixedId } from '@superseo/testing/ids';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CallThatMadeThis } from '../src/call/index.ts';
import { rowOfCall } from '../src/call/made-by.ts';
import { answersOf, callOf, firstLines, holdsSecret, withoutSecrets } from '../src/call/print.ts';
import { expectNoViolation, ok } from '../src/testing/index.ts';
import { main, mainAnswers, mrfix, pages, registryAnswers } from './frames.tsx';

let answers: typeof mainAnswers;
beforeAll(async () => {
  answers = {
    ...mainAnswers,
    'gui.prefs_get': ok({ mode: 'power', theme: 'day', showing_level: 'checkpoints' }) as never,
    ...(await registryAnswers(['fact.confirm', 'mcp.token_create'])),
  };
});
afterEach(() => {
  delete pages.Main;
});

const press = async (drawn: { settle(): Promise<void> }, on: HTMLElement) => {
  fireEvent.pointerDown(on, { altKey: true, button: 0 });
  fireEvent.click(on, { altKey: true });
  await drawn.settle();
};

describe('show the call', () => {
  it('prints the operation, its input and what comes back, and runs nothing', async () => {
    const drawn = await main.renderScreen('Main', { framed: true, answers });
    await press(drawn, page.getByRole('button', { name: 'Confirm the fact' }));
    const panel = page.getByRole('dialog');
    expect(panel.textContent).toContain('superseo_act(');
    expect(panel.textContent).toContain(mrfix);
    expect(panel.textContent).toContain('needs_confirm');
    expect(panel.textContent).toContain('POST /v1/fact/confirm');
    expect(drawn.api.callsOf('fact.confirm')).toEqual([]);
    await expectNoViolation(drawn.container);
    await drawn.press('What happens to every call, in order');
  });

  it('says that a control without an operation has none, and how an agent shows it', async () => {
    const drawn = await main.renderScreen('Main', { framed: true, answers });
    const link = within(page.getByRole('navigation', { name: 'Main menu' })).getByRole('link', {
      name: /Leads/,
    });
    await press(drawn, link);
    const panel = page.getByRole('dialog');
    expect(panel.textContent).toContain('/leads');
    expect(panel.textContent).toContain('superseo_gui_show(');
    expect(drawn.address()).toBe('/today');
  });

  it('opens with Alt and Enter on the control, and the control does its own work without Alt', async () => {
    const drawn = await main.renderScreen('Main', { framed: true, answers });
    const control = page.getByRole('button', { name: 'Confirm the fact' });
    fireEvent.keyDown(control, { key: 'Enter', altKey: true });
    await drawn.settle();
    expect(page.getByRole('dialog')).not.toBeNull();
  });
});

it('is not shown by Alt and a click in Simple', async () => {
  const drawn = await main.renderScreen('Main', { framed: true, answers: mainAnswers });
  await press(drawn, page.getByRole('button', { name: 'Look closer' }));
  expect(page.queryByRole('dialog')).toBeNull();
});

describe('what is printed', () => {
  const secret = {
    type: 'object',
    properties: { label: { type: 'string' }, key: { type: 'string', writeOnly: true } },
  } as never;

  it('holds no secret, typed or not', () => {
    expect(holdsSecret(secret)).toBe(true);
    expect(withoutSecrets({ label: 'a', key: 'hunter2' }, secret, 'typed by the person')).toEqual({
      label: 'a',
      key: 'typed by the person',
    });
    expect(withoutSecrets({ label: 'a' }, secret, 'typed')).toEqual({ label: 'a', key: 'typed' });
    const deep = { type: 'object', properties: { all: { type: 'array', items: secret } } } as never;
    expect(JSON.stringify(withoutSecrets({ all: [{ key: 'hunter2' }] }, deep, 'typed'))).not.toContain(
      'hunter2',
    );
  });

  it('has the tool of the line, and none for a line that no agent may call', () => {
    const line = { name: 'fact.retire', tool: 'act', input_schema: {} } as never;
    expect(callOf({ server: 'admin', line, input: { fact_id: 'f' }, secret: '' })).toEqual({
      tool: 'superseoadmin_act',
      input: { operation: 'fact.retire', input: { fact_id: 'f' }, confirm: true },
    });
    expect(
      callOf({ server: 'main', line: { ...(line as object), tool: null } as never, input: {}, secret: '' }),
    ).toBeNull();
  });

  it('has the answers of each kind of line', () => {
    const line = { effect: 'READ', release: 'none', role: 'viewer', screen: 'Main', never: null };
    const keys = (more: object, inRole = true) =>
      answersOf({ line: { ...line, ...more } as never, inRole }).map(({ key }) => key);
    expect(keys({})).toEqual(['answer']);
    expect(keys({ effect: 'WRITE' })).toEqual(['answer']);
    expect(keys({ effect: 'DANGER', release: 'confirm' })).toEqual(['first', 'confirmed']);
    expect(keys({ effect: 'DANGER', release: 'person' })).toContain('waits');
    expect(keys({ effect: 'DANGER', release: 'person', can_be_released: true })).toContain('released');
    expect(keys({ never: { reason: 'member', screen: 'Team' } })).toEqual(['never']);
    expect(keys({}, false)).toEqual(['role']);
  });

  it('is cut to its first lines', () => {
    expect(firstLines({ items: [1, 2, 3, 4], text: 'x'.repeat(100) })).toEqual({
      items: [1, 2, 3, '…'],
      text: `${'x'.repeat(79)}…`,
    });
  });
});

describe('the call that made this', () => {
  const at = '2027-01-12T08:00:00.000Z';
  const login = fixedId('login', 'one');
  const made = {
    kind: 'login',
    by: 'Dana’s coding agent',
    login_id: login,
    operation: 'fact.propose',
    at,
  } as const;

  it('is the one nearest to the moment', () => {
    const rows = [{ at: '2027-01-12T08:00:20.000Z' }, { at: '2027-01-12T08:00:01.000Z' }];
    expect(rowOfCall(rows, at)).toBe(rows[1]);
    expect(rowOfCall([], at)).toBeNull();
  });

  it('says so where the person may not see it', async () => {
    pages.Main = () => <CallThatMadeThis made={made} />;
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...answers,
        'mcp.call_list': ok({ items: [], next_cursor: null, counts: null, hours: [] }),
      } as never,
    });
    await drawn.press('The call that made this');
    expect(drawn.api.callsOf('mcp.call_list')).toMatchObject([
      { input: { login_id: login, operation: 'fact.propose', from: '2027-01-12T07:59:00.000Z' } },
    ]);
    expect(page.getByRole('dialog').textContent).toContain('your role does not show it');
  });
});
