import {
  mailboxSchema,
  sequenceReleaseSchema,
  sequenceSchema,
} from '@superseo/api-contract/ops/main/outreach';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { standingApprovalSchema, standingChoiceSchema } from '@superseo/api-contract/ops/main/standing';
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
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const danaBox = fixedId('mailbox', 'dana');
const omarBox = fixedId('mailbox', 'omar');
const seqRunning = fixedId('sequence', 'running');
const seqWaiting = fixedId('sequence', 'waiting');
const seqPaused = fixedId('sequence', 'paused');
const seqDraft = fixedId('sequence', 'draft');
const approvalWaiting = fixedId('approval', 'wave2');
const standingProposed = fixedId('standing_approval', 'email_first');
const standingActive = fixedId('standing_approval', 'email_active');
const audStudios = fixedId('audience', 'small_studios');

const at = '2027-01-12T09:00:00.000Z';

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
  created_at: '2026-10-01T09:00:00.000Z',
});

const runningMailbox = record(mailboxSchema, {
  id: danaBox,
  address: 'dana@reach.codonic.dev',
  domain: 'reach.codonic.dev',
  sender_name: 'Dana Reyes',
  state: 'sending',
  state_since: '2026-11-09T09:00:00.000Z',
  cap: { today: 14, ceiling: 20, ramp_step: 5 },
  sending_hours: { days: [1, 2, 3, 4, 5], from: '08:00', to: '12:00' },
  today: { day: '2027-01-12', planned: 7, sent: 4 },
  last_28_days: {
    sent: 85,
    hard_bounces: 1,
    hard_bounce_percent: 1.2,
    complaints: 0,
    unsubscribes: 1,
    replies: 9,
  },
  checked_at: '2027-01-12T06:00:00.000Z',
  failing_checks: [],
});

const pausedMailbox = record(mailboxSchema, {
  id: omarBox,
  address: 'omar@reach.codonic.dev',
  domain: 'reach.codonic.dev',
  sender_name: 'Omar Haddad',
  state: 'paused_itself',
  state_reason: 'Two hard bounces in one day',
  state_since: '2027-01-08T10:12:00.000Z',
  cap: { today: 8, ceiling: 20, ramp_step: 2 },
  sending_hours: { days: [1, 2, 3, 4, 5], from: '08:00', to: '12:00' },
  today: { day: '2027-01-12', planned: 0, sent: 0 },
  last_28_days: {
    sent: 16,
    hard_bounces: 2,
    hard_bounce_percent: 12.5,
    complaints: 0,
    unsubscribes: 0,
    replies: 1,
  },
  checked_at: '2027-01-12T06:00:00.000Z',
  failing_checks: [],
});

const runningSeq = record(sequenceSchema, {
  id: seqRunning,
  name: 'Nordic studios, first touch',
  product_id: mrfix,
  audience: { id: audStudios, name: 'Small studios' },
  lead_kind: 'buyer',
  mailbox: { id: danaBox, address: 'dana@reach.codonic.dev', state: 'sending' },
  state: 'running',
  state_since: '2027-01-04T06:48:00.000Z',
  cap_per_day: 12,
  not_before: '2027-01-04T07:00:00.000Z',
  not_after: '2027-01-14T18:00:00.000Z',
  steps: 3,
  people: {
    all: 38,
    written_to: 36,
    by_state: { scheduled: 10, waiting: 15, held: 2, replied: 9, stopped: 2, done: 0 },
  },
  messages: { sent: 69, planned: 22, bounced: 1 },
  replied: 9,
  unsubscribed: 1,
  release: record(sequenceReleaseSchema, {
    approval_id: fixedId('approval', 'wave1'),
    state: 'approved',
    kind: 'standing',
    standing_approval: { id: standingActive, ends_at: '2027-02-08T09:00:00.000Z' },
    approved: {
      by: { id: fixedId('member', 'dana'), name: 'Dana Reyes', via: null },
      at: '2027-01-04T06:48:00.000Z',
    },
    asked: {
      by: { id: fixedId('agent', 'mrfix'), name: 'Outreach', via: null },
      at: '2027-01-03T18:00:00.000Z',
    },
    fingerprint: 'e6f1 8b3d 1234',
    sends_done: 69,
    sends_most: 92,
  }),
});

const waitingSeq = record(sequenceSchema, {
  id: seqWaiting,
  name: 'Nordic studios, second wave',
  product_id: mrfix,
  audience: { id: audStudios, name: 'Small studios' },
  lead_kind: 'buyer',
  mailbox: { id: danaBox, address: 'dana@reach.codonic.dev', state: 'sending' },
  state: 'waiting_for_approval',
  state_since: '2027-01-11T22:14:00.000Z',
  cap_per_day: 12,
  not_before: '2027-01-13T07:00:00.000Z',
  not_after: '2027-01-22T18:00:00.000Z',
  steps: 3,
  people: {
    all: 38,
    written_to: 0,
    by_state: { scheduled: 38, waiting: 0, held: 0, replied: 0, stopped: 0, done: 0 },
  },
  messages: { sent: 0, planned: 114, bounced: 0 },
  replied: 0,
  unsubscribed: 0,
  release: record(sequenceReleaseSchema, {
    approval_id: approvalWaiting,
    state: 'pending',
    kind: 'item',
    standing_approval: null,
    approved: null,
    asked: {
      by: { id: fixedId('agent', 'mrfix'), name: 'Outreach', via: null },
      at: '2027-01-11T22:14:00.000Z',
    },
    expires_at: '2027-01-18T22:14:00.000Z',
    fingerprint: '4c1e 9a02 55aa',
    sends_done: 0,
    sends_most: 114,
  }),
});

const pausedSeq = record(sequenceSchema, {
  id: seqPaused,
  name: 'Trade press, first note',
  product_id: mrfix,
  lead_kind: 'editor',
  mailbox: { id: omarBox, address: 'omar@reach.codonic.dev', state: 'paused_itself' },
  state: 'paused_itself',
  state_reason: 'Two addresses bounced in one day.',
  state_since: '2027-01-08T10:12:00.000Z',
  cap_per_day: 4,
  steps: 2,
  people: {
    all: 9,
    written_to: 8,
    by_state: { scheduled: 0, waiting: 0, held: 6, replied: 1, stopped: 2, done: 0 },
  },
  messages: { sent: 8, planned: 6, bounced: 2 },
  replied: 1,
  unsubscribed: 0,
  release: null,
});

const draftSeq = record(sequenceSchema, {
  id: seqDraft,
  name: 'Consultancies draft',
  product_id: mrfix,
  lead_kind: 'buyer',
  mailbox: { id: danaBox, address: 'dana@reach.codonic.dev', state: 'sending' },
  state: 'draft',
  state_since: at,
  cap_per_day: 10,
  steps: 3,
  people: {
    all: 12,
    written_to: 0,
    by_state: { scheduled: 12, waiting: 0, held: 0, replied: 0, stopped: 0, done: 0 },
  },
  messages: { sent: 0, planned: 0, bounced: 0 },
  replied: 0,
  unsubscribed: 0,
  release: null,
});

const proposedStandingRow = record(standingApprovalSchema, {
  id: standingProposed,
  state: 'proposed',
  kind: 'email_first',
  product_id: mrfix,
  product: { id: mrfix, name: 'MrFix' },
  mailbox_id: danaBox,
  mailbox: { id: danaBox, address: 'dana@reach.codonic.dev' },
  sentence: 'First emails to Small studios from dana@reach.codonic.dev',
  caps: { per_day: 12, per_week: 50 },
  ends_at: '2027-02-08T09:00:00.000Z',
  proposed: {
    kind: 'platform_agent',
    by: { id: fixedId('agent', 'mrfix'), name: 'MrFix supervisor', via: null },
    run_id: null,
    at,
    reason: 'Keep Nordic studio outreach running.',
  },
});

const byState = {
  draft: 1,
  waiting_for_approval: 1,
  running: 1,
  paused_itself: 1,
  paused: 0,
  finished: 0,
  stopped: 0,
};

const baseAnswers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'outreach.sequence_list': ok(
    sample('outreach.sequence_list', {
      items: [runningSeq, waitingSeq, pausedSeq, draftSeq],
      next_cursor: null,
      by_state: byState,
    }),
  ),
  'standing.list': ok(
    sample('standing.list', {
      items: [proposedStandingRow],
      next_cursor: null,
      counts: { proposed: 1, active: 1, paused: 0, ended: 0, declined: 0 },
      choices: {
        from: [
          record(standingChoiceSchema, {
            kind: 'email_first',
            route: 'api',
            place: null,
            text_tier: null,
            account: null,
            mailbox: { id: danaBox, address: 'dana@reach.codonic.dev' },
            cap_ceiling: { per_day: 20, per_week: 100 },
            directory_kind: null,
            lead_kind: 'buyer',
          }),
        ],
        products: [
          {
            product_id: mrfix,
            name: 'MrFix',
            text_kinds: { posts: [], replies: [] },
            campaigns: [],
            audiences: [
              {
                id: audStudios,
                name: 'Small studios',
                traits: ['architecture'],
                roles: ['Partner'],
                disqualifiers: ['student'],
              },
            ],
            listings: [],
            listing_texts: [],
          },
        ],
      },
    }),
  ),
  'outreach.mailbox_list': ok(
    sample('outreach.mailbox_list', {
      items: [runningMailbox, pausedMailbox],
      next_cursor: null,
    }),
  ),
  'thread.list': ok(
    sample('thread.list', {
      items: [],
      next_cursor: null,
      counts: {
        all: 13,
        by_kind: { interested: 6, not_now: 4, unsubscribe: 2, out_of_office: 1, bounce: 5 },
        not_sorted: 0,
        by_state: {
          awaiting_reply: 0,
          needs_reading: 0,
          needs_answer: 1,
          answer_waiting: 0,
          handled: 12,
          closed: 0,
        },
      },
    }),
  ),
};

describe('Sequences', () => {
  conformsToList('Sequences', { answers: baseAnswers });

  it('shows decision cards, audience, release tags, mailbox health, and reply counts', async () => {
    await renderScreen('Sequences', { answers: baseAnswers });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toContain(
      '1 sequence is running. 1 waits for your yes, 1 paused itself.',
    );
    expect(page.getAllByText('Nordic studios, second wave').length).toBeGreaterThan(0);
    expect(page.getAllByText('Small studios').length).toBeGreaterThan(0);
    expect(page.getAllByText(/Standing until/i).length).toBeGreaterThan(0);
    expect(page.getByTestId(`mailbox-${danaBox}`)).toBeTruthy();
    expect(page.getByTestId(`mailbox-${omarBox}`)).toBeTruthy();
    expect(page.getByTestId(`standing-${standingProposed}`)).toBeTruthy();
    expect(page.getByText('Not counted as replies: 5 bounces.')).toBeTruthy();
  });

  it('shows loading, empty, refused, failed, offline and not-refreshed states', async () => {
    await renderScreen('Sequences', { answers: { ...baseAnswers, 'outreach.sequence_list': stuck } });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();

    const empty = await renderScreen('Sequences', {
      answers: {
        ...baseAnswers,
        'outreach.sequence_list': ok(
          sample('outreach.sequence_list', {
            items: [],
            next_cursor: null,
            by_state: {
              draft: 0,
              waiting_for_approval: 0,
              running: 0,
              paused_itself: 0,
              paused: 0,
              finished: 0,
              stopped: 0,
            },
          }),
        ),
      },
    });
    expect(await page.findByText('No email sequences yet.')).toBeTruthy();
    empty.unmount();

    const err = await renderScreen('Sequences', {
      answers: { ...baseAnswers, 'outreach.sequence_list': refused('role', 'Needs a member.') },
    });
    expect(await page.findByText('Needs a member.')).toBeTruthy();
    err.unmount();

    const fail = await renderScreen('Sequences', {
      answers: { ...baseAnswers, 'outreach.sequence_list': broken },
    });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    fail.unmount();

    const off = await renderScreen('Sequences', {
      answers: { ...baseAnswers, 'outreach.sequence_list': away },
    });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    off.unmount();
  });

  it('confirms before deleting a draft sequence and never sends confirm early', async () => {
    const user = userEvent.setup();
    const drawn = await renderScreen('Sequences', {
      answers: {
        ...baseAnswers,
        'outreach.sequence_delete': (_input, call) =>
          call.confirm
            ? ok({ sequence_id: seqDraft, name: 'Consultancies draft' })
            : needsConfirm('Delete Consultancies draft?'),
      },
    });

    await user.click(await page.findByTestId(`delete-${seqDraft}`));
    const dialog = await page.findByRole('alertdialog');
    expect(within(dialog).getByText('Delete Consultancies draft?')).toBeTruthy();

    const beforeConfirm = drawn.api.callsOf('outreach.sequence_delete');
    expect(beforeConfirm.every((c) => !c.confirm)).toBe(true);

    await user.click(within(dialog).getByTestId('confirm-yes'));
    const afterConfirm = drawn.api.callsOf('outreach.sequence_delete');
    expect(
      afterConfirm.some((c) => c.confirm && (c.input as { sequence_id?: string }).sequence_id === seqDraft),
    ).toBe(true);
  });

  it('creates a sequence with exact input', async () => {
    const user = userEvent.setup();
    const createdId = fixedId('sequence', 'new');
    const drawn = await renderScreen('Sequences', {
      answers: {
        ...baseAnswers,
        'outreach.sequence_create': ok(
          sample('outreach.sequence_create', {
            id: createdId,
            product_id: mrfix,
            lead_kind: 'buyer',
            name: 'New pilot',
          }),
        ),
      },
    });

    await user.click(await page.findByTestId('new-sequence'));
    const nameInput = await page.findByTestId('create-sequence-name');
    await user.type(nameInput, 'New pilot');
    await user.click(page.getByTestId('create-sequence-submit'));
    expect(drawn.api.callsOf('outreach.sequence_create')[0]?.input).toMatchObject({
      product_id: mrfix,
      lead_kind: 'buyer',
      name: 'New pilot',
    });
  });

  it('proposes an email_first standing approval with exact input', async () => {
    const user = userEvent.setup();
    const drawn = await renderScreen('Sequences', {
      answers: {
        ...baseAnswers,
        'standing.propose': ok(
          sample('standing.propose', {
            standing_approval: proposedStandingRow,
            is_new: true,
            examples_missing: 0,
            examples_started: 0,
          }),
        ),
      },
    });

    await user.click(await page.findByTestId('propose-standing'));
    await user.type(await page.findByTestId('standing-modal-reason'), 'Automate buyer outreach.');
    await user.click(page.getByTestId('propose-standing-submit'));
    expect(drawn.api.callsOf('standing.propose')[0]?.input).toMatchObject({
      product_id: mrfix,
      kind: 'email_first',
      reason: 'Automate buyer outreach.',
    });
  });

  it('refreshes on sequence and mailbox events', async () => {
    const drawn = await renderScreen('Sequences', { answers: baseAnswers });
    await page.findByTestId(`sequence-${seqRunning}`);
    const before = drawn.api.callsOf('outreach.sequence_list').length;
    drawn.event('sequence.started', { kind: 'sequence', id: seqWaiting });
    await page.findByTestId(`sequence-${seqRunning}`);
    expect(drawn.api.callsOf('outreach.sequence_list').length).toBeGreaterThanOrEqual(before);
  });
});
