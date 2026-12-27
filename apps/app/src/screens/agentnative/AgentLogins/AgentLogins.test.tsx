import { loginLevels } from '@superseo/api-contract/manifest/access';
import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  codonic,
  fixedId,
  ok,
  personOf,
  refused,
  signedInJustNow,
  stuck,
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const login = fixedId('login', 'one');
const other = fixedId('login', 'two');
const token = fixedId('token', 'export');
const client = fixedId('client', 'agent');
const at = '2027-01-12T08:29:00.000Z';

type Login = DataOf<'main', 'mcp.login_list'>['items'][number];
type Line = DataOf<'main', 'mcp.operation_list'>['items'][number];
type Call = DataOf<'main', 'mcp.call_list'>['items'][number];
type Token = DataOf<'main', 'mcp.token_list'>['items'][number];

const loginOf = (id: string, more: Partial<Login> = {}): Login => ({
  id,
  client: { id: client, name: 'Codex', is_verified: true },
  person: { identity_id: fixedId('identity', 'owner'), name: 'Sample owner', role: 'owner' },
  level: 'operate',
  state: 'active',
  approved_at: '2027-01-03T09:00:00.000Z',
  renewed_at: null,
  expires_at: '2027-02-02T09:00:00.000Z',
  renews: true,
  ended: null,
  calls: { total: 214, refused: 3 },
  last_call: { at, tool: 'superseo_write', operation: 'draft.save', outcome: 'ok' },
  ...more,
});
const theirs = (id: string) =>
  loginOf(id, {
    client: { id: client, name: 'Homemade', is_verified: false },
    person: { identity_id: fixedId('identity', 'member'), name: 'Lin Park', role: 'member' },
  });
const line = (name: string, level: Line['level'], never: Line['never'] = null): Line => ({
  name,
  group: name.split('.')[0] ?? '',
  sentence: 'A line of the registry.',
  effect: level === 'read_only' ? 'READ' : 'WRITE',
  release: 'none',
  can_be_released: false,
  agents: never === null ? 'yes' : 'never',
  never,
  role: 'member',
  in_role: true,
  level,
  tool: null,
  screen: 'Operations',
});
const lines = [
  line('draft.list', 'read_only'),
  line('draft.save', 'operate'),
  line('settings.autonomy_set', 'administer'),
  line('connection.connect', null, { reason: 'credential', screen: 'Connections' }),
  line('approval.give', null, { reason: 'approval', screen: 'ApprovalDetail' }),
  line('standing.give', null, { reason: 'approval', screen: 'StandingApprovalDetail' }),
  line('mcp.login_approve', null, { reason: 'login', screen: 'OAuthApprove' }),
  line('gui.showing_stop', null, { reason: 'page', screen: 'AgentShowing' }),
];

const call = (words: string, more: Partial<Call> = {}): Call => ({
  id: fixedId('call', words),
  at,
  login_id: login,
  token_id: null,
  client: 'Codex',
  person: null,
  level: 'operate',
  tool: 'superseo_write',
  operation: 'draft.save',
  effect: 'WRITE',
  outcome: 'ok',
  refusal: null,
  duration_ms: 40,
  ...more,
});
const calls = ok({
  items: [
    call('saved'),
    call('refused', {
      operation: 'settings.autonomy_set',
      effect: 'DANGER',
      outcome: 'refused',
      refusal: { reason: 'level', needs: 'administer' },
    }),
  ],
  next_cursor: null,
  counts: { total: 214, refused: 3, waiting: 1, by_effect: { READ: 168, WRITE: 39, DANGER: 4, none: 0 } },
  hours: [
    { at: '2027-01-12T07:00:00.000Z', ran: 9, refused: 1 },
    { at: '2027-01-12T08:00:00.000Z', ran: 12, refused: 0 },
  ],
});
const tokenOf = (more: Partial<Token> = {}): Token => ({
  id: token,
  label: 'Weekly export',
  level: 'read_only',
  state: 'active',
  created_at: at,
  expires_at: '2027-03-01T09:00:00.000Z',
  last_used_at: null,
  revoked_at: null,
  ...more,
});

const logins =
  (active: readonly Login[], over: readonly Login[] = []) =>
  ({ state }: { state?: string | undefined }) =>
    ok({
      items: state === 'active' ? active : over.filter((one) => one.state === state),
      next_cursor: null,
    });

const prefs = {
  mode: 'simple',
  theme: 'day',
  showing_level: 'checkpoints',
} as const;
const answers: Answers<'main'> = {
  'mcp.whoami': ok({
    kind: 'person',
    person: { identity_id: fixedId('identity', 'owner'), name: 'Sample owner', email: 'owner@codonic.test' },
    level: null,
    client: null,
    showing_level: 'checkpoints',
    job_kind: null,
    organization: { id: codonic, name: 'Codonic' },
    role: 'owner',
    agent: null,
  }),
  'mcp.login_list': logins([loginOf(login)]),
  'mcp.client_list': ok({
    items: [
      {
        id: client,
        client_id: 'homemade',
        name: 'Homemade',
        is_verified: false,
        registered_by: 'dynamic',
        redirect_uris: ['http://127.0.0.1:9000/back'],
        registered_at: at,
        active_logins: 1,
        last_used_at: at,
      },
    ],
    next_cursor: null,
  }),
  'mcp.call_list': calls,
  'mcp.operation_list': ok({ items: lines, next_cursor: null, total: lines.length, groups: [] }),
  'mcp.token_list': ok({ items: [tokenOf()], next_cursor: null }),
  'gui.prefs_get': ok(prefs),
};
type Options = Omit<NonNullable<Parameters<typeof renderScreen<'AgentLogins'>>[1]>, 'answers'>;
const draw = (more: Answers<'main'> = {}, options: Options = {}) =>
  renderScreen('AgentLogins', { ...options, answers: { ...answers, ...more } });
const part = (anchor: string) => within(page.getByTestId(anchor));

conformsToList('AgentLogins', { answers });

describe('the logins', () => {
  it('says how many agents work here, and what the first one may do', async () => {
    const drawn = await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'One coding agent works in Codonic as you.',
    );
    const card = part(`login-${login}`);
    for (const words of ['Codex', 'Active', 'Verified', 'Acts as Sample owner, Owner', 'Operate', '214'])
      expect(card.getByText(words)).not.toBeNull();
    expect(card.getByText('21 days left. It renews by itself while it is in use.')).not.toBeNull();
    expect(drawn.api.callsOf('mcp.call_list')).toMatchObject([{ input: { login_id: login, limit: 6 } }]);
    expect(page.getByText('settings.autonomy_set')).not.toBeNull();
    expect(page.getByText('refused: This login may not do that')).not.toBeNull();
    // Nobody can change a level: a different one is a new approval (18b section 8, row 18).
    expect(drawn.api.callsOf('mcp.client_list')).toHaveLength(0);
  });

  it('opens the login that the address names, and shows where an unchecked client returns to', async () => {
    const drawn = await draw(
      { 'mcp.login_list': logins([loginOf(login), theirs(other)]) },
      { params: { login: other } },
    );
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('2 coding agents work in Codonic.');
    expect(part(`login-${other}`).getByText('http://127.0.0.1:9000/back')).not.toBeNull();
    await drawn.press(/^Codex, until/);
    expect(drawn.address()).toBe(`/settings/agent-logins?login=${login}`);
    expect(part(`login-${login}`).getByText('Verified')).not.toBeNull();
  });

  it('says that a login it was asked for is not here', async () => {
    await draw({}, { params: { login: other } });
    expect(page.getByTestId('not-here')).not.toBeNull();
    expect(page.queryByTestId('over-login')).toBeNull();
  });

  it.each([
    ['ended', { state: 'ended', ended: { at, why: 'token_reuse', by: null } }, /came back, as after a theft/],
    ['expired', { state: 'expired' }, /^It ran out by itself\.$/],
  ] as const)('says of one that the address names what became of it when it is %s', async (_, more, why) => {
    const gone = loginOf(other, more);
    const drawn = await draw(
      {
        'mcp.login_list': (input: { state?: string; login_id?: string }) =>
          input.login_id === undefined
            ? logins([loginOf(login)], [gone])(input)
            : ok({ items: input.login_id === other ? [gone] : [], next_cursor: null }),
      },
      { params: { login: other } },
    );
    expect(drawn.api.callsOf('mcp.login_list').map(({ input }) => input)).toContainEqual({ login_id: other });
    const card = part('over-login');
    expect(card.getByText(more.state === 'ended' ? 'Ended' : 'Expired')).not.toBeNull();
    expect(card.getByText(why)).not.toBeNull();
    expect(card.getByText(/ to /)).not.toBeNull();
    expect(page.queryByTestId('not-here')).toBeNull();
    // Its mark is there once, although the list of those that are over has it too.
    expect(page.getAllByTestId(`login-${other}`)).toHaveLength(1);
  });

  it('counts every page of them, and says no number before it has them all', async () => {
    const third = fixedId('login', 'third');
    let isSlow = true;
    const paged = ({ state, cursor }: { state?: string | undefined; cursor?: string | undefined }) => {
      if (state !== 'active') return ok({ items: [], next_cursor: null });
      if (cursor === undefined) return ok({ items: [loginOf(login), loginOf(other)], next_cursor: 'next' });
      return isSlow ? away : ok({ items: [loginOf(third)], next_cursor: null });
    };
    const drawn = await draw({ 'mcp.login_list': paged });
    // The page that did not come is asked for once, and not for ever.
    expect(
      drawn.api.callsOf('mcp.login_list').filter(({ input }) => (input as { cursor?: string }).cursor),
    ).toHaveLength(1);
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Agent logins');
    isSlow = false;
    await drawn.event('login.approved', { kind: 'mcp_logins', id: third });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '3 coding agents work in Codonic as you.',
    );
    expect(page.getByTestId(`login-${third}`)).not.toBeNull();
  });

  it('leads to the access log only whom it opens for, and says who that is', async () => {
    const drawn = await draw();
    const log = () => page.getByRole('link', { name: 'Open the access log' });
    expect(log().getAttribute('href')).toBe('/settings/access-log');
    drawn.unmount();
    await draw({}, { person: 'viewer' });
    for (const name of ['Open the access log', 'Access log']) {
      const link = page.getByRole('link', { name });
      expect(link.getAttribute('aria-disabled')).toBe('true');
      expect(link.getAttribute('href')).toBeNull();
    }
    expect(page.getAllByText('Needs an admin').length).toBeGreaterThanOrEqual(2);
  });

  it('ends a login, says what follows, and leaves its address', async () => {
    let active = [loginOf(login), loginOf(other)];
    const drawn = await draw(
      {
        'mcp.login_list': (input: { state?: string }) => logins(active)(input),
        'mcp.login_end': () => {
          active = [loginOf(login)];
          return ok({ login_id: other, ended_at: at });
        },
      },
      { params: { login: other } },
    );
    await drawn.user.click(page.getByTestId(`end-${other}`));
    await drawn.settle();
    expect(drawn.api.callsOf('mcp.login_end')).toMatchObject([
      { input: { login_id: other }, confirm: false },
    ]);
    expect(page.getByText('The login has ended. The next call of the agent is refused.')).not.toBeNull();
    expect(drawn.address()).toBe('/settings/agent-logins');
    expect(page.queryByTestId(`login-${other}`)).toBeNull();
  });

  it('keeps a login whose end was refused or got lost, and sends the same key again', async () => {
    const drawn = await draw({
      'mcp.login_end': [away, refused('not_found', 'There is no such login.')],
    });
    await drawn.press('End the login');
    expect(page.getByTestId('fault')).not.toBeNull();
    await drawn.press('Retry');
    expect(page.getByText('There is no such login.')).not.toBeNull();
    const [first, second] = drawn.api.callsOf('mcp.login_end');
    expect(second?.key).toBe(first?.key);
    expect(page.getByTestId(`login-${login}`)).not.toBeNull();
  });

  it('reads them again when one is approved or ends elsewhere', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'mcp.login_list': logins([loginOf(login), loginOf(other)]) });
    await drawn.event('login.approved', { kind: 'mcp_logins', id: other });
    expect(page.getByTestId(`login-${other}`)).not.toBeNull();
  });

  it('shows how to connect one where there is none, and no level or call', async () => {
    const drawn = await draw({ 'mcp.login_list': logins([]) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No coding agent works in Codonic yet.');
    expect(page.getByTestId('connect').textContent).toContain('https://api.superseo.test/mcp');
    expect(page.queryByTestId('level-operate')).toBeNull();
    expect(drawn.api.callsOf('mcp.call_list')).toHaveLength(0);
  });

  it('names who ended a login, and why the server did', async () => {
    const ended = (words: string, why: NonNullable<Login['ended']>['why'], by: string | null) =>
      loginOf(fixedId('login', words), { state: 'ended', ended: { at, why, by } });
    await draw({
      'mcp.login_list': logins(
        [loginOf(login)],
        [
          ended('a', 'by_person', 'Lin Park'),
          ended('b', 'by_admin', 'Dana Reyes'),
          ended('c', 'token_reuse', null),
          ended('d', 'code_reuse', null),
          ended('e', 'access_removed', null),
          loginOf(fixedId('login', 'f'), { state: 'expired' }),
        ],
      ),
    });
    for (const words of [
      'Lin Park ended it.',
      'Dana Reyes, an admin, ended it.',
      /a token that was used already came back/,
      /the code of the approval came back/,
      'The person no longer has access to the organization.',
      'It ran out by itself.',
    ])
      expect(page.getByText(words)).not.toBeNull();
  });
});

describe('what a reading does', () => {
  it('shows the page while one part still loads', async () => {
    const drawn = await draw({ 'mcp.call_list': stuck });
    expect(part(`login-${login}`).getByText('Verified')).not.toBeNull();
    expect(page.queryByText('settings.autonomy_set')).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    drawn.api.answer({ 'mcp.call_list': calls });
    await drawn.settle();
    expect(page.getByText('settings.autonomy_set')).not.toBeNull();
  });

  it('says that there are none, that it was cut, and that it was refused', async () => {
    await draw({
      'mcp.call_list': ok({ ...calls.data, items: [] }),
      'mcp.token_list': ok({ items: [], next_cursor: null }),
      'gui.prefs_get': refused('limit', 'Too many calls in this minute.'),
      'mcp.login_list': (input: { state?: string }) => ({
        ...logins([loginOf(login)])(input),
        part: { n: 1, of: 2, narrow: 'Name one member.' },
      }),
    });
    expect(page.getByText('This login has made no call yet.')).not.toBeNull();
    expect(page.getByText(/^You have no token/)).not.toBeNull();
    expect(page.getAllByText('Part 1 of 2. Name one member.')).not.toHaveLength(0);
    expect(page.getAllByText('Too many calls in this minute.')).not.toHaveLength(0);
  });

  it('keeps what it had when it cannot read it again, and leaves the other parts alone', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'mcp.call_list': broken });
    await drawn.event('login.expired', { kind: 'mcp_logins', id: other });
    expect(page.getByText(/^Could not refresh/)).not.toBeNull();
    expect(page.getByText('settings.autonomy_set')).not.toBeNull();
  });

  it('keeps the page and turns its controls off without a connection', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId(`login-${login}`)).not.toBeNull();
    expect(page.getByTestId(`end-${login}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('connection')).not.toBeNull();
  });
});

describe('the registry', () => {
  it('counts what each level reaches, on every page of the list', async () => {
    const listed = ({ cursor }: { cursor?: string | undefined }) =>
      ok({
        items: cursor === undefined ? lines.slice(0, 3) : lines.slice(3),
        next_cursor: cursor === undefined ? 'next' : null,
        total: lines.length,
        groups: [],
      });
    await draw({ 'mcp.operation_list': listed });
    const counted = loginLevels.map(
      ({ key }) => part(`level-${key}`).getAllByText(/of 8 operations/)[0]?.textContent,
    );
    expect(counted).toEqual(['1 of 8 operations', '2 of 8 operations', '3 of 8 operations']);
    expect(part('level-operate').getByText('This login')).not.toBeNull();
    expect(page.getByText('See all 5 operations').closest('a')?.getAttribute('href')).toBe(
      '/settings/operations?agents=never',
    );
  });

  it('names each line that no agent may call once, with the page where a person does it', async () => {
    await draw();
    const row = part('never-approval');
    expect(row.getByText('approval.give')).not.toBeNull();
    // Both of its screens need a record, and both are reached from one list.
    expect(row.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/approvals']);
    expect(part('never-page').getByText('The bar in your open page')).not.toBeNull();
    expect(part('never-login').queryByRole('link')).toBeNull();
    expect(page.queryByTestId('never-runner')).toBeNull();
  });
});

describe('how much it shows', () => {
  it('changes at once, and goes back when the server says no', async () => {
    const drawn = await draw({ 'gui.prefs_set': refused('limit', 'Too many changes.') });
    await drawn.press('Steps');
    expect(drawn.api.callsOf('gui.prefs_set')).toMatchObject([{ input: { showing_level: 'steps' } }]);
    expect(page.getByText('Too many changes.')).not.toBeNull();
    expect(page.getByRole('button', { name: 'Checkpoints' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the tokens', () => {
  const fresh = { person: personOf('main', 'owner', signedInJustNow) };
  const made = {
    id: token,
    label: 'Export',
    level: 'read_only' as const,
    expires_at: '2027-02-11T09:00:00.000Z',
  };
  const fill = async (drawn: Awaited<ReturnType<typeof draw>>) => {
    await drawn.press('New token');
    await drawn.user.type(page.getByTestId('token-label'), 'Export');
  };

  it('asks for a new sign-in before anything is typed', async () => {
    const drawn = await draw();
    await drawn.press('New token');
    expect(drawn.address()).toBe(
      `/sign-in?${new URLSearchParams({ fresh: 'true', next: '/settings/agent-logins' })}`,
    );
  });

  it('shows the value once, holds the page still, and forgets it', async () => {
    const drawn = await draw({ 'mcp.token_create': ok({ ...made, token: 'ss_live_of_the_test' }) }, fresh);
    await fill(drawn);
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await drawn.press('Make the token');
    expect(drawn.api.callsOf('mcp.token_create')).toMatchObject([
      { input: { label: 'Export', level: 'read_only', expires_in_days: 30 } },
    ]);
    expect(page.getByText('ss_live_of_the_test')).not.toBeNull();
    // What an agent reads of the page comes from the registry, and it is not there.
    expect(JSON.stringify(drawn.anchors.read())).not.toContain('ss_live_of_the_test');
    await drawn.press('I have copied it');
    expect(page.queryByText('ss_live_of_the_test')).toBeNull();
    expect(drawn.engine.holds.has('dialog')).toBe(false);
  });

  it('says so when the answer with the value was lost', async () => {
    const drawn = await draw({ 'mcp.token_create': ok(made, { replayed: true }) }, fresh);
    await fill(drawn);
    await drawn.press('Make the token');
    expect(page.getByTestId('token-lost')).not.toBeNull();
  });

  it('names the field that the server does not take', async () => {
    const drawn = await draw(
      { 'mcp.token_create': refused('invalid', '1 to 90 days.', { field: 'expires_in_days' }) },
      fresh,
    );
    await fill(drawn);
    await drawn.press('Make the token');
    expect(page.getByText('1 to 90 days.')).not.toBeNull();
  });

  it('offers no level above the role', async () => {
    const drawn = await draw({}, { person: personOf('main', 'viewer', signedInJustNow) });
    await drawn.press('New token');
    const disabled = page.getAllByRole('radio').filter((one) => one.getAttribute('aria-disabled') === 'true');
    expect(disabled.map((one) => one.textContent)).toEqual([
      expect.stringContaining('Needs a member'),
      expect.stringContaining('Needs an admin'),
    ]);
  });

  it('revokes one', async () => {
    const drawn = await draw({ 'mcp.token_revoke': ok({ id: token, revoked_at: at }) });
    drawn.api.answer({
      'mcp.token_list': ok({ items: [tokenOf({ state: 'revoked', revoked_at: at })], next_cursor: null }),
    });
    await drawn.press('Revoke Weekly export');
    expect(drawn.api.callsOf('mcp.token_revoke')).toMatchObject([{ input: { token_id: token } }]);
    expect(page.getByText(/^The token is revoked/)).not.toBeNull();
    expect(part(`token-${token}`).getByText('Revoked')).not.toBeNull();
  });
});

describe('connecting one', () => {
  it('goes from the head of the page to the address', async () => {
    const drawn = await draw();
    await drawn.user.click(page.getByRole('button', { name: 'Connect a coding agent' }));
    expect(document.activeElement).toBe(page.getByTestId('copy-address'));
  });
});
