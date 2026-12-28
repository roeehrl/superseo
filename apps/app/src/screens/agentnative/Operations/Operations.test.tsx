import { mainGroups } from '@superseo/api-contract/registry';
import { screenName } from '@superseo/i18n';
import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { areas } from './parts/line.ts';

type Line = DataOf<'main', 'mcp.operation_list'>['items'][number];
type Detail = DataOf<'main', 'mcp.operation_get'>;

const line = (name: string, more: Partial<Line> = {}): Line => ({
  name,
  group: name.split('.')[0] ?? '',
  sentence: `What ${name} does.`,
  effect: 'READ',
  release: 'none',
  can_be_released: false,
  agents: 'yes',
  never: null,
  role: 'viewer',
  in_role: true,
  level: 'read_only',
  tool: 'read',
  screen: 'Draft',
  ...more,
});
const lines: readonly Line[] = [
  line('org.pause', { effect: 'DANGER', release: 'confirm', role: 'admin', tool: 'act', screen: 'Control' }),
  line('draft.list'),
  line('draft.save', { effect: 'WRITE', role: 'member', level: 'operate', tool: 'write' }),
  line('approval.request', { effect: 'DANGER', release: 'person', role: 'member', tool: 'act' }),
  line('approval.give', {
    effect: 'DANGER',
    release: 'confirm',
    role: 'member',
    agents: 'never',
    never: { reason: 'approval', screen: 'ApprovalDetail' },
    level: null,
    tool: null,
    screen: 'ApprovalDetail',
  }),
  line('mcp.login_approve', {
    effect: 'WRITE',
    agents: 'never',
    never: { reason: 'login', screen: 'OAuthApprove' },
    level: null,
    tool: null,
    screen: 'OAuthApprove',
  }),
  line('newest.one', { release: 'by_state', effect: 'DANGER', tool: 'act', screen: 'AgentShowing' }),
];

const requestScreen = screenName('en', 'ApprovalDetail');

type Filter = { group?: string; words?: string; effect?: string; release?: string; agents?: string };
type Build = DataOf<'main', 'mcp.operation_list'>['build'];
const build: Build = {
  version: '0.21.0',
  commit_sha: 'a1b2c3d',
  released_at: '2027-01-11T17:55:00.000Z',
  parity_passed_at: '2027-01-11T17:41:00.000Z',
};
/** The list as the server gives it: filtered, with the count and the groups of what matches. */
const listOf =
  (all: readonly Line[] = lines, recorded: Build = build) =>
  ({ group, words, effect, release, agents }: Filter) => {
    const items = all.filter(
      (one) =>
        (group === undefined || one.group === group) &&
        (words === undefined || `${one.name} ${one.sentence}`.includes(words)) &&
        (effect === undefined || one.effect === effect) &&
        (release === undefined || one.release === release) &&
        (agents === undefined || one.agents === agents),
    );
    const names = [...new Set(items.map((one) => one.group))];
    return ok({
      items: [...items],
      next_cursor: null,
      total: items.length,
      build: recorded,
      groups: names.map((name) => ({
        name,
        covers: `What ${name} covers`,
        count: items.filter((one) => one.group === name).length,
      })),
    });
  };
const detailOf = (name: string, more: Partial<Detail> = {}): Detail => ({
  ...(lines.find((one) => one.name === name) ?? line(name)),
  method: 'POST',
  path: `/v1/${name.replace('.', '/')}`,
  workflow_tools: ['superseo_draft_save'],
  input_schema: {
    type: 'object',
    properties: {
      draft_id: { type: 'string', format: 'uuid' },
      text: { type: 'string', maxLength: 20000 },
      note: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      kind: { enum: ['post', 'reply'] },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      tags: { type: 'array', items: { type: 'string' } },
      code: { type: 'string', writeOnly: true },
    },
    required: ['draft_id', 'text', 'kind'],
  },
  ...more,
});

const answers: Answers<'main'> = {
  'mcp.operation_list': listOf(),
  'mcp.operation_get': ({ name }) => ok(detailOf(name)),
};
type Options = Omit<NonNullable<Parameters<typeof renderScreen<'Operations'>>[1]>, 'answers'>;
const draw = (options: Options = {}, more: Answers<'main'> = {}) =>
  renderScreen('Operations', { ...options, answers: { ...answers, ...more } });
const part = (anchor: string) => within(page.getByTestId(anchor));
const click = async (drawn: Awaited<ReturnType<typeof draw>>, anchor: string) => {
  const place = page.getByTestId(anchor);
  await drawn.user.click(place.querySelector('button, a') ?? place);
  await drawn.settle();
};
const names = () =>
  [...document.querySelectorAll<HTMLElement>('[data-testid^="operation-"]')].map((one) =>
    one.dataset.testid?.replace('operation-', ''),
  );

conformsToList('Operations', { params: { group: 'draft' }, answers });

describe('the counts', () => {
  it('are counted from the lines, in the title and in the cards', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '7 operations. A coding agent can call 5 of them.',
    );
    expect(page.getByTestId('counts').textContent).toMatch(/READ1.*WRITE2.*DANGER4/);
    expect(page.getByTestId('counts').textContent).toMatch(/none3confirm2person1confirm or person1/);
    expect(page.getByTestId('counts').textContent).toMatch(/an agent too5a person alone2/);
  });

  it('say that the parity test passed, and for which build', async () => {
    const drawn = await draw();
    const parity = part('parity');
    expect(parity.getByText('Test passed')).not.toBeNull();
    expect(parity.getByText('7 lines, and a route for each. None without the other.')).not.toBeNull();
    expect(
      parity.getByText(
        'Runs on every change. Passed Mon 11 Jan, 17:41, for version 0.21.0, released Mon 11 Jan, 17:55.',
      ),
    ).not.toBeNull();
    drawn.unmount();
    const untold = await draw(
      {},
      { 'mcp.operation_list': listOf(lines, { ...build, parity_passed_at: null }) },
    );
    expect(part('parity').getByText('Not recorded')).not.toBeNull();
    expect(part('parity').queryByText('Test passed')).toBeNull();
    untold.unmount();
    await draw({}, { 'mcp.operation_list': listOf(lines, null) });
    expect(part('parity').getByText(/^No release is recorded yet/)).not.toBeNull();
  });

  it('are of every page of the list, and are not said before all of it is here', async () => {
    const drawn = await draw(
      {},
      {
        'mcp.operation_list': ({ cursor }) =>
          cursor === undefined
            ? ok({
                items: lines.slice(0, 3),
                next_cursor: 'second',
                total: 7,
                groups: [{ name: 'draft', covers: 'Drafts', count: 2 }],
              })
            : stuck,
      },
    );
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Operations');
    expect(page.queryByTestId('counts')).toBeNull();
    expect(drawn.api.callsOf('mcp.operation_list').map(({ input }) => input)).toEqual([
      { limit: 200 },
      { limit: 200, cursor: 'second' },
    ]);
  });

  it('name each kind of line that no agent may call, with where a person does it', async () => {
    await draw();
    const never = part('never');
    expect(never.getByText('It is a person’s yes, or a person’s no.')).not.toBeNull();
    // A request has no page without a record, so it is named, and the link is to the list it is in.
    expect(never.getByText(requestScreen)).not.toBeNull();
    expect(never.getByRole('link', { name: 'opened from Approvals' }).getAttribute('href')).toBe(
      '/approvals',
    );
    // The page that approves a login is served by the API, and nobody opens it by hand.
    expect(never.getByText('A coding agent asks to connect').closest('a')).toBeNull();
    for (const tool of ['superseo_watch', 'superseo_file', 'superseo_wait'])
      expect(page.getByText(tool)).not.toBeNull();
  });
});

describe('the lines', () => {
  it('stand closed by group and area, and open from there', async () => {
    const drawn = await draw();
    expect(names()).toEqual([]);
    expect(page.getAllByText('Drafts and releases').length).toBeGreaterThan(0);
    // A group that no area names is not lost.
    expect(page.getAllByText('Others').length).toBeGreaterThan(0);
    await click(drawn, 'group-draft');
    expect(drawn.address()).toBe('/settings/operations?group=draft');
    expect(names()).toEqual(['draft.list', 'draft.save']);
    expect(page.getByTestId('shown').textContent).toBe('Showing 2 of 7');
    expect(part('group-draft').getByText('What draft covers')).not.toBeNull();
  });

  it('name the screen of a line that needs a record, and lead to where it is opened from', async () => {
    const drawn = await draw({ params: { group: 'draft' } });
    const line = part('operation-draft.save');
    expect(line.getByText(screenName('en', 'Draft'))).not.toBeNull();
    expect(line.getByRole('link', { name: 'opened from Today' }).getAttribute('href')).toBe('/today');
    await drawn.press('draft.save');
    expect(part('operation').getByText(screenName('en', 'Draft'))).not.toBeNull();
    expect(page.getByTestId('open-screen').textContent).toBe('Open it from Today');
  });

  it('are chosen by a whole area, with the rest of the filter', async () => {
    const drawn = await draw();
    await click(drawn, 'to-area-releases');
    expect(drawn.address()).toBe('/settings/operations?group=releases');
    expect(names()).toEqual(['draft.list', 'draft.save', 'approval.request', 'approval.give']);
    expect(page.getByTestId('shown').textContent).toBe('Showing 4 of 7 in Drafts and releases');
    await drawn.press('DANGER');
    expect(names()).toEqual(['approval.request', 'approval.give']);
    // The server knows no area, and is not asked for a group of that name.
    expect(drawn.api.callsOf('mcp.operation_list').at(-1)?.input).toEqual({ limit: 200, effect: 'DANGER' });
    await drawn.press('READ');
    await drawn.user.type(page.getByRole('searchbox'), 'org');
    await drawn.pass(300);
    expect(page.getByTestId('no-match')).not.toBeNull();
    // An area stands in the address where a group does, so none may have the name of the other.
    const groupNames: readonly string[] = mainGroups.map(({ name }) => name);
    expect(areas.filter(({ key }) => groupNames.includes(key))).toEqual([]);
  });

  it.each([
    [{ effect: 'WRITE' }, ['draft.save', 'mcp.login_approve']],
    [{ release: 'person' }, ['approval.request']],
    [{ release: 'by_state' }, ['newest.one']],
    [{ agents: 'never' }, ['approval.give', 'mcp.login_approve']],
    [{ group: 'approval', effect: 'DANGER' }, ['approval.request', 'approval.give']],
  ] as const)('are those of the filter in the address: %o', async (params, expected) => {
    const drawn = await draw({ params });
    expect(names()).toEqual(expected);
    expect(drawn.api.callsOf('mcp.operation_list').at(-1)?.input).toEqual({ limit: 200, ...params });
  });

  it('are searched once the person rests', async () => {
    const drawn = await draw({ params: { effect: 'WRITE' } });
    await drawn.user.type(page.getByRole('searchbox'), 'save');
    await drawn.settle();
    expect(drawn.address()).toBe('/settings/operations?effect=WRITE');
    await drawn.pass(300);
    expect(drawn.address()).toBe('/settings/operations?q=save&effect=WRITE');
    expect(names()).toEqual(['draft.save']);
    await drawn.press('Clear the filter');
    expect(page.getByRole<HTMLInputElement>('searchbox').value).toBe('');
    expect(drawn.address()).toBe('/settings/operations');
  });

  it('are filtered by a press', async () => {
    const drawn = await draw();
    await drawn.press('DANGER');
    await drawn.press('confirm');
    await drawn.press('Agents may');
    expect(drawn.address()).toBe('/settings/operations?effect=DANGER&release=confirm&agents=yes');
    expect(names()).toEqual(['org.pause']);
    await click(drawn, 'agents-never');
    expect(names()).toEqual(['approval.give', 'mcp.login_approve']);
    await click(drawn, 'person-releases');
    expect(drawn.address()).toBe('/settings/operations?release=person');
    await click(drawn, 'all-operations');
    expect(drawn.address()).toBe('/settings/operations');
  });

  it('say that nothing matches, and keep the filter', async () => {
    const drawn = await draw({ params: { q: 'nothing at all', effect: 'READ' } });
    expect(page.getByTestId('no-match')).not.toBeNull();
    expect(page.getByTestId('shown').textContent).toBe('Showing 0 of 7');
    expect(drawn.address()).toBe('/settings/operations?q=nothing+at+all&effect=READ');
  });

  it('say which role they need when it is above the person’s own', async () => {
    await draw(
      { person: 'viewer', params: { group: 'org' } },
      { 'mcp.operation_list': listOf(lines.map((one) => ({ ...one, in_role: one.role === 'viewer' }))) },
    );
    expect(part('operation-org.pause').getByText('Needs an admin')).not.toBeNull();
  });

  it('are chosen by a field on a phone, where the menu is far away', async () => {
    await draw({ width: 'phone', params: { group: 'draft' } });
    expect(page.getByTestId('group').textContent).toContain('draft');
  });
});

describe('one line', () => {
  it('opens in the address, with its input, an example and its answers', async () => {
    const drawn = await draw({ params: { group: 'draft' } });
    await drawn.press('draft.save');
    expect(drawn.address()).toBe('/settings/operations?group=draft&operation=draft.save');
    expect(drawn.api.callsOf('mcp.operation_get')).toMatchObject([{ input: { name: 'draft.save' } }]);
    const panel = part('operation');
    for (const words of [
      'POST /v1/draft/save',
      'Member',
      'Operate',
      'superseo_draft_save',
      'uuid',
      'string or null',
      'post | reply',
      '1 to 200',
      'at most 20,000 characters',
      'list of string',
      'A secret. It is never shown.',
    ])
      expect(panel.getByText(words)).not.toBeNull();
    // The example has the required fields, and what is secret is never one of its values.
    const call = panel.getByRole('region', { name: 'The call a coding agent makes' }).textContent ?? '';
    expect(call).toContain('superseo_write');
    expect(call).toContain('"kind": "post"');
    expect(call).not.toContain('"limit"');
    await drawn.press('Close');
    expect(drawn.address()).toBe('/settings/operations?group=draft');
  });

  it('shows the record and what is written where nothing is required by itself, and says that it needs some', async () => {
    const input_schema = {
      type: 'object',
      properties: {
        draft_id: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
        task_id: { type: 'string', format: 'uuid' },
        kind: { enum: ['text', 'brief'] },
        body: { anyOf: [{ type: 'string', maxLength: 200_000 }, { type: 'null' }] },
        note: { type: 'string', maxLength: 4000 },
      },
    };
    const change = await draw(
      { params: { operation: 'draft.save' } },
      { 'mcp.operation_get': ok(detailOf('draft.save', { input_schema })) },
    );
    const call = page.getByRole('region', { name: 'The call a coding agent makes' }).textContent ?? '';
    for (const field of ['draft_id', 'body', 'note']) expect(call).toContain(`"${field}"`);
    for (const field of ['task_id', 'kind']) expect(call).not.toContain(field);
    expect(part('operation').getByText(/the operation needs some of them/)).not.toBeNull();
    change.unmount();
    // A read with no field is a call that works.
    await draw(
      { params: { operation: 'draft.list' } },
      { 'mcp.operation_get': ok(detailOf('draft.list', { input_schema })) },
    );
    expect(page.getByRole('region', { name: 'The call a coding agent makes' }).textContent).not.toContain(
      'draft_id',
    );
    expect(part('operation').getByText(/with the required fields/)).not.toBeNull();
  });

  it('says how often it was called, for whoever may read the log', async () => {
    const calls: NonNullable<Detail['calls']> = {
      since: '2026-12-15T09:00:00.000Z',
      total: 6,
      by_caller: [
        { kind: 'platform_agent', count: 4 },
        { kind: 'person', count: 1 },
        { kind: 'person_agent', count: 1 },
      ],
      counts_people: true,
    };
    const drawn = await draw(
      { params: { operation: 'draft.save' } },
      { 'mcp.operation_get': ok(detailOf('draft.save', { calls })) },
    );
    expect(page.getByTestId('calls').textContent).toBe(
      '6 times4 by the platform’s agents · 1 by people in the page · 1 by coding agents',
    );
    drawn.unmount();
    // That of a person is not kept, so none is no answer.
    const read = await draw(
      { params: { operation: 'draft.list' } },
      {
        'mcp.operation_get': ok(
          detailOf('draft.list', { calls: { ...calls, total: 0, by_caller: [], counts_people: false } }),
        ),
      },
    );
    expect(page.getByTestId('calls').textContent).toBe(
      '0 timesA read by a person is not kept, so these are of agents alone.',
    );
    read.unmount();
    await draw({ person: 'viewer', params: { operation: 'draft.save' } });
    expect(page.queryByTestId('calls')).toBeNull();
  });

  it('leads to its screen', async () => {
    await draw({ params: { operation: 'org.pause' } });
    expect(page.getByTestId('open-screen').getAttribute('href')).toBe('/agents/control');
    // A line that asks first shows both answers.
    expect(part('operation').getByText('Without the confirm. Nothing runs')).not.toBeNull();
  });

  it('says why no agent may call it, and prints no call', async () => {
    await draw({ params: { operation: 'approval.give' } });
    expect(part('never-why').getByText('It is a person’s yes, or a person’s no.')).not.toBeNull();
    expect(page.queryByText('The call a coding agent makes')).toBeNull();
  });

  it('takes nothing, where its schema has no field', async () => {
    await draw(
      { params: { operation: 'draft.list' } },
      { 'mcp.operation_get': ok(detailOf('draft.list', { input_schema: { type: 'object' } })) },
    );
    expect(part('operation').getByText('It takes nothing.')).not.toBeNull();
  });

  it('says that there is none of this name, and that no answer came', async () => {
    const gone = await draw(
      { params: { operation: 'no.such' } },
      { 'mcp.operation_get': refused('not_found', 'There is no operation no.such.') },
    );
    expect(page.getByTestId('not-here')).not.toBeNull();
    gone.unmount();
    const lost = await draw({ params: { operation: 'draft.save' } }, { 'mcp.operation_get': broken });
    await lost.press('Retry');
    expect(lost.api.callsOf('mcp.operation_get')).toHaveLength(2);
  });
});

describe('the page', () => {
  it('saves the lines on it as a file', async () => {
    const drawn = await draw({ params: { group: 'draft' } });
    await drawn.press('Save the list');
    const [file] = drawn.platform.seen.saved;
    expect(file?.name).toBe('superseo-operations.csv');
    expect(file?.text?.split('\r\n')).toEqual([
      '"name","group","sentence","effect","release","agents","role","level","screen"',
      '"draft.list","draft","What draft.list does.","READ","none","yes","viewer","read_only","Draft"',
      '"draft.save","draft","What draft.save does.","WRITE","none","yes","member","operate","Draft"',
    ]);
  });

  it.each(['owner', 'viewer'] as const)('leads a %s to the access log', async (person) => {
    await draw({ person });
    expect(page.getByTestId('to-log').getAttribute('href')).toBe('/settings/access-log');
  });

  it('says that a new build changed the registry, and shows the new lines', async () => {
    const drawn = await draw({ params: { group: 'draft' } });
    expect(page.queryByTestId('changed')).toBeNull();
    drawn.api.answer({ 'mcp.operation_list': listOf([...lines, line('draft.newest')]) });
    // The stream ends with the server that is replaced, and starts with the new one.
    drawn.api.stream.drop();
    await drawn.pass(10_000);
    expect(page.getByTestId('changed')).not.toBeNull();
    expect(names()).toContain('draft.newest');
  });

  it('looks for a new build when the person comes back, and says nothing of the same one', async () => {
    const drawn = await draw();
    const before = drawn.api.callsOf('mcp.operation_list').length;
    drawn.platform.comeBack();
    await drawn.settle();
    expect(drawn.api.callsOf('mcp.operation_list')).toHaveLength(before + 1);
    expect(page.queryByTestId('changed')).toBeNull();
  });

  it('shows that it is being read, that there is nothing, and what the server refused', async () => {
    const loading = await draw({}, { 'mcp.operation_list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Operations');
    expect(page.queryByTestId('counts')).toBeNull();
    loading.unmount();
    const empty = await draw({}, { 'mcp.operation_list': listOf([]) });
    expect(page.getByText('The registry has no operations.')).not.toBeNull();
    empty.unmount();
    await draw({}, { 'mcp.operation_list': refused('limit', 'Too many calls. Try again in a minute.') });
    expect(page.getByText('Too many calls. Try again in a minute.')).not.toBeNull();
  });

  it('keeps the last list when a new one does not come', async () => {
    const drawn = await draw({ params: { group: 'draft' } });
    drawn.api.answer({ 'mcp.operation_list': away });
    await drawn.engine.cache.refresh(['mcp.operation_list']);
    await drawn.settle();
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);
    expect(names()).toEqual(['draft.list', 'draft.save']);
  });

  it('says when the answer was cut', async () => {
    await draw(
      {},
      {
        'mcp.operation_list': ok(listOf()({}).data, {
          part: { n: 7, of: 482, narrow: 'by group' },
        }),
      },
    );
    expect(page.getByTestId('part')).not.toBeNull();
  });

  it('can be read with no connection', async () => {
    const drawn = await draw({ params: { group: 'draft' } });
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(names()).toEqual(['draft.list', 'draft.save']);
  });
});
