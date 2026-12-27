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
import {
  csvOf,
  type Detail,
  type Flag,
  type Health,
  type HealthList,
  type Levels,
  type LineState,
  type Mailbox,
  type NoticeList,
} from './parts/abuse.ts';
import { changedParts } from './parts/lines.tsx';

const codonic = fixedId('organization', 'codonic');
const tidewater = fixedId('organization', 'tidewater');
const flagged = fixedId('flag', 'bounces');
const outreach = fixedId('mailbox', 'outreach');
const press_ = fixedId('mailbox', 'press');
const now = '2027-01-12T09:00:00.000Z';

const levels: Levels = {
  hard_bounce: {
    warn_in_day: 1,
    pause_in_day: 2,
    pause_in_days: { count: 3, days: 7 },
    pause_rate_percent_over: 2,
    rate_days: 7,
    rate_sent_least: 100,
  },
  policy_block: { pause_count: 1 },
  complaint: { sequence_count: 1, mailbox_in_days: { count: 2, days: 30 } },
  google_spam_rate_percent: { warn: 0.1, pause: 0.3 },
  unsubscribes: { warn: 2, pause_sequence: 3 },
  provider_limit_resume_after_hours: 24,
  no_sync_unhealthy_after_hours: 6,
  self_pauses: { count: 3, days: 28 },
};
const counts: Health['counts'] = {
  sent: 101,
  hard_bounces: 3,
  soft_bounces: 2,
  policy_blocks: 0,
  complaints: 0,
  unsubscribes: 4,
  hard_bounce_share: 3 / 101,
  complaint_share: 0,
};
const nothing: Health['counts'] = {
  sent: 0,
  hard_bounces: 0,
  soft_bounces: 0,
  policy_blocks: 0,
  complaints: 0,
  unsubscribes: 0,
  hard_bounce_share: null,
  complaint_share: null,
};
const outbound: Health['outbound'] = { email: 101, api: 46, pull_request: 2, browser: 5, by_hand: 19 };

const flag: Flag = {
  id: flagged,
  org_id: codonic,
  org_name: 'Codonic',
  kind: 'bounces',
  mailbox: { id: press_, label: 'MrFix trade press' },
  counts: { hard_bounces_day: 2 },
  level_passed: { hard_bounces_day: 2 },
  raised_at: '2027-01-08T10:13:00.000Z',
  held: { sequences: 1, messages: 6 },
  stopped_by_platform: false,
  state: 'open',
  resolved_at: null,
  resolved_by: null,
  note: null,
};
const closed: Flag = {
  ...flag,
  id: fixedId('flag', 'closed'),
  kind: 'outbound_volume',
  mailbox: null,
  counts: { sent_today: 14, a_new_count: 1 },
  level_passed: { cap_today: 12 },
  state: 'resolved',
  resolved_at: '2027-01-05T09:00:00.000Z',
  resolved_by: 'Ada Berg',
  note: 'A launch day',
};

const lineOf = (key: LineState['key'], more: Partial<LineState> = {}): LineState => ({
  key,
  days: 1,
  unit: 'count',
  value: 0,
  warns_at: 1,
  pauses_at: 2,
  state: 'under',
  ...more,
});
const named = { mailbox: { id: press_, label: 'MrFix trade press' } };
const healthOf = (more: Partial<Health> = {}): Health => ({
  org_id: codonic,
  org_name: 'Codonic',
  plan: 'internal',
  counts,
  outbound,
  against: [
    { ...lineOf('hard_bounces_day', { value: 2, state: 'passed' }), ...named },
    { ...lineOf('hard_bounce_rate', { unit: 'percent', value: null, pauses_at: 2, days: 7 }), ...named },
    {
      ...lineOf('google_spam_rate', { unit: 'percent', value: 0.12, pauses_at: 0.3, state: 'warning' }),
      ...named,
    },
  ],
  volume: null,
  mailboxes: { all: 2, sending: 1, paused_itself: 1, stopped_by_platform: 0 },
  sending_stopped: null,
  suspended: null,
  flags: [flag],
  ...more,
});
const well = healthOf({
  org_id: tidewater,
  org_name: 'Tidewater',
  counts: nothing,
  outbound: { email: 0, api: 0, pull_request: 0, browser: 0, by_hand: 0 },
  against: [],
  mailboxes: { all: 0, sending: 0, paused_itself: 0, stopped_by_platform: 0 },
  flags: [],
});
const listOf = (items: Health[], more: Partial<HealthList> = {}) =>
  ok({
    items,
    next_cursor: null,
    days: 28,
    levels,
    totals: {
      organizations: items.length,
      suspended: 0,
      sending_stopped: 0,
      open_flags: items.flatMap(({ flags }) => flags).length,
      mailboxes: 2,
      mailboxes_paused_themselves: 1,
      counts,
    },
    read_at: now,
    ...more,
  } satisfies HealthList);

const mailboxOf = (id: string, label: string, more: Partial<Mailbox> = {}): Mailbox => ({
  id,
  label,
  state: 'sending',
  state_changed_at: '2027-01-04T06:00:00.000Z',
  since: '2026-11-09T09:00:00.000Z',
  cap_today: 14,
  cap_ceiling: 20,
  checked_at: '2027-01-12T02:05:00.000Z',
  counts,
  against: [lineOf('hard_bounces_day')],
  volume: { sent_today: 4, cap_today: 14, most_in_a_day: 12, plan_limit: 50, state: 'under' },
  self_pauses: 0,
  stopped_by_platform: null,
  held: { sequences: 0, messages: 0 },
  ...more,
});
const paused = mailboxOf(press_, 'MrFix trade press', {
  state: 'paused_itself',
  checked_at: null,
  against: [lineOf('hard_bounces_day', { value: 2, state: 'passed' })],
  volume: { sent_today: 8, cap_today: 8, most_in_a_day: 8, plan_limit: null, state: 'reached' },
  self_pauses: 2,
  held: { sequences: 1, messages: 6 },
});
const sending = mailboxOf(outreach, 'MrFix outreach');
const stop = { at: '2027-01-11T10:00:00.000Z', reason: 'It hit a trap', by: 'Ada Berg' };

const dayOf = (day: string, share: number | null): Detail['by_day'][number] => ({
  day,
  sent: 8,
  hard_bounces: 1,
  complaints: 0,
  hard_bounce_share: share,
  complaint_share: share === null ? null : 0,
  by_mailbox: [{ mailbox_id: outreach, sent: 8 }],
  outbound: { email: 8, api: 2, pull_request: 0, browser: 1, by_hand: 3 },
});
const detailOf = ({ flags, ...health }: Health, more: Partial<Detail> = {}): Detail => ({
  ...health,
  from: '2026-12-16',
  to: '2027-01-12',
  time_zone: 'Europe/Berlin',
  levels,
  flags: [...flags, closed],
  mailbox_list: [paused, sending],
  by_day: [dayOf('2027-01-10', null), dayOf('2027-01-11', 0.02), dayOf('2027-01-12', 0.03)],
  ways_out: [
    { route: 'email', sent: 101, most_in_a_day: 14, under_standing: null, networks: [] },
    {
      route: 'api',
      sent: 46,
      most_in_a_day: 6,
      under_standing: 20,
      networks: [
        { network: 'LinkedIn', sent: 6 },
        { network: 'Bluesky', sent: 11 },
      ],
    },
  ],
  stopped_before_leaving: [{ check: 'near_duplicate', versions: 3 }],
  history_from: '2026-12-29T09:00:00.000Z',
  history: [
    { at: '2027-01-08T10:12:00.000Z', event: 'mailbox.paused_itself', mailbox: named.mailbox },
    { at: '2027-01-07T10:12:00.000Z', event: 'mailbox.of_a_new_kind', mailbox: null },
  ],
  signs: {
    complaint_share: 0,
    complaint_share_line: 0.003,
    provider_notices: 1,
    most_self_pauses: 2,
    self_pauses_line: 3,
  },
  read_at: now,
  ...more,
});

const noticeOf = (key: string, more: Partial<NoticeList['items'][number]> = {}) => ({
  id: fixedId('provider_notice', key),
  provider: 'google',
  kind: 'spam_rate',
  noticed_on: '2027-01-09',
  org_id: codonic,
  org_name: 'Codonic',
  mailbox: named.mailbox,
  state: 'new' as const,
  read_at: null,
  read_by: null,
  ...more,
});
const seen = noticeOf('seen', {
  kind: 'dmarc',
  org_id: null,
  org_name: null,
  mailbox: null,
  state: 'read',
  read_at: '2027-01-10T09:00:00.000Z',
  read_by: 'Ada Berg',
});
const noticesOf = (...items: NoticeList['items']) => ok({ items, next_cursor: null });

const answers: Answers<'admin'> = {
  'abuse.list': listOf([healthOf(), well]),
  'abuse.get': ({ org_id }) =>
    org_id === codonic
      ? ok(detailOf(healthOf()))
      : org_id === tidewater
        ? ok(detailOf(well, { flags: [], mailbox_list: [], by_day: [], ways_out: [], history: [] }))
        : refused('not_found', 'There is no such organization.'),
  'abuse.notice_list': noticesOf(noticeOf('new'), seen),
};
type Options = Omit<NonNullable<Parameters<typeof renderScreen<'AdminAbuse'>>[1]>, 'answers'>;
const draw = (more: Answers<'admin'> = {}, options: Options = {}) =>
  renderScreen('AdminAbuse', { ...options, answers: { ...answers, ...more } });
const withDetail = (more: Partial<Detail>): Answers<'admin'> => ({
  'abuse.get': ok(detailOf(healthOf(), more)),
});
const part = (anchor: string) => within(page.getByTestId(anchor));
const text = (anchor: string) => page.getByTestId(anchor).textContent;
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const isOff = (anchor: string) => page.getByTestId(anchor).getAttribute('aria-disabled') === 'true';
type Drawn = Awaited<ReturnType<typeof draw>>;
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Drawn, anchor: string, words: string) =>
  drawn.user.type(page.getByTestId(anchor), words);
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
const switchOf = (
  key: 'abuse.suspend' | 'abuse.sending_suspend' | 'abuse.mailbox_suspend',
  isOn: boolean,
) => ({
  key,
  name: 'A stop',
  does: 'Stops it',
  on_means: 'stopped' as const,
  org_id: codonic,
  org_name: 'Codonic',
  mailbox_id: null,
  is_on: isOn,
  hard_off: false,
  reason: 'It hit a trap',
  set_by: 'Ada Berg',
  set_at: now,
});

conformsToList('AdminAbuse', { params: { flag: flagged }, answers });

describe('the page', () => {
  it.each([
    [listOf([healthOf()]), 'One flag is open: hard bounces at Codonic.'],
    [listOf([well]), 'No flag is open.'],
    [listOf([healthOf({ flags: [flag, { ...flag, id: fixedId('flag', 'two') }] })]), '2 flags are open.'],
    [
      listOf([well], { totals: { ...listOf([well]).data.totals, suspended: 1 } }),
      'No flag is open. One organization is suspended.',
    ],
  ])('leads with the flags', async (list, said) => {
    await draw({ 'abuse.list': list });
    expect(title()).toBe(said);
  });

  it('counts first and rates second', async () => {
    await draw();
    expect(text('figure-sent')).toContain('101');
    expect(text('figure-bounces')).toContain('2.97% of 101 sent');
    expect(text('figure-mailboxes')).toContain('of 2');
    expect(text('figure-suspended')).toContain('and the sending of 0 is stopped');
    expect(text(`org-${codonic}`)).toContain('1 open flag');
    expect(text(`org-${codonic}`)).toContain('1 paused itself');
    expect(text(`org-${tidewater}`)).toContain('nothing was sent');
    expect(text(`org-${tidewater}`)).toContain('Nothing to look at');
  });

  it('says of a flag which rule fired, when, for whom and what is held', async () => {
    await draw();
    const one = text(`flag-${flagged}`);
    expect(one).toContain('MrFix trade press: hard bounces');
    expect(one).toContain('Hard bounces in a day: 2, and 2 is the level');
    expect(one).toContain('Waiting emails: 6, in sequences: 1');
    expect(part(`flag-${flagged}`).getByRole('link', { name: 'Codonic' }).getAttribute('href')).toBe(
      `/customers/${codonic}`,
    );
    expect(page.getByTestId(`see-as-${flagged}`).getAttribute('href')).toBe('/support');
    expect(part(`flag-${flagged}`).getByRole('link', { name: 'Audit rows' }).getAttribute('href')).toBe(
      `/records?org=${codonic}`,
    );
  });

  it('opens on the organization with the flag, and on another one from its name', async () => {
    const drawn = await draw();
    expect(drawn.api.callsOf('abuse.get')).toMatchObject([{ input: { org_id: codonic, days: 28 } }]);
    await drawn.press('Tidewater');
    expect(drawn.address()).toBe(`/abuse?org=${tidewater}`);
    expect(drawn.api.callsOf('abuse.get').at(-1)).toMatchObject({ input: { org_id: tidewater } });
    expect(drawn.api.callsOf('abuse.notice_list').at(-1)?.input).toEqual({ limit: 10, org_id: tidewater });
    expect(page.getByText('Nothing left in these days.')).not.toBeNull();
    expect(page.getAllByText('It has no mailbox.').length).toBeGreaterThan(0);
  });

  it('keeps the range in the address', async () => {
    const drawn = await draw();
    await press(drawn, 'range-7d');
    expect(drawn.address()).toContain('range=7d');
    expect(drawn.api.callsOf('abuse.list').at(-1)).toMatchObject({ input: { days: 7 } });
    expect(drawn.api.callsOf('abuse.get').at(-1)).toMatchObject({ input: { days: 7 } });
  });

  it('measures the organization against each line, and rates nothing from too few', async () => {
    await draw();
    expect(text('against-hard_bounces_day')).toContain('Passed');
    expect(text('against-hard_bounce_rate')).toContain('Too few sent');
    expect(text('against-google_spam_rate')).toContain('0.12%');
    expect(text('bounce-share')).toContain('3 counted');
    expect(text('bounce-share')).not.toContain('Fewer than');
    expect(text('complaint-share')).toContain('warns at 0.1%');
    expect(text('complaint-share')).toContain('pauses at 0.3%');
  });

  it('uses level 2 headings for top-level cards', async () => {
    await draw();
    for (const anchor of ['stopped-before', 'history', 'closed-flags', 'sending', 'suspend']) {
      expect(part(anchor).getByRole('heading', { level: 2 })).not.toBeNull();
    }
  });

  it('says the count and no trend where little was sent', async () => {
    await draw(withDetail({ counts: { ...counts, sent: 16 } }));
    expect(text('bounce-share')).toContain('Fewer than 100 emails were sent');
  });

  it('has the mailboxes by label, with the ones that share a label apart', async () => {
    const twin = mailboxOf(outreach, paused.label);
    const drawn = await draw();
    const one = text('mailbox-MrFix trade press');
    for (const said of [
      'Paused itself',
      'paused itself 2 times',
      'Passed: Hard bounces today',
      'never checked',
    ])
      expect(one).toContain(said);
    expect(one).toContain('8 of 8');
    expect(text('mailbox-MrFix outreach')).toContain('its plan allows 50');
    drawn.unmount();
    await draw(withDetail({ mailbox_list: [paused, twin] }), { width: 'phone' });
    expect(page.getByTestId(`mailbox-${paused.label}-${press_.slice(0, 8)}`).textContent).toContain(
      'Paused itself',
    );
    expect(page.getByTestId(`mailbox-${paused.label}-${press_.slice(0, 8)}`).textContent).not.toContain(
      'paused_itself',
    );
    expect(page.getByTestId(`mailbox-${paused.label}-${outreach.slice(0, 8)}`)).not.toBeNull();
  });

  it('has what left by its way out, what a check stopped, and what happened', async () => {
    await draw();
    expect(text('way-email')).toContain('With its sequence');
    expect(text('way-api')).toContain('LinkedIn: 6 · Bluesky: 11');
    expect(text('way-api')).toContain('20');
    expect(text('stopped-before')).toContain('3');
    expect(part('history').getByText('Paused itself')).not.toBeNull();
    expect(part('history').getByText('mailbox.of_a_new_kind')).not.toBeNull();
    expect(text('closed-flags')).toContain('by Ada Berg');
    expect(text('closed-flags')).toContain('Sent that day: 14, and 12 is the level');
    expect(text('closed-flags')).toContain('a_new_count: 1');
    expect(text('closed-flags')).toContain('A launch day');
  });

  it('has what the providers say, and the lines', async () => {
    await draw();
    expect(text(`provider-notice-${noticeOf('new').id}`)).toContain('Spam share above the level');
    expect(text(`provider-notice-${seen.id}`)).toContain('Notice: dmarc');
    expect(text(`provider-notice-${seen.id}`)).toContain('by Ada Berg');
    expect(text('line-hard_bounce')).toContain(
      'Pauses at 2 in a day, or 3 in 7 days, or over 2% in 7 days, once 100 were sent',
    );
    expect(text('line-policy_block')).not.toContain('Warns at');
    expect(text('line-google_spam_rate_percent')).toContain('Warns at 0.1%');
    expect(text('line-complaint')).toContain('Pauses the sequence at 1');
    expect(text('line-complaint')).toContain('Pauses at 2 in 30 days');
  });

  it('saves the counts of the days as a file, without a label in it', async () => {
    const drawn = await draw();
    await press(drawn, 'export');
    const { saved } = drawn.platform.seen;
    expect(saved).toMatchObject([{ name: 'sending-Codonic-2026-12-16-2027-01-12.csv' }]);
    expect(saved[0]?.text).toBe(csvOf(detailOf(healthOf())));
    expect(saved[0]?.text?.split('\r\n')[1]).toBe('2027-01-10,8,1,0,8,2,0,1,3');
    expect(saved[0]?.text).not.toContain('MrFix');
  });
});

describe('its states', () => {
  it('waits with its name as the title, and shows no zero', async () => {
    const drawn = await draw({ 'abuse.list': stuck });
    expect(title()).toBe('Abuse');
    expect(page.queryByTestId('figure-sent')).toBeNull();
    expect(isOff('export')).toBe(true);
    drawn.api.answer({ 'abuse.list': listOf([healthOf()]) });
    await drawn.settle();
    expect(page.getByTestId('figure-sent')).not.toBeNull();
  });

  it('says that no flag is open and still has the counts', async () => {
    await draw({ 'abuse.list': listOf([well, healthOf({ flags: [] })]), 'abuse.notice_list': noticesOf() });
    expect(page.getByText('No flag is open. The counts below go on.')).not.toBeNull();
    expect(text('figure-sent')).toContain('101');
    expect(page.getByText('No provider has said anything.')).not.toBeNull();
    expect(page.queryByTestId('mailboxes')).toBeNull();
  });

  it('says so where nobody is here yet, and where nobody said anything of the one that is open', async () => {
    const drawn = await draw({ 'abuse.list': listOf([]) });
    expect(page.getByText('No organization is here yet, so nothing was sent.')).not.toBeNull();
    drawn.unmount();
    await draw({ 'abuse.notice_list': noticesOf() }, { params: { org: codonic } });
    expect(page.getByText('No provider has said anything about this organization.')).not.toBeNull();
  });

  it('says how much of a long list it shows and loads more pages', async () => {
    const { data } = listOf([healthOf()]);
    const drawn = await draw({
      'abuse.list': ({ cursor }) =>
        cursor === undefined
          ? ok({ ...data, next_cursor: 'page-2' }, { part: { n: 1, of: 90, narrow: 'Read the next page.' } })
          : ok({ ...data, items: [well], next_cursor: null }),
      'abuse.notice_list': ({ cursor }) =>
        cursor === undefined
          ? ok({ items: [noticeOf('new')], next_cursor: 'n-2' })
          : ok({ items: [seen], next_cursor: null }),
    });
    expect(text('part')).toContain('90');
    await drawn.user.click(part('organizations').getByTestId('more-rows'));
    await drawn.settle();
    expect(page.getByTestId(`org-${tidewater}`)).not.toBeNull();
    await drawn.user.click(part('provider-notices').getByTestId('more-rows'));
    await drawn.settle();
    expect(page.getByTestId(`provider-notice-${seen.id}`)).not.toBeNull();
  });

  it('says why it was refused, why nothing came, and that one is gone', async () => {
    const refusal = await draw({ 'abuse.list': refused('scope', 'Not in your scope.') });
    expect(page.getByText('Not in your scope.')).not.toBeNull();
    refusal.unmount();
    const fault = await draw({ 'abuse.get': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fault.unmount();
    await draw({}, { params: { org: fixedId('organization', 'none') } });
    expect(part('no-organization').getByRole('link').getAttribute('href')).toBe('/abuse');
  });

  it('reads again when a mailbox stops, and keeps the last reading when it cannot', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'abuse.list': listOf([healthOf({ flags: [] }), well]) });
    await drawn.event('mailbox.paused_itself');
    await drawn.pass(300);
    expect(title()).toBe('No flag is open.');
    drawn.api.answer({ 'abuse.list': away, 'abuse.get': away });
    await drawn.event('pause.started');
    await drawn.pass(300);
    expect(page.getAllByTestId('not-refreshed')[0]?.textContent).toContain('09:00');
    expect(page.getByTestId(`org-${codonic}`)).not.toBeNull();
  });

  it('can be read without a connection, and changes nothing then', async () => {
    const drawn = await draw();
    await type(drawn, `flag-note-${flagged}`, 'Two dead addresses');
    await act(async () => drawn.platform.setOnline(false));
    await drawn.settle();
    expect(isOff(`flag-close-${flagged}`)).toBe(true);
    expect(page.getByTestId('mailboxes')).not.toBeNull();
  });
});

describe('a flag', () => {
  it('is closed with a note, and lifts no stop', async () => {
    const drawn = await draw({
      'abuse.flag_resolve': ok({ ...flag, state: 'resolved', note: 'Two dead ones' }),
    });
    expect(isOff(`flag-close-${flagged}`)).toBe(true);
    await type(drawn, `flag-note-${flagged}`, 'Two dead ones');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    drawn.api.answer({
      'abuse.list': listOf([healthOf({ flags: [] })]),
      'abuse.get': ok(detailOf(healthOf({ flags: [] }))),
    });
    await press(drawn, `flag-close-${flagged}`);
    expect(drawn.api.callsOf('abuse.flag_resolve')).toMatchObject([
      { input: { org_id: codonic, flag_id: flagged, note: 'Two dead ones' } },
    ]);
    expect(text('flag-told')).toContain('The flag is closed, with your note.');
    expect(page.queryByTestId(`flag-close-${flagged}`)).toBeNull();
    // Without its flag the organization is still the one that is open.
    expect(drawn.address()).toContain(`org=${codonic}`);
    expect(page.getByTestId('mailboxes')).not.toBeNull();
  });

  it('says why it was not closed, and keeps the note', async () => {
    const drawn = await draw({ 'abuse.flag_resolve': refused('state', 'It is closed already.') });
    await type(drawn, `flag-note-${flagged}`, 'Two dead ones');
    await press(drawn, `flag-close-${flagged}`);
    expect(page.getByText('It is closed already.')).not.toBeNull();
    expect((page.getByTestId(`flag-note-${flagged}`) as HTMLInputElement).value).toBe('Two dead ones');
  });

  it('that the address names is there though its page of the list was not read', async () => {
    await draw({ 'abuse.list': listOf([well]) }, { params: { org: codonic, flag: flagged } });
    expect(page.getByTestId(`flag-close-${flagged}`)).not.toBeNull();
  });

  it('does not jump back to a previous org after navigating away when its last flag disappears', async () => {
    const secondFlag: Flag = { ...flag, id: fixedId('flag', 'two') };
    const drawn = await draw({
      'abuse.list': listOf([healthOf({ flags: [flag, secondFlag] }), well]),
      'abuse.flag_resolve': ok({ ...flag, state: 'resolved', note: 'First fixed' }),
    });
    await type(drawn, `flag-note-${flagged}`, 'First fixed');
    drawn.api.answer({
      'abuse.list': listOf([healthOf({ flags: [secondFlag] }), well]),
      'abuse.get': ok(detailOf(healthOf({ flags: [secondFlag] }))),
    });
    await press(drawn, `flag-close-${flagged}`);
    await drawn.press('Tidewater');
    expect(drawn.address()).toBe(`/abuse?org=${tidewater}`);
    drawn.api.answer({ 'abuse.list': listOf([healthOf({ flags: [] }), well]) });
    await drawn.event('mailbox.resumed');
    await drawn.pass(300);
    expect(drawn.address()).toBe(`/abuse?org=${tidewater}`);
  });

  it('shows Lift the stop on a flag when its mailbox is already stopped by the platform', async () => {
    const drawn = await draw({
      ...withDetail({ mailbox_list: [{ ...paused, stopped_by_platform: stop }, sending] }),
      'abuse.mailbox_resume': needsConfirm('The stop would go.'),
    });
    const btn = page.getByTestId(`flag-stop-${flagged}`);
    expect(btn.textContent).toBe('Lift the stop');
    await press(drawn, `flag-stop-${flagged}`);
    expect(page.getByTestId('also-paused')).not.toBeNull();
  });
});

describe('the stops', () => {
  const mailboxStop = (isOn: boolean) =>
    ok({
      ...switchOf('abuse.mailbox_suspend', isOn),
      mailbox_id: press_,
      mailbox: { id: press_, label: paused.label, state: 'paused_itself' as const },
    });

  it('stop one mailbox from its flag', async () => {
    const drawn = await draw({
      'abuse.mailbox_suspend': [needsConfirm('6 emails would wait.'), mailboxStop(true)],
    });
    await press(drawn, `flag-stop-${flagged}`);
    expect(isOff('mailbox-act')).toBe(true);
    await type(drawn, 'mailbox-reason', 'It hit a trap');
    await confirmed(drawn, 'abuse.mailbox_suspend', 'mailbox-act', {
      org_id: codonic,
      mailbox_id: press_,
      reason: 'It hit a trap',
    });
    expect(text('flag-told')).toContain('MrFix trade press is stopped.');
  });

  it('lift the stop on one that also paused itself, and say that it still sends nothing', async () => {
    const drawn = await draw({
      ...withDetail({ mailbox_list: [{ ...paused, stopped_by_platform: stop }, sending] }),
      'abuse.mailbox_resume': [needsConfirm('The stop would go.'), mailboxStop(false)],
    });
    expect(text('mailbox-MrFix trade press')).toContain('Stopped by the platform');
    await press(drawn, `stop-${press_}`);
    expect(page.getByTestId('also-paused')).not.toBeNull();
    await type(drawn, 'mailbox-reason', 'It was cleaned');
    await confirmed(drawn, 'abuse.mailbox_resume', 'mailbox-act', {
      org_id: codonic,
      mailbox_id: press_,
      reason: 'It was cleaned',
    });
    expect(text('mailbox-told')).toContain('is lifted');
  });

  it('leave a removed mailbox alone', async () => {
    await draw(withDetail({ mailbox_list: [mailboxOf(outreach, 'Old', { state: 'removed' })] }));
    expect(page.queryByTestId(`stop-${outreach}`)).toBeNull();
  });

  it.each([
    ['abuse.sending_suspend', {}, 'abuse.sending_suspend', true, 'sending-told', 'Its sending is stopped.'],
    [
      'abuse.sending_resume',
      { sending_stopped: stop },
      'abuse.sending_suspend',
      false,
      'sending-told',
      'The platform’s stop is lifted.',
    ],
    [
      'abuse.unsuspend',
      { suspended: stop },
      'abuse.suspend',
      false,
      'suspend-told',
      'The suspension is lifted.',
    ],
  ] as const)('%s only after a reason and the yes', async (operation, more, key, isOn, told, said) => {
    const drawn = await draw({
      ...withDetail(more),
      [operation]: [needsConfirm('What waits goes on waiting.'), ok(switchOf(key, isOn))],
    });
    expect(isOff(`set-${operation}`)).toBe(true);
    await type(drawn, `reason-${operation}`, 'It hit a trap');
    await confirmed(drawn, operation, `set-${operation}`, { org_id: codonic, reason: 'It hit a trap' });
    expect(text(told)).toContain(said);
  });

  it('suspend an organization once its name is typed', async () => {
    const drawn = await draw({
      'abuse.suspend': [
        needsConfirm('Everything of Codonic would stop.'),
        ok(switchOf('abuse.suspend', true)),
      ],
    });
    expect(text('suspend')).toContain('1 notice of a provider in these days. This speaks for it');
    expect(text('suspend')).toContain('One mailbox paused itself at most 2 times, against 3');
    await type(drawn, 'reason-abuse.suspend', 'It hit a trap');
    expect(isOff('set-abuse.suspend')).toBe(true);
    await type(drawn, 'suspend-name', 'Codonic');
    drawn.api.answer(withDetail({ suspended: stop }));
    await confirmed(drawn, 'abuse.suspend', 'set-abuse.suspend', {
      org_id: codonic,
      reason: 'It hit a trap',
    });
    expect(text('suspend-told')).toContain('It is suspended.');
    expect(text('suspend')).toContain('by Ada Berg · It hit a trap');
    expect(page.getByTestId('set-abuse.unsuspend')).not.toBeNull();
  });
});

describe('the lines', () => {
  it('are changed by their parts, each whole, after a reason and the yes', async () => {
    const drawn = await draw({
      'abuse.limit_set': [
        needsConfirm('Every organization is held to them.'),
        ok({ levels, changed_by: 'Ada Berg', changed_at: now }),
      ],
    });
    await press(drawn, 'lines-change');
    expect(isOff('lines-set')).toBe(true);
    const field = page.getByTestId('set-complaint.mailbox_in_days.count');
    await drawn.user.clear(field);
    expect(page.getByText('Write a whole number from 1 to 1000')).not.toBeNull();
    await drawn.user.type(field, '3');
    await type(drawn, 'lines-reason', 'More volume');
    await confirmed(drawn, 'abuse.limit_set', 'lines-set', {
      levels: { complaint: { sequence_count: 1, mailbox_in_days: { count: 3, days: 30 } } },
      reason: 'More volume',
    });
    expect(text('lines-told')).toContain('The lines hold from the next count.');
  });

  it('shows why each DANGER line was refused', async () => {
    const drawn = await draw({
      ...withDetail({ mailbox_list: [paused, sending] }),
      'abuse.mailbox_suspend': refused('state', 'Mailbox already stopped.'),
      'abuse.sending_suspend': refused('state', 'Sending already stopped.'),
      'abuse.suspend': refused('state', 'Already suspended.'),
      'abuse.limit_set': refused('invalid', 'Level refused.'),
    });
    await press(drawn, `stop-${outreach}`);
    await type(drawn, 'mailbox-reason', 'Reason');
    await press(drawn, 'mailbox-act');
    expect(page.getByText('Mailbox already stopped.')).not.toBeNull();
    await drawn.user.keyboard('{Escape}');
    await drawn.settle();

    await type(drawn, 'reason-abuse.sending_suspend', 'Reason');
    await press(drawn, 'set-abuse.sending_suspend');
    expect(page.getByText('Sending already stopped.')).not.toBeNull();

    await type(drawn, 'reason-abuse.suspend', 'Reason');
    await type(drawn, 'suspend-name', 'Codonic');
    await press(drawn, 'set-abuse.suspend');
    expect(page.getByText('Already suspended.')).not.toBeNull();

    await press(drawn, 'lines-change');
    const field = page.getByTestId('set-policy_block.pause_count');
    await drawn.user.clear(field);
    await drawn.user.type(field, '2');
    await type(drawn, 'lines-reason', 'Reason');
    await press(drawn, 'lines-set');
    expect(page.getByText('Level refused.')).not.toBeNull();
    drawn.unmount();

    const stopped = await draw({
      ...withDetail({
        mailbox_list: [{ ...paused, stopped_by_platform: stop }, sending],
        sending_stopped: stop,
        suspended: stop,
      }),
      'abuse.mailbox_resume': refused('state', 'Mailbox stop already lifted.'),
      'abuse.sending_resume': refused('state', 'Sending stop already lifted.'),
      'abuse.unsuspend': refused('state', 'Not suspended.'),
    });
    await press(stopped, `stop-${press_}`);
    await type(stopped, 'mailbox-reason', 'Reason');
    await press(stopped, 'mailbox-act');
    expect(page.getByText('Mailbox stop already lifted.')).not.toBeNull();
    await stopped.user.keyboard('{Escape}');
    await stopped.settle();

    await type(stopped, 'reason-abuse.sending_resume', 'Reason');
    await press(stopped, 'set-abuse.sending_resume');
    expect(page.getByText('Sending stop already lifted.')).not.toBeNull();

    await type(stopped, 'reason-abuse.unsuspend', 'Reason');
    await press(stopped, 'set-abuse.unsuspend');
    expect(page.getByText('Not suspended.')).not.toBeNull();
  });

  it('shows ChangedNote when lines change while LinesForm is dirty', async () => {
    const drawn = await draw();
    await press(drawn, 'lines-change');
    const field = page.getByTestId('set-policy_block.pause_count');
    await drawn.user.clear(field);
    await drawn.user.type(field, '4');
    const updated: Levels = { ...levels, policy_block: { pause_count: 5 } };
    drawn.api.answer({ 'abuse.list': listOf([healthOf(), well], { levels: updated }) });
    await drawn.event('pause.started');
    await drawn.pass(300);
    expect((page.getByTestId('set-policy_block.pause_count') as HTMLInputElement).value).toBe('4');
    const note = part('changed-while-editing');
    expect(text('changed-while-editing')).toContain('5');
    await drawn.user.click(note.getByRole('button', { name: 'Keep mine' }));
    await drawn.settle();
    expect(page.queryByTestId('changed-while-editing')).toBeNull();
    const updatedAgain: Levels = { ...levels, policy_block: { pause_count: 6 } };
    drawn.api.answer({ 'abuse.list': listOf([healthOf(), well], { levels: updatedAgain }) });
    await drawn.event('pause.ended');
    await drawn.pass(300);
    expect(text('changed-while-editing')).toContain('6');
    await drawn.user.click(part('changed-while-editing').getByRole('button', { name: 'Take theirs' }));
    await drawn.settle();
    expect((page.getByTestId('set-policy_block.pause_count') as HTMLInputElement).value).toBe('6');
    expect(page.queryByTestId('changed-while-editing')).toBeNull();
  });

  it('take no edit that is no change and no level', () => {
    expect(
      changedParts(levels, { 'hard_bounce.pause_in_day': '2', 'policy_block.pause_count': '0' }),
    ).toEqual({});
    expect(changedParts(levels, { 'google_spam_rate_percent.warn': '0.2' })).toEqual({
      google_spam_rate_percent: { warn: 0.2, pause: 0.3 },
    });
  });
});

describe('who may do what', () => {
  it.each([
    ['support', [true, true, true, true]],
    ['scoped', [false, true, true, true]],
    ['admin', [false, false, true, true]],
    ['owner', [false, false, false, false]],
  ] as const)('lets %s press what their role reaches', async (person, [close, one, suspend, lines]) => {
    const drawn = await draw({}, { person });
    await type(drawn, `flag-note-${flagged}`, 'Two dead ones');
    await type(drawn, 'reason-abuse.sending_suspend', 'It hit a trap');
    await type(drawn, 'reason-abuse.suspend', 'It hit a trap');
    await type(drawn, 'suspend-name', 'Codonic');
    expect(isOff(`flag-close-${flagged}`)).toBe(close);
    expect(isOff(`stop-${outreach}`)).toBe(one);
    expect(isOff('set-abuse.sending_suspend')).toBe(one);
    expect(isOff('set-abuse.suspend')).toBe(suspend);
    expect(isOff('lines-change')).toBe(lines);
  });
});
