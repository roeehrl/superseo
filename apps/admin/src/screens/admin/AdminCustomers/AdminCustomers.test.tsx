import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  personOf,
  refused,
  signedInJustNow,
  stuck,
  waits,
} from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { amountOf } from './parts/amount.tsx';
import type {
  Ceiling,
  Change,
  Customer,
  CustomerList,
  Detail,
  Limit,
  Plan,
  Request,
  RequestDetail,
  Subject,
  SwitchState,
} from './parts/customer.ts';

const codonic = fixedId('organization', 'codonic');
const tidewater = fixedId('organization', 'tidewater');
const request = fixedId('platform_approval', 'delete');
const now = '2027-01-12T09:00:00.000Z';

const customerOf = (more: Partial<Customer> = {}): Customer => ({
  id: codonic,
  name: 'Codonic',
  state: 'active',
  plan: { key: 'internal', name: 'Internal' },
  created_at: '2026-11-02T08:30:00.000Z',
  people: {
    count: 4,
    first: [
      { membership_id: fixedId('membership', 'dana'), name: 'Dana Reyes', role: 'owner' },
      { membership_id: fixedId('membership', 'omar'), name: 'Omar Haddad', role: 'admin' },
    ],
  },
  products: { count: 3, limit: 5 },
  model_spend_today: { spent_micros: 1_840_000, budget_micros: 6_000_000, limit_micros: 25_000_000 },
  ceiling: 'full',
  runners: { enrolled: 1, online: 1 },
  health: {
    state: 'look',
    signs: [
      { sign: 'abuse_flags', count: 1 },
      { sign: 'standing_approvals_paused', count: 2 },
    ],
  },
  runs_alone_until: '2027-02-01T09:00:00.000Z',
  requests_waiting: 1,
  ...more,
});
const first = customerOf();
const suspended = customerOf({
  id: tidewater,
  name: 'Tidewater',
  state: 'suspended',
  plan: { key: 'team', name: 'Team' },
  products: { count: 1, limit: null },
  model_spend_today: { spent_micros: 10_000, budget_micros: null, limit_micros: null },
  runners: { enrolled: 0, online: 0 },
  health: { state: 'ok', signs: [] },
  requests_waiting: 0,
});
const listOf = (items: Customer[], more: Partial<CustomerList> = {}) =>
  ok({
    items,
    next_cursor: null,
    totals: {
      organizations: items.length,
      suspended: items.filter(({ state }) => state === 'suspended').length,
      owner_invitations: 1,
    },
    read_at: now,
    ...more,
  } satisfies CustomerList);

const limitOf = (key: PlanLimitKey, more: Partial<Limit> = {}): Limit => {
  const { name, counts, unit } = planLimits.find((one) => one.key === key) as (typeof planLimits)[number];
  return {
    key,
    name,
    counts,
    unit,
    value: 5,
    plan_value: 5,
    set_by: 'plan',
    used: 3,
    state: 'open',
    own: null,
    ...more,
  };
};
const limits = [
  limitOf('products'),
  limitOf('model_spend_day', { value: 25_000_000, plan_value: 25_000_000, used: 1_840_000 }),
  limitOf('runs_at_once', {
    value: 4,
    plan_value: 2,
    used: 2,
    set_by: 'own',
    own: { set_by: 'Ada Berg', set_at: '2027-01-03T11:20:00.000Z', reason: 'Three supervisors overlap' },
  }),
  limitOf('mailboxes', { value: 2, plan_value: 2, used: 2, state: 'reached' }),
  limitOf('files_kept', { value: null, plan_value: null, used: 1_900_000_000 }),
];

const switchOf = (key: SwitchState['key'], more: Partial<SwitchState> = {}): SwitchState => ({
  key,
  name: key,
  does: `What ${key} does`,
  on_means: 'stopped',
  org_id: null,
  org_name: null,
  mailbox_id: null,
  is_on: false,
  hard_off: false,
  reason: '',
  set_by: null,
  set_at: null,
  ...more,
});
const own = { org_id: codonic, org_name: 'Codonic' };
const cloud = switchOf('cloud_signed_in', {
  ...own,
  name: 'Signed-in sessions in the cloud',
  on_means: 'allowed',
  is_on: true,
  set_at: '2026-12-14T10:00:00.000Z',
  set_by: 'Ada Berg',
  reason: 'The runner is off at night',
});
const readOnly = switchOf('read_only', { name: 'Read only', hard_off: true });
const switches = [
  switchOf('kill.outbound', { name: 'Stop all sending' }),
  readOnly,
  switchOf('cloud_signed_in', { name: 'Signed-in sessions in the cloud', on_means: 'allowed' }),
  switchOf('kill.org_agents', { ...own, name: 'Stop the agents' }),
  cloud,
  switchOf('abuse.suspend', { ...own, name: 'Suspend one organization' }),
];

const subjectOf = (key: Subject['key'], more: Partial<Subject> = {}): Subject => ({
  key,
  covers: `What ${key} covers`,
  level: 'full',
  comes_from: 'ceiling',
  shows: 'Full text, with versions',
  in_force: 'full',
  set: null,
  ...more,
});
const ceiling: Ceiling = {
  org_id: codonic,
  org_name: 'Codonic',
  plan: 'internal',
  level: 'full',
  set: { by: 'Ada Berg', at: '2026-11-02T08:30:00.000Z', reason: 'The owner’s own organization' },
  starting_level: 'read',
  own_level: null,
  subjects: [
    subjectOf('safety_layers', { comes_from: 'fixed' }),
    subjectOf('run_trace'),
    subjectOf('base_instructions'),
    subjectOf('playbooks'),
    subjectOf('shared_knowledge', { in_force: 'read' }),
    subjectOf('platform_learning', {
      level: 'summaries',
      in_force: 'summaries',
      comes_from: 'override',
      set: { by: 'Ada Berg', at: '2026-12-14T10:05:00.000Z', reason: 'So that placeholders show' },
    }),
    subjectOf('evaluations'),
    subjectOf('model_routes'),
  ],
};

const detailOf = (customer: Customer, more: Partial<Detail> = {}): Detail => ({
  ...customer,
  time_zone: 'Europe/Berlin',
  suspended: null,
  sending_stopped: null,
  members: customer.people.first,
  invitations_open: 0,
  product_list: [
    {
      id: fixedId('product', 'mrfix'),
      name: 'MrFix',
      type: 'business_platform',
      state: 'planned',
      is_paused: false,
    },
    { id: fixedId('product', 'pad'), name: 'Pad', type: null, state: 'planned', is_paused: true },
  ],
  agents: {
    by_type: [
      { type: 'orchestrator', count: 1, paused: 0 },
      { type: 'supervisor', count: 3, paused: 1 },
    ],
    logins: [{ level: 'operate', count: 1 }],
    runs_today: 39,
    items_waiting: 5,
  },
  sent: {
    days: 28,
    counts: { email: 101, api: 46, pull_request: 2, browser: 5, by_hand: 19 },
    mailboxes: 2,
    mailboxes_paused_themselves: 1,
  },
  behind_walls: {
    mail_threads: 12,
    mail_messages: 40,
    repositories: 2,
    chats: 3,
    chat_messages: 21,
    browser_profiles: 4,
    browser_profiles_signed_out: 1,
    recordings: 6,
    vault_entries: 5,
  },
  running_alone: {
    until: '2027-02-01T09:00:00.000Z',
    first_stop_at: '2027-01-14T09:00:00.000Z',
    days: 28,
    standing_approvals: {
      by_state: [
        { state: 'active', count: 3 },
        { state: 'paused', count: 1 },
      ],
      by_kind: [{ kind: 'post_api', active: 2, paused: 1 }],
      paused_themselves: [{ trip: 'mail_health', count: 1 }],
    },
    released_standing: 20,
    held_for_person: 7,
    decided_by_default: 4,
    decided_by_default_undone: 1,
  },
  limits: {
    org_id: customer.id,
    org_name: customer.name,
    plan: { ...customer.plan, prices: [] },
    limits,
  },
  plan_since: '2026-11-02T08:30:00.000Z',
  billing_connected: false,
  level: ceiling,
  switches: [],
  notes: [
    { id: fixedId('note', 'first'), org_id: customer.id, note: 'The first one', by: 'Ada Berg', at: now },
  ],
  notes_count: 1,
  ...more,
});

const planOf = (more: Partial<Plan> = {}): Plan => ({
  key: 'internal',
  name: 'Internal',
  prices: [],
  limits: planLimits.map(({ key, name, counts, unit }) => ({ key, name, counts, unit, value: 5 })),
  is_offered: false,
  is_sold: false,
  starting_level: 'full',
  organizations: 1,
  changed_by: 'Ada Berg',
  changed_at: '2026-11-02T08:30:00.000Z',
  ...more,
});
const internal = planOf();
const team = planOf({
  key: 'team',
  name: 'Team',
  prices: [
    { amount_cents: 4_900, currency: 'USD', per: 'month', tax: 'added' },
    { amount_cents: 5_900, currency: 'EUR', per: 'month', tax: 'included' },
    { amount_cents: 49_000, currency: 'GBP', per: 'year', tax: null },
  ],
  is_sold: true,
  is_offered: true,
  organizations: 0,
  changed_at: null,
  changed_by: null,
});
const plansOf = (...plans: Plan[]) => ok({ plans });

const change: Change = {
  id: fixedId('audit', 'limit'),
  at: '2027-01-03T11:20:00.000Z',
  operation: 'plan.limit_set',
  effect: 'DANGER',
  outcome: 'ok',
  caller: {
    kind: 'person_agent',
    name: 'Ada Berg',
    identity_id: fixedId('identity', 'ada'),
    client: 'Claude Code',
    login_id: fixedId('login', 'ada'),
    job_kind: null,
    support_session_id: null,
  },
  channel: 'connector',
  organization: { id: codonic, name: 'Codonic' },
  record: { kind: 'plan_limit', id: null, name: 'Agent runs at once' },
  refusal: null,
  reason: 'Three supervisors overlap',
  details: {},
};
const refusedChange: Change = {
  ...change,
  id: fixedId('audit', 'refused'),
  operation: 'switch.set',
  outcome: 'refused',
  caller: { ...change.caller, client: null },
  record: null,
  reason: null,
  refusal: { reason: 'role', needs: 'owner' },
};
const changesOf = (...items: Change[]) =>
  ok({ items, next_cursor: null, counts: { total: 14, writes: 9, dangers: 5, named: 14 } });

const asked: RequestDetail = {
  id: request,
  operation: 'customer.delete',
  does: 'Asks to delete an organization.',
  organization: { id: codonic, name: 'Codonic' },
  asked_by: { identity_id: fixedId('identity', 'ada'), name: 'Ada Berg', via: 'Claude Code' },
  asked_at: '2027-01-11T14:00:00.000Z',
  reason: 'It was made to try the walls',
  state: 'pending',
  expires_at: '2027-01-18T14:00:00.000Z',
  fingerprint: 'sha256:9c4e',
  decided: null,
  used_at: null,
  counts: [
    { kind: 'products', row_count: 3, size_bytes: null },
    { kind: 'files', row_count: 12, size_bytes: 1_900_000_000 },
  ],
  what_happens: ['Every row of the organization is deleted.', 'Its files are deleted.'],
};
const { counts: _counts, what_happens: _happens, ...inList } = asked;
const requestsOf = (...items: Request[]) => ok({ items, next_cursor: null });

const answers: Answers<'admin'> = {
  'customer.list': listOf([first, suspended]),
  'customer.get': ({ org_id }) =>
    org_id === codonic
      ? ok(detailOf(first))
      : org_id === tidewater
        ? ok(detailOf(suspended))
        : refused('not_found', 'There is no such organization.'),
  'level.get': ok(ceiling),
  'plan.list': plansOf(internal, team),
  'switch.list': ({ org_id }) =>
    ok({ switches: org_id === undefined ? switches.filter((one) => one.org_id === null) : switches }),
  'audit.list': changesOf(change, refusedChange),
  'approval.list': requestsOf(inList),
  'approval.get': ok(asked),
};
type Options = Omit<NonNullable<Parameters<typeof renderScreen<'AdminCustomers'>>[1]>, 'answers'>;
const draw = (more: Answers<'admin'> = {}, options: Options = {}) =>
  renderScreen('AdminCustomers', { ...options, answers: { ...answers, ...more } });
const open = (more: Answers<'admin'> = {}, options: Options = {}) =>
  draw(more, { params: { org: codonic }, ...options });
const part = (anchor: string) => within(page.getByTestId(anchor));
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const text = (anchor: string) => page.getByTestId(anchor).textContent;
const isOff = (anchor: string) => page.getByTestId(anchor).getAttribute('aria-disabled') === 'true';
type Drawn = Awaited<ReturnType<typeof draw>>;
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Drawn, anchor: string, words: string) =>
  drawn.user.type(page.getByTestId(anchor), words);
const choose = async (drawn: Drawn, anchor: string, label: string) => {
  await drawn.user.selectOptions(part(anchor).getByRole('combobox'), label);
  await drawn.settle();
};
/** A DANGER line: nothing goes out with `confirm` before the yes, and then the same input does. */
const confirmed = async (
  drawn: Drawn,
  operation: Parameters<Drawn['api']['callsOf']>[0],
  anchor: string,
  input: object,
) => {
  await press(drawn, anchor);
  expect(drawn.api.callsOf(operation).map(({ confirm }) => confirm)).toEqual([false]);
  expect(page.getByTestId('confirm')).not.toBeNull();
  await press(drawn, 'confirm-yes');
  const calls = drawn.api.callsOf(operation);
  expect(calls.map(({ confirm }) => confirm)).toEqual([false, true]);
  expect(calls[1]?.input).toEqual(input);
};

conformsToList('AdminCustomers', { params: { org: codonic }, answers });

describe('the list', () => {
  it('says how many there are, and has the use and the health of each', async () => {
    await draw();
    expect(title()).toBe('2 organizations use the platform. One of them is suspended.');
    expect(text('organizations')).toContain('1 first owner invited and not here yet');
    const row = text(`org-${codonic}`);
    for (const said of ['Internal', '4 people', '3 of 5', '$1.84 of $6.00', '1 of 1 online', '1 open flag'])
      expect(row).toContain(said);
    expect(row).toContain('2 standing approvals are paused');
    expect(row).toContain('1 request waits');
    const other = part(`org-${tidewater}`);
    expect(other.getByText('Suspended')).not.toBeNull();
    expect(other.getByText('none enrolled')).not.toBeNull();
    expect(other.getByRole('link', { name: 'See why, in Abuse' }).getAttribute('href')).toBe(
      `/abuse?org=${tidewater}`,
    );
    expect(page.queryByTestId('one-organization')).toBeNull();
  });

  it('opens one from its name', async () => {
    const drawn = await draw();
    await drawn.press('Codonic');
    expect(drawn.address()).toBe(`/customers/${codonic}`);
    expect(page.getByTestId('one-organization')).not.toBeNull();
  });

  it('opens on the only one there is', async () => {
    const drawn = await draw({ 'customer.list': listOf([first]) });
    expect(title()).toBe('Codonic is the only organization.');
    expect(drawn.api.callsOf('customer.get')).toMatchObject([{ input: { org_id: codonic } }]);
    expect(page.getByTestId('one-organization')).not.toBeNull();
  });

  it('is filtered by plan and by state, in the address', async () => {
    const drawn = await draw({}, { params: { plan: 'team' } });
    expect(drawn.api.callsOf('customer.list')).toMatchObject([{ input: { limit: 25, plan: 'team' } }]);
    drawn.api.answer({
      'customer.list': listOf([], { totals: { organizations: 2, suspended: 1, owner_invitations: 0 } }),
    });
    await choose(drawn, 'filter-state', 'Active');
    expect(drawn.address()).toContain('state=active');
    expect(drawn.api.callsOf('customer.list').at(-1)?.input).toEqual({
      limit: 25,
      plan: 'team',
      state: 'active',
    });
    expect(page.getByText(/^No organization has this plan and this state\./)).not.toBeNull();
    await choose(drawn, 'filter-plan', 'Any plan');
    expect(drawn.address()).not.toContain('plan=');
  });
});

describe('its states', () => {
  it('waits with its name as the title, and shows no zero', async () => {
    const drawn = await draw({ 'customer.list': stuck });
    expect(title()).toBe('Customers');
    expect(page.queryByTestId(`org-${codonic}`)).toBeNull();
    drawn.api.answer({ 'customer.list': listOf([first, suspended]) });
    await drawn.settle();
    expect(page.getByTestId(`org-${codonic}`)).not.toBeNull();
  });

  it('says what to do where nobody is here yet', async () => {
    await draw({ 'customer.list': listOf([]) });
    expect(page.getByText('No organization is here yet. Invite the first owner of one.')).not.toBeNull();
  });

  it('says how much of a long list it shows, and reads the next page', async () => {
    const { data } = listOf([first], { next_cursor: 'next' });
    const drawn = await draw({
      'customer.list': [ok(data, { part: { n: 1, of: 90, narrow: 'Choose a plan.' } }), listOf([suspended])],
    });
    expect(text('part')).toContain('90');
    await drawn.press('Show more');
    expect(drawn.api.callsOf('customer.list').at(-1)).toMatchObject({ input: { cursor: 'next' } });
    expect(page.getByTestId(`org-${tidewater}`)).not.toBeNull();
  });

  it('says why it was refused, why nothing came, and that one is gone', async () => {
    const refusal = await draw({ 'customer.list': refused('invalid', 'There is no such state.') });
    expect(page.getByText('There is no such state.')).not.toBeNull();
    refusal.unmount();
    const fault = await draw({ 'plan.list': broken });
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
    fault.unmount();
    await draw({}, { params: { org: fixedId('organization', 'none') } });
    expect(part('no-organization').getByText(/^There is no such organization/)).not.toBeNull();
    expect(page.getByRole('link', { name: 'See all organizations' }).getAttribute('href')).toBe('/customers');
  });

  it('keeps the last reading when it could not be read again, and changes nothing offline', async () => {
    const drawn = await open({
      'customer.note_add': ok(detailOf(first).notes[0] as Detail['notes'][number]),
    });
    drawn.api.answer({ 'customer.get': away });
    await type(drawn, 'note-text', 'Another one');
    await press(drawn, 'note-add');
    expect(page.getAllByTestId('not-refreshed')[0]?.textContent).toContain('09:00');
    expect(page.getByTestId('one-organization')).not.toBeNull();
    await act(async () => drawn.platform.setOnline(false));
    await drawn.settle();
    expect(isOff('ceiling-set')).toBe(true);
  });

  it('reads the switches again when the stream tells of a pause', async () => {
    const drawn = await open();
    const before = drawn.api.callsOf('switch.list').length;
    await drawn.event('pause.started');
    await drawn.pass(300);
    expect(drawn.api.callsOf('switch.list').length).toBeGreaterThan(before);
  });
});

describe('one organization', () => {
  it('has who it is and what is behind the walls, as counts', async () => {
    await open();
    expect(title()).toBe('Codonic has 2 things to look at.');
    const one = text('one-organization');
    for (const said of [
      codonic,
      'Orchestrator: 1',
      'Supervisors: 3, 1 of them paused',
      '39 runs today',
      '5 items wait for its people',
      'Operate: 1',
      '101 emails',
      '12 mail threads with 40 messages',
      '4 browser profiles, 1 signed out',
      '5 vault entries',
    ])
      expect(one).toContain(said);
    expect(part('people').getByText('Dana Reyes')).not.toBeNull();
    expect(part('products').getByText('Business platform')).not.toBeNull();
    expect(part('products').getByText('Paused')).not.toBeNull();
    expect(page.getByTestId('view-as').getAttribute('href')).toBe('/support');
    expect(page.getByTestId('sending-record').getAttribute('href')).toBe(`/abuse?org=${codonic}`);
    expect(page.getByTestId('audit-rows').getAttribute('href')).toBe(`/records?org=${codonic}`);
  });

  it('is marked where it is suspended, with the way to Abuse', async () => {
    const stop = { at: '2027-01-11T10:00:00.000Z', reason: 'Complaints', by: 'Ada Berg' };
    await open({
      'customer.get': ok(
        detailOf({ ...first, state: 'suspended' }, { suspended: stop, sending_stopped: stop }),
      ),
    });
    expect(title()).toBe('Codonic is suspended.');
    expect(part('suspended').getByText(/by Ada Berg · Complaints$/)).not.toBeNull();
    expect(part('sending-stopped').getByRole('link').getAttribute('href')).toBe(`/abuse?org=${codonic}`);
  });

  it('says how it runs alone, in dates and counts', async () => {
    await open();
    expect(text('runs-alone-until')).toContain('1 Feb');
    expect(text('released-standing')).toContain('20');
    expect(text('held-for-person')).toContain('7');
    expect(text('decided-by-default')).toContain('1 was undone');
    expect(part('running-alone').getByText('Its mailbox paused itself: 1')).not.toBeNull();
    expect(text('standing-post_api')).toContain('Posts through the API');
  });

  it('says so where no date was worked out and nothing stands', async () => {
    const { running_alone: alone } = detailOf(first);
    await open({
      'customer.get': ok(
        detailOf(first, {
          running_alone: {
            ...alone,
            until: null,
            first_stop_at: null,
            standing_approvals: { by_state: [], by_kind: [], paused_themselves: [] },
          },
        }),
      ),
    });
    expect(part('running-alone').getByText('No date was worked out for this organization.')).not.toBeNull();
    expect(part('running-alone').getByText('It has no standing approval.')).not.toBeNull();
    expect(part('running-alone').getByText('None did.')).not.toBeNull();
  });

  it('has the changes that name it, with who made them and why', async () => {
    await open();
    expect(text('changes')).toContain('14 in all');
    expect(text(`change-${change.id}`)).toContain(
      'Ada Berg through Claude Code · Agent runs at once · Three supervisors overlap',
    );
    expect(text(`change-${refusedChange.id}`)).toContain('Refused');
    expect(part('changes').getByRole('link', { name: 'All of them, in Records' }).getAttribute('href')).toBe(
      `/records?org=${codonic}`,
    );
  });

  it('takes a note, which holds an agent back while it is typed', async () => {
    const note = {
      id: fixedId('note', 'new'),
      org_id: codonic,
      note: 'Asked for a test',
      by: 'Ada',
      at: now,
    };
    const drawn = await open({ 'customer.note_add': ok(note) });
    expect(isOff('note-add')).toBe(true);
    await type(drawn, 'note-text', 'Asked for a test');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    drawn.api.answer({ 'customer.get': ok(detailOf(first, { notes: [note], notes_count: 2 })) });
    await press(drawn, 'note-add');
    expect(drawn.api.callsOf('customer.note_add')).toMatchObject([
      { input: { org_id: codonic, note: 'Asked for a test' } },
    ]);
    expect(text(`note-${note.id}`)).toContain('Asked for a test');
    expect(page.getByText('Showing the newest 1 of 2')).not.toBeNull();
    expect((page.getByTestId('note-text') as HTMLTextAreaElement).value).toBe('');
  });
});

describe('its plan and its limits', () => {
  it('has the price as each seller words it, and who sells it', async () => {
    await open({
      'customer.get': ok(
        detailOf(first, {
          billing_connected: true,
          limits: {
            ...detailOf(first).limits,
            plan: { key: 'team', name: 'Team', prices: team.prices },
          },
        }),
      ),
    });
    const plan = text('plan');
    expect(plan).toContain('$49.00 a month, and tax comes on top');
    expect(plan).toContain('€59.00 a month, tax included');
    expect(plan).toContain('£490.00 a year, and tax may come on top');
    expect(plan).toContain('Known at the payment provider');
    expect(part('plan-internal').getByText('No price')).not.toBeNull();
    expect(part('plan-team').getByText('Sold by NimerPay')).not.toBeNull();
    expect(part('plan-team').getByText(/^Never saved/)).not.toBeNull();
  });

  it('assigns a plan after a reason and the yes', async () => {
    const drawn = await open({
      'plan.assign': [needsConfirm('Codonic would get the limits of Team.'), ok(detailOf(first).limits)],
    });
    expect(isOff('assign-set')).toBe(true);
    await choose(drawn, 'assign-plan', 'Team');
    await type(drawn, 'assign-reason', 'It pays now');
    await confirmed(drawn, 'plan.assign', 'assign-set', {
      org_id: codonic,
      plan: 'team',
      reason: 'It pays now',
    });
    expect(page.getByText('The plan is assigned, and its limits hold.')).not.toBeNull();
  });

  it('flags a limit that is reached, and says who set one', async () => {
    await open();
    expect(part('limit-mailboxes').getByText('Reached')).not.toBeNull();
    expect(text('limit-model_spend_day')).toContain('$25.00');
    expect(text('limit-files_kept')).toContain('1.9 GB');
    expect(text('limit-files_kept')).toContain('No limit');
    expect(text('limit-runs_at_once')).toContain(
      'Its own since 3 Jan 2027, by Ada Berg · Three supervisors overlap · the plan gives 2',
    );
  });

  it('sets a limit in the unit that a person thinks in', async () => {
    const drawn = await open({
      'plan.limit_set': [
        needsConfirm('Codonic could spend $40.00 a day.'),
        ok({ org_id: codonic, org_name: 'Codonic', limit: limits[1] as Limit }),
      ],
    });
    await press(drawn, 'change-model_spend_day');
    expect((page.getByTestId('limit-value') as HTMLInputElement).value).toBe('25');
    await drawn.user.clear(page.getByTestId('limit-value'));
    await type(drawn, 'limit-value', 'x');
    expect(page.getByText('Write a number, such as 2.5')).not.toBeNull();
    await drawn.user.clear(page.getByTestId('limit-value'));
    await type(drawn, 'limit-value', '40.5');
    await type(drawn, 'limit-reason', 'A launch week');
    await confirmed(drawn, 'plan.limit_set', 'limit-set', {
      org_id: codonic,
      key: 'model_spend_day',
      value: 40_500_000,
      reason: 'A launch week',
    });
    expect(page.getByText('The limit holds from now on.')).not.toBeNull();
  });

  it('gives a limit back to the plan, and takes every limit away', async () => {
    const reverted = limitOf('runs_at_once', {
      value: 2,
      plan_value: 2,
      used: 2,
      set_by: 'plan',
      own: null,
    });
    const back = await open({
      'plan.limit_set': [
        needsConfirm('The plan’s 2 would hold.'),
        ok({ org_id: codonic, org_name: 'Codonic', limit: reverted }),
      ],
    });
    await press(back, 'change-runs_at_once');
    await press(back, 'limit-plan');
    await type(back, 'limit-reason', 'The week is over');
    back.api.answer({
      'customer.get': ok(
        detailOf(first, {
          limits: {
            ...detailOf(first).limits,
            limits: limits.map((one) => (one.key === 'runs_at_once' ? reverted : one)),
          },
        }),
      ),
    });
    await confirmed(back, 'plan.limit_set', 'limit-set', {
      org_id: codonic,
      key: 'runs_at_once',
      value: 'plan',
      reason: 'The week is over',
    });
    expect(page.queryByTestId('limit-plan')).toBeNull();
    expect((page.getByTestId('limit-value') as HTMLInputElement).value).toBe('2');
    expect(isOff('limit-set')).toBe(true);
    back.unmount();

    const unlimited = limitOf('products', { value: null, plan_value: 5, set_by: 'own' });
    const none = await open({
      'plan.limit_set': [
        needsConfirm('Nothing would hold it.'),
        ok({ org_id: codonic, org_name: 'Codonic', limit: unlimited }),
      ],
    });
    await press(none, 'change-products');
    await press(none, 'limit-value-none');
    await type(none, 'limit-reason', 'Ours');
    await confirmed(none, 'plan.limit_set', 'limit-set', {
      org_id: codonic,
      key: 'products',
      value: null,
      reason: 'Ours',
    });
    expect(page.getByText('The limit holds from now on.')).not.toBeNull();
  });

  it('shows ChangedNote in PlanForm, LimitForm, CeilingForm and SubjectForm', async () => {
    const drawn = await open();
    await choose(drawn, 'assign-plan', 'Team');
    drawn.api.answer({
      'customer.get': ok(detailOf(first, { plan: { key: 'other', name: 'Other' } })),
    });
    await act(async () => drawn.engine.cache.refresh(['customer.get']));
    await drawn.settle();
    expect(part('plan').getByTestId('changed-while-editing').textContent).toContain('other');
    await drawn.user.click(part('plan').getByRole('button', { name: 'Take theirs' }));
    await drawn.settle();

    await press(drawn, 'change-products');
    await drawn.user.clear(page.getByTestId('limit-value'));
    await type(drawn, 'limit-value', '9');
    drawn.api.answer({
      'customer.get': ok(
        detailOf(first, {
          limits: {
            ...detailOf(first).limits,
            limits: limits.map((one) => (one.key === 'products' ? { ...one, value: 6 } : one)),
          },
        }),
      ),
    });
    await act(async () => drawn.engine.cache.refresh(['customer.get']));
    await drawn.settle();
    expect(part('one-limit').getByTestId('changed-while-editing').textContent).toContain('6');
    await drawn.user.click(part('one-limit').getByRole('button', { name: 'Keep mine' }));
    await drawn.settle();
    await drawn.user.keyboard('{Escape}');
    await drawn.settle();

    await press(drawn, 'ceiling-summaries');
    drawn.api.answer({ 'level.get': ok({ ...ceiling, level: 'read' }) });
    await act(async () => drawn.engine.cache.refresh(['level.get']));
    await drawn.settle();
    expect(part('what-it-sees').getByTestId('changed-while-editing').textContent).toContain('read');
    await drawn.user.click(part('what-it-sees').getByRole('button', { name: 'Keep mine' }));
    await drawn.settle();

    await press(drawn, 'change-playbooks');
    await choose(drawn, 'subject-level', 'Summaries');
    drawn.api.answer({
      'level.get': ok({
        ...ceiling,
        subjects: ceiling.subjects.map((one) =>
          one.key === 'playbooks' ? { ...one, comes_from: 'override', level: 'read' } : one,
        ),
      }),
    });
    await act(async () => drawn.engine.cache.refresh(['level.get']));
    await drawn.settle();
    expect(part('one-subject').getByTestId('changed-while-editing').textContent).toContain('read');
  });

  it.each([
    ['count', '12', 12],
    ['count', '1.5', undefined],
    ['micros', '2.5', 2_500_000],
    ['bytes', '1.9', 1_900_000_000],
    ['bytes', '-1', undefined],
  ] as const)('reads %s from "%s"', (unit, typed, value) => {
    expect(amountOf(unit, typed)).toBe(value);
  });
});

describe('the switches', () => {
  it('are those of the organization there, and those for everyone beside the plans', async () => {
    await open();
    expect(text('switch-cloud_signed_in')).toContain('by Ada Berg · The runner is off at night');
    expect(text('switch-everyone-read_only')).toContain('Off in the settings of the server');
    expect(text('switch-everyone-kill.outbound')).toContain('It is set in Operations');
    expect(part('switch-abuse.suspend').getByRole('link').getAttribute('href')).toBe(`/abuse?org=${codonic}`);
    expect(page.queryByTestId('set-abuse.suspend')).toBeNull();
  });

  it('turns one off for this organization alone', async () => {
    const drawn = await open({
      'switch.set': [needsConfirm('Codonic could not sign in there.'), ok({ ...cloud, is_on: false })],
    });
    await press(drawn, 'set-cloud_signed_in');
    expect(part('one-switch').getByText('It holds for Codonic alone.')).not.toBeNull();
    expect(isOff('switch-act')).toBe(true);
    await type(drawn, 'switch-reason', 'The runner is on again');
    await confirmed(drawn, 'switch.set', 'switch-act', {
      key: 'cloud_signed_in',
      org_id: codonic,
      is_on: false,
      reason: 'The runner is on again',
    });
    expect(text('switched')).toContain('The switch is off.');
  });

  it('turns one on for everyone, and names no organization then', async () => {
    const drawn = await draw({
      'switch.set': [needsConfirm('Every change would be refused.'), ok({ ...readOnly, is_on: true })],
    });
    await press(drawn, 'set-everyone-read_only');
    await type(drawn, 'switch-reason', 'The database moves');
    await confirmed(drawn, 'switch.set', 'switch-act', {
      key: 'read_only',
      is_on: true,
      reason: 'The database moves',
    });
    expect(text('switched-everyone')).toContain('The switch is on.');
  });
});

describe('what it sees', () => {
  it('has the ceiling, the eight subjects and where each level comes from', async () => {
    await open();
    expect(text('what-it-sees')).toContain('Its plan starts at Read');
    expect(text('what-it-sees')).toContain('by Ada Berg: The owner’s own organization');
    expect(part('what-it-sees').getAllByTestId(/^level-(?!rules)/)).toHaveLength(8);
    expect(part('level-safety_layers').getByText('Nothing to choose')).not.toBeNull();
    expect(page.queryByTestId('change-safety_layers')).toBeNull();
    expect(text('level-platform_learning')).toContain('Set for this subject');
    expect(text('level-shared_knowledge')).toContain('now Read, by its own choice');
  });

  it('sets the ceiling after a reason and the yes', async () => {
    const drawn = await open({
      'level.set': [needsConfirm('It would see summaries.'), ok({ ...ceiling, level: 'summaries' })],
    });
    expect(isOff('ceiling-set')).toBe(true);
    await press(drawn, 'ceiling-summaries');
    await type(drawn, 'ceiling-reason', 'To try the placeholders');
    await confirmed(drawn, 'level.set', 'ceiling-set', {
      org_id: codonic,
      level: 'summaries',
      reason: 'To try the placeholders',
    });
    expect(page.getByText('What it sees changes at its next read.')).not.toBeNull();
  });

  it('sets one subject, and lets one follow the ceiling again', async () => {
    const drawn = await open({
      'level.override_set': [needsConfirm('Playbooks would show summaries.'), ok(ceiling)],
    });
    await press(drawn, 'change-playbooks');
    await choose(drawn, 'subject-level', 'Summaries');
    await type(drawn, 'subject-reason', 'A trial');
    await confirmed(drawn, 'level.override_set', 'subject-set', {
      org_id: codonic,
      subject: 'playbooks',
      level: 'summaries',
      reason: 'A trial',
    });
    drawn.unmount();
    const back = await open({ 'level.override_set': needsConfirm('It would follow the ceiling.') });
    await press(back, 'change-platform_learning');
    await choose(back, 'subject-level', 'Follow the ceiling');
    await type(back, 'subject-reason', 'The trial is over');
    await press(back, 'subject-set');
    expect(back.api.callsOf('level.override_set')[0]?.input).toMatchObject({
      subject: 'platform_learning',
      level: null,
    });
  });
});

describe('the requests that wait', () => {
  const fresh = { person: personOf('admin', 'owner', signedInJustNow) };

  it('say what is asked, by whom, and what happens after a yes', async () => {
    const drawn = await open();
    expect(text(`request-${request}`)).toContain('Asked by Ada Berg through Claude Code');
    await press(drawn, `read-${request}`);
    expect(drawn.api.callsOf('approval.get')).toMatchObject([
      { input: { approval_id: request, org_id: codonic } },
    ]);
    expect(part('what-happens').getByText('Every row of the organization is deleted.')).not.toBeNull();
    expect(text('request-counts')).toContain('12 · 1.9 GB');
    expect(text('one-request')).toContain('sha256:9c4e');
  });

  it('are approved with what was read, only after the yes', async () => {
    const used: RequestDetail = {
      ...asked,
      state: 'used',
      used_at: now,
      decided: { by: 'Platform Owner', at: now, reason: null },
    };
    const drawn = await open({ 'approval.approve': [needsConfirm('Codonic is deleted.'), ok(used)] }, fresh);
    await press(drawn, `read-${request}`);
    await press(drawn, 'request-approve');
    expect(drawn.api.callsOf('approval.approve').map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({ 'approval.get': ok(used) });
    await press(drawn, 'confirm-yes');
    const calls = drawn.api.callsOf('approval.approve');
    expect(calls.map(({ confirm }) => confirm)).toEqual([false, true]);
    expect(calls[1]?.input).toEqual({ approval_id: request, fingerprint: 'sha256:9c4e' });
    expect(page.getByText('It is approved, and what waited runs.')).not.toBeNull();
    expect(page.queryByTestId('request-approve')).toBeNull();
  });

  it('ask for a new sign-in where the last one is old', async () => {
    const drawn = await open({ 'approval.approve': needsConfirm('Codonic is deleted.') });
    await press(drawn, `read-${request}`);
    await press(drawn, 'request-approve');
    expect(drawn.api.callsOf('approval.approve').filter(({ confirm }) => confirm)).toHaveLength(0);
    expect(drawn.address()).toBe(
      `/sign-in?${new URLSearchParams({ fresh: 'true', next: `/customers/${codonic}` })}`,
    );
  });

  it('are rejected with a reason, and nothing runs', async () => {
    const rejected: RequestDetail = {
      ...asked,
      state: 'rejected',
      decided: { by: 'Platform Owner', at: now, reason: 'Keep it' },
    };
    const drawn = await open({ 'approval.reject': ok(rejected) }, fresh);
    await press(drawn, `read-${request}`);
    expect(isOff('request-reject')).toBe(true);
    await type(drawn, 'request-reason', 'Keep it');
    drawn.api.answer({ 'approval.get': ok(rejected) });
    await press(drawn, 'request-reject');
    expect(drawn.api.callsOf('approval.reject')).toMatchObject([
      { input: { approval_id: request, reason: 'Keep it' } },
    ]);
    expect(page.getByText('It is rejected, and nothing runs.')).not.toBeNull();
    expect(text('one-request')).toContain('by Platform Owner · Keep it');
  });

  it('begin with a request to delete, which deletes nothing', async () => {
    const drawn = await open({ 'customer.delete': waits(request) });
    await type(drawn, 'delete-reason', 'It is a test');
    expect(isOff('delete-ask')).toBe(true);
    await type(drawn, 'delete-name', 'Codonic');
    const before = drawn.api.callsOf('approval.list').length;
    await press(drawn, 'delete-ask');
    expect(drawn.api.callsOf('customer.delete')).toMatchObject([
      { input: { org_id: codonic, reason: 'It is a test' } },
    ]);
    expect(drawn.api.callsOf('approval.list').length).toBeGreaterThan(before);
    expect(part('delete').getByText(/yes/i)).not.toBeNull();
  });

  it('shows why approval.approve and approval.reject were refused', async () => {
    const drawn = await open(
      {
        'approval.approve': refused('expired', 'The request has expired.'),
        'approval.reject': refused('state', 'The request was already decided.'),
      },
      fresh,
    );
    await press(drawn, `read-${request}`);
    await press(drawn, 'request-approve');
    expect(page.getByText('The request has expired.')).not.toBeNull();
    await type(drawn, 'request-reason', 'Too late');
    await press(drawn, 'request-reject');
    expect(page.getByText('The request was already decided.')).not.toBeNull();
  });

  it('say that there is none', async () => {
    await open({ 'approval.list': requestsOf() });
    expect(page.getByText('Nothing was asked about this organization.')).not.toBeNull();
  });
});

describe('an invitation', () => {
  it('goes to the first owner of a new organization', async () => {
    const drawn = await draw({
      'customer.invite': ok({
        org_id: fixedId('organization', 'new'),
        name: 'Fernhollow',
        plan: 'team',
        time_zone: 'UTC',
        default_language: 'en',
        invitation: {
          id: fixedId('invitation', 'new'),
          email: 'kim@fernhollow.example',
          sent_at: now,
          expires_at: '2027-01-19T09:00:00.000Z',
        },
      }),
    });
    await press(drawn, 'invite-open');
    expect(isOff('invite-send')).toBe(true);
    await type(drawn, 'invite-name', 'Fernhollow');
    await type(drawn, 'invite-email', 'kim@fernhollow.example');
    await choose(drawn, 'invite-plan', 'Team');
    await press(drawn, 'invite-send');
    expect(drawn.api.callsOf('customer.invite')[0]?.input).toEqual({
      name: 'Fernhollow',
      email: 'kim@fernhollow.example',
      plan: 'team',
    });
    expect(text('invited')).toContain('kim@fernhollow.example');
    expect(page.getByRole('link', { name: 'Open Fernhollow' }).getAttribute('href')).toBe(
      `/customers/${fixedId('organization', 'new')}`,
    );
  });

  it('goes out again where nobody came, for the organization that is there', async () => {
    const drawn = await open({
      'customer.get': ok(detailOf(first, { members: [], invitations_open: 1 })),
      'customer.invite': refused('state', 'Its first owner is here already.'),
    });
    await type(drawn, 'invite-again-email', 'kim@fernhollow.example');
    await press(drawn, 'invite-again-send');
    expect(drawn.api.callsOf('customer.invite')[0]?.input).toEqual({
      org_id: codonic,
      email: 'kim@fernhollow.example',
    });
    expect(page.getByText('Its first owner is here already.')).not.toBeNull();
  });
});

describe('the plans', () => {
  it('are saved whole, and one that NimerPay sells can be offered', async () => {
    const drawn = await draw({ 'plan.save': ok(team) });
    await press(drawn, 'change-plan-team');
    await drawn.user.clear(page.getByTestId('plan-limit-products'));
    expect(isOff('plan-save')).toBe(true);
    await type(drawn, 'plan-limit-products', '8');
    await press(drawn, 'plan-offered');
    await press(drawn, 'plan-save');
    expect(drawn.api.callsOf('plan.save')[0]?.input).toEqual({
      key: 'team',
      name: 'Team',
      limits: { ...Object.fromEntries(planLimits.map(({ key }) => [key, 5])), products: 8 },
      is_offered: false,
    });
    expect(page.getByText('The plan is saved.')).not.toBeNull();
  });

  it('are made with a key and a name, and are not offered before they are sold', async () => {
    const drawn = await draw({
      'plan.save': refused('invalid', 'No plan can be named so.', { field: 'key' }),
    });
    await press(drawn, 'plan-new');
    expect(isOff('plan-offered')).toBe(true);
    await type(drawn, 'plan-key', 'default');
    await type(drawn, 'plan-label', 'Big');
    await press(drawn, 'plan-save');
    expect(drawn.api.callsOf('plan.save')[0]?.input).toMatchObject({
      key: 'default',
      limits: { products: null, calls_a_minute: null },
    });
    expect(page.getByText('No plan can be named so.')).not.toBeNull();
  });

  it('keep what is typed when somebody else saved the plan meanwhile', async () => {
    const drawn = await draw();
    await press(drawn, 'change-plan-internal');
    await type(drawn, 'plan-label', ' two');
    drawn.api.answer({ 'plan.list': plansOf({ ...internal, name: 'House' }, team) });
    await act(async () => drawn.engine.cache.refresh(['plan.list']));
    await drawn.settle();
    expect((page.getByTestId('plan-label') as HTMLInputElement).value).toBe('Internal two');
    const note = part('changed-while-editing');
    expect(note.getByText('House')).not.toBeNull();
    expect(note.getByText('Internal two')).not.toBeNull();
    expect(note.getByRole('button', { name: 'Take theirs' })).not.toBeNull();
    expect(note.getByRole('button', { name: 'Keep mine' })).not.toBeNull();
  });

  it('have the level that a new organization starts with, for all or for one', async () => {
    const drawn = await draw({
      'level.default_set': [
        needsConfirm('New ones start at Read.'),
        ok({ level: 'read', plans: [], changed_by: 'Ada Berg', changed_at: now }),
      ],
    });
    expect(isOff('starting-set')).toBe(true);
    await choose(drawn, 'starting-choice', 'Read');
    await type(drawn, 'starting-reason', 'Outsiders come');
    await confirmed(drawn, 'level.default_set', 'starting-set', {
      plan: null,
      level: 'read',
      reason: 'Outsiders come',
    });
    drawn.unmount();
    const one = await draw({ 'level.default_set': needsConfirm('Team would follow.') });
    await choose(one, 'starting-plan', 'Team');
    await choose(one, 'starting-choice', 'The level of every plan');
    await type(one, 'starting-reason', 'No exception');
    await press(one, 'starting-set');
    expect(one.api.callsOf('level.default_set')[0]?.input).toMatchObject({ plan: 'team', level: null });
  });
});

describe('who may do what', () => {
  it.each([
    ['support', { note: true, invite: true, limit: true, readOnly: true, delete: true }],
    ['scoped', { note: false, invite: true, limit: true, readOnly: true, delete: true }],
    ['admin', { note: false, invite: false, limit: false, readOnly: true, delete: true }],
    ['owner', { note: false, invite: false, limit: false, readOnly: false, delete: false }],
  ] as const)('lets %s press what their role reaches', async (person, off) => {
    const drawn = await open({}, { person });
    await type(drawn, 'note-text', 'A note');
    await type(drawn, 'delete-reason', 'A reason');
    await type(drawn, 'delete-name', 'Codonic');
    expect(isOff('note-add')).toBe(off.note);
    expect(isOff('invite-open')).toBe(off.invite);
    expect(isOff('change-products')).toBe(off.limit);
    expect(isOff('set-everyone-read_only')).toBe(off.readOnly);
    expect(isOff('delete-ask')).toBe(off.delete);
  });

  it('leaves the decision on a request to the owner', async () => {
    const drawn = await open({}, { person: 'admin' });
    await press(drawn, `read-${request}`);
    await type(drawn, 'request-reason', 'No');
    expect(isOff('request-approve')).toBe(true);
    expect(isOff('request-reject')).toBe(true);
  });
});
