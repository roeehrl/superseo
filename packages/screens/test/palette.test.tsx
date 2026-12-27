/** The command box: what it finds, and what running an operation from it does. 18b section 4.5. */
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { walkSchema } from '@superseo/api-contract/ops/walk';
import { mainOperations } from '@superseo/api-contract/registry';
import { fixedId } from '@superseo/testing/ids';
import { act, fireEvent, screen as page, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { contractOf } from '../src/define/app.ts';
import { madeResult } from '../src/palette/made.ts';
import { findScreens } from '../src/palette/search.ts';
import { expectNoViolation, needsConfirm, ok, waits } from '../src/testing/index.ts';
import { main, mainAnswers, mainApp, mrfix, registryAnswers } from './frames.tsx';

const names = [
  'fact.list',
  'fact.confirm',
  'fact.retire',
  'org.agents_pause',
  'org.data_delete',
  'org.delete',
  'org.get',
  'mcp.token_create',
  'notification.device_register',
  'event.webhook_save',
  'product.create',
];
let answers: typeof mainAnswers;
beforeAll(async () => {
  answers = {
    ...mainAnswers,
    ...(await registryAnswers(names)),
    'org.search': ok({ hits: [], counts: [], total: 0 }),
  };
});

const box = () => page.getByRole('dialog', { name: 'Search, or run any operation' });
const searchInput = () => within(box()).getByRole('combobox', { name: 'Search, or run any operation' });
async function open(
  more: object = {},
  name: 'Main' | 'ProductPlan' = 'Main',
  options: { tab?: Map<string, string>; onDevice?: Map<string, string> } = {},
) {
  const drawn = await main.renderScreen(name as 'Main', {
    ...options,
    framed: true,
    answers: { ...answers, ...more },
    ...(name === 'Main' ? {} : { params: { product: 'mrfix' } as never }),
  });
  fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true, metaKey: true });
  await drawn.settle();
  return {
    ...drawn,
    type: async (words: string) => {
      await drawn.user.type(searchInput(), words);
      await drawn.settle();
      await drawn.pass(200);
      await drawn.settle();
    },
    key: async (key: string, more = {}) => {
      fireEvent.keyDown(searchInput(), { key, ...more });
      await drawn.settle();
    },
  };
}
const options = () =>
  within(within(box()).getByRole('listbox'))
    .queryAllByRole('option')
    .map((one) => one.textContent ?? '');

/** The event is chosen from its list, or typed where the contract has no list of them. */
async function fillFirstEvent({ user, settle }: Awaited<ReturnType<typeof open>>) {
  const field = within(box()).getByLabelText('Events 1');
  if (field.tagName === 'SELECT') await user.selectOptions(field, 'fact.confirmed');
  else await user.type(field, 'fact.confirmed');
  await settle();
}

describe('the command box', () => {
  it('finds operations, screens and records at once', async () => {
    const lead = fixedId('lead', 'one');
    const drawn = await open({
      'org.search': ok({
        hits: [
          {
            kind: 'lead',
            id: lead,
            title: 'Fact Finders',
            detail: 'finders.example',
            state: 'new',
            product: null,
            changed_at: '2027-01-11T09:00:00.000Z',
            open: { screen: 'LeadDetail', params: { lead } },
          },
        ],
        counts: [{ kind: 'lead', count: 1 }],
        total: 1,
      }),
    });
    await drawn.type('fact');
    expect(options().some((one) => one.includes('fact.list'))).toBe(true);
    expect(options().at(-1)).toContain('Fact Finders');
    await drawn.user.click(within(box()).getByRole('option', { name: /Fact Finders/ }));
    await drawn.settle();
    expect(drawn.address()).toBe(`/leads/${lead}`);
    expect(page.queryByRole('dialog')).toBeNull();
  });

  it('has no violation, and says when nothing matches', async () => {
    const { type, container, user } = await open();
    await type('fact');
    await expectNoViolation(container);
    await user.clear(searchInput());
    await type('zzzz');
    expect(within(box()).getByText('Nothing matches “zzzz”.')).not.toBeNull();
  });

  it('links combobox input to active listbox option and ranks screen titles with spaces', async () => {
    const drawn = await open();
    await drawn.type('weekly review');
    const combo = searchInput();
    const list = within(box()).getByRole('listbox');
    expect(combo.getAttribute('aria-controls')).toBe(list.id);
    expect(combo.getAttribute('aria-expanded')).toBe('true');
    const first = within(list).getAllByRole('option')[0];
    expect(combo.getAttribute('aria-activedescendant')).toBe(first?.id);
    await drawn.key('ArrowDown');
    const activeId = combo.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    const found = findScreens({
      app: mainApp,
      manifest: [],
      locale: 'en',
      words: 'weekly review',
      known: {},
    });
    expect(found[0]?.title).toBe('Weekly review');
    const plan = findScreens({
      app: mainApp,
      manifest: [],
      locale: 'en',
      words: 'plan',
      known: {},
    }).find(({ screen }) => screen.name === 'ProductPlan');
    expect(plan).toMatchObject({ address: '/products', needsProduct: true });
  });

  it('opens a screen with Enter after the arrows', async () => {
    const drawn = await open();
    await drawn.type('weekly review');
    await drawn.key('Enter');
    expect(drawn.address()).toBe('/review');
  });

  it('runs a READ in the box and shows its answer', async () => {
    const drawn = await open();
    await drawn.type('org.get');
    await drawn.key('Enter');
    expect(within(box()).getAllByText('The answer').length).toBeGreaterThan(0);
    expect(box().textContent).toContain('Europe/Berlin');
  });

  it('says what is missing at its field and calls nothing', async () => {
    const drawn = await open();
    await drawn.type('fact.confirm');
    await drawn.press('Run');
    expect(drawn.api.callsOf('fact.confirm')).toEqual([]);
    expect(within(box()).getByLabelText('Fact id').getAttribute('aria-invalid')).toBe('true');
  });

  it('asks before a DANGER, with what would happen, and then does it', async () => {
    const drawn = await open({ 'org.agents_pause': needsConfirm('All agents stop.') });
    await drawn.type('org.agents_pause');
    await drawn.press('Run');
    expect(document.body.textContent).toContain('All agents stop.');
    drawn.api.answer({
      'org.agents_pause': ok({
        agents: { is_on: true, changed_by: null, changed_at: null },
        runs_stopped: 2,
      }),
    } as never);
    await drawn.press('Run org.agents_pause');
    expect(drawn.api.callsOf('org.agents_pause')).toMatchObject([{ confirm: false }, { confirm: true }]);
  });

  it('opens the request where a person decides on it', async () => {
    const id = fixedId('approval', 'sample');
    const drawn = await open({ 'org.data_delete': waits(id) });
    await drawn.type('org.data_delete');
    await drawn.user.selectOptions(within(box()).getByLabelText('Data class'), 'chats');
    await drawn.press('Run');
    expect(drawn.address()).toBe(`/approvals/${id}`);
  });

  it('does not run what is above the role, and says which role', async () => {
    const drawn = await open();
    await drawn.type('org.delete');
    await drawn.key('Enter');
    expect(drawn.api.callsOf('org.delete')).toEqual([]);
    expect(box().textContent).toMatch(/owner/i);
  });

  it('leads to the screen for what no agent may do, and for a secret', async () => {
    const drawn = await open();
    for (const name of ['mcp.token_create', 'notification.device_register']) {
      await drawn.user.clear(searchInput());
      await drawn.type(name);
      expect(within(box()).getByText('A person does this on its own screen.')).not.toBeNull();
      expect(within(box()).queryByRole('button', { name: /^Run/ })).toBeNull();
    }
  });

  it('fills in the product of the page', async () => {
    const drawn = await open({}, 'ProductPlan');
    await drawn.type('fact.list');
    expect(box().textContent).toContain(mrfix);
  });

  it('runs once for a key that is held, over the list, a field and the button', async () => {
    const fact = fixedId('fact', 'one');
    const drawn = await open({ 'fact.confirm': waits(fixedId('approval', 'sample')) });
    await drawn.type('fact.confirm');
    const field = within(box()).getByLabelText('Fact id');
    await drawn.user.type(field, fact);
    const run = within(box()).getByRole('button', { name: 'Run' });
    for (const on of [field, run, searchInput()]) {
      const held = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat: true,
        bubbles: true,
        cancelable: true,
      });
      fireEvent(on, held);
      expect(held.defaultPrevented).toBe(true);
    }
    await drawn.settle();
    expect(drawn.api.callsOf('fact.confirm')).toEqual([]);
    fireEvent.keyDown(field, { key: 'Enter' });
    await drawn.settle();
    fireEvent.keyDown(document.activeElement ?? field, { key: 'Enter', repeat: true });
    await drawn.settle();
    expect(drawn.api.callsOf('fact.confirm')).toHaveLength(1);
  });

  it('shows a value that is shown once, to be copied, and leads to what was made', async () => {
    const at = '2027-01-12T09:00:00.000Z';
    const webhook = {
      id: fixedId('webhook', 'one'),
      url: 'https://example.com/hook',
      events: ['fact.confirmed'],
      state: 'active' as const,
      signing_secret_set_at: at,
      failing_since: null,
      paused_at: null,
      left: null,
      last_ok_at: null,
      last_event_number: null,
      read_missed_after: 0,
      last_delivery: null,
      last_7_days: { tries: 0, arrived: 0 },
      made: { by: null, at },
      resumed: null,
    };
    const drawn = await open({
      'event.webhook_save': () => ({
        ...ok({ webhook, signing_secret: 'whsec-only-now' }),
        show: { result: { screen: 'Data', params: { part: 'webhooks' } } },
      }),
    });
    await drawn.type('event.webhook_save');
    await drawn.user.type(within(box()).getByLabelText('Url'), 'https://example.com/hook');
    await drawn.press('Add Events');
    await fillFirstEvent(drawn);
    await drawn.press('Run');
    expect(drawn.api.callsOf('event.webhook_save')).toHaveLength(1);
    expect(within(box()).getByText('This is shown once. Copy it now.')).not.toBeNull();
    expect(within(box()).getAllByText('whsec-only-now')).toHaveLength(1);
    expect(within(box()).getAllByRole('button', { name: 'Copy' }).length).toBeGreaterThan(0);
    await drawn.press('See where it shows');
    expect(drawn.address()).toBe('/settings/data?part=webhooks');
  });

  it('stays closed over a question that waits for an answer', async () => {
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: { ...answers, 'fact.confirm': needsConfirm('One fact is confirmed.') } as never,
    });
    const again = async () => {
      const key = new KeyboardEvent('keydown', {
        key: 'k',
        ctrlKey: true,
        metaKey: true,
        cancelable: true,
        bubbles: true,
      });
      fireEvent(document.body, key);
      await drawn.settle();
      expect(key.defaultPrevented).toBe(true);
    };
    await drawn.press('Confirm the fact');
    expect(page.getByRole('alertdialog')).not.toBeNull();
    await again();
    expect(page.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await drawn.settle();
    drawn.engine.holds.hold('dirty');
    await act(async () => drawn.engine.go('/leads'));
    await drawn.settle();
    expect(page.getByRole('alertdialog')).not.toBeNull();
    await again();
    expect(page.queryByRole('dialog')).toBeNull();
    await drawn.press('Stay here');
    await again();
    expect(box()).not.toBeNull();
  });

  it('has what was opened in the next tab of this browser too, until the person signs out', async () => {
    const onDevice = new Map<string, string>();
    const first = await open({}, 'Main', { onDevice });
    await first.type('weekly review');
    await first.key('Enter');
    first.unmount();
    first.engine.stop();
    const second = await open({}, 'Main', { onDevice });
    expect(options()[0]).toContain('Weekly review');
    await act(async () => void (await second.engine.session.signOut(false)));
    await second.settle();
    expect(onDevice.size).toBe(0);
  });

  it('keeps what was opened, on this device, and shows the call with its key', async () => {
    const drawn = await open();
    await drawn.type('weekly review');
    await drawn.key('Enter');
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true, metaKey: true });
    await drawn.settle();
    expect(options()[0]).toContain('Weekly review');
    await drawn.type('org.get');
    await drawn.key('Enter', { ctrlKey: true, metaKey: true });
    expect(page.getAllByText(/superseo_read/).length).toBeGreaterThan(0);
  });
});

it('shows what a contract shows once, for every operation that may run from the box', async () => {
  const once: string[] = [];
  for (const { name, agents } of mainOperations) {
    const contract = await contractOf(mainApp, name);
    if (!isBuiltContract(contract)) continue;
    const paths: (readonly string[])[] = [];
    walkSchema(contract.output, ({ path, tag }) => {
      if (tag?.kind === 'shown_once') paths.push(path);
    });
    for (const path of paths) {
      once.push(name);
      const data = [...path]
        .reverse()
        .reduce<unknown>((held, key) => (key === '[]' ? [held] : { [key]: held }), 'only-now');
      const { once: shown, rest } = madeResult(contract.output, data);
      expect(
        shown.map(({ text }) => text),
        `${name}, which ${agents === 'never' ? 'never' : 'may'} run here`,
      ).toEqual(['only-now']);
      expect(JSON.stringify(rest)).not.toContain('only-now');
    }
  }
  expect(once).toContain('event.webhook_save');
  expect(once).toContain('billing.portal_open');
});
