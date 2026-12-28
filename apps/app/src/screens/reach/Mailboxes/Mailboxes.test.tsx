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
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const danaBox = fixedId('mailbox', 'dana');
const omarBox = fixedId('mailbox', 'omar');
const missingBox = fixedId('mailbox', 'missing');
const entryOne = fixedId('suppression', 'one');
const entryTwo = fixedId('suppression', 'two');
const seqNordic = fixedId('sequence', 'nordic');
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

const danaDetail = sample('outreach.mailbox_get', {
  ...danaSummary,
  checks: [],
  opt_out: {
    host: 'optout.superseo.dev',
    is_own: false,
    record_to_add: { type: 'CNAME', name: 'optout.reach.codonic.dev', value: 'optout.superseo.dev' },
  },
  ramp: {
    started_at: '2026-11-09T09:00:00.000Z',
    steps: [5, 8, 10, 12, 14, 16, 18, 20],
    clean_weeks_at_ceiling: 0,
    next: null,
    ceiling_may_be: 20,
    ceiling_why: 'Four clean weeks at 20 are needed before raising to 50.',
  },
  levels: [],
  days: [],
  pauses: [],
  sequences: [],
  resume: null,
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
  opt_out: {
    host: 'optout.superseo.dev',
    is_own: false,
    record_to_add: { type: 'CNAME', name: 'optout.reach.codonic.dev', value: 'optout.superseo.dev' },
  },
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
  from_sequence: { id: seqNordic, name: 'Nordic studios', step: 1 },
};

const baseAnswers: Answers<'main'> = {
  'outreach.mailbox_list': ok(
    sample('outreach.mailbox_list', {
      items: [danaSummary, omarSummary],
      next_cursor: null,
    }),
  ),
  'outreach.mailbox_get': (input) => (input.mailbox_id === danaBox ? ok(danaDetail) : ok(omarDetail)),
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
        all: 2,
        addresses: 2,
        domains: 0,
        by_source: {
          opt_out_link: 0,
          reply: 1,
          hard_bounce: 0,
          complaint: 0,
          address_changed: 1,
          person: 0,
        },
        written_to: 1,
      },
    }),
  ),
};

describe('Mailboxes', () => {
  conformsToList('Mailboxes', { params: { mailbox: omarBox }, answers: baseAnswers });

  it('shows checks, opt_out.record_to_add, self-pause resume (8 -> 5), from_sequence link, address_changed HBar, and fixed footer copy', async () => {
    await renderScreen('Mailboxes', { params: { mailbox: omarBox }, answers: baseAnswers });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toContain(
      '1 sending, 1 paused itself.',
    );
    expect(page.getByTestId('checks')).toBeTruthy();
    expect(page.getByTestId('limits')).toBeTruthy();
    expect(page.getByText(/CNAME optout\.reach\.codonic\.dev optout\.superseo\.dev/)).toBeTruthy();
    expect(page.getByTestId(`resume-${omarBox}`).textContent).toContain('Resume at 5 a day');
    expect(page.getByTestId(`entry-${entryOne}`)).toBeTruthy();
    expect(page.getByRole('link', { name: 'Nordic studios · step 1' }).getAttribute('href')).toBe(
      `/sequences/${seqNordic}`,
    );
    expect(page.getByText('Address changed')).toBeTruthy();
    expect(page.getByText(/A Member or above can add an entry\./)).toBeTruthy();
  });

  it('shows Resume button and real resumed cap (5 a day, NOT 8 a day) on a non-selected paused_itself mailbox', async () => {
    await renderScreen('Mailboxes', { params: { mailbox: danaBox }, answers: baseAnswers });
    const resumeBtn = await page.findByTestId(`resume-${omarBox}`);
    expect(resumeBtn.textContent).toContain('Resume at 5 a day');
    expect(resumeBtn.textContent).not.toContain('8 a day');
    expect(page.getByText(/one step lower on its ramp: 5 a day/)).toBeTruthy();
    expect(page.getByRole('button', { name: 'Show details for omar@reach.codonic.dev' })).toBeTruthy();
  });

  it('does not substitute mailboxes[0] when params.mailbox is not found', async () => {
    await renderScreen('Mailboxes', {
      params: { mailbox: missingBox },
      answers: {
        ...baseAnswers,
        'outreach.mailbox_get': refused('not_found', 'Mailbox was removed.'),
      },
    });
    expect(await page.findByText('Mailbox was removed.')).toBeTruthy();
    expect(page.queryByTestId('checks')).toBeNull();
  });

  it('reads every mailbox page with useEveryPage before computing title counts', async () => {
    const drawn = await renderScreen('Mailboxes', {
      answers: {
        ...baseAnswers,
        'outreach.mailbox_list': (input) =>
          input.cursor === 'm2'
            ? ok(sample('outreach.mailbox_list', { items: [omarSummary], next_cursor: null }))
            : ok(sample('outreach.mailbox_list', { items: [danaSummary], next_cursor: 'm2' })),
      },
    });
    await drawn.settle();
    expect(drawn.api.callsOf('outreach.mailbox_list').length).toBeGreaterThanOrEqual(2);
    expect((await page.findByRole('heading', { level: 1 })).textContent).toContain(
      '1 sending, 1 paused itself.',
    );
  });

  it('refetches suppression.list on lead.suppressed and lead.unsuppressed events', async () => {
    const drawn = await renderScreen('Mailboxes', { params: { mailbox: omarBox }, answers: baseAnswers });
    await page.findByTestId(`entry-${entryOne}`);
    const beforeSup = drawn.api.callsOf('suppression.list').length;
    await drawn.event('lead.suppressed', { kind: 'suppression', id: entryOne });
    const afterSup = drawn.api.callsOf('suppression.list').length;
    expect(afterSup).toBeGreaterThan(beforeSup);

    await drawn.event('lead.unsuppressed', { kind: 'suppression', id: entryOne });
    expect(drawn.api.callsOf('suppression.list').length).toBeGreaterThan(afterSup);
  });

  it('confirms before resuming a mailbox and never sends confirm early', async () => {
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

    await drawn.user.click(await page.findByTestId(`resume-${omarBox}`));
    const dialog = await page.findByRole('alertdialog');
    expect(within(dialog).getByText('Resume omar@reach.codonic.dev at 5 a day?')).toBeTruthy();
    expect(drawn.api.callsOf('outreach.mailbox_resume').every((c) => !c.confirm)).toBe(true);

    await drawn.user.click(within(dialog).getByTestId('confirm-yes'));
    await drawn.settle();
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

  it('enforces member and viewer role gating on Admin ops (settings and lift)', async () => {
    const member = await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      person: 'member',
      answers: baseAnswers,
    });
    const memberSettings = await page.findByTestId(`settings-${danaBox}`);
    const memberLift = page.getByTestId(`lift-${entryOne}`);
    expect(
      memberSettings.getAttribute('aria-disabled') === 'true' ||
        (memberSettings as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      memberLift.getAttribute('aria-disabled') === 'true' || (memberLift as HTMLButtonElement).disabled,
    ).toBe(true);
    member.unmount();

    const viewer = await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      person: 'viewer',
      answers: baseAnswers,
    });
    const viewerAdd = await page.findByTestId('dnc-add');
    const viewerLift = page.getByTestId(`lift-${entryOne}`);
    expect(
      viewerAdd.getAttribute('aria-disabled') === 'true' || (viewerAdd as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      viewerLift.getAttribute('aria-disabled') === 'true' || (viewerLift as HTMLButtonElement).disabled,
    ).toBe(true);
    viewer.unmount();
  });

  it('edits weekday days, shows real ceiling_may_be/why and ChangedNote on non-selected mailbox, displays import summary before closing, and handles write refusal', async () => {
    let listCalls = 0;
    const drawn = await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      person: 'owner',
      answers: {
        ...baseAnswers,
        'outreach.mailbox_list': () => {
          listCalls += 1;
          return ok(
            sample('outreach.mailbox_list', {
              items: [
                listCalls === 1 ? danaSummary : { ...danaSummary, sender_name: 'Dana Updated' },
                omarSummary,
              ],
              next_cursor: null,
            }),
          );
        },
        'outreach.mailbox_check': ok({ mailbox_id: omarBox, checks: omarDetail.checks, asked_at: at }),
        'outreach.mailbox_pause': refused('state', 'Already paused.'),
        'outreach.mailbox_update': ok(danaSummary),
        'suppression.add': ok({
          entry: suppressionEntry,
          was_there: false,
          stopped: { people: 0, messages: 0, sequences: [] },
          leads: [],
        }),
        'suppression.import': ok({
          added: 1,
          were_there: 1,
          left_out: [{ row: 2, value: 'not-an-email', why: 'Not a valid address or domain.' }],
          stopped: { people: 1, messages: 2 },
        }),
        'suppression.remove': (_input, call) =>
          call.confirm
            ? ok({ entry: suppressionEntry, lifted_at: at, leads: [], still_held_by: [] })
            : needsConfirm('Lift post@studio-kaldfjord.example?'),
      },
    });

    await drawn.user.click(await page.findByTestId(`check-${omarBox}`));
    await drawn.settle();
    expect(drawn.api.callsOf('outreach.mailbox_check')[0]?.input).toEqual({ mailbox_id: omarBox });

    await drawn.user.click(page.getByTestId(`pause-btn-${danaBox}`));
    await drawn.user.type(await page.findByTestId('pause-mailbox-reason'), 'Checking bounces');
    await drawn.user.click(page.getByTestId('pause-mailbox-submit'));
    await drawn.settle();
    expect(await page.findByText('Already paused.')).toBeTruthy();
    await drawn.user.click(
      within(page.getByTestId('pause-mailbox-modal')).getByRole('button', { name: 'Cancel' }),
    );
    await drawn.settle();

    // Non-selected mailbox Settings loads real ceilingMax (20, not 50) and ceiling_why.
    await drawn.user.click(page.getByTestId(`settings-${danaBox}`));
    expect(await page.findByText(/Daily ceiling \(max 20\)/)).toBeTruthy();
    expect(page.getByText(/Four clean weeks at 20 are needed/)).toBeTruthy();

    // NaN guard on ceiling
    const ceiling = (await page.findByTestId('settings-ceiling')) as HTMLInputElement;
    await drawn.user.clear(ceiling);
    await drawn.user.type(ceiling, 'xyz');
    expect((await page.findAllByText('Enter a whole number greater than 0.')).length).toBeGreaterThan(0);
    await drawn.user.clear(ceiling);
    await drawn.user.type(ceiling, '20');

    // ChangedNote triggered when mailbox updates while dirty
    const sender = (await page.findByTestId('settings-sender-name')) as HTMLInputElement;
    await drawn.user.clear(sender);
    await drawn.user.type(sender, 'Dana R.');
    await drawn.event('mailbox.paused_itself', { kind: 'mailbox', id: omarBox });
    expect(sender.value).toBe('Dana R.');
    expect(await page.findByText(/Dana Updated|changed/i)).toBeTruthy();

    // Weekday toggle
    await drawn.user.click(page.getByTestId('settings-day-6'));
    await drawn.user.click(page.getByTestId('settings-mailbox-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('outreach.mailbox_update')[0]?.input).toMatchObject({
      mailbox_id: danaBox,
      sender_name: 'Dana R.',
      sending_hours: { days: [1, 2, 3, 4, 5, 6], from: '08:00', to: '12:00' },
    });

    await drawn.user.click(page.getByTestId('dnc-add'));
    await drawn.user.type(await page.findByTestId('add-suppression-value'), 'skip@example.com');
    await drawn.user.type(page.getByTestId('add-suppression-reason'), 'Asked by phone');
    await drawn.user.click(page.getByTestId('add-suppression-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('suppression.add')[0]?.input).toMatchObject({
      kind: 'address',
      value: 'skip@example.com',
      reason: 'Asked by phone',
    });

    await drawn.user.click(page.getByTestId('dnc-import'));
    await drawn.user.type(
      await page.findByTestId('import-suppression-values'),
      'a@example.com\nnot-an-email',
    );
    await drawn.user.type(page.getByTestId('import-suppression-reason'), 'Existing opt-outs');
    await drawn.user.click(page.getByTestId('import-suppression-submit'));
    await drawn.settle();
    const summary = await page.findByTestId('import-summary');
    expect(summary.textContent).toContain('Added 1, already listed 1, left out 1.');
    expect(summary.textContent).toContain('Stopped 1 people and 2 queued messages.');
    expect(summary.textContent).toContain('Row 2 (not-an-email): Not a valid address or domain.');
    await drawn.user.click(
      within(page.getByTestId('import-suppression-modal')).getByRole('button', { name: 'Done' }),
    );
    await drawn.settle();

    await drawn.user.click(page.getByTestId(`lift-${entryOne}`));
    await drawn.user.type(await page.findByTestId('lift-suppression-reason'), 'Requested in writing');
    await drawn.user.click(page.getByTestId('lift-suppression-submit'));
    const confirmDialog = await page.findByRole('alertdialog');
    expect(drawn.api.callsOf('suppression.remove').every((c) => !c.confirm)).toBe(true);
    await drawn.user.click(within(confirmDialog).getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('suppression.remove').some((c) => c.confirm)).toBe(true);
  });

  it('supports suppression pagination (Show more), offline mode, notRefreshed, loading, empty, refused, and failed states', async () => {
    const more = await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      answers: {
        ...baseAnswers,
        'suppression.list': (input) =>
          input.cursor === 's2'
            ? ok(
                sample('suppression.list', {
                  items: [{ ...suppressionRow, id: entryTwo, value: 'second@example.com' }],
                  next_cursor: null,
                }),
              )
            : ok(sample('suppression.list', { items: [suppressionRow], next_cursor: 's2' })),
      },
    });
    await more.user.click(await page.findByTestId('more-rows'));
    await more.settle();
    expect(await page.findByTestId(`entry-${entryTwo}`)).toBeTruthy();
    more.unmount();

    const wait = await renderScreen('Mailboxes', {
      answers: { ...baseAnswers, 'outreach.mailbox_list': stuck },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    wait.unmount();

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

    const off = await renderScreen('Mailboxes', { params: { mailbox: omarBox }, answers: baseAnswers });
    await page.findByTestId('checks');
    await act(async () => off.platform.setOnline(false));
    await off.settle();
    expect(page.getByTestId('checks')).toBeTruthy();
    off.unmount();

    let listCalls = 0;
    const stale = await renderScreen('Mailboxes', {
      params: { mailbox: omarBox },
      answers: {
        ...baseAnswers,
        'outreach.mailbox_list': () => {
          listCalls += 1;
          return listCalls === 1
            ? ok(sample('outreach.mailbox_list', { items: [danaSummary, omarSummary], next_cursor: null }))
            : away;
        },
      },
    });
    await page.findByTestId('checks');
    await stale.event('mailbox.paused_itself', { kind: 'mailbox', id: omarBox });
    expect(await page.findByTestId('not-refreshed')).toBeTruthy();
    stale.unmount();
  });

  it('shows consent expiry and days remaining when access_ends_at is set, warns at <= 3 days or expired, and omits it when null', async () => {
    const nullView = await renderScreen('Mailboxes', {
      params: { mailbox: danaBox },
      answers: baseAnswers,
    });
    await page.findByTestId(`mailbox-${danaBox}`);
    expect(page.queryByTestId(`consent-expiry-${danaBox}`)).toBeNull();
    expect(page.queryByTestId(`consent-expiry-${omarBox}`)).toBeNull();
    expect(page.queryByText(/Access consent/)).toBeNull();
    nullView.unmount();

    const plainDana = { ...danaSummary, access_ends_at: '2027-01-17T09:00:00.000Z' };
    const soonOmar = { ...omarSummary, access_ends_at: '2027-01-15T09:00:00.000Z' };
    const activeView = await renderScreen('Mailboxes', {
      params: { mailbox: danaBox },
      answers: {
        ...baseAnswers,
        'outreach.mailbox_list': ok(
          sample('outreach.mailbox_list', { items: [plainDana, soonOmar], next_cursor: null }),
        ),
        'outreach.mailbox_get': (input) =>
          input.mailbox_id === danaBox
            ? ok({ ...danaDetail, access_ends_at: plainDana.access_ends_at })
            : ok({ ...omarDetail, access_ends_at: soonOmar.access_ends_at }),
      },
    });
    const plainNote = await page.findByTestId(`consent-expiry-${danaBox}`);
    const warnNote = page.getByTestId(`consent-expiry-${omarBox}`);
    expect(plainNote.textContent).toContain('Access consent expires on');
    expect(plainNote.textContent).toContain('17 Jan 2027');
    expect(plainNote.textContent).toContain('5 days left');
    expect(warnNote.textContent).toContain('Access consent expires on');
    expect(warnNote.textContent).toContain('15 Jan 2027');
    expect(warnNote.textContent).toContain('3 days left');
    const plainBg = getComputedStyle(plainNote).backgroundColor;
    const warnBg = getComputedStyle(warnNote).backgroundColor;
    expect(warnBg).not.toBe(plainBg);
    activeView.unmount();

    const oneDayDana = { ...danaSummary, access_ends_at: '2027-01-13T09:00:00.000Z' };
    const expiredOmar = { ...omarSummary, access_ends_at: '2027-01-10T09:00:00.000Z' };
    const urgentView = await renderScreen('Mailboxes', {
      params: { mailbox: danaBox },
      answers: {
        ...baseAnswers,
        'outreach.mailbox_list': ok(
          sample('outreach.mailbox_list', { items: [oneDayDana, expiredOmar], next_cursor: null }),
        ),
        'outreach.mailbox_get': (input) =>
          input.mailbox_id === danaBox
            ? ok({ ...danaDetail, access_ends_at: oneDayDana.access_ends_at })
            : ok({ ...omarDetail, access_ends_at: expiredOmar.access_ends_at }),
      },
    });
    const oneDayNote = await page.findByTestId(`consent-expiry-${danaBox}`);
    const expiredNote = page.getByTestId(`consent-expiry-${omarBox}`);
    expect(oneDayNote.textContent).toContain('13 Jan 2027');
    expect(oneDayNote.textContent).toContain('1 day left');
    expect(getComputedStyle(oneDayNote).backgroundColor).toBe(warnBg);
    expect(expiredNote.textContent).toContain('Access consent expired on');
    expect(expiredNote.textContent).toContain('10 Jan 2027');
    const expiredBg = getComputedStyle(expiredNote).backgroundColor;
    expect(expiredBg).not.toBe(plainBg);
    expect(expiredBg).not.toBe(warnBg);
    urgentView.unmount();
  });
});
