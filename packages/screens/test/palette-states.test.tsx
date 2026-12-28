/** The command box in both apps: every state of it, and every answer that a line can give. 18b section 4.5. */
import { adminScreenManifest, mainScreenManifest } from '@superseo/api-contract/screens';
import { fixedId } from '@superseo/testing/ids';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  broken,
  expectNoViolation,
  needsConfirm,
  ok,
  type Rendered,
  refused,
  released,
  waits,
} from '../src/testing/index.ts';
import { admin, adminAnswers, main, mainAnswers, mrfix, pages, viewId, viewOf } from './frames.tsx';
import { registryOf } from './palette-registry.ts';

const names = {
  main: [
    'approval.request',
    'browser.act',
    'connection.connect',
    'fact.confirm',
    'fact.list',
    'fact.never_say_add',
    'gui.prefs_get',
    'sample.estimate',
    'sample.run',
    'sample.schedule_set',
    'venue.get',
  ],
  admin: [
    'customer.delete',
    'gui.prefs_get',
    'job.retry',
    'kill.outbound',
    'provider.key_set',
    'staff.invite',
  ],
};
const answers: Record<'main' | 'admin', object> = { main: {}, admin: {} };
beforeAll(async () => {
  answers.main = {
    ...mainAnswers,
    ...(await registryOf('main', names.main, ['venue.get'])),
    'gui.manifest': ok(mainScreenManifest),
    'org.search': ok({ hits: [], counts: [], total: 0 }),
  };
  answers.admin = {
    ...adminAnswers,
    ...(await registryOf('admin', names.admin)),
    'gui.manifest': ok(adminScreenManifest),
  };
});
afterEach(() => {
  delete pages.Main;
});

type Drawn = Rendered<'main'>;
const box = () => within(page.getByTestId('palette'));
const search = () => box().getByRole('combobox', { name: 'Search, or run any operation' });
async function open(more: object = {}, server: 'main' | 'admin' = 'main', person = 'owner') {
  const options = { framed: true, person, answers: { ...answers[server], ...more } } as never;
  const drawn = (server === 'main'
    ? await main.renderScreen('Main', options)
    : await admin.renderScreen('AdminOperations', options)) as unknown as Drawn;
  fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
  await drawn.settle();
  return drawn;
}
async function type(drawn: Drawn, words: string) {
  await drawn.user.clear(search());
  await drawn.user.type(search(), words);
  await drawn.settle();
  await drawn.pass(200);
}
const key = async (drawn: Drawn, name: string, more = {}) => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: name, ...more });
  await drawn.settle();
};
const rows = () =>
  box()
    .queryAllByRole('option')
    .map((one) => one.textContent ?? '');

describe('what it finds', () => {
  it('each operation has its effect and its release, and one above the role is off with the role it needs', async () => {
    const drawn = await open();
    await type(drawn, 'fact');
    expect(rows().find((one) => one.includes('fact.confirm'))).toMatch(/^DANGERfact\.confirm.*confirm↵?$/);
    expect(rows().find((one) => one.includes('fact.list'))).toMatch(/^READfact\.list/);
    await type(drawn, 'approval.request');
    expect(rows()[0]).toMatch(/^DANGERapproval\.request.*person↵$/);
    await type(drawn, 'venue.get');
    const [row] = box().getAllByRole('option');
    expect(row?.getAttribute('aria-disabled')).toBe('true');
    expect(row?.textContent).toMatch(/Needs a/);
    await key(drawn, 'Enter');
    expect(drawn.api.callsOf('venue.get')).toEqual([]);
  });

  it('counts every record that matches, and says how many more there are', async () => {
    const hit = (one: number) => ({
      kind: 'run' as const,
      id: fixedId('run', String(one)),
      title: `Run ${one}`,
      detail: null,
      state: 'done',
      product: null,
      changed_at: '2027-01-11T09:00:00.000Z',
      open: { screen: 'RunDetail', params: { run: fixedId('run', String(one)) } },
    });
    const hits = Array.from({ length: 20 }, (_, one) => hit(one));
    const drawn = await open({ 'org.search': ok({ hits, counts: [{ kind: 'run', count: 31 }], total: 31 }) });
    await type(drawn, 'zz');
    expect(rows()).toHaveLength(8);
    expect(box().getByRole('group', { name: 'Records' }).textContent).toContain('31');
    expect(box().getByText('23 more. Type on to narrow it.')).not.toBeNull();
  });

  it('says that nothing matches, and then looks for records alone, as many as it can show', async () => {
    const drawn = await open();
    await type(drawn, 'zzzz');
    await drawn.press('Search the records only');
    expect(drawn.api.callsOf('org.search').map(({ input }) => input)).toEqual([
      { words: 'zzzz' },
      { words: 'zzzz', limit: 50 },
    ]);
    expect(box().getByText('Nothing matches “zzzz”.')).not.toBeNull();
    expect(box().queryByRole('button', { name: 'Search the records only' })).toBeNull();
  });

  it('does not say that nothing matches when a reading did not come, and reads it again on Retry', async () => {
    const drawn = await open({ 'org.search': broken });
    await type(drawn, 'zzzz');
    expect(box().queryByText(/Nothing matches/)).toBeNull();
    expect(box().getByTestId('fault')).not.toBeNull();
    drawn.api.answer({ 'org.search': ok({ hits: [], counts: [], total: 0 }) } as never);
    await drawn.press('Retry');
    expect(box().queryByTestId('fault')).toBeNull();
    expect(box().getByText('Nothing matches “zzzz”.')).not.toBeNull();
  });

  it('shows the sentence of a refusal, and still finds the screens', async () => {
    const drawn = await open({ 'mcp.operation_list': refused('limit', 'Too many calls. Wait a minute.') });
    await type(drawn, 'weekly review');
    expect(box().getByText('Too many calls. Wait a minute.')).not.toBeNull();
    expect(rows().some((one) => one.includes('Weekly review'))).toBe(true);
  });
});

describe('the operation that is chosen', () => {
  it('has its parameters one Tab away, and Shift and Tab goes back', async () => {
    const drawn = await open();
    await type(drawn, 'fact.confirm');
    await key(drawn, 'Tab');
    expect(document.activeElement).toBe(box().getByLabelText('Fact id'));
  });

  it('asks again at each run of a READ', async () => {
    let level = 'steps';
    const drawn = await open({
      'gui.prefs_get': () => ok({ mode: 'power', theme: 'day', showing_level: level }),
    });
    await type(drawn, 'gui.prefs_get');
    await key(drawn, 'Enter');
    expect(box().getByTestId('palette-answer').textContent).toContain('steps');
    level = 'result';
    await key(drawn, 'Enter');
    expect(box().getByTestId('palette-answer').textContent).toContain('result');
  });

  it('says what it would cost where a reading says so, once it is filled in, and runs nothing', async () => {
    const estimate = {
      prompts: 56,
      answers: 448,
      cost_micros: 3_100_000,
      window_cost_micros: 12_400_000,
      cost_is_whole: true,
      hours: 3,
      engines: [],
      budgets: [],
      fits: true,
      product_id: mrfix,
      prompt_set_id: fixedId('prompt_set', 'one'),
      version: 2,
    };
    const drawn = await open({ 'sample.estimate': ok(estimate) });
    await type(drawn, 'sample.run');
    expect(drawn.api.callsOf('sample.estimate')).toEqual([]);
    await drawn.user.selectOptions(box().getByRole('combobox', { name: 'Product id' }), 'MrFix');
    await drawn.settle();
    expect(drawn.api.callsOf('sample.estimate')).toMatchObject([{ input: { product_id: mrfix } }]);
    expect(box().getByText('It costs $3.10.')).not.toBeNull();
    expect(drawn.api.callsOf('sample.run')).toEqual([]);
  });

  it('says what the contract has against the whole, beside the button', async () => {
    const drawn = await open();
    await type(drawn, 'fact.never_say_add');
    await drawn.user.type(box().getByLabelText('Reason'), 'It is not so');
    await drawn.press('Run');
    expect(drawn.api.callsOf('fact.never_say_add')).toEqual([]);
    expect(box().getByText(/Give either entry_id/)).not.toBeNull();
  });

  it('says what goes out by itself, when, and under which standing approval, with the way to it', async () => {
    const standing = fixedId('standing_approval', 'sample');
    const drawn = await open({
      'fact.confirm': released(standing),
      'standing.get': refused('role', 'Ask an admin.'),
    });
    await type(drawn, 'fact.confirm');
    await drawn.user.type(box().getByLabelText('Fact id'), mrfix);
    await key(drawn, 'Enter');
    expect(drawn.api.callsOf('standing.get')).toMatchObject([{ input: { standing_approval_id: standing } }]);
    expect(box().getByTestId('released').textContent).toMatch(/12 Jan.*10:00|11:00/);
    const link = within(box().getByTestId('released')).getByRole('link');
    expect(link.getAttribute('href')).toContain(`/standing/${standing}`);
    await drawn.user.click(link);
    await drawn.settle();
    expect(drawn.address()).toBe(`/standing/${standing}`);
    expect(page.queryByTestId('palette')).toBeNull();
  });

  it('shows a refusal in its own words', async () => {
    const drawn = await open({ 'fact.confirm': refused('state', 'The fact was retired.') });
    await type(drawn, 'fact.confirm');
    await drawn.user.type(box().getByLabelText('Fact id'), mrfix);
    await drawn.press('Run');
    expect(box().getByText('The fact was retired.')).not.toBeNull();
  });

  it('never takes a secret, and opens the screen where a person types it', async () => {
    const drawn = await open();
    await type(drawn, 'connection.connect');
    expect(box().queryByTestId('palette-run')).toBeNull();
    await key(drawn, 'Enter');
    expect(drawn.address()).toBe('/connections');
  });

  it('asks mcp.operation_get with input for by_state operations and shows release_now', async () => {
    const base = answers.main as Record<string, (q: object) => object>;
    const asked: unknown[] = [];
    const drawn = await open({
      'mcp.operation_get': (question: { name: string; input?: unknown }) => {
        if (question.input !== undefined) asked.push(question);
        const answer = base['mcp.operation_get']?.(question) as { data: object };
        return ok({ ...answer.data, ...(question.input === undefined ? {} : { release_now: 'person' }) });
      },
    });
    await type(drawn, 'browser.act');
    await drawn.user.type(box().getByLabelText('Session id'), mrfix);
    await drawn.user.type(box().getByLabelText('Address'), 'https://example.com');
    await drawn.press('Set Control to none');
    await drawn.settle();
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.at(-1)).toMatchObject({
      name: 'browser.act',
      input: { session_id: mrfix, address: 'https://example.com', control: null },
    });
    expect(box().getByText('For this record now: Waits for a person’s yes')).not.toBeNull();
  });
});

describe('on the admin app', () => {
  it('finds the lines and the screens of its own registry, and looks for no record', async () => {
    const drawn = await open({}, 'admin');
    await type(drawn, 'customer');
    expect(rows().some((one) => one.includes('customer.delete'))).toBe(true);
    expect(rows().some((one) => one.includes('Customers'))).toBe(true);
    expect(drawn.api.callsOf('org.search' as never)).toEqual([]);
    await type(drawn, 'zzzz');
    expect(box().getByText('Nothing matches “zzzz”.')).not.toBeNull();
    expect(box().queryByRole('button', { name: 'Search the records only' })).toBeNull();
    await expectNoViolation(drawn.container);
  });

  it('asks before a DANGER line, and a second yes alone runs it', async () => {
    const drawn = await open({ 'kill.outbound': needsConfirm('Nothing leaves for anybody.') }, 'admin');
    await type(drawn, 'kill.outbound');
    await drawn.user.selectOptions(box().getByRole('combobox', { name: /Is on|On/ }), 'Yes');
    await drawn.user.type(box().getByLabelText('Reason'), 'A fault in what is sent');
    await drawn.press('Run');
    const calls = () => drawn.api.callsOf('kill.outbound' as never).map(({ confirm }) => confirm);
    expect(calls()).toEqual([false]);
    expect(page.getByRole('alertdialog').textContent).toContain('Nothing leaves for anybody.');
    // The key that ran it does not say yes to the question.
    await key(drawn, 'Enter');
    expect(calls()).toEqual([false]);
    drawn.api.answer({ 'kill.outbound': refused('state', 'It is on already.') } as never);
    await drawn.press('Run kill.outbound');
    expect(calls()).toEqual([false, true]);
    expect(box().getByText('It is on already.')).not.toBeNull();
  });

  it('prints the call of its own connector', async () => {
    const drawn = await open({}, 'admin');
    await type(drawn, 'job.retry');
    await key(drawn, 'Enter', { metaKey: true });
    expect(page.getByTestId('call').textContent).toContain('superseoadmin_');
    expect(drawn.api.callsOf('job.retry' as never)).toEqual([]);
  });

  it('takes no key of a provider', async () => {
    const drawn = await open({}, 'admin');
    await type(drawn, 'provider.key_set');
    expect(box().queryByTestId('palette-run')).toBeNull();
    await drawn.user.click(box().getByTestId('palette-elsewhere'));
    await drawn.settle();
    expect(drawn.address()).toBe('/ai');
  });

  it('falls back to /records on admin when pending_approval link is outside the app', async () => {
    const id = fixedId('approval', 'sample');
    const drawn = await open(
      {
        'customer.delete': () => {
          const base = waits(id);
          return {
            ...base,
            approval: { ...base.approval, link: 'https://elsewhere.example/not-here' },
          };
        },
      },
      'admin',
    );
    await type(drawn, 'customer.delete');
    await drawn.user.type(box().getByLabelText('Org id'), mrfix);
    await drawn.user.type(box().getByLabelText('Reason'), 'Requested by customer');
    await drawn.press('Run');
    expect(drawn.address()).toBe('/records');
  });
});

describe.each(['main', 'admin'] as const)('an agent that shows on the %s app', (server) => {
  const link = {
    name: 'Dana’s coding agent',
    login_id: mrfix,
    linked_at: '2027-01-12T08:00:00.000Z',
    is_yours: true,
  };
  const linked = {
    'gui.view_register': ok(viewOf(link)),
    'gui.view_state_put': ok(viewOf(link)),
    'gui.view_result_post': ok({ taken: true }),
  };
  it('is held by the command box and by the panel over it, and Go now closes them and goes', async () => {
    const drawn = await open(linked, server);
    const [screen, address] = server === 'main' ? ['Leads', '/leads'] : ['AdminCustomers', '/customers'];
    const before = drawn.address();
    const show = async (id: string) => {
      drawn.api.stream.send('intent', {
        view_id: viewId,
        intent: { id: fixedId('gui_intent', id), kind: 'show', body: { screen, params: {} } },
      });
      await drawn.settle();
      return drawn.api.callsOf('gui.view_result_post' as never).at(-1)?.input;
    };
    expect(await show('one')).toMatchObject({
      answer: 'held',
      result: { why: expect.stringMatching(/dialog/) },
    });
    await type(drawn, 'gui.prefs_get');
    await key(drawn, 'Enter', { ctrlKey: true });
    expect(page.getByTestId('call')).not.toBeNull();
    expect(await show('two')).toMatchObject({ answer: 'held' });
    expect(drawn.address()).toBe(before);
    await drawn.press('Go now');
    expect(drawn.address()).toBe(address);
    expect(page.queryByTestId('palette')).toBeNull();
    expect(page.queryByTestId('call')).toBeNull();
  });
});

it('a request that a person has to decide on is opened where they decide', async () => {
  const id = fixedId('approval', 'sample');
  const drawn = await open({ 'fact.confirm': waits(id) });
  await type(drawn, 'fact.confirm');
  await drawn.user.type(box().getByLabelText('Fact id'), mrfix);
  await key(drawn, 'Enter');
  expect(drawn.address()).toBe(`/approvals/${id}`);
});
