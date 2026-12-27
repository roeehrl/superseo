import {
  mailboxCheckSchema,
  mailboxPauseSchema,
  mailboxSchema,
  mailLevelSchema,
} from '@superseo/api-contract/ops/main/outreach';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import { suppressionEntrySchema } from '@superseo/api-contract/ops/main/suppression';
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
const entryOne = fixedId('suppression', 'one');
const standingId = fixedId('standing_approval', 'omar_email');
const at = '2027-01-12T09:00:00.000Z';

const danaSummary = record(mailboxSchema, {
  id: danaBox,
  address: 'dana@reach.codonic.dev',
  domain: 'reach.codonic.dev',
  sender_name: 'Dana Reyes',
  owner: { id: fixedId('member', 'dana'), name: 'Dana Reyes', via: null },
  provider: 'gmail',
  connected_at: '2026-11-09T09:00:00.000Z',
  state: 'sending',
  state_since: '2026-11-09T09:00:00.000Z',
  cap: { today: 14, ceiling: 20, ramp_step: 5 },
  sending_hours: { days: [1, 2, 3, 4, 5], from: '08:00', to: '12:00' },
  header_unsubscribe: true,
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

const omarSummary = record(mailboxSchema, {
  id: omarBox,
  address: 'omar@reach.codonic.dev',
  domain: 'reach.codonic.dev',
  sender_name: 'Omar Haddad',
  owner: { id: fixedId('member', 'omar'), name: 'Omar Haddad', via: null },
  provider: 'gmail',
  connected_at: '2026-12-14T09:00:00.000Z',
  state: 'paused_itself',
  state_reason: 'Two hard bounces in one day',
  state_since: '2027-01-08T10:12:00.000Z',
  cap: { today: 8, ceiling: 20, ramp_step: 2 },
  sending_hours: { days: [1, 2, 3, 4, 5], from: '08:00', to: '12:00' },
  header_unsubscribe: true,
  today: { day: '2027-01-12', planned: 0, sent: 0 },
  last_28_days: {
    sent: 16,
    hard_bounces: 2,
    hard_bounce_percent: 12.5,
    complaints: 0,
    unsubscribes: 0,
    replies: 1,
  },
  health: { level: 'stopped', causes: ['Two hard bounces in one day'] },
  checked_at: '2027-01-12T06:00:00.000Z',
  failing_checks: [],
});

const omarDetail = sample('outreach.mailbox_get', {
  ...omarSummary,
  checks: [
    record(mailboxCheckSchema, {
      check: 'spf',
      gates: true,
      result: 'passed',
      found: 'include:_spf.google.com -all',
    }),
    record(mailboxCheckSchema, {
      check: 'dkim',
      gates: true,
      result: 'passed',
      found: '2048-bit key',
    }),
    record(mailboxCheckSchema, {
      check: 'dmarc',
      gates: true,
      result: 'passed',
      found: 'p=quarantine',
    }),
  ],
  opt_out: { host: 'optout.superseo.dev', is_own: false, record_to_add: null },
  ramp: {
    started_at: '2026-12-14T09:00:00.000Z',
    steps: [5, 8, 10, 12, 14, 16, 18, 20],
    clean_weeks_at_ceiling: 0,
    next: null,
    ceiling_may_be: 20,
    ceiling_why: null,
  },
  levels: [
    record(mailLevelSchema, {
      key: 'hard_bounces_day',
      days: 1,
      unit: 'count',
      value: 2,
      warns_at: 1,
      pauses_at: 2,
      state: 'passed',
    }),
  ],
  days: [
    { day: '2027-01-07', cap: 8, planned: 4, sent: 4, hard_bounces: 0, complaints: 0 },
    { day: '2027-01-08', cap: 8, planned: 4, sent: 4, hard_bounces: 2, complaints: 0 },
  ],
  pauses: [
    record(mailboxPauseSchema, {
      at: '2027-01-08T10:12:00.000Z',
      by_itself: true,
      signal: 'hard_bounce',
      why: 'Two hard bounces in one day',
      people_held: 6,
      cap_before: 8,
      resumed: null,
    }),
  ],
  sequences: [],
  resume: { may_you: true, why_not: null, not_before: null, cap_after: 5 },
});

const suppressionEntry = record(suppressionEntrySchema, {
  id: entryOne,
  kind: 'address',
  value: 'post@studio-kaldfjord.example',
  reason: 'Asked in reply',
  source: 'reply',
  added: { by: null, at },
});

const suppressionRow = {
  ...suppressionEntry,
  from_sequence: { id: fixedId('sequence', 'nordic'), name: 'Nordic studios', step: 1 },
};

const baseAnswers: Answers<'main'> = {
  'outreach.mailbox_list': ok(
    sample('outreach.mailbox_list', {
      items: [danaSummary, omarSummary],
      next_cursor: null,
    }),
  ),
  'outreach.mailbox_get': ok(omarDetail),
  'standing.list': ok(
    sample('standing.list', {
      items: [
        record(standingApprovalSchema, {
          id: standingId,
          state: 'paused',
          kind: 'email_first',
          product_id: mrfix,
          product: { id: mrfix, name: 'MrFix' },
          mailbox_id: omarBox,
          mailbox: { id: omarBox, address: 'omar@reach.codonic.dev' },
        }),
      ],
      next_cursor: null,
    }),
  ),
  'suppression.list': ok(
    sample('suppression.list', {
      items: [suppressionRow],
      next_cursor: null,
      counts: {
        all: 1,
        addresses: 1,
        domains: 0,
        by_source: {
          opt_out_link: 0,
          reply: 1,
          hard_bounce: 0,
          complaint: 0,
          address_changed: 0,
          person: 0,
        },
        written_to: 1,
      },
    }),
  ),
};

describe('Mailboxes', () => {
  conformsToList('Mailboxes', { params: { mailbox: omarBox }, answers: baseAnswers });

  it('shows checks, self-pause resume at one step lower (8 -> 5), pause history, and DNC list', async () => {
    await renderScreen('Mailboxes', { params: { mailbox: omarBox }, answers: baseAnswers });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toContain(
      '1 sending, 1 paused itself.',
    );
    expect(page.getByTestId('checks')).toBeTruthy();
    expect(page.getByTestId('limits')).toBeTruthy();
    expect(page.getByTestId(`resume-${omarBox}`).textContent).toContain('Resume at 5 a day');
    expect(page.getByTestId(`entry-${entryOne}`)).toBeTruthy();
  });

  it('confirms before resuming a mailbox and never sends confirm early', async () => {
    const user = userEvent.setup();
    const drawn = await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      answers: {
        ...baseAnswers,
        'outreach.mailbox_resume': (_input, call) =>
          call.confirm
            ? ok({
                mailbox: { ...omarSummary, state: 'ramping', cap: { ...omarSummary.cap, today: 5 } },
                people_scheduled: 6,
                sequences_waiting: [],
              })
            : needsConfirm('Resume omar@reach.codonic.dev at 5 a day?'),
      },
    });

    await user.click(await page.findByTestId(`resume-${omarBox}`));
    const dialog = await page.findByRole('alertdialog');
    expect(within(dialog).getByText('Resume omar@reach.codonic.dev at 5 a day?')).toBeTruthy();
    expect(drawn.api.callsOf('outreach.mailbox_resume').every((c) => !c.confirm)).toBe(true);

    await user.click(within(dialog).getByTestId('confirm-yes'));
    expect(drawn.api.callsOf('outreach.mailbox_resume').some((c) => c.confirm)).toBe(true);
  });

  it('disables Resume when resume.may_you is false (Owner Decision 1)', async () => {
    await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      answers: {
        ...baseAnswers,
        'outreach.mailbox_get': ok({
          ...omarDetail,
          resume: {
            may_you: false,
            why_not: 'Only Omar Haddad or an organization owner can resume this mailbox.',
            not_before: null,
            cap_after: 5,
          },
        }),
      },
    });
    const btn = await page.findByTestId(`resume-${omarBox}`);
    expect(btn.getAttribute('aria-disabled') === 'true' || (btn as HTMLButtonElement).disabled).toBe(true);
  });

  it('runs checks, pauses, updates settings, and manages DNC entries', async () => {
    const user = userEvent.setup();
    const drawn = await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      person: 'owner',
      answers: {
        ...baseAnswers,
        'outreach.mailbox_check': ok({ mailbox_id: omarBox, checks: omarDetail.checks, asked_at: at }),
        'outreach.mailbox_pause': ok({ mailbox: danaSummary, people_held: 4, sequences_paused: [] }),
        'outreach.mailbox_update': ok(danaSummary),
        'suppression.add': ok({
          entry: suppressionEntry,
          was_there: false,
          stopped: { people: 0, messages: 0, sequences: [] },
          leads: [],
        }),
        'suppression.import': ok({
          added: 1,
          were_there: 0,
          left_out: [],
          stopped: { people: 0, messages: 0 },
        }),
        'suppression.remove': (_input, call) =>
          call.confirm
            ? ok({ entry: suppressionEntry, lifted_at: at, leads: [], still_held_by: [] })
            : needsConfirm('Lift post@studio-kaldfjord.example?'),
      },
    });

    await user.click(await page.findByTestId(`check-${omarBox}`));
    expect(drawn.api.callsOf('outreach.mailbox_check')[0]?.input).toEqual({ mailbox_id: omarBox });

    await user.click(page.getByTestId(`pause-btn-${danaBox}`));
    await user.type(await page.findByTestId('pause-mailbox-reason'), 'Checking bounces');
    await user.click(page.getByTestId('pause-mailbox-submit'));
    expect(drawn.api.callsOf('outreach.mailbox_pause')[0]?.input).toMatchObject({
      mailbox_id: danaBox,
      reason: 'Checking bounces',
    });

    await user.click(page.getByTestId(`settings-${danaBox}`));
    const sender = (await page.findByTestId('settings-sender-name')) as HTMLInputElement;
    await user.clear(sender);
    await user.type(sender, 'Dana R.');
    drawn.event('mailbox.paused_itself', { kind: 'mailbox', id: omarBox });
    expect(sender.value).toBe('Dana R.');
    await user.click(page.getByTestId('settings-mailbox-submit'));
    expect(drawn.api.callsOf('outreach.mailbox_update')[0]?.input).toMatchObject({
      mailbox_id: danaBox,
      sender_name: 'Dana R.',
    });

    await user.click(page.getByTestId('dnc-add'));
    await user.type(await page.findByTestId('add-suppression-value'), 'skip@example.com');
    await user.type(page.getByTestId('add-suppression-reason'), 'Asked by phone');
    await user.click(page.getByTestId('add-suppression-submit'));
    expect(drawn.api.callsOf('suppression.add')[0]?.input).toMatchObject({
      kind: 'address',
      value: 'skip@example.com',
      reason: 'Asked by phone',
    });

    await user.click(page.getByTestId('dnc-import'));
    await user.type(await page.findByTestId('import-suppression-values'), 'a@example.com');
    await user.type(page.getByTestId('import-suppression-reason'), 'Existing opt-outs');
    await user.click(page.getByTestId('import-suppression-submit'));
    expect(drawn.api.callsOf('suppression.import')[0]?.input).toMatchObject({
      entries: [{ value: 'a@example.com' }],
      reason: 'Existing opt-outs',
    });

    await user.click(page.getByTestId(`lift-${entryOne}`));
    await user.type(await page.findByTestId('lift-suppression-reason'), 'Requested in writing');
    await user.click(page.getByTestId('lift-suppression-submit'));
    const confirmDialog = await page.findByRole('alertdialog');
    expect(drawn.api.callsOf('suppression.remove').every((c) => !c.confirm)).toBe(true);
    await user.click(within(confirmDialog).getByTestId('confirm-yes'));
    expect(drawn.api.callsOf('suppression.remove').some((c) => c.confirm)).toBe(true);
  });

  it('handles loading, empty, refused, failed and offline states', async () => {
    await renderScreen('Mailboxes', { answers: { ...baseAnswers, 'outreach.mailbox_list': stuck } });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();

    const empty = await renderScreen('Mailboxes', {
      answers: {
        ...baseAnswers,
        'outreach.mailbox_list': ok(sample('outreach.mailbox_list', { items: [], next_cursor: null })),
      },
    });
    expect(await page.findByText('No mailboxes connected yet.')).toBeTruthy();
    empty.unmount();

    const err = await renderScreen('Mailboxes', {
      answers: { ...baseAnswers, 'outreach.mailbox_list': refused('role', 'Needs a member.') },
    });
    expect(await page.findByText('Needs a member.')).toBeTruthy();
    err.unmount();

    const fail = await renderScreen('Mailboxes', {
      answers: { ...baseAnswers, 'outreach.mailbox_list': broken },
    });
    expect(await page.findByText(/Could not reach/i)).toBeTruthy();
    fail.unmount();

    const off = await renderScreen('Mailboxes', {
      answers: { ...baseAnswers, 'outreach.mailbox_list': away },
    });
    expect(await page.findByText(/Could not reach/i)).toBeTruthy();
    off.unmount();
  });
});
