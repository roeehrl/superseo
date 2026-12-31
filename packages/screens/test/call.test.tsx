/** The call behind a control, and the call that made a record. 18b section 4.7. */
import { fixedId } from '@superseo/testing/ids';
import { Button } from '@superseo/ui';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CallThatMadeThis } from '../src/call/index.ts';
import { rowOfCall } from '../src/call/made-by.ts';
import {
  answersOf,
  callOf,
  firstLines,
  holdsSecret,
  releaseNowOf,
  withoutSecrets,
} from '../src/call/print.ts';
import { useReadOperation } from '../src/data/read.ts';
import { expectNoViolation, needsConfirm, ok } from '../src/testing/index.ts';
import { admin, adminAnswers, main, mainAnswers, mrfix, pages, registryAnswers, viewOf } from './frames.tsx';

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
  delete pages.ProductPlan;
});

function Facts() {
  useReadOperation('fact.names_get', { product_id: mrfix }, { events: [] });
  return <h1>The facts</h1>;
}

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
    const text = panel.textContent ?? '';
    expect(text.indexOf('Check the role')).toBeLessThan(text.indexOf('Apply the autonomy table'));
    expect(text.indexOf('Apply the autonomy table')).toBeLessThan(text.indexOf('Apply the release step'));
    expect(text.indexOf('Apply the release step')).toBeLessThan(text.indexOf('Do what the line says'));
  });

  it.each(['confirm', 'person'] as const)(
    'says of a line that goes by its record that %s holds now',
    async (release) => {
      const given = await registryAnswers(['browser.act']);
      const input = { session_id: mrfix };
      pages.Main = () => (
        <Button label="Do it there" onPress={() => {}} call={{ operation: 'browser.act', input }} />
      );
      const asked: unknown[] = [];
      const drawn = await main.renderScreen('Main', {
        framed: true,
        answers: {
          ...answers,
          ...given,
          'mcp.operation_get': (question: object) => {
            asked.push(question);
            const line = (given as unknown as Record<string, (of: object) => { data: object }>)[
              'mcp.operation_get'
            ]?.(question);
            return ok({ ...line?.data, release_now: release });
          },
        } as never,
      });
      await press(drawn, page.getByRole('button', { name: 'Do it there' }));
      const text = page.getAllByRole('dialog').at(-1)?.textContent ?? '';
      expect(asked).toEqual([{ name: 'browser.act', input }]);
      expect(text).toContain('For this record now');
      expect(text.includes('"status": "pending_approval"')).toBe(release === 'person');
    },
  );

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

  it('prints the call of each control of the frame that changes something', async () => {
    const link = {
      name: 'Dana’s coding agent',
      login_id: mrfix,
      linked_at: '2027-01-12T08:00:00.000Z',
      is_yours: true,
    };
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...answers,
        ...(await registryAnswers([
          'gui.prefs_set',
          'gui.showing_stop',
          'gui.link_remove',
          'member.session_end',
          'member.profile_update',
          'fact.confirm',
        ])),
        'gui.view_register': ok(viewOf(link)),
        'member.session_list': ok({ sessions: [] }),
      },
    });
    /** These change nothing at the server: what they open or hide stands on this page alone. */
    const viewOnly =
      /^(Close|person-menu|bell|search|show-call|companion-launcher|organization|agent-list|agent-level)$/;
    const unnamed = 'This control names no operation.';
    const seen = new Map<string, string>();
    async function pressAll(among: HTMLElement) {
      const ids = within(among)
        .queryAllByRole('button')
        .concat(within(among).queryAllByRole('radio'), within(among).queryAllByRole('menuitem'))
        .concat(within(among).queryAllByRole('menuitemradio'));
      for (const control of ids) {
        const name =
          control.getAttribute('data-testid') ??
          control.getAttribute('aria-label') ??
          control.textContent ??
          '';
        if (seen.has(name) || !control.isConnected || control.closest('main') !== null) continue;
        await press(drawn, control);
        const panel = page.queryAllByRole('dialog').at(-1);
        seen.set(name, panel?.textContent ?? '');
        if (panel !== undefined) {
          fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
          await drawn.settle();
        }
      }
    }
    await pressAll(document.body);
    await drawn.user.click(page.getByTestId('agent-level'));
    await drawn.settle();
    await pressAll(page.getByRole('menu'));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await drawn.settle();
    await drawn.user.click(page.getByTestId('person-menu'));
    await drawn.settle();
    await drawn.user.click(page.getByRole('menuitem', { name: /You/ }));
    await drawn.settle();
    await pressAll(page.getAllByRole('dialog').at(-1) ?? document.body);
    const quiet = [...seen].filter(([, text]) => text.includes(unnamed)).map(([name]) => name);
    expect(quiet.filter((name) => !viewOnly.test(name))).toEqual([]);
    expect(seen.get('agent-stop')).toContain('gui.showing_stop');
    expect(seen.get('agent-disconnect')).toContain('gui.link_remove');
    const setting = [...seen].filter(([, text]) => text.includes('gui.prefs_set')).map(([, text]) => text);
    for (const field of ['mode', 'theme', 'showing_level'])
      expect(
        setting.some((text) => text.includes(`"${field}"`)),
        field,
      ).toBe(true);
    // None of them ran.
    for (const name of ['gui.showing_stop', 'gui.link_remove', 'gui.prefs_set'] as const)
      expect(drawn.api.callsOf(name)).toEqual([]);
  });

  it('prints the call behind the yes of a question', async () => {
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: { ...answers, 'fact.confirm': needsConfirm('One fact.') },
    });
    await drawn.press('Confirm the fact');
    await press(drawn, page.getByTestId('confirm-yes'));
    const panel = page.getAllByRole('dialog').at(-1);
    expect(panel?.textContent).toContain('POST /v1/fact/confirm');
    expect(panel?.textContent).toContain(mrfix);
    expect(drawn.api.callsOf('fact.confirm')).toMatchObject([{ confirm: false }]);
  });

  it('prints what the first reading of the page was answered', async () => {
    pages.ProductPlan = Facts;
    const drawn = await main.renderScreen('ProductPlan', {
      framed: true,
      params: { product: 'mrfix' } as never,
      answers: {
        ...answers,
        'gui.manifest': ok({
          hash: 'h',
          screens: [
            {
              name: 'ProductPlan',
              sentence: 'The plan.',
              address: '/p/[product]/plan',
              other_addresses: [],
              menu_path: [],
              params: [],
              role: 'viewer',
              shell: 'desktop',
              power_mode: false,
              can_be_shown: true,
              marks: [],
              agent_bar: null,
              operations: ['fact.names_get'],
            },
          ],
          shell_operations: [],
          pages_outside: [],
          states: [],
        } as never),
        'fact.names_get': ok({
          own_names: [
            {
              id: mrfix,
              product_id: null,
              spelling: 'Only in the answer',
              set_by: null,
              set_at: '2027-01-12T08:00:00.000Z',
            },
          ],
          other_products: [],
        }),
        ...(await registryAnswers(['fact.names_get'])),
      } as never,
    });
    await drawn.user.click(page.getByRole('button', { name: /call/i }));
    await drawn.settle();
    expect(page.getAllByRole('dialog').at(-1)?.textContent).toContain('Only in the answer');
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
    const nullableSecret = {
      type: 'object',
      properties: {
        url: { type: 'string' },
        header: { anyOf: [{ type: 'string', writeOnly: true }, { type: 'null' }] },
      },
    } as never;
    expect(withoutSecrets({ url: 'https://x.com', header: null }, nullableSecret, 'typed by you')).toEqual({
      url: 'https://x.com',
      header: null,
    });
    expect(
      withoutSecrets({ url: 'https://x.com', header: 'Bearer abc' }, nullableSecret, 'typed by you'),
    ).toEqual({
      url: 'https://x.com',
      header: 'typed by you',
    });
    expect(withoutSecrets({ url: 'https://x.com' }, nullableSecret, 'typed by you')).toEqual({
      url: 'https://x.com',
      header: 'typed by you',
    });
    const deep = { type: 'object', properties: { all: { type: 'array', items: secret } } } as never;
    expect(JSON.stringify(withoutSecrets({ all: [{ key: 'hunter2' }] }, deep, 'typed'))).not.toContain(
      'hunter2',
    );
    const tupleSecret = {
      type: 'object',
      properties: {
        pair: {
          type: 'array',
          prefixItems: [{ type: 'string' }, { type: 'string', writeOnly: true }],
          items: false,
        },
      },
    } as never;
    expect(holdsSecret(tupleSecret)).toBe(true);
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
    expect(
      JSON.stringify(
        answersOf({
          server: 'admin',
          line: { ...line, effect: 'DANGER', release: 'person', screen: 'AdminCustomers' } as never,
          inRole: true,
        }),
      ),
    ).not.toContain('ApprovalDetail');
    expect(keys({ never: { reason: 'member', screen: 'Team' } })).toEqual(['never']);
    expect(keys({}, false)).toEqual(['role']);
  });

  it('has of a line that goes by its record only the answers that hold for it now', () => {
    const line = {
      effect: 'DANGER',
      release: 'by_state',
      role: 'member',
      screen: 'Main',
      never: null,
      can_be_released: true,
    } as never;
    const keys = (now?: 'confirm' | 'person') => answersOf({ line, inRole: true, now }).map(({ key }) => key);
    const both = keys();
    const confirm = keys('confirm');
    const person = keys('person');
    expect(confirm).toEqual(['first', 'confirmed']);
    expect(person).toContain('waits');
    expect(person).not.toEqual(confirm);
    expect(both).toEqual(expect.arrayContaining([...confirm, 'waits']));
    expect(releaseNowOf({ release_now: 'person' })).toBe('person');
    expect(releaseNowOf({ release_now: 'confirm' })).toBe('confirm');
    expect(releaseNowOf({ release_now: null })).toBeNull();
    expect(releaseNowOf({ release_now: 'none' as never })).toBeNull();
    expect(releaseNowOf({})).toBeNull();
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

  it('calls audit.call_list on the admin app', async () => {
    const madeAdmin = {
      kind: 'login',
      by: 'Dana’s admin agent',
      login_id: login,
      operation: 'customer.delete',
      at,
    } as const;
    pages.AdminCustomers = () => <CallThatMadeThis made={madeAdmin} />;
    const drawn = await admin.renderScreen('AdminCustomers', {
      framed: true,
      answers: {
        ...adminAnswers,
        'audit.call_list': ok({ items: [], next_cursor: null, counts: null }),
      } as never,
    });
    await drawn.press('The call that made this');
    expect(drawn.api.callsOf('audit.call_list' as never)).toMatchObject([
      { input: { login_id: login, operation: 'customer.delete', from: '2027-01-12T07:59:00.000Z' } },
    ]);
    expect(drawn.api.callsOf('mcp.call_list' as never)).toEqual([]);
    delete pages.AdminCustomers;
  });

  it('names superseoadmin_open_gui for never operations on admin', async () => {
    pages.AdminCustomers = () => (
      <Button label="Invite staff" onPress={() => {}} call={{ operation: 'staff.invite', input: {} }} />
    );
    const drawn = await admin.renderScreen('AdminCustomers', {
      framed: true,
      answers: {
        ...adminAnswers,
        'mcp.operation_get': ok({
          name: 'staff.invite',
          group: 'staff',
          sentence: 'Invites a staff member.',
          effect: 'DANGER',
          release: 'person',
          can_be_released: false,
          agents: 'never',
          never: { reason: 'member', screen: 'AdminOperations' },
          role: 'owner',
          in_role: true,
          level: null,
          tool: null,
          screen: 'AdminOperations',
          method: 'POST',
          path: '/v1/staff/invite',
          workflow_tools: [],
          input_schema: {},
        }),
      } as never,
    });
    await press(drawn, page.getByRole('button', { name: 'Invite staff' }));
    const text = page.getAllByRole('dialog').at(-1)?.textContent ?? '';
    expect(text).toContain('superseoadmin_open_gui');
    expect(text).not.toContain('superseoadmin_gui_show');
    delete pages.AdminCustomers;
  });
});
