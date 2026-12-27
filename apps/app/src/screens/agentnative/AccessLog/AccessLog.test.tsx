import type { DataOf, InputOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type AuditList = DataOf<'main', 'org.audit_list'>;
type AuditRow = AuditList['items'][number];
type AccessList = DataOf<'main', 'org.access_list'>;
type Read = AccessList['items'][number];
type Session = AccessList['support_sessions'][number];
type CallList = DataOf<'main', 'mcp.call_list'>;
type Call = CallList['items'][number];

const idOf = (words: string) => fixedId('access log', words);
const dana = idOf('dana');
const login = idOf('login');
const run = idOf('run');
const product = { id: idOf('pad'), key: 'pad', name: 'Pad' };

const nobody: AuditRow['caller'] = {
  kind: 'person',
  name: 'Dana Reyes',
  membership_id: dana,
  role: 'owner',
  client: null,
  login_id: null,
  agent_type: null,
  product: null,
  run_id: null,
  job_kind: null,
  support_session_id: null,
};
const row = (words: string, more: Partial<AuditRow> = {}): AuditRow => ({
  id: idOf(words),
  at: '2027-01-12T08:42:10.000Z',
  operation: 'draft.save',
  effect: 'WRITE',
  outcome: 'ok',
  caller: nobody,
  channel: 'app',
  record: { kind: 'draft', id: idOf('draft'), name: 'LinkedIn post', product_id: product.id },
  refusal: null,
  approval: null,
  reason: null,
  details: {},
  ...more,
});
const viaAgent: AuditRow['caller'] = {
  ...nobody,
  kind: 'person_agent',
  client: 'Claude Code',
  login_id: login,
};
const drafter: AuditRow['caller'] = {
  ...nobody,
  kind: 'platform_agent',
  name: 'The drafter',
  membership_id: null,
  role: null,
  agent_type: 'drafter',
  product,
  run_id: run,
};
const theJob: AuditRow['caller'] = {
  ...drafter,
  kind: 'job',
  name: 'The platform',
  agent_type: null,
  product: null,
  run_id: null,
  job_kind: 'decision.default',
};
const turnedDown = row('refused', {
  operation: 'settings.autonomy_set',
  effect: 'DANGER',
  outcome: 'refused',
  caller: viaAgent,
  channel: 'connector',
  record: null,
  refusal: { reason: 'level', needs: 'administer' },
});
const standing = row('standing', {
  operation: 'approval.request',
  effect: 'DANGER',
  outcome: 'released',
  caller: drafter,
  channel: null,
  approval: {
    approval_id: idOf('approval'),
    standing_approval_id: idOf('standing approval'),
    given_by: { id: dana, name: 'Dana Reyes', via: null },
  },
  details: { quota_used: 3 },
});
const byDefault = row('default', {
  at: '2027-01-11T22:14:00.000Z',
  operation: 'decision.apply',
  caller: theJob,
  channel: null,
  record: { kind: 'decision', id: null, name: 'Which place first', product_id: null },
  reason: 'Nobody answered in 48 hours',
});
const waiting = row('waiting', {
  at: '2027-01-11T21:00:00.000Z',
  operation: 'outreach.sequence_start',
  effect: 'DANGER',
  outcome: 'pending_approval',
  caller: drafter,
  channel: null,
  approval: { approval_id: idOf('approval 2'), standing_approval_id: null, given_by: null },
});
const rows = [row('by hand'), turnedDown, standing, byDefault, waiting];

const activity: NonNullable<AuditList['activity']> = {
  by_hour: [
    { hour: '2027-01-12T08:00:00.000Z', lane: 'people', count: 1 },
    { hour: '2027-01-12T08:00:00.000Z', lane: 'refused', count: 1 },
    { hour: '2027-01-12T08:00:00.000Z', lane: 'platform', count: 1 },
    { hour: '2027-01-11T22:00:00.000Z', lane: 'platform', count: 1 },
    { hour: '2027-01-11T21:00:00.000Z', lane: 'platform', count: 1 },
  ],
  by_caller: [
    { kind: 'person', count: 1 },
    { kind: 'person_agent', count: 1 },
    { kind: 'platform_agent', count: 2 },
    { kind: 'job', count: 1 },
  ],
  by_outcome: [
    { outcome: 'ok', count: 2 },
    { outcome: 'refused', count: 1 },
    { outcome: 'released', count: 1 },
    { outcome: 'pending_approval', count: 1 },
  ],
  total: 5,
};

type AuditFilter = Partial<InputOf<'main', 'org.audit_list'>>;
const auditOf =
  (all: readonly AuditRow[] = rows, counted = activity) =>
  (input: AuditFilter) => {
    const items = all.filter(
      (one) =>
        (input.id === undefined || one.id === input.id) &&
        (input.outcome === undefined || one.outcome === input.outcome) &&
        (input.caller_kind === undefined || one.caller.kind === input.caller_kind) &&
        (input.login_id === undefined || one.caller.login_id === input.login_id),
    );
    const isWhole = items.length === all.length;
    return ok({
      items,
      next_cursor: null,
      activity:
        input.with_activity === true ? { ...counted, total: isWhole ? counted.total : items.length } : null,
    });
  };

const read = (words: string, more: Partial<Read> = {}): Read => ({
  id: idOf(words),
  at: '2027-01-12T03:12:00.000Z',
  kind: 'repository_file',
  operation: 'source.read',
  caller: { ...drafter, name: 'The auditor', agent_type: 'auditor' },
  record: null,
  subject: 'docs/install.md',
  account: null,
  site: null,
  support_step: null,
  reason: null,
  duration_seconds: null,
  ...more,
});
const code = read('code', {
  kind: 'sign_in_code',
  subject: 'login@directory.example',
  account: { id: idOf('account'), name: 'codonic' },
  site: 'directory.example',
  caller: { ...theJob, job_kind: 'browser.keep_alive' },
});
const step = read('step', {
  kind: 'support_session',
  subject: 'Approvals',
  support_step: 'screen_opened',
  duration_seconds: 90,
  caller: { ...theJob, kind: 'support', name: 'Noor Karim', job_kind: null },
});
const session = (words: string, more: Partial<Session> = {}): Session => ({
  id: idOf(words),
  name: 'Noor Karim',
  reason: 'What a member sees on Approvals',
  is_open: false,
  reads_as: { role: 'member', member: { id: idOf('lin'), name: 'Lin Wei', via: null } },
  started_at: '2027-01-12T07:30:00.000Z',
  ends_at: '2027-01-12T07:47:00.000Z',
  how_ended: 'by_hand',
  duration_seconds: 1020,
  writing: null,
  screens: ['Approvals'],
  operations: ['approval.list', 'queue.get'],
  ...more,
});
const open = session('open session', {
  is_open: true,
  how_ended: null,
  ends_at: '2027-01-12T09:20:00.000Z',
  reads_as: { role: 'admin', member: null },
  writing: { enabled_at: '2027-01-12T08:55:00.000Z', reason: 'To mend a mailbox' },
  screens: [],
  operations: [],
});
const call = (words: string, more: Partial<Call> = {}): Call => ({
  id: idOf(words),
  at: '2027-01-12T08:28:00.000Z',
  login_id: login,
  token_id: null,
  client: 'Claude Code',
  person: { identity_id: idOf('dana identity'), name: 'Dana Reyes' },
  level: 'operate',
  tool: 'superseo_read',
  operation: 'fact.list',
  effect: 'READ',
  outcome: 'ok',
  refusal: null,
  duration_ms: 12,
  ...more,
});
const calls = [
  call('a read'),
  call('a refusal', { outcome: 'refused', refusal: { reason: 'level', needs: 'administer' } }),
  call('a script', {
    login_id: null,
    token_id: idOf('token'),
    person: null,
    level: null,
    operation: null,
    effect: null,
    tool: 'superseo_wait',
  }),
];

const answers: Answers<'main'> = {
  'org.audit_list': auditOf(),
  'org.access_list': ({ kind }) =>
    ok({
      items: kind === undefined ? [read('file'), code, step] : [step],
      next_cursor: null,
      support_sessions: [open, session('ended session')],
    }),
  'mcp.call_list': ok({
    items: calls,
    next_cursor: null,
    counts: { total: 3, refused: 1, waiting: 2, by_effect: { READ: 1, WRITE: 0, DANGER: 0, none: 1 } },
    hours: [],
  }),
};
type Options = Omit<NonNullable<Parameters<typeof renderScreen<'AccessLog'>>[1]>, 'answers'>;
const draw = (options: Options = {}, more: Answers<'main'> = {}) =>
  renderScreen('AccessLog', { ...options, answers: { ...answers, ...more } });
const part = (anchor: string) => within(page.getByTestId(anchor));
const text = (anchor: string) => page.getByTestId(anchor).textContent ?? '';
const shown = () =>
  [...document.querySelectorAll<HTMLElement>('[data-testid^="row-"]')].map((one) => one.dataset.testid);
const rowOf = (words: string) => `row-${idOf(words)}`;
const from = '2027-01-11T09:00:00.000Z';

conformsToList('AccessLog', { params: { call: idOf('refused') }, answers });

describe('the head', () => {
  it('counts what is on record and what was refused, over the range', async () => {
    const drawn = await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '5 changes and refused calls on record. 1 was refused, with its reason.',
    );
    expect(page.getByText('Settings · access log · from Mon 11 Jan, 09:00')).not.toBeNull();
    expect(page.getByTestId('to-catalog').getAttribute('href')).toBe('/settings/operations');
    expect(drawn.api.callsOf('org.audit_list').map(({ input }) => input)).toEqual([
      { from, limit: 1, with_activity: true },
      { from, limit: 20, with_activity: true },
    ]);
  });

  it('says that none was refused', async () => {
    await draw(
      {},
      { 'org.audit_list': auditOf([row('by hand')], { ...activity, by_outcome: [], total: 1 }) },
    );
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '1 change or refused call on record. None was refused.',
    );
  });

  it('reads all of it again when asked, and when an approval is decided', async () => {
    const drawn = await draw();
    const before = drawn.api.callsOf('org.audit_list').length;
    await drawn.press('Read it again');
    expect(drawn.api.callsOf('org.audit_list')).toHaveLength(before + 2);
    await drawn.event('approval.approved');
    expect(drawn.api.callsOf('org.audit_list')).toHaveLength(before + 4);
    expect(drawn.api.callsOf('mcp.call_list').length).toBeGreaterThan(1);
  });
});

describe('who was at work', () => {
  it('has a lane for each kind that did something, and names the quiet ones', async () => {
    await draw();
    expect(text('work')).toContain('People1 row');
    expect(text('work')).toContain('The platform’s agents3 rows');
    expect(page.queryByTestId('work-support')).toBeNull();
    expect(text('work')).toContain('Nothing in this range: Coding agents and Support.');
    expect(text('work')).toContain('Each lane has its own scale');
  });

  it('is a sentence for each lane on a phone', async () => {
    await draw({ width: 'phone' });
    expect(
      page.getByText('The platform’s agents: 3 in all, and at most 1 in one bar, from 21:00.'),
    ).not.toBeNull();
  });

  it('says when nobody was', async () => {
    const none = { by_hour: [], by_caller: [], by_outcome: [], total: 0 };
    await draw({}, { 'org.audit_list': auditOf([], none) });
    expect(page.getByText('Nobody was at work in this range.')).not.toBeNull();
    expect(text('no-rows')).toBe('No row in this range. Take a longer one.');
  });
});

describe('who did what', () => {
  it('names both identities, how it was released and where it came from', async () => {
    await draw();
    expect(shown()).toEqual(rows.map(({ id }) => `row-${id}`));
    expect(text(rowOf('refused'))).toContain('Dana Reyesthrough Claude Code');
    expect(text(rowOf('refused'))).toContain('RefusedThe login’s level does not reach this operation.MCP');
    expect(text(rowOf('standing'))).toContain('The drafterfor Pad');
    expect(text(rowOf('standing'))).toContain('Standing approval of Dana Reyes');
    expect(text(rowOf('default'))).toContain('The platformjob decision.default');
    expect(text(rowOf('waiting'))).toContain('It waits for a person');
    expect(part(rowOf('standing')).getByRole('link', { name: 'its run' }).getAttribute('href')).toBe(
      `/runs/${run}`,
    );
    expect(page.getByText('Mon 11 Jan')).not.toBeNull();
    expect(page.getByTestId('to-kept').getAttribute('href')).toBe('/settings/data?part=kept');
  });

  it.each([
    [{ range: '7d' }, { from: '2027-01-05T09:00:00.000Z' }],
    [{ range: '28d' }, { from: '2026-12-15T09:00:00.000Z' }],
    [{ range: 'a year' }, { from }],
    [{ outcome: 'refused' }, { from, outcome: 'refused' }],
    [{ outcome: 'no such' }, { from }],
    [{ actor: 'job' }, { from, caller_kind: 'job' }],
    [{ actor: `member:${dana}` }, { from, membership_id: dana }],
    [{ actor: `login:${login}` }, { from, login_id: login }],
    [{ actor: `run:${run}` }, { from, run_id: run }],
    [{ actor: 'type:drafter' }, { from, agent_type: 'drafter' }],
    [{ actor: 'type:nobody' }, { from }],
    [{ actor: 'member:not-an-id' }, { from }],
  ])('asks for what the address says: %o', async (params, expected) => {
    const drawn = await draw({ params });
    expect(drawn.api.callsOf('org.audit_list')[1]?.input).toEqual({
      limit: 20,
      with_activity: true,
      ...expected,
    });
  });

  it('is filtered by a press, says how many match, and is cleared', async () => {
    const drawn = await draw();
    await drawn.user.click(part('outcome').getByText('Refused'));
    await drawn.settle();
    expect(drawn.address()).toBe('/settings/access-log?outcome=refused');
    expect(shown()).toEqual([rowOf('refused')]);
    expect(text('shown')).toBe('Showing 1 of 5');
    await drawn.user.click(part('actor').getByText('People'));
    await drawn.settle();
    expect(text('no-rows')).toContain('No row matches in this range.');
    await drawn.press('Clear the filter');
    expect(drawn.address()).toBe('/settings/access-log');
    await drawn.press('7 days');
    expect(drawn.address()).toBe('/settings/access-log?range=7d');
  });

  it('reads the next page', async () => {
    const drawn = await draw(
      {},
      {
        'org.audit_list': ({ cursor, limit }) =>
          ok({
            items: cursor === undefined ? [row('by hand')] : [turnedDown],
            next_cursor: cursor === undefined && limit === 20 ? 'second' : null,
            activity: cursor === undefined ? activity : null,
          }),
      },
    );
    expect(shown()).toEqual([rowOf('by hand')]);
    await drawn.press(/more/i);
    expect(shown()).toEqual([rowOf('by hand'), rowOf('refused')]);
  });
});

describe('one row', () => {
  it('opens in the address, and says of a refusal its reason, what it needed and that nothing changed', async () => {
    const drawn = await draw();
    await drawn.press('settings.autonomy_set');
    expect(drawn.address()).toBe(`/settings/access-log?call=${turnedDown.id}`);
    expect(drawn.api.callsOf('org.audit_list').at(-1)?.input).toEqual({ id: turnedDown.id, limit: 1 });
    const refusal = part('refusal');
    expect(refusal.getByText('Refused, and nothing changed')).not.toBeNull();
    expect(refusal.getByText('level')).not.toBeNull();
    expect(refusal.getByText('An agent login at Administer')).not.toBeNull();
    expect(page.getByTestId('to-logins').getAttribute('href')).toBe(`/settings/agent-logins?login=${login}`);
    expect(page.getByTestId('to-operation').getAttribute('href')).toBe(
      '/settings/operations?operation=settings.autonomy_set',
    );
    await drawn.press('Close');
    expect(drawn.address()).toBe('/settings/access-log');
  });

  it.each([
    ['role', 'admin', 'Needs an admin'],
    ['never', null, 'A person does this on its own screen. The catalog names it.'],
    ['limit', '20 a day', '20 a day'],
  ] as const)('says what a refusal for %s needed', async (reason, needs, words) => {
    const one = row('other', { outcome: 'refused', refusal: { reason, needs } });
    await draw({ params: { call: one.id } }, { 'org.audit_list': auditOf([one]) });
    expect(part('refusal').getByText(words)).not.toBeNull();
    expect(page.queryByTestId('to-logins')).toBeNull();
  });

  it('leads to the approval, the standing approval, the record and the run', async () => {
    await draw({ params: { call: standing.id } });
    expect(page.queryByTestId('refusal')).toBeNull();
    expect(page.getByTestId('to-approval').getAttribute('href')).toBe(`/approvals/${idOf('approval')}`);
    expect(page.getByTestId('to-standing').getAttribute('href')).toBe(
      `/standing/${idOf('standing approval')}`,
    );
    expect(page.getByTestId('to-record').getAttribute('href')).toContain(idOf('draft'));
    expect(page.getByTestId('to-run').getAttribute('href')).toBe(`/runs/${run}`);
    expect(part('one-row').getByRole('region', { name: 'What else is on record' }).textContent).toContain(
      '"quota_used": 3',
    );
  });

  it('shows a decision without a person, with the job and the reason', async () => {
    await draw({ params: { call: byDefault.id } });
    expect(part('one-row').getByText('job decision.default')).not.toBeNull();
    expect(part('one-row').getByText('Nobody answered in 48 hours')).not.toBeNull();
  });

  it.each([
    ['refused', 'only-member', `member%3A${dana}`],
    ['refused', 'only-login', `login%3A${login}`],
    ['standing', 'only-type', 'type%3Adrafter'],
    ['standing', 'only-run', `run%3A${run}`],
  ])('of %s narrows the log by %s', async (words, anchor, expected) => {
    const drawn = await draw({ params: { call: idOf(words) } });
    await drawn.user.click(page.getByTestId(anchor));
    await drawn.settle();
    expect(drawn.address()).toBe(`/settings/access-log?actor=${expected}`);
    // The reads are kept by no member, login or run, and the page says so.
    expect(text('reads')).toContain('The reads cannot be narrowed to one member, login or run.');
  });

  it('says that there is no such row', async () => {
    await draw({ params: { call: idOf('nothing') } });
    expect(page.getByTestId('not-here')).not.toBeNull();
  });
});

describe('the calls of coding agents', () => {
  it('stand with who, the level, the outcome and the time each took', async () => {
    await draw();
    expect(text('calls')).toContain('3 calls, reads too');
    expect(text('calls')).toContain('1 refused');
    expect(text('calls')).toContain('2 waiting for a person');
    const first = part(`call-${idOf('a read')}`);
    expect(first.getByText('Dana Reyes · Claude Code · Operate · 12 ms')).not.toBeNull();
    expect(first.getByRole('link', { name: 'The login' }).getAttribute('href')).toBe(
      `/settings/agent-logins?login=${login}`,
    );
    expect(text(`call-${idOf('a script')}`)).toContain('A script’s token');
  });

  it('are of the login that was chosen, and are not asked for a person', async () => {
    const one = await draw({ params: { actor: `login:${login}`, outcome: 'refused' } });
    expect(one.api.callsOf('mcp.call_list')[0]?.input).toEqual({
      from,
      limit: 20,
      login_id: login,
      outcome: 'refused',
    });
    one.unmount();
    const other = await draw({ params: { actor: 'person' } });
    expect(other.api.callsOf('mcp.call_list')).toEqual([]);
    expect(page.queryByTestId('calls')).toBeNull();
  });
});

describe('what was read', () => {
  it('has a row for each read, and of a sign-in code the account, the site and the time', async () => {
    const drawn = await draw({ params: { actor: 'job' } });
    expect(drawn.api.callsOf('org.access_list').map(({ input }) => input)).toContainEqual({
      from,
      limit: 20,
      caller_kind: 'job',
    });
    const row = text(`read-${code.id}`);
    expect(row).toContain('A sign-in code was read by rule');
    expect(row).toContain('login@directory.example');
    expect(row).toContain('Account: codonic');
    expect(row).toContain('Site: directory.example');
    expect(row).toContain('Tue 12 Jan, 03:12');
    expect(text(`read-${step.id}`)).toContain('Opened a screen');
    expect(text(`read-${idOf('file')}`)).toContain('docs/install.md');
  });
});

describe('the support sessions', () => {
  it('that is open stands at the top, and one that ended under the others', async () => {
    await draw();
    const now = page.getByTestId(`support-${open.id}`);
    expect(now.textContent).toContain('Noor Karim is viewing your organization');
    expect(now.textContent).toContain('It ends by Tue 12 Jan, 09:20');
    expect(now.textContent).toContain('Writing was turned on at Tue 12 Jan, 08:55: To mend a mailbox');
    expect(now.compareDocumentPosition(page.getByTestId('changes')) & 4).toBe(4);
    const ended = part('support').getByTestId(`support-${idOf('ended session')}`);
    expect(ended.textContent).toContain('As Lin Wei, Member · It took 17 minutes · closed by hand');
    expect(ended.textContent).toContain('What a member sees on Approvals');
    expect(ended.textContent).toContain('Nothing. The session is read only.');
    expect(ended.textContent).toContain('approval.list · queue.get');
  });

  it('says that there was none', async () => {
    await draw({}, { 'org.access_list': ok({ items: [], next_cursor: null, support_sessions: [] }) });
    expect(text('support')).toContain('did not view your organization in this range');
    expect(text('reads')).toContain('No read that deserves a record in this range.');
  });
});

describe('the export', () => {
  const exported = ok<DataOf<'main', 'org.export_start'>>({
    file_id: idOf('file'),
    name: 'Access log',
    state: 'preparing',
    content_type: 'application/json',
    size_bytes: null,
    product_id: null,
    holds: { records: ['audit_log', 'access_log', 'mcp_calls'] },
    made_by: { id: dana, name: 'Dana Reyes', via: null },
    run_id: null,
    schedule: null,
    created_at: '2027-01-12T09:00:00.000Z',
    ready_at: null,
    expires_at: null,
    failed_reason: null,
    format: 'json',
  });

  it('asks for all three logs of the range, and leads to Data', async () => {
    const drawn = await draw({}, { 'org.export_start': exported });
    await drawn.press('Export');
    expect(page.getByText(/from 11 Jan 2027 to 12 Jan 2027/)).not.toBeNull();
    await drawn.press('Start the export');
    expect(drawn.api.callsOf('org.export_start').map(({ input }) => input)).toEqual([
      {
        records: ['audit_log', 'access_log', 'mcp_calls'],
        format: 'json',
        name: 'Access log, 11 Jan 2027 to 12 Jan 2027',
        from: '2027-01-11',
        to: '2027-01-12',
      },
    ]);
    expect(page.getByText('The export is being made. It is listed on Data.')).not.toBeNull();
    expect(page.getByTestId('to-data').getAttribute('href')).toBe('/settings/data?part=exports');
  });

  it('holds one log for a spreadsheet', async () => {
    const drawn = await draw({}, { 'org.export_start': exported });
    await drawn.press('Export');
    await drawn.user.selectOptions(
      page.getByRole('combobox', { name: 'What it holds' }),
      'What was read, for a spreadsheet',
    );
    await drawn.settle();
    await drawn.press('Start the export');
    expect(drawn.api.callsOf('org.export_start')[0]?.input).toMatchObject({
      records: ['access_log'],
      format: 'csv',
    });
  });

  it('says what was refused, and that no answer came', async () => {
    const drawn = await draw(
      {},
      { 'org.export_start': refused('limit', 'Two exports are being made. Wait for one.') },
    );
    await drawn.press('Export');
    await drawn.press('Start the export');
    expect(page.getByText('Two exports are being made. Wait for one.')).not.toBeNull();
    expect(page.queryByTestId('to-data')).toBeNull();
    drawn.api.answer({ 'org.export_start': broken });
    await drawn.press('Start the export');
    expect(part('export-dialog').getByRole('button', { name: 'Retry' })).not.toBeNull();
  });
});

describe('the states', () => {
  it('shows that it is being read, with no count', async () => {
    await draw({}, { 'org.audit_list': stuck, 'org.access_list': stuck, 'mcp.call_list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Access log');
    expect(shown()).toEqual([]);
  });

  it('shows what was refused and the way to try again', async () => {
    const drawn = await draw({}, { 'org.audit_list': refused('limit', 'Too many calls.') });
    expect(page.getAllByText('Too many calls.').length).toBeGreaterThan(0);
    drawn.unmount();
    const lost = await draw({}, { 'mcp.call_list': broken });
    await lost.user.click(part('calls').getByRole('button', { name: 'Retry' }));
    await lost.settle();
    expect(lost.api.callsOf('mcp.call_list')).toHaveLength(2);
  });

  it('keeps the last rows when new ones do not come', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'org.audit_list': away });
    await drawn.press('Read it again');
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);
    expect(shown()).toHaveLength(5);
  });

  it('says when the answer was cut', async () => {
    await draw(
      {},
      {
        'mcp.call_list': ok(
          { items: calls, next_cursor: null, counts: null, hours: [] },
          { part: { n: 3, of: 214, narrow: 'by login' } },
        ),
      },
    );
    expect(part('calls').getByTestId('part')).not.toBeNull();
  });

  it('can be read with no connection, and exports nothing', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(shown()).toHaveLength(5);
    expect(page.getAllByText('No connection').length).toBeGreaterThan(0);
    expect(page.getByRole('button', { name: /^Export/ }).getAttribute('aria-disabled')).toBe('true');
  });

  it('is for an admin', async () => {
    const drawn = await draw(
      { person: 'member' },
      { 'member.list': refused('not_found', 'Nobody is there.') },
    );
    expect(page.queryByTestId('changes')).toBeNull();
    expect(drawn.api.callsOf('org.audit_list')).toEqual([]);
  });
});
