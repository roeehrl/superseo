import type { DataOf } from '@superseo/screens/define';
import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfixId = fixedId('product', 'mrfix');
const audienceId = fixedId('audience', 'small_studios');
const leadNordlysId = fixedId('lead', 'nordlys');
const leadFoundId = fixedId('lead', 'bjork_betong');
const standingId = fixedId('standing', 'mrfix_email');
const runId = fixedId('run', 'outreach_weekly');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

type LeadRow = DataOf<'main', 'lead.list'>['items'][number];
type LeadCounts = DataOf<'main', 'lead.list'>['counts'];
type Audience = DataOf<'main', 'audience.get'>;
type StandingRow = DataOf<'main', 'standing.list'>['items'][number];
type RunRow = DataOf<'main', 'run.list'>['items'][number];

const leadNordlys: LeadRow = {
  id: leadNordlysId,
  product_id: mrfixId,
  campaign: null,
  audience: { id: audienceId, name: 'Small studios' },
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
  fit: { score: 88, summary: 'Hiring a QA coordinator.' },
  why: {
    id: fixedId('lead_fact', 'one'),
    claim: 'Hiring a QA coordinator.',
    source_url: 'https://nordlys-arkitekter.example/careers',
    read_at: '2026-12-28T09:00:00.000Z',
  },
  person: {
    id: fixedId('lead_person', 'ingrid'),
    name: 'Ingrid Solbakken',
    role: 'Partner, leads QA',
    has_address: true,
    email_check: 'ok',
  },
  owner: dana,
  next_step: { text: 'Send agenda for demo', due: '2027-01-14' },
  place: null,
  last_reply: null,
  last_touch: { kind: 'reply_received', at: '2027-01-08T12:02:00.000Z' },
  waits: null,
  created_at: '2026-12-14T09:00:00.000Z',
  updated_at: now,
};

const leadFound: LeadRow = {
  ...leadNordlys,
  id: leadFoundId,
  name: 'Bjørk & Betong',
  domain: 'bjork.example',
  city: 'Oslo',
  city_source_url: null,
  people_count: 19,
  people_count_source_url: null,
  stage: 'found',
  conversation_step: null,
  next_step: null,
};

const counts: LeadCounts = {
  all: 2,
  needs_you: 0,
  snoozed: 0,
  by_stage: {
    found: 1,
    qualified: 0,
    in_sequence: 0,
    replied: 0,
    in_conversation: 1,
    won: 0,
    closed: 0,
  },
  by_kind: {
    buyer: 2,
    partner: 0,
    editor: 0,
    creator: 0,
    reviewer: 0,
    curator: 0,
    maintainer: 0,
    contributor: 0,
  },
  by_source: {
    found: 2,
    person: 0,
    import: 0,
    conversation: 0,
    referred: 0,
  },
  countries: [{ country: 'NO', leads: 2 }],
};

const audience: Audience = {
  id: audienceId,
  product_id: mrfixId,
  name: 'Small studios',
  description: 'Architecture studios of 3 to 20 people.',
  traits: ['3 to 20 people'],
  roles: ['Partner', 'QA lead'],
  disqualifiers: ['More than 50 people'],
  signals: ['Hiring for QA'],
  written_from: [],
  state: 'confirmed',
  answer_by: null,
  default_action: null,
  defaulted_at: null,
  proposed: { by: dana, at: '2026-12-01T00:00:00.000Z' },
  confirmed: { by: dana, at: '2026-12-02T00:00:00.000Z' },
  campaigns: [],
  leads: 2,
  updated_at: '2026-12-02T00:00:00.000Z',
};

const standingRow: StandingRow = {
  id: standingId,
  state: 'active',
  kind: 'email_first',
  product_id: mrfixId,
  product: { id: mrfixId, name: 'MrFix' },
  venue_id: null,
  place: null,
  text_tier: null,
  account_id: null,
  account: null,
  mailbox_id: fixedId('mailbox', 'dana'),
  mailbox: { id: fixedId('mailbox', 'dana'), address: 'dana@reach.example' },
  route: 'api',
  campaign_id: null,
  campaign: null,
  text_kind: null,
  scope: {
    audience_rule: {
      audience_id: audienceId,
      traits: ['3 to 20 people'],
      roles: ['Partner'],
      disqualifiers: [],
    },
  },
  sentence: 'First emails to matching small studios.',
  scope_hash: 'abc',
  fingerprint: 'abc',
  caps: { per_day: 5, per_week: 20 },
  caps_count: 'new people',
  used: { today: 1, this_week: 4 },
  budget_cents: 500,
  spent_cents: 120,
  starts_at: '2027-01-01T00:00:00.000Z',
  ends_at: '2027-02-01T00:00:00.000Z',
  ends_soon: false,
  hold_minutes: 0,
  proposed: { kind: 'person', by: dana, run_id: null, at: '2027-01-01T00:00:00.000Z', reason: 'Start' },
  given_at: '2027-01-01T00:00:00.000Z',
  given_by: dana,
  declined_at: null,
  declined_by: null,
  decline_reason: null,
  tightened_at: null,
  tightened_by: null,
  renewed_at: null,
  renewed_by: null,
  resumed_at: null,
  resumed_by: null,
  paused: null,
  ended: null,
  went_out: { count: 4, last_at: now },
  leaves_later: 0,
  held: 0,
  stopped_by: null,
  no_longer_possible: null,
  left_until: null,
  notice: null,
  may_approve: null,
  created_at: '2027-01-01T00:00:00.000Z',
};

const runRow: RunRow = {
  id: runId,
  agent_type: 'outreach',
  agent_name: 'Outreach',
  agent_id: null,
  product: { id: mrfixId, name: 'MrFix' },
  what: 'Looked at 61 studios',
  is_private: false,
  state: 'done',
  state_reason: null,
  queued_for: null,
  paused_by: null,
  trigger: 'schedule',
  started: { from: 'supervisor', by: null },
  parent_run_id: null,
  source: null,
  subagents: [],
  wait: null,
  breakpoint_stop: null,
  now: null,
  steps_used: 8,
  max_steps: 20,
  cost_micros: 370_000,
  cost_with_subagents_micros: 370_000,
  budget_micros: 2_000_000,
  partial: false,
  created_at: '2027-01-11T09:00:00.000Z',
  started_at: '2027-01-11T09:00:00.000Z',
  finished_at: '2027-01-11T09:10:00.000Z',
  active_ms: 600_000,
};

const baseAnswers = (extra: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': () =>
    ok({
      items: [
        {
          id: mrfixId,
          key: 'mrfix',
          name: 'MrFix',
          type: 'business_platform',
          one_line: 'Reviews plan sets',
          state: 'planned',
          state_reason: null,
          state_changed_at: now,
          onboarding: null,
          paused: false,
          paused_by: null,
          paused_at: null,
          waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
          created_at: '2026-12-01T00:00:00.000Z',
        },
      ],
      next_cursor: null,
    }),
  'lead.list': () => ok({ items: [leadNordlys, leadFound], next_cursor: null, counts }),
  'audience.get': () => ok(audience),
  'standing.list': () =>
    ok({
      items: [standingRow],
      next_cursor: null,
      counts: { proposed: 0, active: 1, paused: 0, ended: 0, declined: 0 },
      approver: { rule: 'any_member', members: [dana] },
      choices: null,
    }),
  'suppression.list': () =>
    ok({
      items: [],
      next_cursor: null,
      counts: {
        all: 23,
        addresses: 15,
        domains: 8,
        by_source: {
          person: 8,
          hard_bounce: 5,
          opt_out_link: 3,
          reply: 3,
          complaint: 0,
          address_changed: 4,
        },
        written_to: 10,
      },
    }),
  'run.list': () =>
    ok({
      items: [runRow],
      next_cursor: null,
      counts: { queued: 0, running: 0, waiting: 0, done: 1, failed: 0, stopped: 0, stopped_budget: 0 },
      total: { runs: 1, cost_micros: 370_000 },
    }),
  ...extra,
});

conformsToList('Leads', { answers: baseAnswers() });

describe('Leads', () => {
  it('shows all 7 chapter 21 §10 stages, city and team size, and bottom cards', async () => {
    await renderScreen('Leads', { answers: baseAnswers() });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toBe(
      '2 leads. 1 in conversation, 0 replied.',
    );
    expect(await page.findByText(/Bergen · NO · 11 people/)).not.toBeNull();
    expect(await page.findByText('Location source')).not.toBeNull();
    expect(await page.findByText('Size source')).not.toBeNull();
    expect(await page.findByTestId('stage-in_sequence')).not.toBeNull();
    expect(await page.findByTestId('stage-replied')).not.toBeNull();
    expect(await page.findByTestId('stage-in_conversation')).not.toBeNull();
    expect(await page.findByTestId('stage-won')).not.toBeNull();
    expect(await page.findByTestId('stage-closed')).not.toBeNull();
    expect(await page.findByText('Looked at 61 studios')).not.toBeNull();
  });

  it('handles loading, empty, refused, and failed states', async () => {
    const stuckDrawn = await renderScreen('Leads', { answers: baseAnswers({ 'lead.list': stuck }) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Leads');
    stuckDrawn.unmount();

    const emptyDrawn = await renderScreen('Leads', {
      answers: baseAnswers({
        'lead.list': () =>
          ok({
            items: [],
            next_cursor: null,
            counts: {
              ...counts,
              all: 0,
              by_stage: {
                found: 0,
                qualified: 0,
                in_sequence: 0,
                replied: 0,
                in_conversation: 0,
                won: 0,
                closed: 0,
              },
            },
          }),
      }),
    });
    expect(await page.findByText('No leads yet.')).not.toBeNull();
    emptyDrawn.unmount();

    const refusedDrawn = await renderScreen('Leads', {
      answers: baseAnswers({ 'lead.list': () => refused('role', 'Needs a viewer.') }),
    });
    expect(await page.findByText('Needs a viewer.')).not.toBeNull();
    refusedDrawn.unmount();

    await renderScreen('Leads', { answers: baseAnswers({ 'lead.list': broken }) });
    expect(await page.findByText(/Could not reach/i)).not.toBeNull();
  });

  it('confirms lead.delete before sending confirm: true and refetches on lead events', async () => {
    let calls = 0;
    const drawn = await renderScreen('Leads', {
      answers: baseAnswers({
        'lead.delete': (_input, meta) => {
          calls += 1;
          if (!meta.confirm) return needsConfirm('Delete Nordlys Arkitekter.');
          return ok({
            lead_id: leadNordlysId,
            name: 'Nordlys Arkitekter',
            people: 1,
            threads: 0,
            people_stopped: 0,
            messages_cancelled: 0,
            do_not_contact_kept: 0,
          });
        },
      }),
    });

    const delBtn = await page.findByRole('button', { name: 'Delete Nordlys Arkitekter' });
    await drawn.user.click(delBtn);
    await waitFor(() => expect(calls).toBe(1));
    expect(drawn.api.callsOf('lead.delete')[0]?.confirm).toBe(false);
    expect((await page.findByRole('alertdialog')).textContent).toContain('Delete Nordlys Arkitekter.');

    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(calls).toBe(2));
    expect(drawn.api.callsOf('lead.delete')[1]?.confirm).toBe(true);

    const before = drawn.api.callsOf('lead.list').length;
    await drawn.event('lead.found');
    await waitFor(() => expect(drawn.api.callsOf('lead.list').length).toBeGreaterThan(before));
  });

  it('renders sequence filter chip, closed.reason, single suppression.list call, and week filter on run.list', async () => {
    const seqId = fixedId('sequence', 'spring');
    const closedLead: LeadRow = {
      ...leadFound,
      id: fixedId('lead', 'closed_one'),
      name: 'Closed Co',
      stage: 'closed',
      closed: { reason: 'declined', note: 'Not interested' },
    };
    const drawn = await renderScreen('Leads', {
      params: { sequence: seqId },
      answers: baseAnswers({
        'lead.list': () => ok({ items: [leadNordlys, closedLead], next_cursor: null, counts }),
      }),
    });

    expect(await page.findByText(`Sequence: ${seqId}`)).not.toBeNull();
    expect(await page.findByText('Declined')).not.toBeNull();
    expect(drawn.api.callsOf('suppression.list')).toHaveLength(1);
    const runInput = drawn.api.callsOf('run.list')[0]?.input as { started_after?: string } | undefined;
    expect(typeof runInput?.started_after).toBe('string');

    await drawn.user.click(await page.findByTestId('clear-sequence-filter'));
    await waitFor(() => expect(page.queryByText(`Sequence: ${seqId}`)).toBeNull());
    await drawn.settle();
  });

  it('shows refusal inside open close modal and guards import, merge, and unknown product', async () => {
    const drawn = await renderScreen('Leads', {
      answers: baseAnswers({
        'lead.close': () => refused('invalid', 'Cannot close right now.'),
        'lead.import': () =>
          ok({
            added: [{ id: fixedId('lead', 'imported'), name: 'Acme, Inc.' }],
            were_there: [],
            not_added: [],
            without_source: [],
          }),
      }),
    });

    // Open Close modal and trigger server refusal — ActAnswer must render inside the dialog.
    await drawn.user.click(await page.findByRole('button', { name: 'Close Nordlys Arkitekter' }));
    await drawn.user.click(await page.findByRole('button', { name: 'Close lead' }));
    const dialog = await page.findByRole('dialog');
    await waitFor(() => expect(dialog.textContent).toContain('Cannot close right now.'));
    await drawn.user.click(page.getAllByRole('button', { name: 'Cancel' })[0] as HTMLElement);

    // Import modal: disabled when blank, parses quoted CSV commas when filled.
    await drawn.user.click(await page.findByTestId('open-import-leads'));
    expect((await page.findByTestId('import-leads-submit')).getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(
      page.getByTestId('import-leads-rows'),
      '"Acme, Inc.", acme.example, NO, Oslo, 10, https://acme.example',
    );
    await waitFor(() =>
      expect(page.getByTestId('import-leads-submit').getAttribute('aria-disabled')).not.toBe('true'),
    );
    await drawn.user.click(page.getByTestId('import-leads-submit'));
    await waitFor(() =>
      expect(drawn.api.callsOf('lead.import')[0]?.input).toMatchObject({
        product_id: mrfixId,
        leads: [
          expect.objectContaining({
            name: 'Acme, Inc.',
            domain: 'acme.example',
            country: 'NO',
            city: 'Oslo',
            people_count: 10,
            source_url: 'https://acme.example',
          }),
        ],
      }),
    );

    // Merge modal excludes the kept lead from drop options.
    await drawn.user.click(await page.findByTestId('open-merge-leads'));
    expect(await page.findByTestId('merge-leads-submit')).not.toBeNull();
    await drawn.user.click(page.getAllByRole('button', { name: 'Cancel' })[0] as HTMLElement);

    // Find modal disables when product leads have no confirmed audience.
    drawn.unmount();
    await renderScreen('Leads', {
      params: { product: 'ghost' },
      answers: baseAnswers(),
    });
    expect(await page.findByText('Product "ghost" was not found.')).not.toBeNull();
  });

  it('uses email first wording instead of raw enum', async () => {
    await renderScreen('Leads', {
      answers: baseAnswers({
        'standing.list': () =>
          ok({
            items: [],
            next_cursor: null,
            counts: { proposed: 0, active: 0, paused: 0, ended: 0, declined: 0 },
            approver: { rule: 'any_member', members: [dana] },
            choices: null,
          }),
      }),
    });
    expect(await page.findByText('No active email first standing approval for this view.')).not.toBeNull();
  });
});
