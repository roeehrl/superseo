/** The command box: what it finds, and what running an operation from it does. 18b section 4.5. */
import { fixedId } from '@superseo/testing/ids';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { expectNoViolation, needsConfirm, ok, waits } from '../src/testing/index.ts';
import { main, mainAnswers, mrfix, registryAnswers } from './frames.tsx';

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
async function open(more: object = {}, name: 'Main' | 'ProductPlan' = 'Main') {
  const drawn = await main.renderScreen(name as 'Main', {
    framed: true,
    answers: { ...answers, ...more },
    ...(name === 'Main' ? {} : { params: { product: 'mrfix' } as never }),
  });
  fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true, metaKey: true });
  await drawn.settle();
  return {
    ...drawn,
    type: async (words: string) => {
      await drawn.user.type(within(box()).getByRole('searchbox'), words);
      await drawn.settle();
      await drawn.pass(200);
      await drawn.settle();
    },
    key: async (key: string, more = {}) => {
      fireEvent.keyDown(within(box()).getByRole('searchbox'), { key, ...more });
      await drawn.settle();
    },
  };
}
const options = () =>
  within(within(box()).getByRole('listbox'))
    .queryAllByRole('option')
    .map((one) => one.textContent ?? '');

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
    await user.clear(within(box()).getByRole('searchbox'));
    await type('zzzz');
    expect(within(box()).getByText('Nothing matches “zzzz”.')).not.toBeNull();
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
      await drawn.user.clear(within(box()).getByRole('searchbox'));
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
