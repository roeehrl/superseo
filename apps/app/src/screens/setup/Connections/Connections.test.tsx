import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const github = fixedId('connection', 'github');
const bing = fixedId('connection', 'bing');
const linkedin = fixedId('connection', 'linkedin');
const x = fixedId('connection', 'x');
const mrfix = fixedId('product', 'mrfix');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

type Row = DataOf<'main', 'connection.list'>['items'][number];
type Detail = DataOf<'main', 'connection.get'>;
type Provider = DataOf<'main', 'connection.catalog'>['providers'][number];

const connectionOf = (
  id: string,
  provider: string,
  provider_name: string,
  kind: Row['kind'],
  more: Partial<Row> = {},
): Row => ({
  id,
  provider,
  provider_name,
  host: null,
  kind,
  label: provider_name,
  owner: dana,
  state: 'healthy',
  state_at: '2026-12-01T09:00:00.000Z',
  needs: null,
  second_try_at: null,
  switched_off: false,
  external_name: null,
  access: {
    credential: 'oauth',
    scopes: ['contents:write'],
    can_write: true,
    set_at: '2026-12-01T09:00:00.000Z',
  },
  used_for: [],
  used_names: [],
  product_ids: [],
  last_checked_at: '2027-01-12T06:10:00.000Z',
  last_ok_at: '2027-01-12T06:10:00.000Z',
  last_used_at: null,
  last_used_by: null,
  lapse: null,
  consent_expires_at: null,
  slowed_until: null,
  quota: null,
  read_budget: null,
  connected: null,
  reconnected: null,
  paused: null,
  ...more,
});

const healthy = connectionOf(github, 'github', 'GitHub App', 'source', {
  external_name: 'codonic',
  product_ids: [mrfix],
  used_for: [{ what: 'source', id: fixedId('source', 'one'), name: 'codonic/mrfix', product_id: mrfix }],
});
const lost = connectionOf(bing, 'bing_webmaster', 'Bing Webmaster Tools', 'numbers', {
  state: 'lost',
  needs: 'reconnect',
  state_at: '2027-01-11T18:02:00.000Z',
  last_ok_at: '2027-01-11T06:10:00.000Z',
  access: { credential: 'api_key', scopes: [], can_write: false, set_at: null },
});
const ending = connectionOf(linkedin, 'linkedin', 'LinkedIn', 'network', {
  lapse: { at: '2027-02-01T09:00:00.000Z', renews_itself: false },
  used_for: [{ what: 'account', id: fixedId('account', 'dana'), name: 'Dana on LinkedIn', product_id: null }],
});
const spending = {
  month: '2027-01',
  amount_micros: 25_000_000,
  spent_micros: 8_400_000,
  is_default: true,
  is_spent: false,
  starts_again_at: '2027-02-01T00:00:00.000Z',
};
const paid = connectionOf(x, 'x', 'X', 'network', {
  lapse: { at: '2027-01-20T09:00:00.000Z', renews_itself: true },
  read_budget: spending,
});

const detailOf = (row: Row, more: Partial<Detail> = {}): Detail => ({
  ...row,
  gives: { reads: ['Clicks'], writes: [], gaps: 'No names of people' },
  capabilities: [
    { key: 'read', works: true },
    { key: 'replies', works: false },
  ],
  limits: ['One call a second'],
  granted: [
    { ref: 'repo:1', name: 'codonic/mrfix', kind: 'repository', is_read: true },
    { ref: 'repo:2', name: 'codonic/pad', kind: 'repository', is_read: true },
  ],
  credentials: [
    {
      slot: 'read',
      label: 'Installation token',
      member: null,
      set_by: dana,
      set_at: '2026-12-01T09:00:00.000Z',
      expires_at: '2027-03-01T09:00:00.000Z',
      last_used_at: '2027-01-12T06:00:00.000Z',
    },
  ],
  work: { repair: null, waiting_tasks: [], waiting_streams: [], running_streams: [] },
  dated_changes: [],
  ...more,
});
const details: Readonly<Record<string, Detail>> = {
  [github]: detailOf(healthy),
  [bing]: detailOf(lost, {
    work: {
      repair: { task_id: fixedId('task', 'repair'), minutes: 2, steps: 'Paste a new key' },
      waiting_tasks: [
        {
          id: fixedId('task', 'reading'),
          title: 'Read the Bing numbers',
          product_id: mrfix,
          due_date: '2027-01-13',
        },
      ],
      waiting_streams: [],
      running_streams: [{ product_id: mrfix, key: 'linkedin', name: 'Posts on LinkedIn', until: null }],
    },
  }),
  [linkedin]: detailOf(ending),
  [x]: detailOf(paid),
};

const providerOf = (
  provider: Provider['provider'],
  name: string,
  kind: Provider['kind'],
  asks: Partial<Provider['asks']> = {},
  more: Partial<Provider> = {},
): Provider => ({
  provider,
  name,
  kind,
  gives: { reads: ['Clicks and impressions'], writes: [], gaps: null },
  asks: {
    credential: 'api_key',
    steps: 'Make a key at the provider',
    scopes: [],
    how: 'values',
    fields: [{ name: 'api_key', label: 'API key', secret: true, required: true }],
    needs_host: false,
    ...asks,
  },
  limits: [],
  connections: [],
  unavailable: null,
  dated_changes: [],
  ...more,
});
const providers = [
  providerOf(
    'github',
    'GitHub App',
    'source',
    { credential: 'app_installation', how: 'app_install', fields: [], scopes: ['contents:write'] },
    {
      gives: {
        reads: ['Code'],
        writes: [{ what: 'Pull requests', route: 'pull_request', when: null }],
        gaps: null,
      },
      connections: [{ id: github, label: 'GitHub App', state: 'healthy' }],
    },
  ),
  providerOf(
    'bing_webmaster',
    'Bing Webmaster Tools',
    'numbers',
    {},
    {
      connections: [{ id: bing, label: 'Bing Webmaster Tools', state: 'lost' }],
    },
  ),
  providerOf(
    'chrome_web_store',
    'Chrome Web Store',
    'numbers',
    {},
    {
      dated_changes: [
        {
          key: 'chrome-v1',
          date: '2027-06-30',
          when: '30 June 2027',
          change: 'Version 1 of the API ends',
          platform_does: 'It connects on the new version.',
        },
      ],
    },
  ),
  providerOf('mastodon', 'Mastodon', 'network', {
    credential: 'oauth',
    how: 'consent',
    fields: [],
    needs_host: true,
  }),
  providerOf(
    'youtube',
    'YouTube',
    'network',
    { credential: 'oauth', how: 'consent', fields: [] },
    {
      unavailable: 'SuperSEO has not set up its own app there yet.',
    },
  ),
];

const stop: NonNullable<DataOf<'main', 'queue.runway_get'>['first_stop']> = {
  product_id: mrfix,
  stream: 'linkedin',
  name: 'Posts on LinkedIn',
  why: 'sign_in_lapses',
  at: '2027-02-01T09:00:00.000Z',
  move: {
    words: 'Connect it again',
    operation: 'connection.reconnect',
    record: { kind: 'connections', id: linkedin },
  },
};
const listed = (rows: readonly Row[]) => ok({ items: rows, next_cursor: null });
const said = [
  { from: 'Bing', source: `connection:${bing}`, read_at: now, text: '401: the key is not valid' },
];

const calendar = {
  from: '2027-01-11',
  to: '2027-02-14',
  today: '2027-01-12',
  time_zone: 'UTC',
  days: [],
};

const answers: Answers<'main'> = {
  'connection.list': listed([healthy, lost, ending, paid]),
  'connection.get': ({ connection_id }) => {
    const detail = details[connection_id];
    return detail === undefined
      ? refused('not_found', 'There is no such connection.')
      : ok(detail, connection_id === bing ? { outside: said } : {});
  },
  'connection.catalog': ok({ providers }),
  'queue.runway_get': ok({
    time_zone: 'UTC',
    runs_alone_until: '2027-02-08T09:00:00.000Z',
    first_stop_at: stop.at,
    first_stop: stop,
    products: [
      {
        product_id: mrfix,
        key: 'mrfix',
        name: 'MrFix',
        runs_alone_until: null,
        first_stop_at: null,
        first_stop: null,
        streams: [],
      },
    ],
  }),
  'queue.calendar': ok(calendar),
  'outreach.mailbox_list': ok({ items: [], next_cursor: null }),
  'budget.get': ok({
    budgets: [],
    spent: { day_micros: 0, month_micros: 0 },
    by_product: [],
    days: [],
    run_defaults: [],
    plan_day_limit_micros: null,
    reserve_percent: 10,
    time_zone: 'UTC',
    read_at: now,
  }),
};
const draw = (
  more: Answers<'main'> = {},
  params: { connection?: string } = {},
  person?: 'owner' | 'admin' | 'member' | 'viewer',
) => renderScreen('Connections', { params, person, answers: { ...answers, ...more } });
type Drawn = Awaited<ReturnType<typeof draw>>;
const part = (anchor: string) => within(page.getByTestId(anchor));
const click = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Drawn, anchor: string, text: string) => drawn.user.type(page.getByTestId(anchor), text);

conformsToList('Connections', { answers });

describe('the page', () => {
  it('leads with what is healthy, and with the one that needs a person', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '3 of 4 connections are healthy. Bing Webmaster Tools needs you. LinkedIn lapses first, on Mon 1 Feb.',
    );
    expect(page.getByText(/^Last check .*12 Jan.* · Runs alone until .*8 Feb/)).not.toBeNull();
    expect(page.getByText('Bing Webmaster Tools lost its access')).not.toBeNull();
    expect(page.getByText('about 2 minutes')).not.toBeNull();
    expect(page.getByText('Read the Bing numbers')).not.toBeNull();
    expect(page.getByText('What goes on without it: Posts on LinkedIn.')).not.toBeNull();
    // What the provider said is marked as text from outside.
    expect(page.getByText('401: the key is not valid')).not.toBeNull();
    expect(page.getByText(/^From Bing, /)).not.toBeNull();
    expect(part(`connection-${github}`).getByText('MrFix')).not.toBeNull();
  });

  it('says it in the other cases', async () => {
    const titleOf = async (rows: readonly Row[]) => {
      const drawn = await draw({ 'connection.list': listed(rows) });
      const title = page.getByRole('heading', { level: 1 }).textContent;
      drawn.unmount();
      return title;
    };
    expect(await titleOf([])).toBe('Nothing is connected yet.');
    expect(await titleOf([healthy])).toBe('Your one connection is healthy.');
    expect(await titleOf([healthy, ending])).toBe(
      'All 2 connections are healthy. LinkedIn lapses first, on Mon 1 Feb.',
    );
    // One that renews itself ends for nobody.
    expect(await titleOf([healthy, paid])).toBe('All 2 connections are healthy.');
    // One that a person paused waits for nobody.
    expect(await titleOf([healthy, { ...ending, state: 'paused', needs: 'resume' }])).toBe(
      '1 of 2 connections are healthy. Nothing waits for you. LinkedIn lapses first, on Mon 1 Feb.',
    );
  });

  it('names first what lapses and needs a person, and says which is the first stop', async () => {
    await draw();
    expect(page.getByText('LinkedIn. It needs you before then.')).not.toBeNull();
    expect(page.getByText('First stop')).not.toBeNull();
    expect(page.getByText('Then this stops: Dana on LinkedIn.')).not.toBeNull();
    expect(page.getAllByText('Renews automatically').length).toBeGreaterThan(0);
  });

  it('says in its row and beside it when each access lapses', async () => {
    const drawn = await draw({}, { connection: linkedin });
    expect(part(`connection-${linkedin}`).getByText('lapses 1 Feb 2027')).not.toBeNull();
    expect(part(`connection-${x}`).getByText('Renews automatically')).not.toBeNull();
    expect(part(`connection-${github}`).queryByText(/lapses|renews/)).toBeNull();
    expect(part('one-connection').getByText('lapses 1 Feb 2027')).not.toBeNull();
    drawn.unmount();
  });

  it('leads to where the work of each kind is seen, and to the start', async () => {
    await draw();
    for (const [name, address] of [
      ['Numbers', '/numbers'],
      ['Accounts and browser', '/accounts'],
      ['Mailboxes', '/mailboxes'],
      ['Today', '/today'],
      ['Calendar', '/calendar'],
    ] as const)
      expect(page.getAllByRole('link', { name }).map((link) => link.getAttribute('href'))).toContain(address);
  });

  it('shows one kind, and says of an empty one what its lack means', async () => {
    const drawn = await draw();
    expect(page.getByText('No mailbox is connected. No outreach leaves.')).not.toBeNull();
    await drawn.press(/^Networks/);
    expect(drawn.address()).toBe('/connections?kind=network');
    expect(page.getByTestId(`connection-${linkedin}`)).not.toBeNull();
    expect(page.queryByTestId(`connection-${github}`)).toBeNull();
    expect(page.queryByTestId('catalog-chrome_web_store')).toBeNull();
  });

  it('tells a doubt, a switch of the platform and a mailbox that was stopped', async () => {
    await draw({
      'connection.list': listed([
        { ...healthy, second_try_at: '2027-01-12T10:00:00.000Z' },
        { ...ending, switched_off: true },
      ]),
    });
    expect(page.getByText(/^Its key was refused once/)).not.toBeNull();
    expect(page.getByText(/^SuperSEO switched this provider off/)).not.toBeNull();
  });

  it('shows the dated changes of the providers and those of the calendar in one row of time', async () => {
    const day = {
      date: '2027-02-02',
      tasks: [],
      leaving: [],
      gates: [],
      readings: [],
      moves: [],
      dated_changes: [{ id: fixedId('item', 'reddit'), surface: 'Reddit', in_plans: false, what: null }],
    };
    await draw({ 'queue.calendar': ok({ ...calendar, days: [day] }) });
    const list = within(page.getByRole('list', { name: 'Dated changes' }));
    const [first, second] = list.getAllByRole('listitem');
    expect(first?.textContent).toContain('Reddit announced a change');
    expect(second?.textContent).toContain('Version 1 of the API ends');
  });

  it('sorts month-year dated changes chronologically and capitalizes surface names', async () => {
    const cwsProvider = providerOf(
      'chrome_web_store',
      'Chrome Web Store',
      'numbers',
      {},
      {
        dated_changes: [
          {
            key: 'cws-privacy',
            date: null,
            when: 'January 2027',
            change: 'Privacy policy required',
            platform_does: 'A gate runs.',
          },
          {
            key: 'appstore-duo',
            date: null,
            when: 'April 2027',
            change: 'iPhone Duo screenshots required',
            platform_does: 'Assets marks it missing.',
          },
        ],
      },
    );
    const day = {
      date: '2027-02-15',
      tasks: [],
      leaving: [],
      gates: [],
      readings: [],
      moves: [],
      dated_changes: [
        { id: fixedId('item', 'search'), surface: 'search', in_plans: false, what: null },
        { id: fixedId('item', 'measure'), surface: 'measure', in_plans: false, what: null },
      ],
    };
    await draw({
      'connection.catalog': ok({ providers: [cwsProvider] }),
      'queue.calendar': ok({ ...calendar, days: [day] }),
    });
    const items = within(page.getByRole('list', { name: 'Dated changes' })).getAllByRole('listitem');
    expect(items.map((el) => el.textContent)).toEqual([
      expect.stringContaining('Jan 2027'),
      expect.stringContaining('Search announced a change'),
      expect.stringContaining('Analytics announced a change'),
      expect.stringContaining('Apr 2027'),
    ]);
  });

  it('dedupes duplicate write descriptions on X and treats customer_site as automatic', async () => {
    await draw({
      'connection.catalog': ok({
        providers: [
          providerOf(
            'x',
            'X',
            'network',
            {},
            {
              gives: {
                reads: ['Search'],
                writes: [
                  { what: 'An original post', route: 'api', when: null },
                  { what: 'A reply', route: 'by_hand', when: null },
                  { what: 'A reply', route: 'browser_signed_in', when: 'Switched on' },
                ],
                gaps: null,
              },
            },
          ),
          providerOf(
            'customer_site',
            'The product’s own sites and public pages',
            'source',
            { credential: 'none', how: null, fields: [] },
            { unavailable: 'This release of SuperSEO cannot connect it. Ask SuperSEO support.' },
          ),
        ],
      }),
    });
    expect(part('catalog-x').getByText('An original post · A reply')).not.toBeNull();
    expect(
      part('catalog-customer_site').getByText(
        'Read automatically from your product’s links — no connection needed.',
      ),
    ).not.toBeNull();
    expect(part('catalog-customer_site').queryByText(/cannot connect/i)).toBeNull();
  });

  it('shows the TikTok/Instagram note under Networks, Remove on connecting rows, and shortened mail scopes', async () => {
    const gmailId = fixedId('connection', 'gmail');
    const pending = connectionOf(gmailId, 'gmail', 'Gmail', 'mail', {
      state: 'connecting',
      needs: 'finish_connecting',
      access: {
        credential: 'oauth',
        scopes: [
          'https://www.googleapis.com/auth/gmail.readonly',
          'https://www.googleapis.com/auth/gmail.send',
        ],
        can_write: true,
        set_at: null,
      },
    });
    await draw({ 'connection.list': listed([ending, pending]) });
    expect(page.getByText(/TikTok and Instagram require media uploads/)).not.toBeNull();
    expect(part(`connection-${gmailId}`).getByText('gmail.readonly · gmail.send')).not.toBeNull();
    expect(part(`connection-${gmailId}`).queryByText(/googleapis\.com/)).toBeNull();
    expect(
      part(`connection-${gmailId}`).getByRole('link', { name: 'Finish connecting Gmail' }),
    ).not.toBeNull();
    expect(part(`connection-${gmailId}`).getByRole('button', { name: 'Remove Gmail' })).not.toBeNull();
  });

  it('separates SuperSEO access from GitHub permissions and orders degraded partial-check timeline chronologically', async () => {
    const playId = fixedId('connection', 'google_play');
    const degradedPlay = connectionOf(playId, 'google_play', 'Google Play', 'numbers', {
      state: 'degraded',
      needs: 'attention',
      state_at: '2026-12-29T21:34:00.000Z',
      last_ok_at: '2026-12-29T21:40:00.000Z',
    });
    const readOnlyGh = connectionOf(github, 'github', 'GitHub App', 'source', {
      access: {
        credential: 'app_installation',
        scopes: ['contents:write', 'issues:write'],
        can_write: false,
        set_at: '2026-12-01T09:00:00.000Z',
      },
    });
    await draw({
      'connection.list': listed([readOnlyGh, degradedPlay]),
      'connection.get': ({ connection_id }) =>
        connection_id === playId
          ? ok(
              detailOf(degradedPlay, {
                capabilities: [
                  { key: 'vitals.read', works: true },
                  { key: 'issues.post', works: true },
                ],
              }),
            )
          : ok(
              detailOf(readOnlyGh, {
                capabilities: [{ key: 'issues.post', works: true }],
              }),
            ),
    });
    expect(part(`connection-${github}`).getByText('SuperSEO access: Reads only')).not.toBeNull();
    expect(
      part(`connection-${github}`).getByText('GitHub permissions: contents:write · issues:write'),
    ).not.toBeNull();
    const timelineItems = within(page.getByRole('list', { name: 'What happened' })).getAllByRole('listitem');
    expect(timelineItems[0]?.textContent).toContain('It stopped');
    expect(timelineItems[1]?.textContent).toContain('Still working in part');
    expect(timelineItems[1]?.textContent).toContain('Waiting on failing capability');
    expect(timelineItems[1]?.textContent).not.toContain('Healthy');
    expect(timelineItems[1]?.textContent).not.toContain('It worked last');
  });
});

describe('what a reading does', () => {
  it('waits, fails, is refused and is cut, each part by itself', async () => {
    const drawn = await draw({
      'connection.list': stuck,
      'connection.catalog': broken,
      'queue.calendar': refused('limit', 'Too many calls in this minute.'),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Connections');
    expect(page.getByText('Too many calls in this minute.')).not.toBeNull();
    expect(page.getByTestId('fault')).not.toBeNull();
    drawn.api.answer({
      'connection.list': { ...listed([healthy]), part: { n: 1, of: 2, narrow: 'Name a kind.' } },
      'connection.catalog': ok({ providers }),
    });
    await drawn.press('Retry');
    expect(page.getByText('Part 1 of 2. Name a kind.')).not.toBeNull();
    expect(page.getByTestId('catalog-chrome_web_store')).not.toBeNull();
  });

  it('follows the events of a connection, and says when it could not', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'connection.list': listed([healthy, ending]) });
    await drawn.event('connection.healthy', { kind: 'connections', id: bing });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'All 2 connections are healthy. LinkedIn lapses first, on Mon 1 Feb.',
    );
    drawn.api.answer({ 'connection.list': away });
    await drawn.event('connection.lost', { kind: 'connections', id: github });
    expect(page.getAllByText(/^Could not refresh/)).not.toHaveLength(0);
    expect(page.getByTestId(`connection-${github}`)).not.toBeNull();
  });

  it('turns its controls off without a connection to the server', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId('check-all').getAttribute('aria-disabled')).toBe('true');
  });
});

describe('repairing', () => {
  const answered = (consent: null | { url: string; expires_at: string }) => ok({ connection: lost, consent });

  it('takes a key once, forgets it, and shows it to no agent', async () => {
    const drawn = await draw({ 'connection.reconnect': answered(null) });
    const save = () => page.getByTestId('save-credential');
    expect(save().getAttribute('aria-disabled')).toBe('true');
    expect(part('repair').getByText('Fill in API key first.')).not.toBeNull();
    await type(drawn, 'field-api_key', 'key-of-the-test');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    expect(JSON.stringify(drawn.anchors.read())).not.toContain('key-of-the-test');
    await click(drawn, 'save-credential');
    expect(drawn.api.callsOf('connection.reconnect')).toMatchObject([
      { input: { connection_id: bing, can_write: false, values: { api_key: 'key-of-the-test' } } },
    ]);
    expect(page.getByText('It is saved. The first check runs.')).not.toBeNull();
    expect(document.body.innerHTML).not.toContain('key-of-the-test');
    expect(drawn.engine.holds.has('dirty')).toBe(false);
  });

  it('says at the field what is wrong with the key', async () => {
    const drawn = await draw({
      'connection.reconnect': refused('invalid', 'Bing does not know this key.', { field: 'values.api_key' }),
    });
    await type(drawn, 'field-api_key', 'wrong');
    await click(drawn, 'save-credential');
    expect(part('repair').getByText('Bing does not know this key.')).not.toBeNull();
  });

  it('shows server values refusal errors visibly and renders multiline key-file fields with textarea', async () => {
    const ascProvider = providerOf('app_store_connect', 'App Store Connect', 'numbers', {
      fields: [
        { name: 'key_id', label: 'Key ID', secret: false, required: true },
        { name: 'private_key', label: 'Private key (.p8), for reading', secret: true, required: true },
      ],
    });
    const drawn = await draw({
      'connection.catalog': ok({ providers: [ascProvider] }),
      'connection.connect': refused('invalid', 'The private key could not be parsed.', { field: 'values' }),
    });
    await drawn.press('Connect App Store Connect');
    const keyInput = page.getByTestId('field-private_key');
    expect(keyInput.tagName).toBe('TEXTAREA');
    expect(page.getByTestId('field-private_key-file')).not.toBeNull();
    await type(drawn, 'field-key_id', 'ABC123');
    await type(drawn, 'field-private_key', 'line1\nline2');
    await click(drawn, 'save-credential');
    expect(page.getByTestId('values-error').textContent).toContain('The private key could not be parsed.');
  });
});

describe('connecting', () => {
  it('goes to the page of the provider, on the server that the person names', async () => {
    const drawn = await draw({
      'connection.connect': ok({
        connection: connectionOf(fixedId('connection', 'new'), 'mastodon', 'Mastodon', 'network', {
          state: 'connecting',
          needs: 'finish_connecting',
        }),
        consent: { url: 'https://mastodon.example/oauth?state=1', expires_at: '2027-01-12T09:10:00.000Z' },
      }),
    });
    await drawn.press('Connect Mastodon');
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await type(drawn, 'connect-host', 'mastodon.example');
    await drawn.press('Go on to Mastodon');
    expect(drawn.api.callsOf('connection.connect')).toMatchObject([
      { input: { provider: 'mastodon', host: 'mastodon.example', can_write: false } },
    ]);
    await drawn.press('Open Mastodon');
    expect(drawn.platform.seen.opened).toEqual(['https://mastodon.example/oauth?state=1']);
  });

  it('labels Chrome Web Store host as Publisher ID / item ID and humanizes OAuth scopes', async () => {
    const drawn = await draw({
      'connection.catalog': ok({
        providers: [
          providerOf('chrome_web_store', 'Chrome Web Store', 'numbers', {
            credential: 'oauth',
            how: 'consent',
            fields: [],
            needs_host: true,
            scopes: ['webmasters.readonly', 'w_member_social', 'profile', 'email'],
          }),
        ],
      }),
    });
    await drawn.press('Connect Chrome Web Store');
    expect(page.getByText('Publisher ID / item ID')).not.toBeNull();
    expect(page.queryByText('Your server')).toBeNull();
    expect(page.getByText(/Read Search Console data/)).not.toBeNull();
    expect(page.getByText(/Publish posts and comments on LinkedIn/)).not.toBeNull();
    expect(page.getByText(/Basic profile info/)).not.toBeNull();
    expect(page.getByText(/Email address/)).not.toBeNull();
  });

  it('says why one cannot be connected, and offers no button for it', async () => {
    await draw();
    expect(part('catalog-youtube').getByText(/has not set up its own app/)).not.toBeNull();
    expect(part('catalog-youtube').queryByRole('button')).toBeNull();
  });
});

describe('checking', () => {
  it('asks for all of them, and reads the list when the stream tells of the check, and not before', async () => {
    const drawn = await draw({
      'connection.check': ok({ connections: [healthy], asked_at: '2027-01-12T09:00:00.000Z' }),
    });
    await click(drawn, 'check-all');
    expect(drawn.api.callsOf('connection.check')).toMatchObject([{ input: {} }]);
    expect(page.getByText('The check runs. What it finds shows here.')).not.toBeNull();
    const reads = () => drawn.api.callsOf('connection.list').length;
    const before = reads();
    // There is no polling (18a section 6).
    await drawn.pass(50_000);
    expect(reads()).toBe(before);
    drawn.api.answer({
      'connection.list': listed([{ ...healthy, last_checked_at: '2027-01-12T09:00:02.000Z' }]),
    });
    drawn.api.stream.progress({ kind: 'connection', id: healthy.id });
    await drawn.pass(300);
    expect(page.getByText('The check is done.')).not.toBeNull();
    const after = reads();
    drawn.api.stream.progress({ kind: 'connection', id: healthy.id });
    await drawn.pass(60_000);
    expect(reads()).toBe(after);
  });

  it('reads a last time after a minute, and says that it takes longer', async () => {
    const drawn = await draw({
      'connection.check': ok({ connections: [healthy], asked_at: '2027-01-12T09:00:00.000Z' }),
    });
    await click(drawn, 'check-all');
    const before = drawn.api.callsOf('connection.list').length;
    await drawn.pass(60_000);
    expect(page.getByText(/^The check takes longer than usual/)).not.toBeNull();
    expect(drawn.api.callsOf('connection.list')).toHaveLength(before + 1);
    // What comes late is shown when the stream tells of it.
    await drawn.pass(60_000);
    expect(drawn.api.callsOf('connection.list')).toHaveLength(before + 1);
    drawn.api.answer({
      'connection.list': listed([{ ...healthy, last_checked_at: '2027-01-12T09:02:00.000Z' }]),
    });
    drawn.api.stream.progress({ kind: 'connection', id: healthy.id });
    await drawn.pass(300);
    expect(page.getByText('The check is done.')).not.toBeNull();
  });
});

describe('one connection', () => {
  const open = (id: string, more: Answers<'main'> = {}) => draw(more, { connection: id });

  it('says everything that is known of it, and never the credential', async () => {
    await open(github);
    const one = part('one-connection');
    for (const words of [
      'Installation token',
      'read: works',
      'replies: refused',
      'One call a second',
      'No names of people',
    ])
      expect(one.getByText(words)).not.toBeNull();
    expect(one.getByText(/^Set .* by Dana Reyes · ends .* · used /)).not.toBeNull();
  });

  it('has the repair of a lost one, once on the page', async () => {
    await open(bing);
    expect(page.getAllByTestId('repair')).toHaveLength(1);
    expect(part('one-connection').getByText('401: the key is not valid')).not.toBeNull();
  });

  it('says so when it is gone', async () => {
    await open(fixedId('connection', 'other'));
    expect(page.getByText(/^This connection is not here/)).not.toBeNull();
  });

  it('changes its name and what is read, of what was granted alone', async () => {
    const drawn = await open(github, {
      'connection.update': ok(detailOf({ ...healthy, label: 'Our code' })),
    });
    expect(page.getByTestId('save-settings').getAttribute('aria-disabled')).toBe('true');
    const padBox = page.getByRole('checkbox', { name: /codonic\/pad/ });
    const mrfixBox = page.getByRole('checkbox', { name: /codonic\/mrfix/ });
    // When all granted items are read, every checkbox starts checked (finding #7).
    expect(padBox.getAttribute('aria-checked')).toBe('true');
    expect(mrfixBox.getAttribute('aria-checked')).toBe('true');
    await drawn.user.clear(page.getByTestId('label'));
    await type(drawn, 'label', 'Our code');
    // Unchecking codonic/pad keeps codonic/mrfix selected.
    await drawn.user.click(padBox);
    expect(padBox.getAttribute('aria-checked')).toBe('false');
    expect(mrfixBox.getAttribute('aria-checked')).toBe('true');
    await click(drawn, 'save-settings');
    expect(drawn.api.callsOf('connection.update')).toMatchObject([
      { input: { connection_id: github, label: 'Our code', read_refs: ['repo:1'] } },
    ]);
  });

  it('suppresses duplicate page-level CheckNote while drawer is open', async () => {
    const drawn = await open(github, {
      'connection.check': ok({ asked_at: now, connections: [healthy] }),
    });
    await click(drawn, 'check-one');
    expect(page.getAllByText(/^The check (runs|is done)/)).toHaveLength(1);
  });

  it('loads every page of connection.list before computing headline and KPIs', async () => {
    const page1 = connectionOf(github, 'github', 'GitHub App', 'source');
    const page2 = connectionOf(bing, 'bing_webmaster', 'Bing Webmaster Tools', 'numbers', {
      state: 'lost',
      needs: 'reconnect',
    });
    const drawn = await draw({
      'connection.list': ({ cursor }) =>
        cursor === 'p2'
          ? ok({ items: [page2], next_cursor: null })
          : ok({ items: [page1], next_cursor: 'p2' }),
    });
    expect(drawn.api.callsOf('connection.list').length).toBeGreaterThanOrEqual(2);
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain(
      '1 of 2 connections are healthy. Bing Webmaster Tools needs you.',
    );
  });

  it('gates admin controls for viewer and allows Check now for member', async () => {
    const viewer = await draw({}, { connection: github }, 'viewer');
    expect(page.getByTestId('remove').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('pause').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('check-one').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText(/Needs an Admin/i).length).toBeGreaterThan(0);
    viewer.unmount();

    const member = await draw({}, { connection: github }, 'member');
    expect(page.getByTestId('check-one').getAttribute('aria-disabled')).not.toBe('true');
    expect(page.getByTestId('remove').getAttribute('aria-disabled')).toBe('true');
    member.unmount();
  });

  it('holds dialog open while ReadBudget modal is shown and disables save for invalid input', async () => {
    const drawn = await draw();
    await click(drawn, `change-budget-${x}`);
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await drawn.user.clear(page.getByTestId('budget-amount'));
    await type(drawn, 'budget-amount', 'nope');
    expect(page.getByTestId('save-budget').getAttribute('aria-disabled')).toBe('true');
    await drawn.press('Close');
    expect(drawn.engine.holds.has('dialog')).toBe(false);
  });

  it('keeps what a person typed when somebody else changes it', async () => {
    const drawn = await open(github);
    await type(drawn, 'label', ' of ours');
    drawn.api.answer({ 'connection.get': ok(detailOf({ ...healthy, label: 'Code' })) });
    await drawn.event('connection.healthy', { kind: 'connections', id: github });
    expect(page.getByTestId('changed-while-editing')).not.toBeNull();
    expect((page.getByTestId('label') as HTMLInputElement).value).toBe('GitHub App of ours');
  });

  it('pauses it, and resumes one that is paused', async () => {
    const paused: Row = { ...healthy, state: 'paused', needs: 'resume' };
    const drawn = await open(github, { 'connection.pause': ok(paused), 'connection.resume': ok(healthy) });
    drawn.api.answer({ 'connection.get': ok(detailOf(paused)) });
    await click(drawn, 'pause');
    expect(drawn.api.callsOf('connection.pause')).toMatchObject([{ input: { connection_id: github } }]);
    expect(page.getByText(/^It is paused/)).not.toBeNull();
    await click(drawn, 'resume');
    expect(drawn.api.callsOf('connection.resume')).toHaveLength(1);
  });

  it('removes it after a yes, and says where the access is still to be ended', async () => {
    const drawn = await open(github, {
      'connection.disconnect': [
        needsConfirm('The credential is deleted, and codonic/mrfix is read no more.'),
        ok({
          connection_id: github,
          provider: 'github',
          provider_name: 'GitHub App',
          label: 'GitHub App',
          removed_at: now,
          credentials_deleted: 1,
          ended_at_provider: false,
          stopped: [],
        }),
      ],
    });
    await click(drawn, 'remove');
    expect(page.getByText(/^The credential is deleted, and/)).not.toBeNull();
    expect(drawn.api.callsOf('connection.disconnect').map(({ confirm }) => confirm)).toEqual([false]);
    const getGithubBefore = drawn.api
      .callsOf('connection.get')
      .filter(({ input }) => (input as { connection_id?: string }).connection_id === github).length;
    const mailboxBefore = drawn.api.callsOf('outreach.mailbox_list').length;
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('connection.disconnect').map(({ confirm }) => confirm)).toEqual([false, true]);
    expect(
      drawn.api
        .callsOf('connection.get')
        .filter(({ input }) => (input as { connection_id?: string }).connection_id === github),
    ).toHaveLength(getGithubBefore);
    expect(drawn.api.callsOf('outreach.mailbox_list').length).toBeGreaterThan(mailboxBefore);
    expect(page.getByText(/End it there too\.$/)).not.toBeNull();
    expect(drawn.address()).toBe('/connections');
  });
});

describe('the budget of paid reads', () => {
  it('is changed in dollars, after a yes', async () => {
    const drawn = await draw({
      'budget.set': [needsConfirm('X may cost $30 a month.'), ok({ budget: null })],
    });
    expect(page.getAllByText('$8.40 of $25.00')).not.toHaveLength(0);
    await click(drawn, `change-budget-${x}`);
    const save = () => page.getByTestId('save-budget');
    await drawn.user.clear(page.getByTestId('budget-amount'));
    await type(drawn, 'budget-amount', '12.345');
    expect(save().getAttribute('aria-disabled')).toBe('true');
    await drawn.user.clear(page.getByTestId('budget-amount'));
    await type(drawn, 'budget-amount', '30');
    await click(drawn, 'save-budget');
    expect(drawn.api.callsOf('budget.set')).toMatchObject([
      {
        input: { subject: 'connection', subject_id: x, period: 'month', amount_micros: 30_000_000 },
        confirm: false,
      },
    ]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('budget.set')).toMatchObject([{ confirm: false }, { confirm: true }]);
    expect(page.getByText('The budget is changed.')).not.toBeNull();
  });

  it('says that reading stopped when it is spent', async () => {
    const spent = { ...paid, read_budget: { ...spending, spent_micros: 25_000_000, is_spent: true } };
    await draw({ 'connection.list': listed([spent]) });
    expect(page.getByText(/^The budget is spent\. Reading there stopped until/)).not.toBeNull();
  });

  it('offers browserless service account and refresh token modes for Gmail and clears values on switch', async () => {
    const gmailProvider = providerOf('gmail', 'Gmail', 'mail', {
      credential: 'oauth',
      how: 'consent',
      fields: [],
      scopes: ['gmail.readonly', 'gmail.send'],
    });
    const drawn = await draw({
      'connection.catalog': ok({ providers: [gmailProvider] }),
      'connection.connect': ok({
        connection: { ...paid, provider: 'gmail', provider_name: 'Gmail', kind: 'mail' },
        consent: null,
      }),
    });
    await drawn.press('Connect Gmail');
    expect(page.getByTestId('gmail-auth-mode')).not.toBeNull();
    await drawn.press('Service account (no browser)');
    await type(drawn, 'field-mailbox', 'andy@codonic.dev');
    await type(drawn, 'field-key_file', 'sa-json-key');
    await drawn.press('Refresh token (no browser)');
    expect((page.getByTestId('field-mailbox') as HTMLInputElement).value).toBe('');
    await drawn.press('Service account (no browser)');
    await type(drawn, 'field-mailbox', 'andy@codonic.dev');
    await type(drawn, 'field-key_file', 'sa-json-key');
    await click(drawn, 'save-credential');
    expect(drawn.api.callsOf('connection.connect')).toMatchObject([
      {
        input: {
          provider: 'gmail',
          values: {
            mailbox: 'andy@codonic.dev',
            key_file: 'sa-json-key',
          },
        },
      },
    ]);
  });
});
