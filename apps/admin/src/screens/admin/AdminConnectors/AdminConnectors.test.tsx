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
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { Connector, ConnectorList, DatedChange, Detail, Quota } from './parts/connector.ts';

const google = fixedId('connector', 'google');
const github = fixedId('connector', 'github');
const stack = fixedId('connector', 'stack');
const search = fixedId('connector', 'search');
const x = fixedId('connector', 'x');
const codonic = fixedId('organization', 'codonic');
const tidewater = fixedId('organization', 'tidewater');
const now = '2027-01-12T09:00:00.000Z';

const youTube: Quota = {
  name: 'YouTube',
  used: 8_500,
  limit: 10_000,
  unit: 'units today',
  resets_at: '2027-01-13T08:00:00.000Z',
  used_percent: 85,
  is_near_end: true,
  most_used_by: [
    { org_id: codonic, org_name: 'Codonic', used: 5_000 },
    { org_id: tidewater, org_name: 'Tidewater', used: 3_500 },
  ],
};

const connectorOf = (
  id: string,
  provider: string,
  name: string,
  more: Partial<Connector> = {},
): Connector => ({
  id,
  provider,
  name,
  host: null,
  serves: [{ provider, name }],
  state: 'answering',
  is_enabled: true,
  switched: null,
  key: {
    is_set: true,
    set_at: '2026-11-02T09:00:00.000Z',
    set_by: 'Ada Berg',
    age_days: 71,
    replace_by: '2027-11-02T09:00:00.000Z',
    is_due: false,
    previous_until: null,
    takes: {
      text: null,
      parts: [
        { name: 'client_id', required: true },
        { name: 'client_secret', required: true },
        { name: 'push_topic', required: false },
      ],
    },
  },
  last_checked_at: '2027-01-12T08:50:00.000Z',
  last_check_ms: 212,
  quotas: [],
  quota_read_at: null,
  ...more,
});
const noKey: Connector['key'] = {
  is_set: false,
  set_at: null,
  set_by: null,
  age_days: null,
  replace_by: null,
  is_due: false,
  previous_until: null,
  takes: { text: 'one key', parts: [] },
};

const first = connectorOf(google, 'google', 'Google OAuth client', {
  serves: [
    { provider: 'gmail', name: 'Gmail' },
    { provider: 'youtube', name: 'YouTube' },
  ],
  quotas: [
    { ...youTube, name: 'Gmail', used: 15, used_percent: 6, is_near_end: false, most_used_by: [] },
    youTube,
  ],
  quota_read_at: '2027-01-12T08:40:00.000Z',
});
const failing = connectorOf(github, 'github', 'GitHub App', {
  state: 'failing',
  key: {
    ...first.key,
    set_at: '2026-01-05T09:00:00.000Z',
    age_days: 372,
    replace_by: '2027-01-05T09:00:00.000Z',
    is_due: true,
    previous_until: '2027-01-13T09:00:00.000Z',
  },
});
const empty = connectorOf(stack, 'stack_exchange', 'Stack Exchange', {
  state: 'unknown',
  key: noKey,
  last_checked_at: null,
  last_check_ms: null,
});
/** The platform runs it itself. */
const own = connectorOf(search, 'web_search', 'Web search', {
  key: { ...noKey, takes: { text: null, parts: [] } },
});
const off = connectorOf(x, 'x', 'X', {
  state: 'off',
  is_enabled: false,
  switched: { by: 'Ada Berg', at: '2027-01-11T09:00:00.000Z', reason: 'It charges twice' },
});

const change: DatedChange = {
  key: 'mcp_next_revision',
  provider: null,
  date: '2027-03-30',
  when: '30 March 2027',
  change: 'The next MCP revision',
  platform_does: 'Both servers answer older revisions from the same address.',
  days_left: 77,
  is_near: true,
};
const later: DatedChange = {
  ...change,
  key: 'reddit_api_closes',
  date: null,
  when: 'August 2027',
  change: 'Reddit closes its public API',
  days_left: 200,
  is_near: false,
};

const listOf = (items: Connector[], more: Partial<ConnectorList> = {}) =>
  ok({
    items,
    next_cursor: null,
    without_credential: [
      {
        id: fixedId('connector', 'bluesky'),
        provider: 'bluesky',
        name: 'Bluesky',
        how: 'An app password for each account',
        limits: ['Limits are per account'],
        is_enabled: true,
      },
    ],
    dated_changes: [change, later],
    ...more,
  } satisfies ConnectorList);

const detailOf = (connector: Connector, more: Partial<Detail> = {}): Detail => ({
  ...connector,
  used_for: { reads: ['Threads the platform started'], writes: ['Mail'], scopes: ['gmail.send'] },
  limits: ['250 units a second'],
  connected: { organizations: 2, connections: 3, mailboxes: 1, resources: 4 },
  checks: [
    { day: '2027-01-12', checks: 144, failed: 1, failed_at: ['2027-01-12T03:10:00.000Z'] },
    { day: '2027-01-11', checks: 144, failed: 0, failed_at: [] },
  ],
  quota_shares: [],
  dated_changes: [],
  ...more,
});
const details: Readonly<Record<string, Detail>> = {
  [google]: detailOf(first, { dated_changes: [later] }),
  [github]: detailOf(failing),
  [stack]: detailOf(empty, { checks: [] }),
  [search]: detailOf(own, { checks: [{ day: '2027-01-12', checks: 54, failed: 0, failed_at: [] }] }),
  [x]: detailOf(off),
};

const answers: Answers<'admin'> = {
  'connector.list': listOf([first, failing, empty, off]),
  'connector.get': ({ connector_id }) => {
    const found = details[connector_id];
    return found === undefined ? refused('not_found', 'There is no such connector.') : ok(found);
  },
};
const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminConnectors'>>[1]>, 'answers'> = {},
) => renderScreen('AdminConnectors', { ...options, answers: { ...answers, ...more } });
const open = (connector: string, more: Answers<'admin'> = {}, person = 'owner') =>
  draw(more, { params: { connector }, person });
const part = (anchor: string) => within(page.getByTestId(anchor));
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const isOff = (name: string | RegExp) =>
  page.getByRole('button', { name }).getAttribute('aria-disabled') === 'true';

conformsToList('AdminConnectors', { params: { connector: google }, answers });

describe('the page', () => {
  it('leads with how many answer, of those that hold a key and are on, and what is near', async () => {
    await draw();
    expect(title()).toBe('1 of 2 provider apps that are ready answer. One dated change is near.');
  });

  it.each([
    [[first], 'The one provider app that is ready answers.'],
    [[first, { ...first, id: github }], 'All 2 provider apps that are ready answer.'],
    [[empty], 'No provider app is ready yet.'],
    [[empty, own], 'The one provider app that is ready answers.'],
  ])('has the answer in its title', async (items, said) => {
    await draw({ 'connector.list': listOf(items, { dated_changes: [] }) });
    expect(title()).toBe(said);
    expect(page.getByText('No provider has announced a change with a date.')).not.toBeNull();
  });

  it('has the key, the quota that ends first and the health of each app, and never a key', async () => {
    await draw();
    const one = part(`connector-${google}`);
    expect(one.getByText('Gmail and YouTube')).not.toBeNull();
    expect(one.getByText(/^Set 2 Nov 2026$/)).not.toBeNull();
    expect(one.getByText('YouTube: 8,500 of 10,000 units today')).not.toBeNull();
    expect(one.getByText('Near its end')).not.toBeNull();
    expect(one.getByText('Most of it: Codonic (5,000) and Tidewater (3,500)')).not.toBeNull();
    expect(one.getByText(/^212 ms · checked .*08:50$/)).not.toBeNull();
    expect(part(`connector-${github}`).getByText('Failing its check')).not.toBeNull();
    expect(part(`connector-${github}`).getByText('Replace it now')).not.toBeNull();
    expect(part(`connector-${stack}`).getByText('No key')).not.toBeNull();
    expect(part(`connector-${stack}`).getByText('Not checked yet')).not.toBeNull();
    expect(part(`connector-${x}`).getByText('Off')).not.toBeNull();
    expect(page.getByText('An app password for each account')).not.toBeNull();
  });

  it('counts a change to its day, and flags one inside its warning time', async () => {
    await draw();
    const near = part('change-mcp_next_revision');
    expect(near.getByText('30 Mar 2027 · in 77 days')).not.toBeNull();
    expect(near.getByText('Near')).not.toBeNull();
    const far = part('change-reddit_api_closes');
    expect(far.getByText('August 2027 · in 200 days')).not.toBeNull();
    expect(far.queryByText('Near')).toBeNull();
  });

  it('measures the age of a key against a year, the first that is due before the others', async () => {
    await draw();
    const ages = page.getAllByText(/^\d+ days$/).map(({ textContent }) => textContent);
    expect(ages).toEqual(['372 days', '71 days', '71 days']);
    expect(page.getByText(/^GitHub App is due first, on 5 Jan 2027\./)).not.toBeNull();
    expect(page.getByRole('link', { name: 'Each replacement is in the audit log' })).not.toBeNull();
    expect(page.getByRole('link', { name: 'What collects and sends, in Operations' })).not.toBeNull();
  });

  it('opens one from its row', async () => {
    const drawn = await draw();
    await drawn.press('Manage GitHub App');
    expect(drawn.address()).toBe(`/connectors?connector=${github}`);
    expect(page.getByTestId('one-connector')).not.toBeNull();
  });
});

describe('its states', () => {
  it('waits for the first answer, and says what it is meanwhile', async () => {
    const drawn = await draw({ 'connector.list': stuck });
    expect(title()).toBe('Connectors');
    drawn.api.answer({ 'connector.list': listOf([first]) });
    await drawn.settle();
    expect(page.getByTestId(`connector-${google}`)).not.toBeNull();
  });

  it('says so when a release has none, and offers no check', async () => {
    await draw({ 'connector.list': listOf([]) });
    expect(page.getByText('This release has no provider app.')).not.toBeNull();
    expect(page.queryByRole('button', { name: 'Check all now' })).toBeNull();
  });

  it('says how much it shows of a long list', async () => {
    const { data } = listOf([first]);
    await draw({
      'connector.list': ok(data, { part: { n: 1, of: 90, narrow: 'Read the next page.' } }),
    });
    expect(page.getByTestId('part').textContent).toContain('90');
  });

  it('says why it was refused, and why nothing came', async () => {
    const drawn = await draw({ 'connector.list': refused('scope', 'Not in your scope.') });
    expect(page.getByText('Not in your scope.')).not.toBeNull();
    drawn.unmount();
    await draw({ 'connector.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
  });

  it('keeps the last reading when it could not be read again, and is off without a connection', async () => {
    const drawn = await draw({
      'connector.check': ok({ asked: 1, connectors: [first], asked_at: now }),
    });
    drawn.api.answer({ 'connector.list': away });
    await drawn.press('Check all now');
    expect(page.getByTestId('not-refreshed').textContent).toContain('09:00');
    expect(page.getByTestId(`connector-${google}`)).not.toBeNull();
    await act(async () => drawn.platform.setOnline(false));
    await drawn.settle();
    expect(isOff('Check all now')).toBe(true);
  });

  it('says that a connector is gone', async () => {
    await open(fixedId('connector', 'none'));
    expect(page.getByText(/^There is no such connector\./)).not.toBeNull();
  });
});

describe('one connector', () => {
  it('says what it is for, what hangs on it, and how its checks went', async () => {
    await open(google);
    const one = part('one-connector');
    expect(
      one.getByText('2 organizations · 3 connections · 1 mailbox · 4 sites and repositories'),
    ).not.toBeNull();
    expect(one.getByText('gmail.send')).not.toBeNull();
    expect(one.getByText('Set 2 Nov 2026 by Ada Berg')).not.toBeNull();
    expect(one.getByText('1 of 144 checks failed, at 03:10')).not.toBeNull();
    expect(one.getByText('144 checks, all fine')).not.toBeNull();
    expect(one.getByText('August 2027 · Reddit closes its public API')).not.toBeNull();
    expect(one.getAllByText(/^Starts again .*13 Jan/)).toHaveLength(2);
  });

  it('says what the provider answered at a check that failed, once, as text from outside', async () => {
    const said = {
      from: 'Google Cloud',
      source: `connector:${google}`,
      read_at: '2027-01-12T03:10:00.000Z',
      text: 'invalid_client: the client was disabled',
    };
    const other = { ...said, source: `connector:${github}`, text: 'of another' };
    const old = { ...said, read_at: '2027-01-02T03:10:00.000Z', text: 'of no day here' };
    await open(google, {
      'connector.get': ok(details[google] as Detail, { outside: [said, said, other, old] }),
    });
    const checks = part('checks');
    expect(checks.getAllByText(said.text)).toHaveLength(1);
    expect(checks.queryByText('of another')).toBeNull();
    expect(checks.queryByText('of no day here')).toBeNull();
  });

  it('says of one that never ran a check, and of who switched one off', async () => {
    const drawn = await open(stack);
    expect(page.getByText('No check ran yet.')).not.toBeNull();
    expect(page.queryByRole('button', { name: 'Check now' })).toBeNull();
    drawn.unmount();
    await open(x);
    expect(page.getByText(/by Ada Berg · It charges twice$/)).not.toBeNull();
    expect(page.queryByRole('button', { name: 'Check now' })).toBeNull();
  });
});

describe('a service that the platform runs itself', () => {
  it('has no key to set, can be checked, and says which part of it did not answer', async () => {
    const note = {
      from: 'Web search',
      source: `connector:${search}`,
      read_at: '2027-01-12T08:50:00.000Z',
      text: 'It answers. These engines behind it did not: qwant (CAPTCHA)',
    };
    const drawn = await open(search, {
      'connector.list': listOf([own]),
      'connector.get': ok(details[search] as Detail, { outside: [note] }),
      'connector.check': ok({ asked: 1, connectors: [own], asked_at: now }),
    });
    expect(part(`connector-${search}`).getByText('Needs no key: the platform runs it')).not.toBeNull();
    expect(page.queryByLabelText('The key')).toBeNull();
    expect(page.queryByTestId('set-key')).toBeNull();
    expect(part('checks').getByText('54 checks, all fine')).not.toBeNull();
    expect(part('checks').getByText(note.text)).not.toBeNull();
    await drawn.press('Check now');
    expect(drawn.api.callsOf('connector.check')).toMatchObject([{ input: { connector_id: search } }]);
  });
});

describe('a check', () => {
  it('asks for all, and reads again when the stream tells of the check', async () => {
    const drawn = await draw({
      'connector.check': ok({ asked: 2, connectors: [first, failing], asked_at: now }),
    });
    await drawn.press('Check all now');
    expect(drawn.api.callsOf('connector.check')).toMatchObject([{ input: {} }]);
    expect(page.getByText('The check runs. What it finds shows here.')).not.toBeNull();
    const after = { last_checked_at: '2027-01-12T09:00:02.000Z', state: 'answering' as const };
    drawn.api.answer({
      'connector.list': listOf([
        { ...first, ...after },
        { ...failing, ...after },
      ]),
    });
    drawn.api.stream.progress({ kind: 'connector', id: first.id });
    await drawn.pass(300);
    expect(page.getByText('The check is done.')).not.toBeNull();
    expect(title()).toBe('All 2 provider apps that are ready answer. One dated change is near.');
  });

  it('is asked for the one that is open, and says when it takes long', async () => {
    const drawn = await open(github, {
      'connector.check': ok({ asked: 1, connectors: [failing], asked_at: now }),
    });
    await drawn.press('Check now');
    expect(drawn.api.callsOf('connector.check')).toMatchObject([{ input: { connector_id: github } }]);
    const before = drawn.api.callsOf('connector.list').length;
    await drawn.pass(60_000);
    // One reading at the end of the minute, and none on the way to it (18a section 6).
    expect(drawn.api.callsOf('connector.list')).toHaveLength(before + 1);
    expect(page.getByText(/^The check takes longer than usual\./)).not.toBeNull();
  });

  it('says why it was refused', async () => {
    const drawn = await draw({ 'connector.check': refused('state', 'No connector holds a key.') });
    await drawn.press('Check all now');
    expect(page.getByText('No connector holds a key.')).not.toBeNull();
  });
});

describe('a key', () => {
  it('goes in by its parts, is forgotten, and is nowhere on the page afterwards', async () => {
    const drawn = await open(google, { 'connector.key_set': ok(first) });
    expect(page.getByText('Fill in client_id and client_secret first.')).not.toBeNull();
    await drawn.user.type(page.getByLabelText('client_id'), 'the-client');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.user.type(page.getByLabelText('client_secret'), 'a-secret-text');
    const button = drawn.anchors.all().find(({ call }) => call?.operation === 'connector.key_set');
    expect(JSON.stringify(button?.call)).not.toContain('a-secret-text');
    await drawn.press('Save the key and check');
    expect(drawn.api.callsOf('connector.key_set')).toMatchObject([
      {
        input: {
          connector_id: google,
          credential: { client_id: 'the-client', client_secret: 'a-secret-text' },
        },
      },
    ]);
    expect(page.getByText('The key is saved. A check runs with it.')).not.toBeNull();
    expect((page.getByLabelText('client_secret') as HTMLInputElement).value).toBe('');
    expect(document.body.innerHTML).not.toContain('a-secret-text');
  });

  it('has a check run with it, whose result is read once it is there', async () => {
    const set = { ...first, state: 'unknown' as const, last_checked_at: null, last_check_ms: null };
    const saved = { ...set, key: { ...first.key, set_at: now } };
    const drawn = await open(google, { 'connector.key_set': ok(saved) });
    const answerWith = (one: Connector) =>
      drawn.api.answer({ 'connector.list': listOf([one, failing]), 'connector.get': ok(detailOf(one)) });
    answerWith(saved);
    await drawn.user.type(page.getByLabelText('client_id'), 'the-client');
    await drawn.user.type(page.getByLabelText('client_secret'), 'a-secret-text');
    await drawn.press('Save the key and check');
    const drawer = part('one-connector');
    expect(drawer.getByText('Not checked yet')).not.toBeNull();

    answerWith({ ...saved, state: 'answering', last_checked_at: '2027-01-12T09:00:02.000Z' });
    drawn.api.stream.progress({ kind: 'connector', id: google });
    await drawn.pass(300);
    expect(drawer.queryByText('Not checked yet')).toBeNull();
    expect(drawer.getByText('Answering')).not.toBeNull();
    const reads = drawn.api.callsOf('connector.get').length;
    await drawn.pass(60_000);
    expect(drawn.api.callsOf('connector.get')).toHaveLength(reads);
  });

  it('goes in as one text where the app takes one, and says what the server found wrong', async () => {
    const drawn = await open(stack, {
      'connector.key_set': refused('invalid', 'Give one key.', { field: 'credential' }),
    });
    await drawn.user.type(page.getByLabelText('The key'), 'not a key');
    await drawn.press('Save the key and check');
    expect(drawn.api.callsOf('connector.key_set')).toMatchObject([{ input: { credential: 'not a key' } }]);
    expect(page.getByText('Give one key.')).not.toBeNull();
  });
});

describe('the shares', () => {
  it('are given to who uses most of it, and to one by its id', async () => {
    const after = detailOf(first, {
      quota_shares: [{ org_id: codonic, org_name: 'Codonic', percent: 60 }],
    });
    const drawn = await open(google, { 'connector.quota_set': ok(after) });
    expect(page.getByText('Nobody has a share: first come, first served.')).not.toBeNull();
    await drawn.press('Give Codonic a share');
    await drawn.user.clear(page.getByLabelText('Share of Codonic'));
    expect(page.getByText('Each share is a whole number from 1 to 100.')).not.toBeNull();
    await drawn.user.type(page.getByLabelText('Share of Codonic'), '60');
    const other = fixedId('organization', 'another');
    await drawn.user.type(page.getByLabelText('The id of an organization'), other);
    await drawn.press('Add it');
    await drawn.press('Save the shares');
    expect(drawn.api.callsOf('connector.quota_set')).toMatchObject([
      {
        input: {
          connector_id: google,
          shares: [
            { org_id: codonic, percent: 60 },
            { org_id: other, percent: 10 },
          ],
        },
      },
    ]);
    expect(page.getByText('The shares hold from now on.')).not.toBeNull();
  });

  it('are never more than the whole, and one is taken away', async () => {
    const drawn = await open(google, {
      'connector.get': ok(
        detailOf(first, {
          quota_shares: [
            { org_id: codonic, org_name: 'Codonic', percent: 60 },
            { org_id: tidewater, org_name: 'Tidewater', percent: 30 },
          ],
        }),
      ),
      'connector.quota_set': ok(detailOf(first)),
    });
    await drawn.user.type(page.getByLabelText('Share of Tidewater'), '0');
    expect(isOff('Save the shares')).toBe(true);
    await drawn.press('Take away the share of Tidewater');
    await drawn.press('Save the shares');
    expect(drawn.api.callsOf('connector.quota_set')).toMatchObject([
      { input: { shares: [{ org_id: codonic, percent: 60 }] } },
    ]);
  });
});

describe('turning one off, and on', () => {
  it('asks why, says whom it touches, and does nothing before the yes', async () => {
    const drawn = await open(google, {
      'connector.disable': [
        needsConfirm('Nothing uses it: 2 organizations.'),
        ok({ ...first, ...off, id: google }),
      ],
    });
    expect(isOff('Turn it off')).toBe(true);
    await drawn.user.type(page.getByLabelText('Why'), 'Google asks for a review');
    await drawn.press('Turn it off');
    expect(page.getByText('Nothing uses it: 2 organizations.')).not.toBeNull();
    expect(drawn.api.callsOf('connector.disable').map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({ 'connector.get': ok(detailOf({ ...off, id: google, name: first.name })) });
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('connector.disable')).toMatchObject([
      { confirm: false },
      { confirm: true, input: { connector_id: google, reason: 'Google asks for a review' } },
    ]);
    expect(page.getByText('It is off. What needs it waits.')).not.toBeNull();
    expect(page.getByRole('button', { name: 'Turn it on' })).not.toBeNull();
  });

  it('turns one on again the same way', async () => {
    const drawn = await open(x, {
      'connector.enable': [
        needsConfirm('X is used again.'),
        ok({ ...off, is_enabled: true, state: 'unknown' }),
      ],
    });
    await drawn.user.type(page.getByLabelText('Why'), 'The invoice is right');
    await drawn.press('Turn it on');
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('connector.enable')).toMatchObject([{ confirm: false }, { confirm: true }]);
    expect(page.getByText('It is on, and a check runs.')).not.toBeNull();
  });
});

describe('who may do what', () => {
  it.each([
    ['support', [true, true, true]],
    ['scoped', [false, true, true]],
    ['admin', [false, true, false]],
  ])('lets %s press what their role reaches', async (role, [check, key, turn]) => {
    const drawn = await open(google, {}, role);
    await drawn.user.type(page.getByLabelText('client_id'), 'one');
    await drawn.user.type(page.getByLabelText('client_secret'), 'two');
    await drawn.user.type(page.getByLabelText('Why'), 'A good reason');
    expect(isOff('Check now')).toBe(check);
    expect(isOff('Save the key and check')).toBe(key);
    expect(isOff('Turn it off')).toBe(turn);
    expect(page.getAllByText(/^Needs /).length).toBeGreaterThan(0);
  });
});
