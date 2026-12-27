import type { DataOf } from '@superseo/screens/define';
import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfixId = fixedId('product', 'mrfix');
const leadId = fixedId('lead', 'nordlys');
const personId = fixedId('lead_person', 'ingrid');
const factId = fixedId('lead_fact', 'hiring');
const threadId = fixedId('mail_thread', 'nordlys');
const msgOutId = fixedId('mail_message', 'out');
const msgInId = fixedId('mail_message', 'in');
const eventNoteId = fixedId('lead_event', 'note');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

type LeadFull = DataOf<'main', 'lead.get'>;
type ThreadFull = DataOf<'main', 'thread.get'>;

const leadFull: LeadFull = {
  id: leadId,
  product_id: mrfixId,
  campaign: null,
  audience: { id: fixedId('audience', 'small_studios'), name: 'Small studios' },
  kind: 'buyer',
  editor_type: null,
  name: 'Nordlys Arkitekter',
  domain: 'nordlys-arkitekter.example',
  country: 'NO',
  city: 'Bergen',
  city_source_url: 'https://nordlys-arkitekter.example/about',
  people_count: 11,
  people_count_source_url: 'https://nordlys-arkitekter.example/team',
  source: { kind: 'found', url: 'https://nordlys-arkitekter.example', referred_from: null },
  stage: 'in_conversation',
  stage_since: '2027-01-08T15:10:00.000Z',
  conversation_step: 'evaluation',
  closed: null,
  snoozed_until: null,
  do_not_contact: false,
  fit: { score: 88, summary: 'A studio of 11 in Bergen hiring for QA.' },
  why: {
    id: factId,
    claim: 'Hiring a QA coordinator.',
    source_url: 'https://nordlys-arkitekter.example/careers',
    read_at: '2026-12-28T09:00:00.000Z',
  },
  person: {
    id: personId,
    name: 'Ingrid Solbakken',
    role: 'Partner, leads QA',
    has_address: true,
    email_check: 'ok',
  },
  owner: dana,
  next_step: { text: 'Send agenda for Thursday demo', due: '2027-01-14' },
  place: null,
  last_reply: null,
  last_touch: { kind: 'reply_received', at: '2027-01-08T12:02:00.000Z' },
  waits: null,
  created_at: '2026-12-14T09:00:00.000Z',
  updated_at: now,
  added: { by: dana, at: '2026-12-14T09:00:00.000Z' },
  reference_permission: { given: 'none', at: null },
  stages: [
    { stage: 'found', at: '2026-12-14T09:00:00.000Z' },
    { stage: 'qualified', at: '2026-12-16T09:00:00.000Z' },
    { stage: 'in_sequence', at: '2027-01-04T07:14:00.000Z' },
    { stage: 'replied', at: '2027-01-08T12:02:00.000Z' },
    { stage: 'in_conversation', at: '2027-01-08T15:10:00.000Z' },
  ],
  people: [
    {
      id: personId,
      lead_id: leadId,
      name: 'Ingrid Solbakken',
      role: 'Partner, leads QA',
      email: 'ingrid@nordlys-arkitekter.example',
      email_source_url: 'https://nordlys-arkitekter.example/contact',
      email_read_at: '2027-01-03T09:00:00.000Z',
      email_check: 'ok',
      timezone: 'Europe/Oslo',
      language: 'en',
      is_primary: true,
      known_contact: null,
      last_written_at: '2027-01-07T07:31:00.000Z',
      do_not_contact: false,
      place: null,
    },
  ],
  facts: [
    {
      id: factId,
      claim: 'Hiring a QA coordinator.',
      source_url: 'https://nordlys-arkitekter.example/careers',
      read_at: '2026-12-28T09:00:00.000Z',
      has_quote: true,
      capture_file_id: null,
      used_for: 'signal',
      criterion: 'Hiring for QA',
      result: 'met',
      changed_at: null,
    },
  ],
  unknown: ['Norwegian sheet title support'],
  events: [
    {
      id: eventNoteId,
      kind: 'note',
      at: '2027-01-08T15:20:00.000Z',
      actor_kind: 'person',
      by: dana,
      from_stage: null,
      to_stage: null,
      reply_kind: null,
      outcome: null,
      note: 'Met a partner at a conference in Oslo.',
      sequence_id: null,
      thread_id: null,
      task_id: null,
      run_id: null,
    },
  ],
  events_total: 1,
  threads: [
    {
      id: threadId,
      state: 'needs_answer',
      subject: 'Plan checks before submission',
      person_id: personId,
      reply_kind: 'interested',
      draft_id: null,
      messages: 2,
      last_message_at: '2027-01-08T12:02:00.000Z',
    },
  ],
  do_not_contact_entries: [],
  refresh_run_id: null,
};

const threadFull: ThreadFull = {
  id: threadId,
  product_id: mrfixId,
  campaign_id: null,
  lead_id: leadId,
  lead: { id: leadId, name: 'Nordlys Arkitekter', stage: 'in_conversation', snoozed_until: null },
  person: { id: personId, name: 'Ingrid Solbakken', role: 'Partner, leads QA' },
  mailbox: { id: fixedId('mailbox', 'dana'), address: 'dana@reach.example' },
  sequence: null,
  subject: 'Plan checks before submission',
  state: 'needs_answer',
  state_since: '2027-01-08T12:02:00.000Z',
  reply: null,
  messages_count: 2,
  answer: {
    draft_id: fixedId('draft', 'agenda'),
    version_id: fixedId('draft_version', 'agenda'),
    version: 1,
    state: 'ready',
    words: 48,
    written_at: now,
    cost_micros: 20_000,
    check_state: 'passed',
    checks: { passed: 8, of: 8 },
    request: null,
  },
  done: {
    do_not_contact: false,
    place: 'replied',
    held_until: null,
    answered_at: null,
    answered_under: null,
  },
  last_message_at: '2027-01-08T12:02:00.000Z',
  answered_by_hand_at: null,
  closed: null,
  messages: [
    {
      id: msgOutId,
      direction: 'outbound',
      from_address: 'dana@reach.example',
      happened_at: '2027-01-04T07:14:00.000Z',
      headers: {},
      step: 1,
      subject: 'Plan checks before submission',
      text: 'Hi Ingrid, how do you check a plan set today?',
      is_cut: false,
      is_gone: false,
      reply_kind: null,
      reply_detail: null,
      confidence: null,
      sorted_by: null,
      sorted: null,
      is_complaint: false,
      is_hostile: false,
      return_date: null,
      later_date: null,
      named_colleague: null,
    },
    {
      id: msgInId,
      direction: 'inbound',
      from_address: 'ingrid@nordlys-arkitekter.example',
      happened_at: '2027-01-08T12:02:00.000Z',
      headers: {},
      step: null,
      subject: 'Re: Plan checks before submission',
      text: null,
      is_cut: false,
      is_gone: false,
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
  ],
  proposed_stage: null,
  answer_text: 'Hi Ingrid, here is the plan for Thursday.',
};

const baseAnswers = (extra: Answers<'main'> = {}): Answers<'main'> => ({
  'lead.get': () =>
    ok(leadFull, {
      outside: [
        {
          from: 'Nordlys careers',
          source: `lead_fact ${factId}`,
          read_at: '2026-12-28T09:00:00.000Z',
          text: 'We are hiring a QA coordinator.',
        },
      ],
    }),
  'thread.get': () =>
    ok(threadFull, {
      outside: [
        {
          from: 'Ingrid Solbakken',
          source: `mail ${msgInId}`,
          read_at: '2027-01-08T12:02:00.000Z',
          text: 'Thursday after 13:00 would suit us.',
        },
      ],
    }),
  'suppression.check': () =>
    ok({ address: 'ingrid@nordlys-arkitekter.example', is_suppressed: false, entries: [] }),
  ...extra,
});

conformsToList('LeadDetail', {
  params: { lead: leadId },
  answers: baseAnswers(),
});

describe('LeadDetail', () => {
  it('renders lead details, outside reply text, facts, city, size, and Mailboxes link', async () => {
    await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers(),
    });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toBe('Nordlys Arkitekter');
    expect(await page.findByText('Thursday after 13:00 would suit us.')).not.toBeNull();
    expect(await page.findByText('We are hiring a QA coordinator.')).not.toBeNull();
    expect(await page.findByText('Hiring a QA coordinator.')).not.toBeNull();
    expect(await page.findByText('Bergen')).not.toBeNull();
    expect(await page.findByText('11 people')).not.toBeNull();
    expect((await page.findByRole('link', { name: 'Open Mailboxes' })).getAttribute('href')).toBe(
      '/mailboxes',
    );
  });

  it('handles loading, refused, and failed states', async () => {
    const stuckDrawn = await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers({ 'lead.get': stuck }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('One lead');
    stuckDrawn.unmount();

    const refusedDrawn = await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers({ 'lead.get': () => refused('not_found', 'This lead was not found.') }),
    });
    expect(await page.findByText('This lead was not found.')).not.toBeNull();
    refusedDrawn.unmount();

    await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers({ 'lead.get': broken }),
    });
    expect(await page.findByText(/Could not reach/i)).not.toBeNull();
  });

  it('preserves dirty edits when lead.get updates and confirms lead.delete before sending', async () => {
    let currentLead = leadFull;
    let deleteCalls = 0;
    const drawn = await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers({
        'lead.get': () => ok(currentLead),
        'lead.delete': (_input, meta) => {
          deleteCalls += 1;
          if (!meta.confirm) return needsConfirm('Delete Nordlys Arkitekter.');
          return ok({
            lead_id: leadId,
            name: 'Nordlys Arkitekter',
            people: 1,
            threads: 1,
            people_stopped: 0,
            messages_cancelled: 0,
            do_not_contact_kept: 0,
          });
        },
      }),
    });

    await drawn.user.click(await page.findByRole('button', { name: 'Edit details' }));
    const cityInput = (await page.findByTestId('edit-org-city')) as HTMLInputElement;
    await drawn.user.clear(cityInput);
    await drawn.user.type(cityInput, 'Stavanger');

    currentLead = { ...leadFull, city: 'Trondheim', updated_at: '2027-01-12T09:05:00.000Z' };
    await drawn.event('lead.stage_changed');
    await waitFor(() => expect(cityInput.value).toBe('Stavanger'));

    await drawn.user.click(await page.findByRole('button', { name: 'Delete lead' }));
    await waitFor(() => expect(deleteCalls).toBe(1));
    expect(drawn.api.callsOf('lead.delete')[0]?.confirm).toBe(false);
    expect((await page.findByRole('alertdialog')).textContent).toContain('Delete Nordlys Arkitekter.');
  });

  it('navigates to /leads after confirming lead.delete', async () => {
    let deleteCalls = 0;
    const drawn = await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers({
        'lead.delete': (_input, meta) => {
          deleteCalls += 1;
          if (!meta.confirm) return needsConfirm('Delete Nordlys Arkitekter.');
          return ok({
            lead_id: leadId,
            name: 'Nordlys Arkitekter',
            people: 1,
            threads: 1,
            people_stopped: 0,
            messages_cancelled: 0,
            do_not_contact_kept: 0,
          });
        },
      }),
    });

    await drawn.user.click(await page.findByRole('button', { name: 'Delete lead' }));
    await waitFor(() => expect(deleteCalls).toBe(1));
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(deleteCalls).toBe(2));
    expect(drawn.api.callsOf('lead.delete')[1]?.confirm).toBe(true);
    await waitFor(() => expect(drawn.address()).toBe('/leads'));
    await drawn.settle();
  });

  it('resets OrganizationCard dirty state on Cancel, guards self-merge, and shows timeline details and truncation', async () => {
    const outcomeEventId = fixedId('lead_event', 'outcome');
    const stageEventId = fixedId('lead_event', 'stage');
    const replyEventId = fixedId('lead_event', 'reply');
    const drawn = await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers({
        'lead.get': () =>
          ok({
            ...leadFull,
            events_total: 250,
            events: [
              ...leadFull.events,
              {
                id: outcomeEventId,
                kind: 'outcome_recorded',
                at: '2027-01-09T10:00:00.000Z',
                actor_kind: 'person',
                by: dana,
                from_stage: null,
                to_stage: null,
                reply_kind: null,
                outcome: { type: 'demo_booked', on: '2027-01-14' },
                note: null,
                sequence_id: null,
                thread_id: null,
                task_id: null,
                run_id: null,
              },
              {
                id: stageEventId,
                kind: 'stage_changed',
                at: '2027-01-08T15:10:00.000Z',
                actor_kind: 'person',
                by: dana,
                from_stage: 'replied',
                to_stage: 'in_conversation',
                reply_kind: null,
                outcome: null,
                note: null,
                sequence_id: null,
                thread_id: null,
                task_id: null,
                run_id: null,
              },
              {
                id: replyEventId,
                kind: 'reply_received',
                at: '2027-01-08T12:02:00.000Z',
                actor_kind: 'recipient',
                by: null,
                from_stage: null,
                to_stage: null,
                reply_kind: 'interested',
                outcome: null,
                note: null,
                sequence_id: null,
                thread_id: threadId,
                task_id: null,
                run_id: null,
              },
            ],
          }),
        'lead.fact_remove': () =>
          ok({
            fact_id: factId,
            lead_id: leadId,
            messages_held: 2,
            sequences_returned: [fixedId('sequence', 'one')],
            drafts_stale: [fixedId('draft', 'one')],
          }),
      }),
    });

    expect(await page.findByText('Showing the last 4 of 250 events.')).not.toBeNull();
    expect(await page.findByText(/Demo booked on/)).not.toBeNull();
    expect(await page.findByText(/Replied to In conversation/)).not.toBeNull();
    expect(await page.findByText('Reply: Interested')).not.toBeNull();

    // OrganizationCard Cancel resets form dirty state.
    await drawn.user.click(await page.findByRole('button', { name: 'Edit details' }));
    const cityInput = (await page.findByTestId('edit-org-city')) as HTMLInputElement;
    await drawn.user.clear(cityInput);
    await drawn.user.type(cityInput, 'Stavanger');
    await drawn.user.click(page.getByRole('button', { name: 'Cancel' }));
    await drawn.user.click(page.getByRole('button', { name: 'Edit details' }));
    expect(((await page.findByTestId('edit-org-city')) as HTMLInputElement).value).toBe('Bergen');

    // Merge self-guard disables submit when pasting own ID.
    const mergeInput = (await page.findByTestId('merge-other-id')) as HTMLInputElement;
    expect((await page.findByTestId('merge-submit')).getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(mergeInput, leadId);
    await waitFor(() => {
      expect(mergeInput.value).toBe(leadId);
      expect(page.getByTestId('merge-submit').getAttribute('aria-disabled')).toBe('true');
    });
    expect((await page.findAllByText('Choose a different lead to merge.')).length).toBeGreaterThan(0);

    // Fact remove reports sequences_returned and drafts_stale counts.
    await drawn.user.click(await page.findByRole('button', { name: /Remove fact:/i }));
    expect(
      await page.findByText(
        'Fact removed. 2 unsent messages held, 1 sequences returned to draft, 1 drafts marked stale.',
      ),
    ).not.toBeNull();
  });

  it('supports switching threads, omits empty citations on reply_draft, and exposes People checkboxes', async () => {
    const threadTwoId = fixedId('mail_thread', 'second');
    const standingId = fixedId('standing', 'reply_mail');
    const drawn = await renderScreen('LeadDetail', {
      params: { lead: leadId },
      answers: baseAnswers({
        'lead.get': () =>
          ok({
            ...leadFull,
            threads: [
              ...leadFull.threads,
              {
                id: threadTwoId,
                state: 'answer_waiting',
                subject: 'Second conversation',
                person_id: personId,
                reply_kind: null,
                draft_id: null,
                messages: 1,
                last_message_at: now,
              },
            ],
          }),
        'thread.get': (input) => {
          const id = (input as { thread_id: string }).thread_id;
          if (id === threadTwoId) {
            return ok({
              ...threadFull,
              id: threadTwoId,
              subject: 'Second conversation',
              messages: [],
              answer:
                threadFull.answer === null
                  ? null
                  : {
                      ...threadFull.answer,
                      request: {
                        id: fixedId('approval', 'standing_req'),
                        state: 'approved',
                        waits_because: null,
                        standing_approval_id: standingId,
                        leaves_at: '2027-01-12T10:00:00.000Z',
                      },
                    },
              answer_text: 'Standing reply text',
            });
          }
          return ok(threadFull);
        },
        'thread.reply_draft': () => {
          const {
            messages: _messages,
            proposed_stage: _proposedStage,
            answer_text: _answerText,
            ...threadSummary
          } = threadFull;
          return ok({
            thread: threadSummary,
            draft_id: fixedId('draft', 'agenda'),
            draft_version_id: fixedId('draft_version', 'agenda_v2'),
            run: null,
            requests_withdrawn: 0,
          });
        },
      }),
    });

    // Save reply draft without sending empty facts_used/claims_left_out.
    await drawn.user.click(await page.findByTestId('open-reply-draft'));
    await drawn.user.click(await page.findByTestId('reply-draft-submit'));
    await waitFor(() => expect(drawn.api.callsOf('thread.reply_draft').length).toBe(1));
    const draftInput = drawn.api.callsOf('thread.reply_draft')[0]?.input as Record<string, unknown>;
    expect('facts_used' in draftInput).toBe(false);
    expect('claims_left_out' in draftInput).toBe(false);

    // Switch to second thread and verify standing approval link.
    await drawn.user.selectOptions(await page.findByRole('combobox', { name: 'Thread' }), threadTwoId);
    expect(await page.findByText('Standing reply text')).not.toBeNull();
    const standingLinks = await page.findAllByRole('link', { name: 'Covered by standing approval' });
    expect(standingLinks[0]?.getAttribute('href')).toBe(`/standing/${standingId}`);

    // PeopleCard exposes is_primary and known_contact checkboxes.
    await drawn.user.click(await page.findByTestId('open-add-person'));
    expect(await page.findByTestId('person-make-primary')).not.toBeNull();
    expect(await page.findByTestId('person-known-contact')).not.toBeNull();
  });
});
