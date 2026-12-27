import {
  sequenceDetailSchema,
  sequencePersonSchema,
  sequenceReleaseSchema,
  sequenceSchema,
  sequenceStepSchema,
} from '@superseo/api-contract/ops/main/outreach';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  released,
  stuck,
  waits,
} from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const danaBox = fixedId('mailbox', 'dana');
const seqId = fixedId('sequence', 'nordic');
const approvalId = fixedId('approval', 'wave1');
const standingId = fixedId('standing_approval', 'email_first');
const leadNordlys = fixedId('lead', 'nordlys');
const personIngrid = fixedId('lead_person', 'ingrid');
const enrollIngrid = fixedId('sequence_enrollment', 'ingrid');
const threadId = fixedId('mail_thread', 'nordlys');
const msgId = fixedId('mail_message', 'reply1');
const audId = fixedId('audience', 'small_studios');

const at = '2027-01-12T09:00:00.000Z';

const step1 = record(sequenceStepSchema, {
  id: fixedId('sequence_step', 'one'),
  position: 1,
  subject: 'Plan checks before submission',
  body: 'Hi Ingrid, we built MrFix for small studios.',
  wait_days: 0,
  author_kind: 'platform_agent',
  words: 9,
  sent: 36,
  bounced: 1,
  replies: 6,
  planned: 0,
});

const personRow = record(sequencePersonSchema, {
  enrollment_id: enrollIngrid,
  person_id: personIngrid,
  name: 'Ingrid Solbakken',
  role: 'Partner',
  address: 'ingrid@nordlys.example',
  lead: { id: leadNordlys, name: 'Nordlys Arkitekter' },
  state: 'held',
  state_since: at,
  step_sent: 0,
  first_sent_at: null,
  next_send_at: null,
  held: { reason: 'mailbox_stopped', until: null },
  personal_line: 'Saw your recent timber library project.',
  lead_fact: {
    id: fixedId('lead_fact', 'timber'),
    claim: 'Opened timber library project in Oslo',
    source_url: 'https://nordlys.example/news',
    read_at: '2027-01-10T09:00:00.000Z',
  },
  fit_summary: 'Hiring a QA coordinator.',
  qualified_by: [
    {
      id: fixedId('lead_fact', 'qa'),
      claim: 'Hiring a QA coordinator',
      criterion: 'Team size 3-20',
      source_url: 'https://nordlys.example/jobs',
      read_at: at,
    },
  ],
  added: { by: { id: fixedId('agent', 'mrfix'), name: 'Outreach', via: null }, at },
  standing_approval_id: standingId,
});

const baseRelease = record(sequenceReleaseSchema, {
  approval_id: approvalId,
  state: 'approved',
  kind: 'standing',
  standing_approval: { id: standingId, ends_at: '2027-02-08T09:00:00.000Z' },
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
});

const baseSequenceSummary = record(sequenceSchema, {
  id: seqId,
  name: 'Nordic studios, first touch',
  product_id: mrfix,
  audience: { id: audId, name: 'Small studios' },
  lead_kind: 'buyer',
  mailbox: { id: danaBox, address: 'dana@reach.codonic.dev', state: 'sending' },
  state: 'running',
  state_since: '2027-01-04T06:48:00.000Z',
  cap_per_day: 12,
  steps: 1,
  people: {
    all: 55,
    written_to: 1,
    by_state: { scheduled: 1, waiting: 0, held: 1, replied: 0, stopped: 0, done: 0 },
  },
  messages: { sent: 69, planned: 22, bounced: 1 },
  replied: 9,
  unsubscribed: 1,
  release: baseRelease,
});

const baseSequence = record(sequenceDetailSchema, {
  ...baseSequenceSummary,
  prepared_cost_micros: 420_000,
  opt_out_line: 'Stop these emails: one click',
  release: {
    ...baseRelease,
    people_entered: 12,
  },
  step_texts: [step1],
  people_in_it: [personRow],
  results: {
    replies: { interested: 5, not_now: 2, out_of_office: 1, unsubscribe: 1, bounce: 1 },
    replies_not_sorted: 0,
    complaints: 0,
    outcomes: [{ type: 'demo_booked', count: 3, last_on: '2027-01-12' }],
  },
  days: [
    { day: '2027-01-11', sent: 11, planned: 0 },
    { day: '2027-01-12', sent: 4, planned: 3 },
  ],
});

const basePreview = sample('outreach.sequence_preview', {
  sequence_id: seqId,
  state: 'running',
  people_count: 1,
  message_count: 3,
  problems: [],
  may_start: true,
  plan: {
    days: [{ day: '2027-01-12', sends: 4 }],
    first_at: at,
    last_at: '2027-01-14T10:00:00.000Z',
    not_after: '2027-01-14T18:00:00.000Z',
    cap_per_day: 12,
    mailbox_cap: 14,
    people_not_placed: 0,
  },
  messages: [],
  lines_check: { check: 'fact_sheet', state: 'warn', flags: [] },
  expect: { replies: { least: 2, most: 5 }, interested: 2, based_on: 'own', sequences: 4 },
  payload: null,
  fingerprint: 'e6f1 8b3d 1234',
});

const baseAnswers: Answers<'main'> = {
  'outreach.sequence_get': ok(baseSequence),
  'outreach.sequence_preview': ok(basePreview),
  'approval.get': ok(sample('approval.get', { id: approvalId })),
  'standing.get': ok(
    sample('standing.get', {
      ...record(standingApprovalSchema, {
        id: standingId,
        state: 'active',
        kind: 'email_first',
        product_id: mrfix,
        product: { id: mrfix, name: 'MrFix' },
        caps: { per_day: 12, per_week: 50 },
        sentence: 'First emails to Small studios',
        given_by: { id: fixedId('member', 'dana'), name: 'Dana Reyes', via: null },
      }),
      trips: [
        {
          key: 'mail_health',
          what: 'Pauses when mailbox pauses',
          also_pauses: null,
          resume_refused_while: null,
        },
      ],
    }),
  ),
  'thread.list': ok(
    sample('thread.list', {
      items: [
        {
          id: threadId,
          product_id: mrfix,
          campaign_id: null,
          lead_id: leadNordlys,
          lead: { id: leadNordlys, name: 'Nordlys Arkitekter', stage: 'replied', snoozed_until: null },
          person: { id: personIngrid, name: 'Ingrid Solbakken', role: 'Partner' },
          mailbox: { id: danaBox, address: 'dana@reach.codonic.dev' },
          sequence: { id: seqId, name: 'Nordic studios, first touch' },
          subject: 'Re: Plan checks',
          state: 'needs_answer',
          state_since: at,
          reply: {
            message_id: msgId,
            at,
            to_step: 1,
            reply_kind: 'interested',
            reply_detail: null,
            confidence: 0.9,
            sorted_by: 'model',
            sorted: null,
            is_complaint: false,
            is_hostile: false,
            return_date: null,
            later_date: null,
            named_colleague: null,
          },
          messages_count: 2,
          answer: null,
          done: {
            do_not_contact: false,
            place: 'replied',
            held_until: null,
            answered_at: null,
            answered_under: null,
          },
          last_message_at: at,
          answered_by_hand_at: null,
          closed: null,
        },
      ],
      next_cursor: null,
    }),
    {
      outside: [
        { from: 'Nordlys Arkitekter', source: `mail ${msgId}`, text: 'Yes, show me Tuesday.', read_at: at },
      ],
    },
  ),
};

describe('SequenceDetail', () => {
  conformsToList('SequenceDetail', { params: { sequence: seqId }, answers: baseAnswers });

  it('shows translated lead_kind, lines_check state, personal_line, lead_fact, outcome last_on, capped-list notice, and mailbox link with param', async () => {
    await renderScreen('SequenceDetail', { params: { sequence: seqId }, answers: baseAnswers });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toContain(
      'Running. 69 sent, 9 replies.',
    );
    expect(page.getByText('Sequence · Small studios · Buyers')).toBeTruthy();
    expect(page.getByText('Warning')).toBeTruthy();
    expect(page.getByText(/Personal line: Saw your recent timber library project\./)).toBeTruthy();
    expect(page.getByText(/Opened timber library project in Oslo/)).toBeTruthy();
    expect(page.getByText(/Demo booked · 3 \(last /)).toBeTruthy();
    expect(page.getByTestId('people-part').textContent).toContain('Showing 1 of 55 people.');
    expect(page.getByTestId('open-leads').getAttribute('href')).toBe('/leads');
    expect(page.getByRole('link', { name: 'Mailboxes and do-not-contact' }).getAttribute('href')).toBe(
      `/mailboxes?mailbox=${danaBox}`,
    );
    expect(page.getByTestId('prepared-cost').textContent).toContain('$0.42');
    expect(page.getByTestId('people-entered').textContent).toContain('12 people');
    expect(page.getByTestId(`person-${personIngrid}`)).toBeTruthy();
    expect(page.getByText('Yes, show me Tuesday.')).toBeTruthy();
  });

  it('shows waiting_for_approval, item release card, and standing paused/ended banners', async () => {
    const waiting = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': ok({
          ...baseSequence,
          state: 'waiting_for_approval',
          release: {
            ...baseRelease,
            people_entered: 0,
            kind: 'item',
            standing_approval: null,
            approved: null,
          },
        }),
      },
    });
    expect(await page.findByText(/Waiting for approval before anything leaves/)).toBeTruthy();
    expect(page.getByText('Waiting for a yes')).toBeTruthy();
    waiting.unmount();

    const stPaused = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'standing.get': ok(
          sample('standing.get', {
            ...record(standingApprovalSchema, { id: standingId, state: 'paused', kind: 'email_first' }),
            trips: [],
          }),
        ),
      },
    });
    expect(await page.findByText(/Its standing approval is paused/)).toBeTruthy();
    stPaused.unmount();

    const stEnded = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'standing.get': ok(
          sample('standing.get', {
            ...record(standingApprovalSchema, { id: standingId, state: 'ended', kind: 'email_first' }),
            trips: [],
          }),
        ),
      },
    });
    expect(await page.findByText(/Its standing approval has ended/)).toBeTruthy();
    stEnded.unmount();
  });

  it('pauses, stops with confirm, removes a person, and shows write refusals', async () => {
    const drawn = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_pause': refused('state', 'Already paused.'),
        'outreach.sequence_stop': (_input, call) =>
          call.confirm
            ? ok({
                sequence: { ...baseSequenceSummary, state: 'stopped' },
                people_stopped: 1,
                messages_cancelled: 2,
              })
            : needsConfirm('Stop this sequence for everyone?'),
        'outreach.sequence_remove': ok({
          sequence_id: seqId,
          person_id: personIngrid,
          removed: true,
          messages_cancelled: 2,
        }),
      },
    });

    await drawn.user.click(await page.findByTestId('pause-sequence'));
    await drawn.settle();
    expect(await page.findByText('Already paused.')).toBeTruthy();

    await drawn.user.click(page.getByTestId('stop-sequence'));
    const dialog = await page.findByRole('alertdialog');
    expect(drawn.api.callsOf('outreach.sequence_stop').every((c) => !c.confirm)).toBe(true);
    await drawn.user.click(within(dialog).getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('outreach.sequence_stop').some((c) => c.confirm)).toBe(true);

    await drawn.user.click(page.getByTestId(`remove-person-${personIngrid}`));
    await drawn.settle();
    expect(drawn.api.callsOf('outreach.sequence_remove')[0]?.input).toEqual({
      sequence_id: seqId,
      person_id: personIngrid,
    });
  });

  it('edits steps/hours/dates/mailbox in draft and shows ChangedNote on mutated refetch', async () => {
    const draftSeq = { ...baseSequence, state: 'draft' as const, release: null };
    let getCalls = 0;
    const drawn = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': () => {
          getCalls += 1;
          return ok(getCalls === 1 ? draftSeq : { ...draftSeq, name: 'Renamed by another member' });
        },
        'outreach.sequence_update': ok({ sequence: draftSeq, needs_new_approval: false }),
      },
    });

    await drawn.user.click(await page.findByTestId('edit-sequence'));
    const nameInput = (await page.findByTestId('edit-sequence-name')) as HTMLInputElement;
    await drawn.user.clear(nameInput);
    await drawn.user.type(nameInput, 'Edited sequence name');

    // Live refetch with mutated record must trigger ChangedNote and keep user input intact.
    await drawn.event('sequence.paused', { kind: 'sequence', id: seqId });
    expect(nameInput.value).toBe('Edited sequence name');
    expect((await page.findAllByText(/Renamed by another member/i)).length).toBeGreaterThan(0);

    await drawn.user.click(page.getByTestId('edit-add-step'));
    await drawn.user.type(await page.findByTestId('edit-step-body-2'), 'Quick follow-up.');
    const wait2 = (await page.findByTestId('edit-step-wait-2')) as HTMLInputElement;
    await drawn.user.clear(wait2);
    await drawn.user.type(wait2, '4');

    await drawn.user.click(page.getByTestId('edit-sequence-hours-toggle'));
    await drawn.user.click(await page.findByTestId('edit-sequence-day-6'));

    await drawn.user.click(page.getByTestId('edit-sequence-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('outreach.sequence_update')[0]?.input).toMatchObject({
      sequence_id: seqId,
      name: 'Edited sequence name',
      sending_hours: { days: [1, 2, 3, 4, 5, 6], from: '08:00', to: '12:00' },
      steps: [
        { position: 1, body: step1.body, wait_days: 0 },
        { position: 2, body: 'Quick follow-up.', wait_days: 4 },
      ],
    });
  });

  it('shows EnrollModal left_out summary before closing', async () => {
    const draftSeq = { ...baseSequence, state: 'draft' as const, release: null };
    const drawn = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': ok(draftSeq),
        'outreach.sequence_enroll': ok({
          sequence_id: seqId,
          added: [
            {
              enrollment_id: enrollIngrid,
              person: { id: personIngrid, name: 'Ingrid Solbakken' },
              lead: { id: leadNordlys, name: 'Nordlys Arkitekter' },
              was_in: false,
            },
          ],
          left_out: [{ lead_id: leadNordlys, person_id: null, why: 'On do-not-contact list.' }],
          people_in_it: 1,
        }),
      },
    });

    await drawn.user.click(await page.findByTestId('open-enroll'));
    await drawn.user.type(await page.findByTestId('enroll-lead-id'), leadNordlys);
    await drawn.user.click(page.getByTestId('enroll-submit'));
    await drawn.settle();
    const summary = await page.findByTestId('enroll-summary');
    expect(summary.textContent).toContain('Added 1 person.');
    expect(summary.textContent).toContain('1 left out.');
    expect(summary.textContent).toContain('On do-not-contact list.');
  });

  it('keeps StartSequenceModal input across fingerprint refresh, blocks when !may_start, and renders waits and released', async () => {
    const draftSeq = { ...baseSequence, state: 'draft' as const, release: null };
    let previewCalls = 0;

    // 1) Blocked when !may_start
    const blocked = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': ok(draftSeq),
        'outreach.sequence_preview': ok({
          ...basePreview,
          may_start: false,
          problems: ['No mailbox assigned.'],
        }),
      },
    });
    await blocked.user.click(await page.findByTestId('ask-release'));
    expect(await page.findByTestId('start-blocked')).toBeTruthy();
    const submitBlocked = page.getByTestId('start-sequence-submit');
    expect(
      submitBlocked.getAttribute('aria-disabled') === 'true' || (submitBlocked as HTMLButtonElement).disabled,
    ).toBe(true);
    blocked.unmount();

    // 2) Live fingerprint refresh keeps note intact, then shows waits answer
    const waiting = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': ok(draftSeq),
        'outreach.sequence_preview': () => {
          previewCalls += 1;
          return ok({
            ...basePreview,
            fingerprint: previewCalls === 1 ? 'aaaa bbbb cccc' : 'dddd eeee ffff',
          });
        },
        'outreach.sequence_start': waits(approvalId),
      },
    });
    await waiting.user.click(await page.findByTestId('ask-release'));
    const note = (await page.findByTestId('start-sequence-note')) as HTMLTextAreaElement;
    await waiting.user.type(note, 'Please review today.');
    await waiting.event('sequence.updated', { kind: 'sequence', id: seqId });
    expect(note.value).toBe('Please review today.');
    expect(await page.findByTestId('start-fingerprint-changed')).toBeTruthy();
    await waiting.user.click(page.getByTestId('start-refresh-fingerprint'));
    await waiting.user.click(page.getByTestId('start-sequence-submit'));
    await waiting.settle();
    expect(waiting.api.callsOf('outreach.sequence_start')[0]?.input).toMatchObject({
      sequence_id: seqId,
      fingerprint: 'dddd eeee ffff',
      note: 'Please review today.',
    });
    expect(await page.findByTestId('waits')).toBeTruthy();
    waiting.unmount();

    // 3) Released answer rendered
    const rel = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': ok(draftSeq),
        'outreach.sequence_start': {
          ...released(standingId),
          data: {
            sequence_id: seqId,
            state: 'running',
            approval_id: approvalId,
            people: 1,
            messages: 3,
            first_at: at,
            last_at: at,
            not_after: at,
          },
        },
      },
    });
    await rel.user.click(await page.findByTestId('ask-release'));
    await rel.user.click(await page.findByTestId('start-sequence-submit'));
    await rel.settle();
    expect(await page.findByTestId('released')).toBeTruthy();
    rel.unmount();
  });

  it('shows resume with confirm when paused itself and asserts !confirm before yes', async () => {
    const pausedSeq = { ...baseSequence, state: 'paused_itself' as const, state_reason: 'One complaint.' };
    const drawn = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': ok(pausedSeq),
        'outreach.sequence_resume': (_input, call) =>
          call.confirm
            ? ok({ sequence: baseSequenceSummary, messages_planned: 10, next_at: at, last_at: at })
            : needsConfirm('Resume sequence?'),
      },
    });
    expect(await page.findByText('This sequence paused itself.')).toBeTruthy();
    await drawn.user.click(page.getByTestId('resume-sequence'));
    const dialog = await page.findByRole('alertdialog');
    expect(drawn.api.callsOf('outreach.sequence_resume').every((c) => !c.confirm)).toBe(true);
    await drawn.user.click(within(dialog).getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('outreach.sequence_resume').some((c) => c.confirm)).toBe(true);
  });

  it('surfaces secondary read errors and handles loading, refused, failed, offline, and not-refreshed states', async () => {
    const sec = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_preview': refused('state', 'Preview unavailable.'),
        'standing.get': broken,
        'thread.list': refused('role', 'Threads hidden.'),
      },
    });
    expect(await page.findByText('Preview unavailable.')).toBeTruthy();
    expect(await page.findByText('Threads hidden.')).toBeTruthy();
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    sec.unmount();

    const wait = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: { ...baseAnswers, 'outreach.sequence_get': stuck },
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('Sequence');
    wait.unmount();

    const miss = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: { ...baseAnswers, 'outreach.sequence_get': refused('not_found', 'Sequence not found.') },
    });
    expect(await page.findByText('Sequence not found.')).toBeTruthy();
    miss.unmount();

    const fail = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: { ...baseAnswers, 'outreach.sequence_get': broken },
    });
    expect(await page.findByText(/Could not reach/i)).toBeTruthy();
    fail.unmount();

    const off = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: baseAnswers,
    });
    await page.findByTestId('plan');
    await act(async () => off.platform.setOnline(false));
    await off.settle();
    expect(page.getByTestId('plan')).toBeTruthy();
    off.unmount();

    let calls = 0;
    const stale = await renderScreen('SequenceDetail', {
      params: { sequence: seqId },
      answers: {
        ...baseAnswers,
        'outreach.sequence_get': () => {
          calls += 1;
          return calls === 1 ? ok(baseSequence) : away;
        },
      },
    });
    await page.findByTestId('plan');
    await stale.event('sequence.updated', { kind: 'sequence', id: seqId });
    expect(await page.findByTestId('not-refreshed')).toBeTruthy();
    stale.unmount();
  });
});
