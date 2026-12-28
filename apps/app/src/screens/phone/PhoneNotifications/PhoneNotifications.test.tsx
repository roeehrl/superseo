import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  ok,
  type Rendered,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type Notices = DataOf<'main', 'notification.list'>;
type Notice = Notices['items'][number];
type Device = DataOf<'main', 'notification.device_list'>['items'][number];

const idOf = (words: string) => fixedId('notification', words);
const mrfix = { id: fixedId('product', 'mrfix'), key: 'mrfix', name: 'MrFix' };
const lin = { id: fixedId('membership', 'lin'), name: 'Lin Park', via: null };

const noticeOf = (words: string, subject: string, more: Partial<Notice> = {}): Notice => ({
  id: idOf(words),
  event: 'approval.requested',
  urgency: 'needs_you',
  state: 'sent',
  product: mrfix,
  record: { kind: 'approval', id: fixedId('approval', words), state: 'pending', is_gone: false },
  opens: { screen: 'Inbox', params: {}, path: '/inbox' },
  text: {
    subject,
    line: 'One line about it.',
    why: 'You may approve it.',
    if_nobody_acts: 'It expires and nothing is sent.',
    action: 'Read it',
  },
  at: '2027-01-12T08:12:00.000Z',
  ends_at: '2027-01-14T09:00:00.000Z',
  is_new: true,
  opened_at: null,
  belongs_to: null,
  nudged: { count: 0, next_at: null },
  also_told: { backup_person_at: null, owners_at: null },
  left: null,
  acted: null,
  closed: null,
  can_leave: true,
  why_not_leave: null,
  ...more,
});

const stop = noticeOf('stop', 'Bing Webmaster Tools lost its access', {
  event: 'connection.lost',
  urgency: 'stop',
  at: '2027-01-11T18:02:00.000Z',
  ends_at: null,
  record: { kind: 'connection', id: fixedId('connection', 'bing'), state: 'lost', is_gone: false },
  opens: { screen: 'Connections', params: {}, path: '/connections' },
});
const asked = noticeOf('asked', 'By Thu 14 Jan: a reply for MrFix');
const acted = noticeOf('acted', 'A lead replied', {
  record: { kind: 'approval', id: fixedId('approval', 'acted'), state: 'sent_back', is_gone: false },
  is_new: false,
  can_leave: false,
  acted: { by: lin, at: '2027-01-12T08:30:00.000Z' },
});
const left = noticeOf('left', 'A mailbox paused itself', {
  event: 'mailbox.paused_itself',
  urgency: 'stop',
  is_new: false,
  left: { by: lin, until: '2027-01-14T08:00:00.000Z', is_on: true },
});
const gone = noticeOf('gone', 'A draft waited for a yes', {
  is_new: false,
  can_leave: false,
  opens: null,
  record: { kind: 'draft', id: fixedId('draft', 'gone'), state: null, is_gone: true },
  closed: { event: 'approval.expired', at: '2027-01-10T09:00:00.000Z' },
});
const fyi = noticeOf('fyi', 'Three replies went out by themselves', {
  event: 'standing.released',
  urgency: 'fyi',
  can_leave: false,
  ends_at: null,
});

const listOf = (items: Notice[], counts: Notices['counts'], next_cursor: string | null = null) =>
  ok({ items, next_cursor, counts });
const all = listOf([stop, left, fyi, asked, acted, gone], { new: 3, open: { stop: 2, needs_you: 1 } });
const nothing = listOf([], { new: 0, open: { stop: 0, needs_you: 0 } });

const deviceOf = (more: Partial<Device> = {}): Device => ({
  id: fixedId('device', 'this'),
  kind: 'ios',
  name: 'Sample phone',
  push_on: true,
  last_push_at: '2027-01-12T07:00:00.000Z',
  last_seen_at: '2027-01-12T08:59:00.000Z',
  registered_at: '2027-01-02T08:00:00.000Z',
  is_this_one: true,
  ...more,
});
const devices = (...items: Device[]) => ok({ items, next_cursor: null });

const answers = {
  'notification.list': all,
  'notification.device_list': devices(),
} as const satisfies Answers<'main'>;

const draw = (
  more: Answers<'main'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'PhoneNotifications'>>[1]>, 'answers'> = {},
) => renderScreen('PhoneNotifications', { ...options, answers: { ...answers, ...more } });
const row = (id: string) => within(page.getByTestId(`notification-${id}`));
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const address = { kind: 'ios', name: 'Sample phone', push_address: 'ExponentPushToken[sample]' } as const;

conformsToList('PhoneNotifications', { params: { notice: stop.id }, answers });

describe('the notice that a push opened', () => {
  it.each(['mailbox.paused_itself', 'mailbox.access_lost', 'connection.lost', 'pause.started'])(
    'stands first for %s, and says that the repair is done on a computer',
    async (event) => {
      // It is older than the page that was read.
      const old = noticeOf(`old ${event}`, 'It stopped long ago', { event, urgency: 'stop' });
      const drawn = await draw(
        {
          'notification.list': ({ notification_id }) =>
            notification_id === old.id
              ? listOf([old], { new: 0, open: { stop: 1, needs_you: 0 } })
              : listOf([asked], { new: 0, open: { stop: 1, needs_you: 0 } }, 'more'),
        },
        { params: { notice: old.id } },
      );
      const opened = within(page.getByTestId('opened'));
      expect(opened.getByText('It stopped long ago')).not.toBeNull();
      expect(opened.getByText('The repair is done on a computer.')).not.toBeNull();
      expect(drawn.address()).toBe(`/notifications?notice=${old.id}`);
      const rows = page.getAllByTestId(/^notification-/).map((one) => one.dataset.testid);
      expect(rows).toEqual([old, asked].map(({ id }) => `notification-${id}`));
    },
  );

  it('is there once, and says so when it is gone', async () => {
    const drawn = await draw({}, { params: { notice: asked.id } });
    expect(page.queryAllByTestId('stops')).toHaveLength(1);
    drawn.unmount();
    await draw(
      { 'notification.list': ({ notification_id }) => (notification_id === undefined ? all : nothing) },
      { params: { notice: idOf('never') } },
    );
    expect(page.getByText('This notice is not yours, or it is gone. Your notices are below.')).not.toBeNull();
    expect(row(stop.id).getByText('Bing Webmaster Tools lost its access')).not.toBeNull();
  });
});

describe('the list', () => {
  it('leads with the stops, which stay on top, and has the rest as the server orders it', async () => {
    await draw();
    expect(title()).toBe('2 stops are live.');
    expect(page.getByText('3 new')).not.toBeNull();
    const rows = page.getAllByTestId(/^notification-/).map((one) => one.dataset.testid);
    expect(rows).toEqual([stop, left, fyi, asked, acted, gone].map(({ id }) => `notification-${id}`));
    const top = within(page.getByTestId('stops'));
    expect(top.getAllByRole('listitem')).toHaveLength(2);
    expect(top.getAllByText('The repair is done on a computer.')).toHaveLength(2);
  });

  it('says what each notice is, what happens if nobody answers, and where it leads', async () => {
    await draw();
    const one = row(asked.id);
    expect(one.getByText('Needs you')).not.toBeNull();
    expect(one.getByText('New')).not.toBeNull();
    expect(one.getByText('If nobody acts: It expires and nothing is sent.')).not.toBeNull();
    expect(one.getByText(/^Until .*14 Jan/)).not.toBeNull();
    expect(one.getByRole('link', { name: asked.text.subject }).getAttribute('href')).toBe('/inbox');
    expect(one.queryByText('The repair is done on a computer.')).toBeNull();
  });

  it('says who acted, who left it, and what is gone, and offers nothing more there', async () => {
    await draw();
    expect(row(acted.id).getByText(/^Lin Park acted on it, /)).not.toBeNull();
    expect(row(acted.id).getByText('How it stands now: Sent back')).not.toBeNull();
    expect(row(acted.id).queryByRole('button')).toBeNull();
    expect(row(left.id).getAllByText(/Left by Lin Park until .*14 Jan/).length).toBeGreaterThan(0);
    expect(row(gone.id).getByText('What it was about is gone')).not.toBeNull();
    expect(row(gone.id).getByText(/^Expired, .*\. Nobody acted on it$/)).not.toBeNull();
    expect(row(gone.id).queryByRole('link')).toBeNull();
    expect(row(fyi.id).queryByRole('button')).toBeNull();
  });

  it.each([
    [{ stop: 1, needs_you: 4 }, 'One stop is live.'],
    [{ stop: 0, needs_you: 2 }, '2 notices need you.'],
    [{ stop: 0, needs_you: 0 }, 'Nothing has stopped.'],
  ])('has the answer in its title: %o', async (open, said) => {
    await draw({ 'notification.list': listOf([fyi], { new: 0, open }) });
    expect(title()).toBe(said);
    expect(page.getByText('All read')).not.toBeNull();
    expect(page.queryByRole('button', { name: 'Mark all read' })).toBeNull();
  });

  it('reads the next page by hand', async () => {
    const counts = { new: 0, open: { stop: 0, needs_you: 1 } };
    const drawn = await draw({
      'notification.list': ({ cursor }) =>
        cursor === undefined ? listOf([asked], counts, 'more') : listOf([acted], counts),
    });
    expect(page.queryByText(acted.text.subject)).toBeNull();
    await drawn.press('Show more');
    expect(row(acted.id).getByText(acted.text.subject)).not.toBeNull();
  });
});

describe('its states', () => {
  it('waits for the first answer', async () => {
    const drawn = await draw({ 'notification.list': stuck });
    expect(page.queryByTestId('stops')).toBeNull();
    drawn.api.answer({ 'notification.list': all });
    await drawn.settle();
    expect(page.getByTestId('stops')).not.toBeNull();
  });

  it('says so with no notice, and still offers push', async () => {
    await draw({ 'notification.list': nothing });
    expect(page.getByText(/^You have no notice\./)).not.toBeNull();
    expect(page.getByRole('button', { name: 'Allow push' })).not.toBeNull();
  });

  it('says how much it shows of a long list', async () => {
    await draw({
      'notification.list': ok(all.data, { part: { n: 6, of: 400, narrow: 'Ask for one product.' } }),
    });
    expect(page.getByTestId('part').textContent).toContain('400');
  });

  it('says why it was refused, and why nothing came', async () => {
    const drawn = await draw({ 'notification.list': refused('scope', 'This is not yours to read.') });
    expect(page.getByText('This is not yours to read.')).not.toBeNull();
    drawn.unmount();
    await draw({ 'notification.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
  });

  it('keeps the last list when it could not be read again, and turns its acts off without a connection', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'notification.list': away });
    await drawn.event('notice.sent');
    expect(page.getByTestId('not-refreshed').textContent).toContain('09:00');
    expect(row(asked.id).getByText(asked.text.subject)).not.toBeNull();
    await act(async () => drawn.platform.setOnline(false));
    await drawn.settle();
    expect(page.getByRole('button', { name: 'Mark all read' }).getAttribute('aria-disabled')).toBe('true');
    expect(drawn.api.callsOf('notification.read_mark')).toEqual([]);
  });

  it('reads the list again when a notice was sent or acted on', async () => {
    const drawn = await draw();
    drawn.api.answer({
      'notification.list': listOf([acted], { new: 0, open: { stop: 0, needs_you: 0 } }),
    });
    await drawn.event('notice.acted', { kind: 'notification', id: stop.id });
    expect(title()).toBe('Nothing has stopped.');
  });
});

describe('answering', () => {
  it('marks all as read at once, and puts it back when the server refuses', async () => {
    const drawn = await draw({ 'notification.read_mark': stuck });
    await drawn.press('Mark all read');
    expect(drawn.api.callsOf('notification.read_mark')).toMatchObject([{ input: { all: true } }]);
    expect(page.queryAllByText('New')).toEqual([]);
    // A stop goes on: reading is not acting.
    expect(title()).toBe('2 stops are live.');
    drawn.api.answer({ 'notification.read_mark': refused('limit', 'Too many calls. Wait a minute.') });
    await drawn.settle();
    expect(page.getByText('Too many calls. Wait a minute.')).not.toBeNull();
    expect(page.getAllByText('New')).toHaveLength(3);
  });

  it('marks the notice that a person opens, and goes to its record', async () => {
    const drawn = await draw({ 'notification.read_mark': ok({ marked: 1, new: 2 }) });
    await drawn.press(asked.text.subject);
    expect(drawn.api.callsOf('notification.read_mark')).toMatchObject([
      { input: { notification_ids: [asked.id] } },
    ]);
    expect(drawn.address()).toBe('/inbox');
  });

  it('leaves one until a day, and takes it up again', async () => {
    const drawn = await draw({ 'notification.snooze': ok({ ...asked, left: left.left }) });
    await drawn.user.click(row(asked.id).getByRole('button', { name: 'Leave it until' }));
    await drawn.user.type(row(asked.id).getByLabelText('Leave it until'), '2027-01-14');
    await drawn.press('Leave it');
    await drawn.press('Take it up again');
    expect(drawn.api.callsOf('notification.snooze')).toMatchObject([
      { input: { notification_id: asked.id, until: '2027-01-14' } },
      { input: { notification_id: left.id, until: null } },
    ]);
  });

  it('says to a viewer which role leaves a notice', async () => {
    const why = 'Only a member can leave it. Your role is viewer.';
    await draw(
      {
        'notification.list': listOf(
          [{ ...asked, can_leave: false, why_not_leave: { needs: 'member', text: why } }],
          { new: 1, open: { stop: 0, needs_you: 1 } },
        ),
      },
      { person: 'viewer' },
    );
    expect(page.getByText(why)).not.toBeNull();
    expect(page.getByRole('button', { name: 'Leave it until' }).getAttribute('aria-disabled')).toBe('true');
    // Reading is their own.
    expect(page.getByRole('button', { name: 'Mark all read' }).getAttribute('aria-disabled')).toBeNull();
  });
});

describe('push', () => {
  /** The device answers once the page has asked it. */
  const withPush = async (
    set: Parameters<Rendered<'main'>['platform']['setPush']>,
    more: Answers<'main'> = {},
  ) => {
    const drawn = await draw(more);
    drawn.platform.setPush(...set);
    return drawn;
  };

  it('asks the device first, and then tells the server its address', async () => {
    const drawn = await withPush(['not_asked', address], {
      'notification.device_register': ok(deviceOf()),
    });
    expect(page.getByText(/^This device was not asked yet\./)).not.toBeNull();
    drawn.api.answer({ 'notification.device_list': devices(deviceOf()) });
    await drawn.press('Allow push');
    expect(drawn.api.callsOf('notification.device_register')).toMatchObject([{ input: address }]);
    const card = within(page.getByTestId('push'));
    expect(card.getByText('On')).not.toBeNull();
    expect(card.getByText(/^Last delivered .*07:00/)).not.toBeNull();
    expect(page.queryByRole('button', { name: 'Allow push' })).toBeNull();
    expect(document.body.textContent).not.toContain(address.push_address);
  });

  it('says how to allow it when the person said no', async () => {
    const drawn = await withPush(['no']);
    await drawn.press('Allow push');
    expect(page.getByText(/^This device refuses push\. .* A stop still comes by email\.$/)).not.toBeNull();
    expect(drawn.api.callsOf('notification.device_register')).toEqual([]);
    expect(page.queryByRole('button', { name: 'Allow push' })).toBeNull();
  });

  it('says that a browser without push has none', async () => {
    const drawn = await withPush(['impossible']);
    await drawn.press('Allow push');
    expect(page.getByText(/^This browser takes no push here\./)).not.toBeNull();
  });

  it('says why the server did not take the address, and offers it again', async () => {
    const drawn = await withPush(['not_asked', address], {
      'notification.device_register': refused('limit', 'You have twenty devices. Remove one first.'),
    });
    await drawn.press('Allow push');
    expect(page.getByText('You have twenty devices. Remove one first.')).not.toBeNull();
    expect(within(page.getByTestId('push')).getByText('Off')).not.toBeNull();
    expect(page.getByRole('button', { name: 'Allow push' })).not.toBeNull();
  });

  it('says so when the push service gives no address, and takes another try', async () => {
    const drawn = await withPush(['not_asked', new Error('No push service')], {
      'notification.device_register': ok(deviceOf()),
    });
    await drawn.press('Allow push');
    expect(page.getByTestId('push-failed').textContent).toMatch(/gave no address/);
    expect(page.getByRole('button', { name: 'Allow push' }).getAttribute('aria-disabled')).toBeNull();
    drawn.platform.setPush('yes', address);
    drawn.api.answer({ 'notification.device_list': devices(deviceOf()) });
    await drawn.press('Allow push');
    expect(page.queryByTestId('push-failed')).toBeNull();
    expect(within(page.getByTestId('push')).getByText('On')).not.toBeNull();
  });

  it('is told apart by urgency, and its switches are on Notifications', async () => {
    await draw();
    expect(page.getByText('A stop is pushed at once, also in quiet hours.')).not.toBeNull();
    expect(page.getByRole('link', { name: 'Choose what tells you what' })).not.toBeNull();
  });
});
