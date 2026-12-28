import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { planChangeSchema, planEndSchema } from '@superseo/api-contract/ops/main/billing';
import { draftCheckSchema, draftVersionSchema } from '@superseo/api-contract/ops/main/draft';
import { dataDeletionSchema, organizationDeletionSchema } from '@superseo/api-contract/ops/main/org';
import { promptSetPayloadSchema } from '@superseo/api-contract/ops/main/sample';
import {
  experimentStartPayloadSchema,
  experimentStopPayloadSchema,
} from '@superseo/api-contract/ops/main/store';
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
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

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

const second = fixedId('approval', 'second');
const listOf = (ids: string[]) =>
  ok({
    items: ids.map((id) => record(approvalSchema, { id, title: `Request ${id}`, state: 'pending' })),
    next_cursor: null,
    summary: null,
    approver: { rule: 'any_member' as const, members: [] },
  });

const answers: Answers<'main'> = {
  'approval.get': ok(base()),
  'product.list': ok(sample('product.list', { next_cursor: null })),
  'approval.list': listOf([approval, second]),
  'queue.get': ok(sample('queue.get', {})),
  'draft.get': ok(
    sample('draft.get', {
      id: draft,
      versions: [
        record(draftVersionSchema, {
          id: newer,
          version: 2,
          author_kind: 'person',
          author: dana,
          check_state: 'flagged',
        }),
      ],
    }),
  ),
};

type Drawn = Awaited<ReturnType<typeof renderScreen<'PhoneApproval'>>>;
interface How {
  params?: { approval?: string; walk?: 'queue' | 'approvals' };
  onPhone?: boolean;
  person?: 'viewer' | 'member';
}
const draw = (
  change: Answers<'main'> = {},
  { params = { approval }, onPhone = true, person = 'member' }: How = {},
) => renderScreen('PhoneApproval', { params, answers: { ...answers, ...change }, person, onPhone });
const withRequest = (request: Request, change: Answers<'main'> = {}) =>
  draw({ 'approval.get': ok(request), ...change });
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const said = (anchor: string) => page.getByTestId(anchor).textContent ?? '';
const all = () => document.body.textContent ?? '';

/** An answer of an act holds the row of a list, without what one request has beside it. */
function listed({
  payload: _payload,
  check_results: _checks,
  position: _position,
  after_yes: _after,
  if_nobody: _nobody,
  answer: _answer,
  approver: _approver,
  ...row
}: Request) {
  return row;
}
const given = (change: Partial<DataOf<'main', 'approval.give'>['starts']> = {}) =>
  ok({
    ...sample('approval.give', { approval: { ...listed(base()), state: 'approved' } }),
    starts: {
      ...sample('approval.give', {}).starts,
      says: 'The sequence starts.',
      leaves_at: '2027-01-13T07:00:00.000Z',
      paused: null,
      ...change,
    },
  });

conformsToList('PhoneApproval', { params: { approval }, answers });

describe('what the page shows', () => {
  it('says which of how many it is, who asked, whose it is and why it waits', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Approval 1 of 4');
    expect(all()).toContain('Asked by Outreach');
    expect(all()).toContain('MrFix · Studios in winter');
    expect(page.getByRole('heading', { level: 2, name: /Studios with no English page/ })).not.toBeNull();
    expect(said('why')).toContain('No standing approval covers first emails yet.');
    expect(said('why')).toContain('Thirty studios fit.');
  });

  it('names the kind, the mailbox, the caps and when it expires', async () => {
    await draw();
    const about = said('about');
    expect(about).toContain('An email sequence');
    expect(about).toContain('dana@codonic.example');
    expect(about).toContain('12 emails a day at most');
    expect(about).toContain('09:00 to 16:00');
    expect(about).toContain('Expires');
  });

  it('shows the first email in full, and folds the rest without cutting it', async () => {
    const drawn = await draw();
    expect(said('payload')).toContain('Step 1 of 2 · day 0');
    expect(said('payload')).toContain('Hello Maya, one question.');
    expect(said('payload')).not.toContain('Did this reach you, Maya?');
    await press(drawn, 'open-rest');
    expect(said('payload')).toContain('Did this reach you, Maya?');
    expect(said('payload')).toContain('Step 2 of 2 · day 4');
    expect(said('payload')).toContain(optOut);
    expect(said('stop-rules')).toContain('Two hard bounces stop all of them');
  });

  it('goes through the people, and lists all of them with their public page', async () => {
    const drawn = await draw();
    await press(drawn, 'next-person');
    expect(said('payload')).toContain('Hello Noam, one question.');
    await press(drawn, 'previous-person');
    expect(said('payload')).toContain('Hello Maya, one question.');
    await press(drawn, 'people');
    expect(said(`recipient-${maya}`)).toContain('https://alon.example/book');
    expect(said(`recipient-${noam}`)).toContain('No fact of their own is used.');
    await press(drawn, `read-${noam}`);
    expect(said('payload')).toContain('Hello Noam, one question.');
  });

  it('says what the fingerprint binds', async () => {
    await draw();
    expect(said('fingerprint')).toContain('5f1d 0c7a 9b3e');
    expect(said('fingerprint')).toContain('Binds these texts, these 2 people and these caps.');
  });

  it('shows the checks with their number, an accepted flag and the second reader', async () => {
    await draw();
    expect(said('checks')).toContain('8 of 8 passed');
    expect(said('check-1')).toContain('Facts');
    expect(said('check-2')).toContain('The moderators said yes');
    expect(said('second-reader')).toContain('The second reader agreed');
    expect(within(page.getByTestId('checks')).getByText('Open the draft').getAttribute('href')).toBe(
      `/drafts/${draft}`,
    );
  });

  it('names the checks and no more where all of them passed', async () => {
    await withRequest(base({ check_results: [check(1, 'Text tier'), check(2, 'Fact sheet')] }));
    for (const [number, name] of [
      [1, 'Text tier'],
      [2, 'Fact sheet'],
    ]) {
      const row = page.getByTestId(`check-${number}`);
      expect(row.textContent).toContain(name);
      expect(within(row).getByRole('img').getAttribute('aria-label')).toBe('Passed');
    }
  });

  it('names the newer version, who wrote it and what its checks said', async () => {
    const drawn = await draw();
    const about = said('newer-version');
    expect(about).toContain('The draft has moved on to version 2');
    expect(about).toContain('This request stays bound to version 1.');
    expect(about).toContain('Dana Reyes');
    expect(about).toContain('A check flagged it');
    expect(drawn.api.callsOf('draft.get')[0]?.input).toEqual({ draft_id: draft });
  });

  it('says what follows a yes and no answer, and that a pause holds only the send', async () => {
    await draw();
    expect(said('next')).toContain('The first emails leave on Wednesday.');
    expect(said('next')).toContain('It expires. Nothing is sent.');
    expect(said('paused')).toContain('All outbound work is paused.');
    expect(page.getByTestId('approve').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('shows the whole text of a post, with its tracked link and its place', async () => {
    const drawn = await withRequest(textRequest());
    expect(said('payload')).toContain('We read forty of them. Here is what we found.');
    expect(said('payload')).toContain('https://go.example/x1');
    expect(said('about')).toContain('A post');
    expect(page.getByTestId('approve').textContent).toBe('Approve');
    expect(drawn.api.callsOf('draft.get')).toEqual([]);
  });

  it('shows files before and after, and every field of a form', async () => {
    const request = textRequest();
    const drawn = await withRequest({
      ...request,
      payload: {
        ...request.payload,
        text: null,
        fields: { tagline: 'Bookings without calls' },
        change_set: [{ path: 'docs/a.md', before: 'old line', after: 'new line' }],
      },
    });
    await press(drawn, 'open-files');
    await press(drawn, 'open-fields');
    for (const part of ['docs/a.md', 'old line', 'new line', 'Bookings without calls'])
      expect(said('payload')).toContain(part);
  });

  it('shows what no contract describes whole, as it is stored', async () => {
    await withRequest(
      textRequest({ operation: 'browser.act', payload: { address: 'https://form.example' } }),
    );
    expect(all()).toContain('https://form.example');
    expect(all()).toContain('browser.act');
    expect(page.getByTestId('fingerprint')).not.toBeNull();
  });

  it('names the standing approval that held it back', async () => {
    await withRequest(
      base({
        waits: {
          because: 'check',
          says: 'It names a rival.',
          check: null,
          breakpoint: null,
          held_under: { id: standing, kind: 'email_first', sentence: 'First emails to studios.' },
        },
      }),
    );
    expect(said('why')).toContain('Held for you');
    expect(said('why')).toContain('It names a rival.');
    expect(within(page.getByTestId('why')).getByText('First emails to studios.').closest('a')).not.toBeNull();
  });

  it('shows the short weekday names for sending hours', async () => {
    await draw();
    expect(said('about')).toContain('Mon, Tue, Wed and Thu');
  });
});

describe('non-text and non-sequence payloads', () => {
  const org = fixedId('org', 'codonic');
  const promptId = fixedId('prompt', 'one');
  const experimentId = fixedId('experiment', 'icon');
  const sourceId = fixedId('source', 'play');

  it('shows billing.plan_change with prices, tax notes, and limits', async () => {
    const payload = planChangeSchema.parse({
      changes: 'plan',
      does: 'pay',
      org_id: org,
      organization: 'Codonic',
      before: {
        key: 'solo',
        name: 'Solo',
        per: null,
        prices: [],
      },
      after: {
        key: 'team',
        name: 'Team',
        per: 'month',
        prices: [
          { amount_cents: 14900, currency: 'USD', per: 'month', tax: 'added' },
          { amount_cents: 149000, currency: 'EUR', per: 'year', tax: 'included' },
        ],
      },
      limits: [
        { key: 'products', name: 'Products', unit: 'count', before: 1, after: 5 },
        { key: 'files_kept', name: 'Files kept', unit: 'bytes', before: 1_000_000_000, after: null },
        { key: 'model_spend_day', name: 'Daily spend', unit: 'micros', before: 5_000_000, after: 25_000_000 },
      ],
      what: 'Move to Team',
    });
    await withRequest(
      base({
        operation: 'billing.plan_change',
        title: 'Move to Team',
        payload,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    const shown = said('payload');
    expect(shown).toContain('Move to Team');
    expect(shown).toContain('For Codonic');
    expect(shown).toContain('By agreement');
    expect(shown).toContain('$149.00 a month plus tax');
    expect(shown).toContain('€1,490.00 a year, tax included');
    expect(shown).toContain('After your yes, you pay for it on the payment page.');
    expect(shown).toContain('No limit');
    expect(shown).toContain('1 GB');
    expect(shown).toContain('$25.00');
  });

  it('shows billing.cancel with prices and end date', async () => {
    const payload = planEndSchema.parse({
      changes: 'end',
      org_id: org,
      organization: 'Codonic',
      before: {
        key: 'team',
        name: 'Team',
        per: 'month',
        prices: [{ amount_cents: 14900, currency: 'USD', per: 'month', tax: null }],
      },
      after: null,
      ends_on: '2027-02-01',
      at_once: false,
      what: 'End Team plan',
    });
    await withRequest(
      base({
        operation: 'billing.cancel',
        title: 'End Team plan',
        payload,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    const shown = said('payload');
    expect(shown).toContain('End Team plan');
    expect(shown).toContain('$149.00 a month');
    expect(shown).toContain('1 Feb 2027');
  });

  it('shows the at_once warning on billing.cancel when unpaid', async () => {
    const payload = planEndSchema.parse({
      changes: 'end',
      org_id: org,
      organization: 'Codonic',
      before: {
        key: 'team',
        name: 'Team',
        per: 'month',
        prices: [{ amount_cents: 14900, currency: 'USD', per: 'month', tax: null }],
      },
      after: null,
      ends_on: null,
      at_once: true,
      what: 'End Team plan',
    });
    await withRequest(
      base({
        operation: 'billing.cancel',
        title: 'End Team plan',
        payload,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    const shown = said('payload');
    expect(shown).toContain('At once');
    expect(shown).toContain('The last bill is not paid, so it ends at once.');
  });

  it('shows org.data_delete and org.delete with localized record kinds', async () => {
    const dataDelete = dataDeletionSchema.parse({
      deletes: 'data_class',
      org_id: org,
      organization: 'Codonic',
      data_class: 'raw_files',
      what: 'Delete raw collector files',
      counts: [
        { kind: 'raw_files', row_count: 14, size_bytes: 2_500_000 },
        { kind: 'metric_values', row_count: 42, size_bytes: null },
      ],
    });
    const first = await withRequest(
      base({
        operation: 'org.data_delete',
        title: 'Delete raw files',
        payload: dataDelete,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    expect(said('payload')).toContain('Raw collector files');
    expect(said('payload')).toContain('Metric values');
    expect(said('payload')).not.toContain('raw_files');
    expect(said('payload')).toContain('2.5 MB');
    expect(said('payload')).toContain('None');
    expect(said('payload')).toContain('This cannot be undone.');
    first.unmount();

    const orgDelete = organizationDeletionSchema.parse({
      deletes: 'organization',
      org_id: org,
      organization: 'Codonic',
      what: 'Delete Codonic',
      counts: [{ kind: 'chat_threads', row_count: 3, size_bytes: null }],
    });
    await withRequest(
      base({
        operation: 'org.delete',
        title: 'Delete Codonic',
        payload: orgDelete,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    expect(said('payload')).toContain('Chat threads');
    expect(said('payload')).not.toContain('chat_threads');
  });

  it('shows sample.set_release with engines, changes, and prompts', async () => {
    const payload = promptSetPayloadSchema.parse({
      prompt_set_id: fixedId('prompt_set', 'v2'),
      product_id: product,
      version: 2,
      setting: { country: 'US', language: 'en' },
      prompts: [{ id: promptId, text: 'Best booking tool for studios?', runs: 3 }],
      engines: [
        { engine: 'chatgpt', interface: 'consumer', accounts: [{ id: account, handle: 'codonic' }] },
        { engine: 'perplexity', interface: 'api', accounts: [] },
      ],
      runs_per_round: 6,
      pacing: { conversations_per_account_per_hour: 1, hours_between_runs_of_a_prompt: 6 },
      ends_on: '2027-03-01',
      changes_from: {
        version: 1,
        added: ['Best booking tool for studios?'],
        retired: ['Old studio question'],
        ends_on: '2027-02-01',
      },
    });
    await withRequest(
      base({
        operation: 'sample.set_release',
        title: 'Release prompt set v2',
        payload,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    const shown = said('payload');
    expect(shown).toContain('chatgpt, signed in as codonic');
    expect(shown).toContain('perplexity');
    expect(shown).toContain('Against version 1');
    expect(shown).toContain('Best booking tool for studios?');
    expect(shown).toContain('Old studio question');
    expect(shown).toContain('asked 3 times');
  });

  it('shows store.experiment_start and store.experiment_stop with localized element names', async () => {
    const startPayload = experimentStartPayloadSchema.parse({
      experiment_id: experimentId,
      product_id: product,
      store: 'app_store',
      store_item_id: '123456',
      source_id: sourceId,
      locale: 'en-US',
      element: 'screenshots',
      route: 'api',
      connection_id: fixedId('connection', 'apple'),
      account: null,
      field: null,
      current_text: 'Old description',
      variant: {
        name: 'Variant B',
        text: 'New description',
        app_icon_name: 'AppIconAlt',
        assets: [
          {
            id: fixedId('asset', 'shot'),
            kind: 'screenshot',
            name: 'Shot 1',
            place: 1,
            file_id: null,
            video_url: null,
          },
        ],
      },
      share_percent: 50,
      size_that_matters: '5 more installs of 100',
      confidence_level: 90,
      start_on: '2027-01-20',
      days: { read_after: 14, most: 42 },
    });
    const first = await withRequest(
      base({
        operation: 'store.experiment_start',
        title: 'Start screenshot test',
        payload: startPayload,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    const startShown = said('payload');
    expect(startShown).toContain('Screenshots');
    expect(startShown).not.toContain('screenshots');
    expect(startShown).toContain('Variant B');
    expect(startShown).toContain('50%');
    expect(startShown).toContain('Read after 14 days, ended after 42');
    expect(startShown).toContain('AppIconAlt');
    expect(startShown).toContain('Shot 1');
    expect(startShown).toContain('Old description');
    expect(startShown).toContain('New description');
    first.unmount();

    const stopPayload = experimentStopPayloadSchema.parse({
      experiment_id: experimentId,
      product_id: product,
      store: 'app_store',
      store_item_id: '123456',
      source_id: sourceId,
      locale: 'en-US',
      element: 'icon',
      route: 'api',
      connection_id: fixedId('connection', 'apple'),
      account: null,
      variant_name: 'Variant B',
      started_on: null,
    });
    await withRequest(
      base({
        operation: 'store.experiment_stop',
        title: 'Stop icon test',
        payload: stopPayload,
        draft_id: null,
        newer_version: null,
        check_results: [],
        second_reader: null,
      }),
    );
    const stopShown = said('payload');
    expect(stopShown).toContain('Icon');
    expect(stopShown).toContain('Still in review');
    expect(stopShown).toContain('Every visitor sees the listing as it was again.');
  });
});

describe('approve', () => {
  it('asks for the unlock of the phone, and sends the hash that was shown', async () => {
    const drawn = await draw({
      'approval.give': given(),
    });
    expect(all()).toContain('Approving asks for your phone’s own unlock first.');
    drawn.api.answer({
      'approval.get': ok(
        base({
          state: 'approved',
          decided: { by: dana, at, channel: 'phone', note: null },
          may_approve: null,
        }),
      ),
    });
    await press(drawn, 'approve');
    expect(drawn.platform.seen.asked_to_unlock.length).toBe(1);
    expect(drawn.api.callsOf('approval.give').at(-1)).toMatchObject({
      input: { approval_id: approval, fingerprint: hash },
      confirm: true,
    });
    expect(said('approved')).toContain('The sequence starts.');
    expect(said('approved')).toContain('It leaves');
    expect(page.queryByTestId('approve')).toBeNull();
    expect(said('ended')).toContain('Dana Reyes');
  });

  it('sends no yes when the phone was not unlocked', async () => {
    const drawn = await draw({ 'approval.give': needsConfirm('The sequence starts.') });
    drawn.platform.setUnlock('no');
    await press(drawn, 'approve');
    expect(drawn.api.callsOf('approval.give').filter(({ confirm }) => confirm)).toEqual([]);
    expect(page.queryByTestId('approved')).toBeNull();
  });

  it('asks in a browser at the narrow width, and sends nothing before the yes', async () => {
    const drawn = await draw(
      { 'approval.give': needsConfirm('The first emails leave on Wed 13 Jan.') },
      { onPhone: false },
    );
    expect(all()).not.toContain('Approving asks for your phone’s own unlock first.');
    await press(drawn, 'approve');
    expect(drawn.api.callsOf('approval.give').map(({ confirm }) => confirm)).toEqual([false]);
    expect(said('confirm')).toContain('The first emails leave on Wed 13 Jan.');
    drawn.api.answer({ 'approval.give': given({ paused: 'All outbound work is paused.' }) });
    await press(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('approval.give').at(-1)?.confirm).toBe(true);
    expect(said('approved')).toContain('All outbound work is paused.');
  });

  it('goes on to the next of the list it came from', async () => {
    const drawn = await draw({ 'approval.give': given() }, { params: { approval, walk: 'approvals' } });
    drawn.api.answer({
      'approval.get': ok(base({ state: 'approved', may_approve: null })),
      'approval.list': listOf([second]),
    });
    await press(drawn, 'approve');
    const links = [...document.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    expect(links).toContain(`/approvals/${second}?walk=approvals`);
  });

  it('says plainly why it was refused, and keeps the button', async () => {
    const drawn = await draw({ 'approval.give': refused('state', 'It is no longer what the page showed.') });
    await press(drawn, 'approve');
    expect(all()).toContain('It is no longer what the page showed.');
    expect(page.getByTestId('approve')).not.toBeNull();
  });

  it('reads the request again when it is no longer what the page showed', async () => {
    const drawn = await draw(
      {
        'approval.get': ok(textRequest()),
        'approval.give': refused('state', 'The page showed another text.'),
      },
      {},
    );
    const before = drawn.api.callsOf('approval.get').length;
    const other = 'e'.repeat(64);
    drawn.api.answer({
      'approval.get': ok(textRequest({ payload_hash: other, fingerprint: 'eeee eeee eeee' })),
    });
    await press(drawn, 'approve');
    expect(drawn.api.callsOf('approval.get').length).toBeGreaterThan(before);
    expect(said('fingerprint')).toContain('eeee eeee eeee');
    expect(all()).toContain('The page showed another text.');
    await press(drawn, 'approve');
    expect(drawn.api.callsOf('approval.give').at(-1)?.input).toEqual({
      approval_id: approval,
      fingerprint: other,
    });
  });

  it('never says that it went out where no answer came', async () => {
    const drawn = await draw({ 'approval.give': broken });
    await press(drawn, 'approve');
    expect(page.queryByTestId('approved')).toBeNull();
  });

  it('is off, with the reason, for a person whom the rule leaves out', async () => {
    await withRequest(base({ may_approve: { allowed: false, why: 'Only an admin may approve here.' } }));
    expect(page.getByTestId('approve').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('open-send-back').getAttribute('aria-disabled')).toBe('true');
    expect(all()).toContain('Only an admin may approve here.');
  });
});

describe('send back, and the standing approval', () => {
  it('sends the note, and only once there is one', async () => {
    const drawn = await draw({
      'approval.send_back': ok({ ...listed(base()), state: 'sent_back', decision_note: 'Name the price.' }),
    });
    await press(drawn, 'open-send-back');
    expect(page.getByTestId('send-back').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(page.getByTestId('send-back-note'), 'Name the price.');
    drawn.api.answer({
      'approval.get': ok(
        base({
          state: 'sent_back',
          decision_note: 'Name the price.',
          decided: { by: dana, at, channel: 'phone', note: null },
          may_approve: null,
        }),
      ),
    });
    await press(drawn, 'send-back');
    expect(drawn.api.callsOf('approval.send_back').map(({ input }) => input)).toEqual([
      { approval_id: approval, note: 'Name the price.' },
    ]);
    expect(said('sent-back')).toContain('Sent back.');
    expect(said('ended')).toContain('Name the price.');
  });

  it('keeps a note that is being written when the request is read again', async () => {
    const drawn = await draw();
    await press(drawn, 'open-send-back');
    await drawn.user.type(page.getByTestId('send-back-note'), 'Half a');
    const before = drawn.api.callsOf('approval.get').length;
    await drawn.event('approval.requested', { kind: 'approval', id: approval });
    expect(drawn.api.callsOf('approval.get').length).toBeGreaterThan(before);
    expect((page.getByTestId('send-back-note') as HTMLTextAreaElement).value).toBe('Half a');
  });

  it('leads to the proposed standing approval with this request, and does not give it', async () => {
    await draw();
    const href = page.getByTestId('open-standing').getAttribute('href') ?? '';
    expect(href).toContain(standing);
    expect(href).toContain(approval);
    expect(all()).toContain('First emails to studios from Dana.');
  });
});

describe('a request that has ended', () => {
  const ended = (change: Partial<Request>) =>
    withRequest(base({ may_approve: null, waits: null, ...change }));

  it('has no buttons, and says how it ended', async () => {
    await ended({ state: 'expired', expired_at: at });
    expect(said('ended')).toContain('It expired, and nothing was sent');
    for (const anchor of ['approve', 'open-send-back', 'open-standing'])
      expect(page.queryByTestId(anchor)).toBeNull();
  });

  it('names the reason of a withdrawal and the request that took its place', async () => {
    await ended({
      state: 'cancelled',
      cancelled: { at, by: null, reason: 'The conversation went stale.', replaced_by_id: second },
    });
    expect(said('ended')).toContain('The conversation went stale.');
    expect(within(page.getByTestId('ended')).getByRole('link').getAttribute('href')).toBe(
      `/approvals/${second}`,
    );
  });

  it('shows where it was posted', async () => {
    await ended({
      state: 'used',
      used_at: at,
      placement: record(approvalSchema.shape.placement.unwrap(), {
        url: 'https://bsky.app/1',
        posted_at: at,
      }),
    });
    expect(said('placement')).toContain('https://bsky.app/1');
  });

  it('says whether it was seen where it was posted, or taken down', async () => {
    const posted = (change: Partial<NonNullable<Request['placement']>>) =>
      record(approvalSchema.shape.placement.unwrap(), {
        url: 'https://bsky.app/1',
        posted_at: at,
        seen_live_at: null,
        removed: null,
        ...change,
      });
    const { unmount } = await ended({ state: 'used', used_at: at, placement: posted({}) });
    expect(said('placement')).toContain('Not seen live yet');
    unmount();
    const seen = await ended({ state: 'used', used_at: at, placement: posted({ seen_live_at: at }) });
    expect(said('placement')).toContain('Seen live Tue 12 Jan');
    seen.unmount();
    await ended({
      state: 'used',
      used_at: at,
      placement: posted({ seen_live_at: at, removed: { at, by_whom: null, reason: 'Off topic' } }),
    });
    expect(said('placement')).toContain('Taken down Tue 12 Jan, 07:40: Off topic');
  });

  it('went out by itself: it names the standing approval, and has no buttons', async () => {
    const under = { id: standing, kind: 'post_api' as const, sentence: 'Weekly posts in r/webdev.' };
    const { unmount } = await ended({
      kind: 'standing',
      state: 'used',
      used_at: at,
      decided: null,
      standing_approval: under,
    });
    expect(said('ended')).toContain('It went out under a standing approval');
    expect(page.getByTestId('went-out')).not.toBeNull();
    expect(page.getByText(under.sentence).getAttribute('href')).toContain(standing);
    for (const anchor of ['approve', 'open-send-back']) expect(page.queryByTestId(anchor)).toBeNull();
    unmount();
    // It is let go and has not left: nothing says yet that it went out.
    await ended({ kind: 'standing', state: 'approved', decided: null, standing_approval: under });
    expect(said('ended')).toContain('It goes out under a standing approval');
    expect(page.queryByTestId('went-out')).toBeNull();
    expect(page.getByText(under.sentence).getAttribute('href')).toContain(standing);
  });

  it('was closed because a standing approval let the item go', async () => {
    const born = fixedId('approval', 'born');
    const closed = base({
      state: 'cancelled',
      may_approve: null,
      waits: null,
      cancelled: { at, by: null, reason: 'Released under a standing approval', replaced_by_id: born },
    });
    const released = base({
      id: born,
      kind: 'standing',
      state: 'used',
      used_at: at,
      may_approve: null,
      waits: null,
      standing_approval: { id: standing, kind: 'post_api', sentence: 'Weekly posts in r/webdev.' },
    });
    await draw({ 'approval.get': ({ approval_id }) => ok(approval_id === born ? released : closed) });
    expect(said('ended')).toContain('It went out under a standing approval');
    expect(page.getByText('Open what took its place').getAttribute('href')).toBe(`/approvals/${born}`);
  });

  it('says that a changed request is void', async () => {
    await ended({ state: 'void', voided: { ...record(approvalSchema.shape.voided.unwrap(), {}), at } });
    expect(said('ended')).toContain('It was no longer what was approved.');
  });
});

describe('the Approvals tab', () => {
  it('goes straight to the first request that waits', async () => {
    const drawn = await draw({}, { params: {} });
    expect(drawn.address()).toBe(`/approvals/${approval}?walk=approvals`);
  });

  it('says that nothing waits, and leads back to Today', async () => {
    const drawn = await draw({ 'approval.list': listOf([]) }, { params: {} });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Nothing waits for your yes.');
    expect(page.getByTestId('to-today').getAttribute('href')).toBe('/today');
    expect(drawn.address()).toBe('/approvals');
  });

  it('says why the list was not read', async () => {
    await draw({ 'approval.list': refused('role', 'Only a member reads this.') }, { params: {} });
    expect(all()).toContain('Only a member reads this.');
    expect(page.queryByTestId('nothing-waits')).toBeNull();
  });
});

describe('the states', () => {
  it('has its name and no button while it loads', async () => {
    await draw({ 'approval.get': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Approval');
    expect(page.queryByTestId('approve')).toBeNull();
  });

  it('says that there is no such request', async () => {
    await draw({ 'approval.get': refused('not_found', 'There is no such request.') });
    expect(all()).toContain('There is no such request.');
    expect(page.queryByTestId('approve')).toBeNull();
  });

  it('keeps what was read when it cannot be read again', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'approval.get': away });
    await drawn.event('approval.requested', { kind: 'approval', id: approval });
    expect(said('payload')).toContain('Hello Maya, one question.');
    expect(page.getAllByRole('button', { name: /Retry|Try again/ }).length).toBeGreaterThan(0);
  });

  it('can be read offline, and approves nothing', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(said('payload')).toContain('Hello Maya, one question.');
    expect(page.getByTestId('approve').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('open-send-back').getAttribute('aria-disabled')).toBe('true');
  });
});
