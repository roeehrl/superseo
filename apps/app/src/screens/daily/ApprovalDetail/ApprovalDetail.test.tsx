import { draftCheckSchema, draftVersionSchema } from '@superseo/api-contract/ops/main/draft';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
  waits,
} from '@superseo/screens/testing';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { record, sample } from './sample.ts';

type Request = DataOf<'main', 'approval.get'>;

const approval = fixedId('approval', 'studios');
const sequence = fixedId('sequence', 'studios');
const mailbox = fixedId('mailbox', 'dana');
const account = fixedId('account', 'dana');
const run = fixedId('run', 'studios');
const draft = fixedId('draft', 'note');
const version = fixedId('version', 'one');
const newer = fixedId('version', 'two');
const standing = fixedId('standing', 'waves');
const product = fixedId('product', 'mrfix');
const campaign = fixedId('campaign', 'studios');
const maya = fixedId('person', 'maya');
const noam = fixedId('person', 'noam');
const hash = '5f1d0c7a9b3e44d2a1b0c9d8e7f60514233241506f7e8d9c0b1a2f3e4d5c6b7a';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const lead = { id: fixedId('lead', 'studio'), name: 'Studio Alon' };
const optOut = 'Reply "no thanks" and I will not write again.';
const at = '2027-01-12T07:40:00.000Z';

const email = (to: string, enrollment: string, position: number, subject: string | null, body: string) => ({
  enrollment_id: fixedId('enrollment', enrollment),
  position,
  to,
  subject,
  body,
});

const sequencePayload = {
  sequence_id: sequence,
  product_id: product,
  lead_kind: 'buyer',
  mailbox: { id: mailbox, address: 'dana@codonic.example', sender_name: 'Dana Reyes' },
  steps: [
    { position: 1, subject: 'Your booking page', body: 'Hello {name}, one question.', wait_days: 0 },
    { position: 2, subject: null, body: 'Did this reach you?', wait_days: 4 },
  ],
  people: [
    {
      person_id: maya,
      name: 'Maya Alon',
      lead,
      address: 'maya@alon.example',
      personal_line: 'Your price list has no English page.',
      fact: {
        id: fixedId('fact', 'alon'),
        claim: 'Takes bookings by phone alone',
        source_url: 'https://alon.example/book',
      },
    },
    {
      person_id: noam,
      name: 'Noam Bar',
      lead: { id: fixedId('lead', 'bar'), name: 'Bar and Sons' },
      address: 'noam@bar.example',
      personal_line: null,
      fact: null,
    },
  ],
  cap_per_day: 12,
  not_before: '2027-01-13T07:00:00.000Z',
  not_after: '2027-02-05T17:00:00.000Z',
  sending_hours: { days: [1, 2, 3, 4], from: '09:00', to: '16:00' },
  stop_rules: ['A reply ends the emails to that person', 'Two hard bounces stop all of them'],
  opt_out_line: optOut,
  messages: [
    email('maya@alon.example', 'maya', 1, 'Your booking page', 'Hello Maya, one question.'),
    email('maya@alon.example', 'maya', 2, null, 'Did this reach you, Maya?'),
    email('noam@bar.example', 'noam', 1, 'Your booking page', 'Hello Noam, one question.'),
  ],
};

const check = (number: number, name: string, change: Partial<Request['check_results'][number]> = {}) =>
  record(draftCheckSchema, {
    key: 'fact_sheet',
    number,
    name,
    state: 'pass',
    ...change,
  });

const accepted = check(2, 'Rules of the place', {
  key: 'rulebook',
  state: 'overridden',
  problems: [
    {
      id: 'flag-1',
      flag: 'venue_rule',
      words: 'my own tool',
      rule: 'self_promotion',
      reason: 'The place limits promotion',
      level: 'warn',
      can_override: true,
      accepted: { by: dana, at, reason: 'The moderators said yes' },
    },
  ],
});

const base = (change: Partial<Request> = {}): Request =>
  sample('approval.get', {
    id: approval,
    kind: 'item',
    state: 'pending',
    operation: 'outreach.sequence_start',
    title: 'Start "Studios with no English page"',
    product_id: product,
    product: { id: product, name: 'MrFix' },
    campaign_id: campaign,
    campaign: { id: campaign, name: 'Studios in winter' },
    draft_id: draft,
    draft_version_id: version,
    draft_version: 1,
    newer_version: { id: newer, version: 2 },
    record: { kind: 'sequence', id: sequence },
    standing_kind: 'email_first',
    mailbox_id: mailbox,
    mailbox: { id: mailbox, address: 'dana@codonic.example' },
    account_id: account,
    payload_hash: hash,
    fingerprint: '5f1d 0c7a 9b3e',
    sends: { total: 3, done: 0 },
    asked: {
      kind: 'platform_agent',
      by: { id: null, name: 'Outreach', via: null },
      run_id: run,
      at,
      note: 'Thirty studios fit.',
    },
    waits: {
      because: 'no_standing',
      says: 'No standing approval covers first emails yet.',
      check: null,
      breakpoint: null,
      held_under: null,
    },
    second_reader: { said: 'agreed', reason: 'It says what the page says.', words: [] },
    proposed_standing: { id: standing, kind: 'email_first', sentence: 'First emails to studios from Dana.' },
    checks: { passed: 8, of: 8 },
    may_approve: { allowed: true, why: null },
    expires_at: '2027-01-19T07:40:00.000Z',
    payload: sequencePayload,
    check_results: [check(1, 'Facts'), accepted],
    position: { number: 1, of: 4 },
    after_yes: {
      leaves_at: '2027-01-13T07:00:00.000Z',
      paused: 'All outbound work is paused.',
      says: 'The first emails leave on Wednesday.',
    },
    if_nobody: { at: '2027-01-19T07:40:00.000Z', says: 'It expires. Nothing is sent.' },
    answer: { status: 'pending_approval', released_under: null },
    ...change,
  });

const textRequest = (change: Partial<Request> = {}) =>
  base({
    operation: 'approval.request',
    title: 'Post in r/webdev',
    record: null,
    campaign: null,
    campaign_id: null,
    newer_version: null,
    standing_kind: 'post_api',
    text_kind: 'post',
    route: 'api',
    mailbox: null,
    mailbox_id: null,
    proposed_standing: null,
    second_reader: null,
    payload: {
      action: 'post',
      draft_version_id: version,
      venue: { id: fixedId('venue', 'webdev'), network: 'reddit', community: 'r/webdev' },
      account: { id: account, handle: 'dana_builds' },
      route: 'api',
      answers_url: null,
      record: null,
      language: 'en',
      title: 'How we test booking pages',
      text: 'We read forty of them. Here is what we found.',
      fields: null,
      change_set: null,
      link: { id: fixedId('link', 'one'), url: 'https://go.example/x1' },
      images: [],
      send_at: null,
    },
    ...change,
  });

const counts = { proposed: 1, active: 0, paused: 0, ended: 0, declined: 0 };
const products = sample('product.list', { next_cursor: null });

const answers: Answers<'main'> = {
  'approval.get': ok(base()),
  'product.list': ok(products),
  'approval.list': ok(sample('approval.list', { items: [], next_cursor: null, summary: null })),
  'queue.get': ok(sample('queue.get', {})),
  'standing.list': ok({
    items: [
      {
        ...record(standingApprovalSchema, {}),
        id: standing,
        kind: 'email_first',
        sentence: 'First emails to studios from Dana.',
        caps: { per_day: 12, per_week: 40 },
        ends_at: '2027-04-12T09:00:00.000Z',
        budget_cents: 2000,
      },
    ],
    next_cursor: null,
    counts,
    approver: { rule: 'any_member', members: [dana] },
    choices: null,
  }),
  'outreach.sequence_preview': ok(
    sample('outreach.sequence_preview', {
      sequence_id: sequence,
      problems: ['One', 'Two', 'Three', 'Four'].map((one) => `Email 1 to ${one}: the line is missing.`),
      message_count: 3,
      may_start: true,
      plan: {
        days: [
          { day: '2027-01-13', sends: 2 },
          { day: '2027-01-14', sends: 0 },
          { day: '2027-01-17', sends: 1 },
        ],
        first_at: '2027-01-13T07:10:00.000Z',
        last_at: '2027-01-17T07:10:00.000Z',
        not_after: null,
        cap_per_day: 12,
        mailbox_cap: 20,
        people_not_placed: 1,
      },
      messages: [
        {
          message_id: fixedId('message', 'one'),
          enrollment_id: fixedId('enrollment', 'maya'),
          person: { id: maya, name: 'Maya Alon' },
          lead,
          to: 'maya@alon.example',
          position: 1,
          subject: 'Your booking page',
          body: 'Hello Maya, one question.',
          planned_at: '2027-01-13T07:10:00.000Z',
          checks: [],
        },
      ],
      expect: { replies: { least: 0, most: 2 }, interested: 1, based_on: 'vendor', sequences: 0 },
    }),
  ),
  'run.get': ok(
    sample('run.get', {
      id: run,
      agent_name: 'Outreach',
      what: 'Wrote the sequence for studios',
      active_ms: 360_000,
      cost_with_subagents_micros: 840_000,
    }),
  ),
  'outreach.mailbox_get': ok(
    sample('outreach.mailbox_get', {
      id: mailbox,
      address: 'dana@codonic.example',
      state: 'paused',
      cap: { today: 20, ceiling: 40, ramp_step: 3 },
      sending_hours: sequencePayload.sending_hours,
      today: { day: '2027-01-12', planned: 5, sent: 1 },
      health: { level: 'good', causes: ['No complaint in 28 days.'] },
    }),
  ),
  'account.get': ok(
    sample('account.get', { id: account, handle: 'dana_builds', standing: 'good', promotional_share: 0.08 }),
  ),
  'draft.get': ok(
    sample('draft.get', {
      id: draft,
      versions: [
        record(draftVersionSchema, {
          id: newer,
          version: 2,
          author_kind: 'person',
          author: dana,
          check_state: 'passed',
        }),
      ],
    }),
  ),
  'event.list': ok({
    missed: false,
    text: null,
    events: [
      { number: 11, name: 'draft.version_saved', at: '2027-01-10T08:00:00.000Z' },
      { number: 12, name: 'approval.requested', at },
      { number: 13, name: 'draft.flagged', at: '2027-01-12T08:30:00.000Z' },
    ].map((one) => ({
      ...one,
      record: { kind: 'draft', id: draft },
      product_id: product,
      state_before: null,
      state_after: null,
      by: null,
      operation: null,
      params: {},
      placeholder: null,
    })),
    cursor: 13,
    newest: 13,
    more: false,
  }),
};

type Drawn = Awaited<ReturnType<typeof renderScreen<'ApprovalDetail'>>>;
const draw = (change: Answers<'main'> = {}, params: { walk?: 'queue' | 'approvals' } = {}) =>
  renderScreen('ApprovalDetail', {
    params: { approval, ...params },
    answers: { ...answers, ...change },
    person: 'member',
  });
const withRequest = (request: Request, change: Answers<'main'> = {}) =>
  draw({ 'approval.get': ok(request), ...change });
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Drawn, anchor: string, text: string) => drawn.user.type(page.getByTestId(anchor), text);
const text = () => document.body.textContent ?? '';

conformsToList('ApprovalDetail', { params: { approval }, answers });

describe('what the page shows', () => {
  it('says where the request is, when it was asked and when it expires', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Start "Studios with no English page"');
    expect(text()).toContain('Request 1 of 4 · Asked');
    expect(text()).toContain('Something would go out for MrFix.');
    expect(
      within(page.getByTestId('why')).getByText('No standing approval covers first emails yet.'),
    ).not.toBeNull();
    expect(within(page.getByTestId('why')).getByText('Thirty studios fit.')).not.toBeNull();
  });

  it('shows the fingerprint and what it covers', async () => {
    await draw();
    expect(page.getByTestId('fingerprint').textContent).toContain('5f1d 0c7a 9b3e');
    expect(text()).toContain('A yes here is for this one item, and for nothing after it.');
    expect(text()).toContain('3 emails in all');
  });

  it('shows every email as a recipient gets it, and the next recipient', async () => {
    const drawn = await draw();
    const payload = page.getByTestId('payload');
    expect(payload.textContent).toContain('Hello Maya, one question.');
    expect(payload.textContent).toContain('Then 4 days without a reply');
    expect(payload.textContent).toContain('Did this reach you, Maya?');
    expect(payload.textContent).toContain(optOut);
    expect(payload.textContent).toContain('Two hard bounces stop all of them');
    await press(drawn, 'next-recipient');
    expect(payload.textContent).toContain('Hello Noam, one question.');
    expect(payload.textContent).not.toContain('Hello Maya, one question.');
    await press(drawn, 'previous-recipient');
    expect(payload.textContent).toContain('Hello Maya, one question.');
  });

  it('names every recipient with the public fact, and the emails a day', async () => {
    await draw();
    const row = page.getByTestId(`recipient-${maya}`);
    expect(row.textContent).toContain('Takes bookings by phone alone');
    expect(row.textContent).toContain('https://alon.example/book');
    expect(row.textContent).toContain('Wed 13 Jan');
    expect(page.getByTestId(`recipient-${noam}`).textContent).toContain('No fact of their own is used.');
    expect(
      within(page.getByTestId('emails-a-day')).getAllByLabelText(
        'Emails from Wed 13 Jan to Sun 17 Jan, 2 on the busiest day.',
      ),
    ).not.toHaveLength(0);
    expect(text()).toContain('3 emails at most. Each reply stops the rest for that person.');
    expect(text()).toContain('1 person does not fit before the last day.');
    expect(text()).toContain('0 to 2 replies, about 1 of them interested.');
  });

  it('says who asked, with the run, and links to it and to the campaign', async () => {
    await draw();
    expect(text()).toContain('Wrote the sequence for studios');
    expect(text()).toContain('$0.84');
    expect(page.getByTestId('show-work').getAttribute('href')).toContain(run);
    expect(page.getByText('Open in Leads').getAttribute('href')).toContain(sequence);
  });

  it('shows the checks, the second reader under them, and an accepted flag over the buttons', async () => {
    await draw();
    expect(page.getByTestId('check-1').textContent).toContain('Facts');
    expect(page.getByTestId('second-reader').textContent).toContain('8 of 8, and the second reader agreed');
    const flag = page.getByTestId('overridden');
    expect(flag.textContent).toContain('The moderators said yes');
    expect(flag.textContent).toContain('Dana Reyes');
    expect(
      flag.compareDocumentPosition(page.getByTestId('why')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      flag.compareDocumentPosition(page.getByTestId('decide')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(page.getByTestId('decide')).queryByTestId('overridden')).toBeNull();
  });

  it('says that the send waits while the mailbox does not send, and leaves the yes open', async () => {
    await draw();
    expect(page.getByTestId('send-waits').textContent).toContain('You can approve it now.');
    expect(page.getByTestId('paused').textContent).toContain('All outbound work is paused.');
    expect(page.getByTestId('approve').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('says who may decide, and nothing of a change where there is none', async () => {
    await withRequest(textRequest({ approver: { rule: 'any_member', members: [dana] } }), {
      'event.list': ok({ missed: true, text: null, events: [], cursor: 0, newest: 0, more: false }),
    });
    expect(page.getByTestId('may-decide').textContent).toContain('Dana Reyes');
    expect(page.getByTestId('changes').textContent).toContain('Nothing has changed.');
    expect(page.getByTestId('changes').textContent).not.toContain('older than 14 days');
  });

  it('names a newer version and who made it, and only what happened since it was asked', async () => {
    await draw();
    const changes = page.getByTestId('changes');
    expect(changes.textContent).toContain(
      'There is a version 2 of the draft. This request is for version 1.',
    );
    expect(changes.textContent).toContain('Dana Reyes');
    expect(changes.textContent).toContain('Passed its checks');
    expect(changes.textContent).toContain('A check flagged the draft');
    expect(changes.textContent).not.toContain('A version of the draft was saved');
  });

  it('shows the whole text of a post, with its tracked link', async () => {
    await withRequest(textRequest());
    expect(page.getByTestId('payload').textContent).toContain(
      'We read forty of them. Here is what we found.',
    );
    expect(page.getByTestId('payload').textContent).toContain('https://go.example/x1');
  });

  it('shows files before and after', async () => {
    const request = textRequest();
    await withRequest({
      ...request,
      payload: {
        ...request.payload,
        text: null,
        change_set: [{ path: 'docs/a.md', before: 'old line', after: 'new line' }],
      },
    });
    const payload = page.getByTestId('payload').textContent;
    expect(payload).toContain('docs/a.md');
    expect(payload).toContain('old line');
    expect(payload).toContain('new line');
  });

  it('shows a change of the plan with every limit before and after', async () => {
    await withRequest(
      textRequest({
        operation: 'billing.plan_change',
        payload: {
          changes: 'plan',
          does: 'pay',
          org_id: fixedId('org', 'codonic'),
          organization: 'Codonic',
          before: {
            key: 'solo',
            name: 'Solo',
            per: 'month',
            prices: [{ amount_cents: 4900, currency: 'USD', per: 'month', tax: null }],
          },
          after: {
            key: 'team',
            name: 'Team',
            per: 'month',
            prices: [{ amount_cents: 14900, currency: 'USD', per: 'month', tax: 'added' }],
          },
          limits: [{ key: 'products', name: 'Products', unit: 'count', before: 1, after: 5 }],
          what: 'The plan goes from Solo to Team.',
        },
      }),
    );
    const payload = page.getByTestId('payload').textContent;
    expect(payload).toContain('The plan goes from Solo to Team.');
    expect(payload).toContain('$149.00 a month (plus tax)');
    expect(payload).toContain('After your yes, you pay for it on the payment page.');
    expect(payload).toContain('Products');
  });

  it('links to Settings billing after approving a plan change that waits to be paid', async () => {
    const request = textRequest({
      operation: 'billing.plan_change',
      payload: {
        changes: 'plan',
        does: 'pay',
        org_id: fixedId('org', 'codonic'),
        organization: 'Codonic',
        before: {
          key: 'solo',
          name: 'Solo',
          per: 'month',
          prices: [{ amount_cents: 4900, currency: 'USD', per: 'month', tax: null }],
        },
        after: {
          key: 'team',
          name: 'Team',
          per: 'month',
          prices: [{ amount_cents: 14900, currency: 'USD', per: 'month', tax: 'added' }],
        },
        limits: [{ key: 'products', name: 'Products', unit: 'count', before: 1, after: 5 }],
        what: 'The plan goes from Solo to Team.',
      },
    });
    const drawn = await withRequest(request, {
      'approval.give': ok(
        sample('approval.give', { approval: { ...pickListed(request), state: 'approved' } }),
      ),
    });
    expect(page.queryByTestId('pay-in-settings')).toBeNull();
    await drawn.user.click(page.getByTestId('approve-now'));
    await drawn.settle();
    expect(page.getByRole('link', { name: 'Pay for it in Settings' }).getAttribute('href')).toBe(
      '/settings?section=billing',
    );
  });

  it('shows a plan end with at_once warning, localized experiment element, deletion kind, and formatted mailbox counts', async () => {
    const drawn = await withRequest(
      textRequest({
        operation: 'billing.cancel',
        mailbox_id: mailbox,
        payload: {
          changes: 'end',
          org_id: fixedId('org', 'codonic'),
          organization: 'Codonic',
          before: {
            key: 'team',
            name: 'Team',
            per: 'month',
            prices: [{ amount_cents: 14900, currency: 'USD', per: 'month', tax: 'included' }],
          },
          after: null,
          ends_on: null,
          at_once: true,
          what: 'The Team plan ends.',
        },
      }),
      {
        'outreach.mailbox_get': ok(
          sample('outreach.mailbox_get', {
            id: mailbox,
            address: 'dana@codonic.example',
            state: 'sending',
            sending_hours: sequencePayload.sending_hours,
            last_28_days: {
              sent: 1234,
              hard_bounces: 2,
              complaints: 0,
              hard_bounce_percent: 0.2,
              unsubscribes: 0,
              replies: 0,
            },
          }),
        ),
      },
    );
    expect(page.getByTestId('payload').textContent).toContain('$149.00 a month (tax included)');
    expect(page.getByTestId('payload').textContent).toContain(
      'The last bill is not paid, so it ends at once.',
    );
    expect(text()).toContain('1,234 sent');
    drawn.unmount();
    const deletion = await withRequest(
      textRequest({
        operation: 'org.data_delete',
        payload: {
          deletes: 'data_class',
          org_id: fixedId('org', 'codonic'),
          organization: 'Codonic',
          data_class: 'recordings',
          what: 'Delete all recordings.',
          counts: [{ kind: 'recordings', row_count: 12, size_bytes: 2_500_000 }],
        },
      }),
    );
    expect(page.getByTestId('payload').textContent).toContain('Browser recordings');
    deletion.unmount();
    await withRequest(
      textRequest({
        operation: 'store.experiment_start',
        payload: {
          experiment_id: fixedId('exp', 'one'),
          product_id: product,
          store: 'google_play',
          store_item_id: 'com.codonic.app',
          source_id: null,
          locale: 'en-US',
          element: 'description',
          route: 'browser',
          connection_id: null,
          account: { id: account, handle: 'codonic' },
          field: 'short_description',
          current_text: 'Old description',
          variant: { name: 'Variant B', text: 'New description', app_icon_name: null, assets: [] },
          share_percent: 50,
          size_that_matters: '5 more installs of 100',
          confidence_level: 90,
          start_on: null,
          days: { read_after: 14, most: 42 },
        },
      }),
    );
    expect(page.getByTestId('payload').textContent).toContain('Description');
  });

  it('shows what no contract describes whole, as it is stored', async () => {
    await withRequest(
      textRequest({ operation: 'browser.act', payload: { address: 'https://form.example' } }),
    );
    expect(page.getByTestId('payload').textContent).toContain('This is all of it, as it is stored');
    expect(page.getByTestId('payload').textContent).toContain('https://form.example');
  });

  it('is one column on a phone, with the same parts', async () => {
    await renderScreen('ApprovalDetail', { params: { approval }, answers, person: 'member', width: 'phone' });
    for (const anchor of ['why', 'fingerprint', 'payload', 'check-1', 'changes', 'approve'])
      expect(page.getByTestId(anchor)).not.toBeNull();
  });

  it('says what keeps a sequence from leaving, the first of a long list and then all of it', async () => {
    const drawn = await draw();
    const problems = page.getByTestId('problems');
    expect(problems.textContent).toContain('4 things keep it from leaving');
    expect(problems.textContent).toContain('Showing 3 of 4');
    expect(problems.textContent).not.toContain('Email 1 to Four');
    await drawn.user.click(page.getByTestId('all-problems'));
    expect(problems.textContent).toContain('Email 1 to Four: the line is missing.');
    expect(page.queryByTestId('all-problems')).toBeNull();
  });
});

describe('approve', () => {
  const answer = needsConfirm('The sequence starts. The first emails leave on Wed 13 Jan.');

  it('asks first, sends nothing before the yes, and sends the hash that was shown', async () => {
    const drawn = await draw({ 'approval.give': answer });
    expect(page.getByTestId('approve').textContent).toBe('Approve only this one');
    await press(drawn, 'approve');
    expect(drawn.api.callsOf('approval.give').map(({ confirm }) => confirm)).toEqual([false]);
    expect(page.getByTestId('confirm').textContent).toContain('The first emails leave on Wed 13 Jan.');
    drawn.api.answer({
      'approval.give': ok(
        sample('approval.give', { approval: { ...pickListed(base()), state: 'approved' } }),
      ),
      'approval.get': ok(
        base({ state: 'approved', decided: { by: dana, at, channel: 'app', note: null }, may_approve: null }),
      ),
    });
    await press(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('approval.give').at(-1)).toMatchObject({
      input: { approval_id: approval, fingerprint: hash },
      confirm: true,
    });
    expect(text()).toContain('Approved.');
    expect(page.queryByTestId('approve')).toBeNull();
    expect(page.getByTestId('ended').textContent).toContain('Dana Reyes');
  });

  it('says plainly why it was refused', async () => {
    const drawn = await draw({ 'approval.give': refused('state', 'It is no longer what the page showed.') });
    await press(drawn, 'approve');
    expect(text()).toContain('It is no longer what the page showed.');
  });

  it('is off, with the reason, for a person whom the rule leaves out', async () => {
    await withRequest(base({ may_approve: { allowed: false, why: 'Only an admin may approve here.' } }));
    expect(page.getByTestId('approve').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('Only an admin may approve here.').length).toBeGreaterThan(0);
  });
});

/** An answer of an act holds the row of a list, without what one request has beside it. */
function pickListed({
  payload: _payload,
  check_results: _checks,
  position: _position,
  after_yes: _after,
  if_nobody: _nobody,
  answer: _answer,
  approver: _approver,
  ...listed
}: Request) {
  return listed;
}

describe('send back and withdraw', () => {
  it('sends the note, and only once there is one', async () => {
    const drawn = await draw({
      'approval.send_back': ok({
        ...pickListed(base()),
        state: 'sent_back',
        decision_note: 'Name the price.',
      }),
    });
    expect(page.getByTestId('send-back').getAttribute('aria-disabled')).toBe('true');
    await type(drawn, 'send-back-note', 'Name the price.');
    await press(drawn, 'send-back');
    expect(drawn.api.callsOf('approval.send_back')[0]?.input).toEqual({
      approval_id: approval,
      note: 'Name the price.',
    });
  });

  it('keeps a note that is being written when the request is read again', async () => {
    const drawn = await draw();
    await type(drawn, 'send-back-note', 'Half a');
    const before = drawn.api.callsOf('approval.get').length;
    await drawn.event('approval.approved', { kind: 'approval', id: approval });
    expect(drawn.api.callsOf('approval.get').length).toBeGreaterThan(before);
    expect((page.getByTestId('send-back-note') as HTMLTextAreaElement).value).toBe('Half a');
  });

  it('withdraws, and goes to the list', async () => {
    const drawn = await draw({ 'approval.cancel': ok({ ...pickListed(base()), state: 'cancelled' }) });
    await press(drawn, 'withdraw');
    expect(drawn.api.callsOf('approval.cancel')[0]?.input).toEqual({ approval_id: approval });
    expect(drawn.address()).toBe('/approvals');
  });

  it('says that there was no answer, and keeps the buttons', async () => {
    const drawn = await draw({ 'approval.cancel': broken });
    await press(drawn, 'withdraw');
    expect(page.getByTestId('approve')).not.toBeNull();
    expect(drawn.address()).not.toBe('/approvals');
  });
});

describe('a standing approval for requests like this', () => {
  it('shows the proposed one with its caps, and opens it with this request', async () => {
    await draw();
    const note = page.getByTestId('proposed-standing');
    expect(note.textContent).toContain('First emails to studios from Dana.');
    expect(note.textContent).toContain('At most 12 a day');
    expect(note.textContent).toContain('Up to $20');
    const href = page.getByTestId('open-standing').getAttribute('href') ?? '';
    expect(href).toContain(standing);
    expect(href).toContain(approval);
  });

  it('proposes one from what the request names, accepts decimal budgets, and opens it', async () => {
    const drawn = await withRequest(textRequest(), {
      'standing.propose': ok(
        sample('standing.propose', {
          standing_approval: record(standingApprovalSchema, { id: standing }),
          is_new: true,
        }),
      ),
    });
    await press(drawn, 'offer-propose');
    expect(page.getByTestId('propose-standing').getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(page.getByTestId('cap-week'), { target: { value: '3' } });
    fireEvent.change(page.getByTestId('standing-budget'), { target: { value: '12.50' } });
    await type(drawn, 'standing-reason', 'The same post goes out each week');
    await press(drawn, 'propose-standing');
    expect(drawn.api.callsOf('standing.propose')[0]?.input).toMatchObject({
      product_id: product,
      kind: 'post_api',
      route: 'api',
      account_id: account,
      scope: { text_kinds: ['post'], campaign_id: null },
      caps: { per_day: null, per_week: 3 },
      budget_cents: 1250,
      reason: 'The same post goes out each week',
    });
    expect(drawn.address()).toContain(`/standing/${standing}`);
  });

  it('shows caps errors on both daily and weekly cap fields', async () => {
    const drawn = await withRequest(textRequest(), {
      'standing.propose': refused('invalid', 'Give at least one cap.', { field: 'caps' }),
    });
    await press(drawn, 'offer-propose');
    fireEvent.change(page.getByTestId('cap-week'), { target: { value: '3' } });
    fireEvent.change(page.getByTestId('standing-budget'), { target: { value: '12.50' } });
    await type(drawn, 'standing-reason', 'The same post goes out each week');
    await press(drawn, 'propose-standing');
    expect(page.getAllByText('Give at least one cap.')).toHaveLength(2);
  });

  it('hides internal chapter citations for never_standing requests', async () => {
    await withRequest(
      textRequest({
        waits: {
          because: 'never_standing',
          says: 'This kind of item is never covered by a standing approval',
          check: null,
          breakpoint: null,
          held_under: null,
        },
      }),
    );
    expect(page.getByTestId('why').textContent).not.toContain('28 §2.2');
    expect(page.getByTestId('why').textContent).toContain('This kind always asks for a yes of its own.');
  });

  it('offers none for what always needs a yes', async () => {
    await withRequest(textRequest({ standing_kind: null }));
    expect(page.queryByTestId('offer-standing')).toBeNull();
  });
});

describe('once it is decided', () => {
  const ended = (change: Partial<Request>) =>
    withRequest(textRequest({ may_approve: null, waits: null, ...change }));

  it('was sent back: the note, and asking again with the newer version', async () => {
    const next = fixedId('approval', 'next');
    const drawn = await withRequest(
      textRequest({
        state: 'sent_back',
        waits: null,
        may_approve: null,
        decision_note: 'Too long.',
        newer_version: { id: newer, version: 2 },
        decided: { by: dana, at, channel: 'phone', note: null },
      }),
      { 'approval.request': waits(next) },
    );
    expect(page.getByTestId('ended').textContent).toContain('Too long.');
    expect(page.getByTestId('ended').textContent).toContain('on the phone');
    expect(page.getByTestId('ask-again').textContent).toBe('Ask again with version 2');
    await press(drawn, 'ask-again');
    expect(drawn.api.callsOf('approval.request')[0]?.input).toEqual({ draft_version_id: newer });
    expect(page.getByTestId('waits')).not.toBeNull();
  });

  it('asks again for a sequence and for a note by their own operations', async () => {
    const drawn = await withRequest(
      base({ state: 'expired', waits: null, may_approve: null, expired_at: at }),
      { 'outreach.sequence_start': waits(fixedId('approval', 'next')) },
    );
    await press(drawn, 'ask-again');
    expect(drawn.api.callsOf('outreach.sequence_start')[0]?.input).toEqual({ sequence_id: sequence });
    drawn.unmount();
    const note = await withRequest(
      base({
        operation: 'outreach.note_send',
        state: 'expired',
        waits: null,
        may_approve: null,
        newer_version: null,
        payload: {
          draft_version_id: version,
          mailbox: sequencePayload.mailbox,
          person: { id: maya, name: 'Maya Alon' },
          lead,
          to: 'maya@alon.example',
          subject: 'A question',
          body: 'Hello Maya.',
          thread_id: null,
        },
      }),
      { 'outreach.note_send': waits(fixedId('approval', 'next')) },
    );
    expect(page.getByTestId('payload').textContent).toContain('Maya Alon <maya@alon.example>');
    await press(note, 'ask-again');
    expect(note.api.callsOf('outreach.note_send')[0]?.input).toEqual({ draft_version_id: version });
  });

  it('is approved and has not left: when it leaves, and Stop', async () => {
    const drawn = await withRequest(
      textRequest({
        state: 'approved',
        waits: null,
        may_approve: null,
        leaves_at: '2027-01-12T14:20:00.000Z',
      }),
      { 'approval.cancel': ok({ ...pickListed(textRequest()), state: 'cancelled' }) },
    );
    expect(page.getByTestId('ended').textContent).toContain('Approved, and not out yet');
    await press(drawn, 'stop');
    expect(drawn.api.callsOf('approval.cancel')[0]?.input).toEqual({ approval_id: approval });
  });

  it('went out under a standing approval: under which one', async () => {
    await ended({
      state: 'used',
      used_at: at,
      standing_approval: { id: standing, kind: 'post_api', sentence: 'Weekly posts in r/webdev.' },
      placement: {
        id: fixedId('placement', 'one'),
        state: 'live',
        url: 'https://reddit.example/post',
        posted_at: at,
        seen_live_at: '2027-01-12T07:45:00.000Z',
        last_checked_at: null,
        removed: null,
      },
    });
    expect(page.getByTestId('placement').textContent).toContain('Seen live Tue 12 Jan, 07:45');
    expect(page.getByTestId('went-out')).not.toBeNull();
    expect(page.getByText('Weekly posts in r/webdev.').getAttribute('href')).toContain(standing);
    expect(page.getByTestId('placement').textContent).toContain('https://reddit.example/post');
  });

  it('was withdrawn: why, and the request that took its place', async () => {
    const next = fixedId('approval', 'next');
    await ended({
      state: 'cancelled',
      cancelled: { at, by: null, reason: 'A newer version was asked for', replaced_by_id: next },
    });
    expect(page.getByTestId('ended').textContent).toContain('A newer version was asked for');
    expect(page.getByText('Open the request that took its place').getAttribute('href')).toContain(next);
  });

  it('was closed because a standing approval let the item go: under which one, and no way to ask again', async () => {
    const born = fixedId('approval', 'born');
    const closed = textRequest({
      state: 'cancelled',
      waits: null,
      may_approve: null,
      cancelled: { at, by: null, reason: 'Released under a standing approval', replaced_by_id: born },
    });
    const released = textRequest({
      id: born,
      kind: 'standing',
      state: 'used',
      used_at: at,
      waits: null,
      may_approve: null,
      standing_approval: { id: standing, kind: 'post_api', sentence: 'Weekly posts in r/webdev.' },
    });
    const drawn = await draw({
      'approval.get': ({ approval_id }) => ok(approval_id === born ? released : closed),
    });
    const ended = page.getByTestId('ended');
    expect(ended.textContent).toContain('It went out under a standing approval');
    expect(within(ended).getByText('Weekly posts in r/webdev.').getAttribute('href')).toContain(standing);
    expect(within(ended).getByText('Open what took its place').getAttribute('href')).toContain(born);
    expect(page.queryByTestId('ask-again')).toBeNull();
    drawn.unmount();
    await draw({
      'approval.get': ({ approval_id }) =>
        ok(approval_id === born ? { ...released, state: 'approved', used_at: null } : closed),
    });
    expect(page.getByTestId('ended').textContent).toContain('It goes out under a standing approval');
  });

  it('is void: that nothing was sent, and what differed', async () => {
    await ended({ state: 'void', voided: { at, detail: { field: 'subject' } } });
    expect(page.getByTestId('ended').textContent).toContain('Nothing was sent.');
    expect(page.getByTestId('differed').textContent).toContain('subject');
  });
});

describe('the states of the page', () => {
  it('is loading', async () => {
    await draw({ 'approval.get': stuck });
    expect(page.getByRole('heading', { level: 1 })).not.toBeNull();
    expect(page.queryByTestId('payload')).toBeNull();
  });

  it('is not there', async () => {
    await draw({ 'approval.get': refused('not_found', 'There is no such request.') });
    expect(text()).toContain('There is no such request.');
  });

  it('could not be refreshed: the last reading stays', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'approval.get': broken });
    await drawn.event('approval.approved', { kind: 'approval', id: approval });
    expect(page.getByTestId('not-refreshed')).not.toBeNull();
    expect(page.getByTestId('payload')).not.toBeNull();
  });

  it('is offline: it can be read, and nothing can be decided', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'approval.get': away });
    drawn.api.isAway = true;
    drawn.platform.setOnline(false);
    await drawn.event('approval.approved', { kind: 'approval', id: approval });
    expect(page.getByTestId('payload')).not.toBeNull();
    expect(page.getByTestId('approve').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('approve-now').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('withdraw').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('send-back').getAttribute('aria-disabled')).toBe('true');
  });

  it('says where a value is withheld, and shows the rest', async () => {
    await draw({ 'run.get': refused('never', 'This is not for this login.') });
    expect(text()).toContain('This is not for this login.');
    expect(page.getByTestId('payload')).not.toBeNull();
  });
});
