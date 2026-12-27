import { placementReplySchema } from '@superseo/api-contract/ops/main/placement';
import {
  mailMessageSchema,
  mailThreadFullSchema,
  mailThreadSchema,
} from '@superseo/api-contract/ops/main/thread';
import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type Thread = DataOf<'main', 'thread.list'>['items'][number];
type ListData = DataOf<'main', 'thread.list'>;
type FullThread = DataOf<'main', 'thread.get'>;

const t1Id = fixedId('thread', 'marit');
const t2Id = fixedId('thread', 'katrin');
const msg1Id = fixedId('message', 'marit1');
const msg2Id = fixedId('message', 'katrin1');
const oppId = fixedId('opportunity', 'bsky');
const placementId = fixedId('placement', 'bsky');
const standingId = fixedId('standing', 'email_answer');

const counts = (more: Partial<ListData['counts']> = {}): ListData['counts'] => ({
  all: 2,
  not_sorted: 0,
  by_kind: { interested: 1, not_now: 0, unsubscribe: 1, bounce: 0, out_of_office: 0 },
  by_state: {
    awaiting_reply: 0,
    needs_reading: 0,
    needs_answer: 1,
    answer_waiting: 0,
    handled: 1,
    closed: 0,
  },
  ...more,
});

const marit: Thread = record(mailThreadSchema, {
  id: t1Id,
  lead: {
    id: fixedId('lead', 'vindfang'),
    name: 'Vindfang Arkitekter',
    stage: 'replied',
    snoozed_until: null,
  },
  person: { id: fixedId('person', 'marit'), name: 'Marit S.', role: 'Partner' },
  state: 'needs_answer',
  reply: {
    message_id: msg1Id,
    at: '2027-01-12T08:12:00.000Z',
    to_step: 1,
    reply_kind: 'interested',
    reply_detail: 'wants_to_go_on',
    confidence: 0.96,
    sorted_by: 'model',
    sorted: null,
    is_complaint: false,
    is_hostile: false,
    return_date: null,
    later_date: null,
    named_colleague: null,
  },
  answer: {
    draft_id: fixedId('draft', 'marit'),
    version_id: fixedId('draft_version', 'marit1'),
    version: 1,
    state: 'ready',
    words: 52,
    written_at: '2027-01-12T08:20:00.000Z',
    cost_micros: 1200,
    check_state: 'passed',
    checks: { passed: 8, of: 8 },
    request: null,
  },
});

const katrin: Thread = record(mailThreadSchema, {
  id: t2Id,
  lead: { id: fixedId('lead', 'kaldfjord'), name: 'Studio Kaldfjord', stage: 'closed', snoozed_until: null },
  person: { id: fixedId('person', 'katrin'), name: 'Katrin D.', role: null },
  state: 'handled',
  reply: {
    message_id: msg2Id,
    at: '2027-01-12T07:02:00.000Z',
    to_step: 1,
    reply_kind: 'unsubscribe',
    reply_detail: 'asks_to_stop',
    confidence: null,
    sorted_by: 'header_rule',
    sorted: null,
    is_complaint: false,
    is_hostile: false,
    return_date: null,
    later_date: null,
    named_colleague: null,
  },
  done: {
    do_not_contact: true,
    place: 'stopped',
    held_until: null,
    answered_at: null,
    answered_under: standingId,
  },
});

const maritFull: FullThread = record(mailThreadFullSchema, {
  ...marit,
  messages: [
    record(mailMessageSchema, {
      id: msg1Id,
      direction: 'inbound',
      from_address: 'marit@vindfang.example',
      happened_at: '2027-01-12T08:12:00.000Z',
      text: null,
      reply_kind: 'interested',
      reply_detail: 'wants_to_go_on',
    }),
  ],
  answer_text: 'Hi Marit, Friday at 13:00 works.',
});

const outsideMarit = {
  from: 'email',
  source: `mail ${msg1Id}`,
  read_at: '2027-01-12T08:12:00.000Z',
  text: 'Hi Dana, this is timely. Could you show it on one of our own sets?',
};

const bskyReply = record(placementReplySchema, {
  opportunity_id: oppId,
  placement_id: placementId,
  kind: 'question',
  state: 'answered',
  url: 'https://bsky.app/profile/dev/post/123',
});

const answers: Answers<'main'> = {
  'thread.list': ok(
    { items: [marit, katrin], next_cursor: null, counts: counts() },
    { outside: [outsideMarit] },
  ),
  'placement.reply_list': ok(
    { items: [bskyReply], next_cursor: null },
    {
      outside: [
        {
          from: 'bluesky',
          source: bskyReply.url,
          read_at: '2027-01-12T07:30:00.000Z',
          text: 'Does it work if the two machines run different agents?',
        },
      ],
    },
  ),
  'thread.get': ok(maritFull, { outside: [outsideMarit] }),
  'thread.kind_set': ok({
    thread: marit,
    message_id: msg1Id,
    kind: 'not_now',
    detail: null,
    changed: true,
    did: {
      do_not_contact: [],
      people_stopped: 0,
      messages_cancelled: 0,
      held_until: null,
      lead_stage: 'replied',
      sequence_paused: false,
      mailbox_paused: false,
      standing_approvals_paused: [],
    },
  }),
  'thread.close': ok({
    thread: { ...marit, state: 'closed' },
    requests_withdrawn: 0,
    draft_discarded: false,
  }),
};

const draw = (
  more: Answers<'main'> = {},
  params: { kind?: 'interested' | 'not_now' | 'unsubscribe' | 'bounce' | 'out_of_office' } = {},
) =>
  renderScreen('PhoneInbox', {
    params,
    answers: { ...answers, ...more },
    person: 'member',
    onPhone: true,
  });

conformsToList('PhoneInbox', { params: {}, answers });

describe('PhoneInbox', () => {
  it('shows counts headline, grouped replies, outside text, standing-handled row, and community replies', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('One reply needs you.');
    expect(page.getByText('1 was handled without you.')).not.toBeNull();
    expect(page.getByTestId(`thread-${t1Id}`).textContent).toContain('Marit S.');
    expect(page.getByTestId(`thread-${t1Id}`).textContent).toContain(
      'Could you show it on one of our own sets?',
    );
    expect(page.getByTestId(`thread-${t1Id}`).textContent).toContain('8 of 8 checks');
    expect(page.getByTestId(`thread-${t2Id}`).textContent).toContain('By itself');
    expect(page.getByTestId(`reply-${oppId}`).textContent).toContain('different agents');
    expect(page.getByTestId('bell').getAttribute('href')).toBe('/notifications');
  });

  it('filters by kind through the URL param', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('kind-filter')).getByTestId('filter-interested'));
    await drawn.settle();
    expect(drawn.address()).toBe('/inbox?kind=interested');
    expect(drawn.api.callsOf('thread.list').at(-1)?.input).toMatchObject({ kinds: ['interested'] });
  });

  it('opens the preview sheet via thread.get, corrects the kind, and closes the thread', async () => {
    const drawn = await draw();
    await drawn.user.click(page.getByTestId(`preview-${t1Id}`));
    await drawn.settle();
    expect(drawn.api.callsOf('thread.get')).toMatchObject([{ input: { thread_id: t1Id } }]);
    const sheet = within(page.getByTestId('reply-sheet'));
    expect(sheet.getByTestId('sheet-open-full').getAttribute('href')).toBe(`/inbox/${t1Id}`);
    await drawn.user.click(sheet.getByTestId('sheet-kind-not_now'));
    await drawn.settle();
    expect(drawn.api.callsOf('thread.kind_set')).toMatchObject([
      { input: { thread_id: t1Id, kind: 'not_now' } },
    ]);

    await drawn.user.click(page.getByTestId(`preview-${t1Id}`));
    await drawn.settle();
    await drawn.user.click(within(page.getByTestId('reply-sheet')).getByTestId('sheet-close-thread'));
    await drawn.settle();
    expect(drawn.api.callsOf('thread.close')).toMatchObject([{ input: { thread_id: t1Id } }]);
  });

  it('handles loading, empty, part, refused, broken, refresh failure, offline, and events', async () => {
    const loading = await draw({ 'thread.list': stuck });
    expect(page.queryByTestId('threads')).toBeNull();
    loading.api.answer({ 'thread.list': answers['thread.list'] });
    await loading.settle();
    expect(page.getByTestId('threads')).not.toBeNull();
    loading.unmount();

    const empty = await draw({
      'thread.list': ok({
        items: [],
        next_cursor: null,
        counts: counts({
          all: 0,
          by_state: {
            awaiting_reply: 0,
            needs_reading: 0,
            needs_answer: 0,
            answer_waiting: 0,
            handled: 0,
            closed: 0,
          },
        }),
      }),
    });
    expect(page.getByTestId('inbox-empty').textContent).toContain('Mailboxes are set up on a computer.');
    empty.unmount();

    const part = await draw({
      'thread.list': ok(
        { items: [marit], next_cursor: 'p2', counts: counts() },
        { part: { n: 1, of: 200, narrow: 'Filter by kind.' } },
      ),
    });
    expect(page.getByTestId('part').textContent).toContain('200');
    part.unmount();

    const denied = await draw({ 'thread.list': refused('role', 'Not allowed.') });
    expect(page.getByText('Not allowed.')).not.toBeNull();
    denied.unmount();

    const failed = await draw({ 'thread.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    failed.unmount();

    const live = await draw();
    live.api.answer({ 'thread.list': away });
    await live.event('thread.reply_sorted');
    expect(page.getByTestId('not-refreshed').textContent).toContain('09:00');
    await act(async () => live.platform.setOnline(false));
    await live.settle();
    expect(page.getByTestId(`thread-${t1Id}`)).not.toBeNull();
  });
});
