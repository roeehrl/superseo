import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { draftSchema } from '@superseo/api-contract/ops/main/draft';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import { taskListedSchema } from '@superseo/api-contract/ops/main/task';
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
import { fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { record, sample } from '../ApprovalDetail/sample.ts';

type Listed = DataOf<'main', 'approval.list'>['items'][number];

const at = '2027-01-12T07:40:00.000Z';
const note = fixedId('approval', 'note');
const post = fixedId('approval', 'post');
const released = fixedId('approval', 'released');
const holding = fixedId('approval', 'holding');
const returned = fixedId('approval', 'returned');
const standing = fixedId('standing', 'weekly');
const mrfix = fixedId('product', 'mrfix');
const pad = fixedId('product', 'pad');
const draft = fixedId('draft', 'post');
const version = fixedId('version', 'one');
const newer = fixedId('version', 'two');
const account = fixedId('account', 'dana');
const hash = 'b7d0aa3355c1e2f40918273645abcdef00112233445566778899aabbccddeeff';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const long = `${'A door tag says one thing and the schedule another. '.repeat(20)}The end.`;

const request = (id: string, change: Partial<Listed>): Listed =>
  record(approvalSchema, {
    id,
    kind: 'item',
    state: 'pending',
    operation: 'approval.request',
    title: 'Post on LinkedIn',
    product_id: mrfix,
    product: { id: mrfix, name: 'MrFix' },
    campaign_id: null,
    draft_id: draft,
    draft_version_id: version,
    draft_version: 2,
    standing_kind: 'post_api',
    text_kind: 'post',
    route: 'api',
    account_id: account,
    account: { id: account, handle: 'dana-reyes', label: 'Dana Reyes, personal profile' },
    payload_hash: hash,
    fingerprint: 'b7d0 aa33 55c1',
    sends: { total: 1, done: 0 },
    asked: {
      kind: 'platform_agent',
      by: { id: null, name: 'Drafter', via: null },
      run_id: null,
      at,
      note: null,
    },
    waits: {
      because: 'no_standing',
      says: 'No standing approval covers posts on this profile.',
      check: null,
      breakpoint: null,
      held_under: null,
    },
    checks: { passed: 8, of: 8 },
    may_approve: { allowed: true, why: null },
    expires_at: '2027-01-19T07:40:00.000Z',
    created_at: at,
    ...change,
  });

const waitingPost = request(post, {
  title: 'How a plan review catches clashes',
  task_id: fixedId('task', 'post'),
  newer_version: { id: newer, version: 3 },
});
const waitingNote = request(note, {
  title: 'Posts for hopsesh 0.9',
  product_id: pad,
  product: { id: pad, name: 'Pad' },
  asked: {
    kind: 'person_agent',
    by: { ...dana, via: 'Claude Code' },
    run_id: null,
    at,
    note: null,
  },
  proposed_standing: { id: standing, kind: 'post_api', sentence: 'Weekly posts on Bluesky.' },
  second_reader: { said: 'agreed', reason: null, words: [] },
});
const byItself = request(released, {
  kind: 'standing',
  state: 'used',
  title: 'The weekly note',
  waits: null,
  may_approve: null,
  standing_approval: { id: standing, kind: 'post_api', sentence: 'Weekly posts on Bluesky.' },
  second_reader: { said: 'agreed', reason: 'It is the same kind of note.', words: [] },
  used_at: '2027-01-11T14:00:00.000Z',
});
const inItsHold = request(holding, {
  kind: 'standing',
  state: 'approved',
  title: 'A reply that has not left',
  waits: null,
  may_approve: null,
  standing_approval: { id: standing, kind: 'post_api', sentence: 'Weekly posts on Bluesky.' },
  leaves_at: '2027-01-12T14:20:00.000Z',
});
const sentBack = request(returned, {
  state: 'sent_back',
  title: 'Too long a post',
  waits: null,
  may_approve: null,
  decided: { by: dana, at, channel: 'app', note: null },
  decision_note: 'Say it in half.',
});

type Summary = NonNullable<DataOf<'main', 'approval.list'>['summary']>;

const summary: Summary = {
  since: '2026-12-15',
  waiting: 2,
  approved: 31,
  sent_back: 3,
  expired: 1,
  standing: { active: 3, paused: 0, proposed: 1 },
  products: [
    { product_id: mrfix, name: 'MrFix', waiting: 1 },
    { product_id: pad, name: 'Pad', waiting: 1 },
  ],
  asked: 37,
  decided_by_channel: { app: 30, phone: 4, approval_page: 0 },
  minutes_to_decide: 90,
  left_under_standing: 12,
  first_expires_at: '2027-01-18T07:40:00.000Z',
};
const approver = { rule: 'any_member' as const, members: [dana] };
const waiting = [waitingPost, waitingNote];
const decidedRows = [byItself, inItsHold, sentBack];

const listOf =
  (all: readonly Listed[], change: Partial<Summary> = {}): Answers<'main'>['approval.list'] =>
  ({ states = [], kinds, product_id }) =>
    ok({
      items: all.filter(
        (one) =>
          states.includes(one.state) &&
          (kinds === undefined || kinds.includes(one.kind)) &&
          (product_id === undefined || one.product_id === product_id),
      ),
      next_cursor: null,
      summary: { ...summary, ...change },
      approver,
    });

const payloadOf = (text: string) => ({
  action: 'post',
  draft_version_id: version,
  venue: { id: fixedId('venue', 'linkedin'), network: 'linkedin', community: null },
  account: { id: account, handle: 'dana-reyes' },
  route: 'api',
  answers_url: null,
  record: null,
  language: 'en',
  title: 'How a plan review catches clashes',
  text,
  fields: null,
  change_set: null,
  link: null,
  images: [],
  send_at: null,
});

const settings = sample('settings.get', { approver_rule: 'any_member' });
const products = ok({
  items: (
    [
      [pad, 'pad', 'Pad'],
      [mrfix, 'mrfix', 'MrFix'],
    ] as const
  ).map(([id, key, name]) => ({ ...productRow(), id, key, name })),
  next_cursor: null,
});

function productRow() {
  return record(productRowSchema, {});
}

const answers: Answers<'main'> = {
  'approval.list': listOf([...waiting, ...decidedRows]),
  'approval.get': ({ approval_id }) => {
    const one = [...waiting, ...decidedRows].find(({ id }) => id === approval_id) ?? waitingPost;
    return ok(
      sample('approval.get', {
        ...one,
        payload: payloadOf(approval_id === post ? long : 'hopsesh 0.9 is out.'),
        after_yes: { leaves_at: '2027-01-13T08:30:00.000Z', paused: null, says: 'It leaves on Wednesday.' },
        answer: { status: 'pending_approval', released_under: null },
        approver,
      }),
    );
  },
  'product.list': products,
  'standing.list': ok({
    items: [
      record(standingApprovalSchema, {
        id: standing,
        state: 'proposed',
        kind: 'post_api',
        ends_at: '2027-02-08T09:00:00.000Z',
      }),
    ],
    next_cursor: null,
    counts: { proposed: 1, active: 3, paused: 0, ended: 0, declined: 0 },
    approver,
    choices: null,
  }),
  'draft.list': ok({
    items: [
      record(draftSchema, {
        id: draft,
        version: 3,
        version_id: newer,
        check_state: 'flagged',
        waiting_approval_id: post,
      }),
    ],
    next_cursor: null,
  }),
  'settings.get': ok(settings),
  'queue.calendar': ok(
    sample('queue.calendar', {
      days: [
        {
          date: '2027-01-13',
          tasks: [
            record(taskListedSchema, {
              id: fixedId('task', 'post'),
              title: 'The LinkedIn post goes out',
              state: 'needs_person',
              leaves: { how: 'needs_yes', standing_approval_id: null },
            }),
            record(taskListedSchema, {
              id: fixedId('task', 'alone'),
              title: 'Waits, and is asked for later',
              state: 'needs_person',
              leaves: { how: 'needs_yes', standing_approval_id: null },
            }),
          ],
          leaving: [],
          gates: [],
          readings: [],
          moves: [],
          dated_changes: [],
        },
      ],
    }),
  ),
};

type Drawn = Awaited<ReturnType<typeof renderScreen<'Approvals'>>>;
type Params = { state?: 'pending' | 'approved' | 'sent_back' | 'expired'; product?: string };
const draw = (change: Answers<'main'> = {}, params: Params = {}, person: 'member' | 'admin' = 'member') =>
  renderScreen('Approvals', { params, answers: { ...answers, ...change }, person });
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const text = () => document.body.textContent ?? '';
const card = (id: string) => page.getByTestId(`approval-${id}`);

conformsToList('Approvals', { answers });

describe('what waits', () => {
  it('says how many wait and when the first one expires, with a count on every tab', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('2 requests wait for your yes.');
    expect(text()).toContain('The first one expires Mon 18 Jan');
    expect(page.getByTestId('tab-pending').textContent).toContain('2');
    expect(page.getByTestId('tab-approved').textContent).toContain('31');
    expect(page.getByTestId('tab-standing').textContent).toContain('3');
    expect(page.getByTestId('tab-standing').getAttribute('href')).toBe('/standing');
    expect(page.getByTestId('standing-proposed').textContent).toBe(
      'One standing approval is proposed and waits for you',
    );
    expect(text()).toContain('Decided since Tue 15 Dec');
  });

  it('shows on each card the text itself, what is left of a long one, and every fact of the request', async () => {
    await draw();
    const one = card(post);
    expect(one.textContent).toContain('A door tag says one thing');
    expect(one.textContent).toMatch(/And \d+ more characters/);
    expect(one.textContent).toContain('Dana Reyes, personal profile');
    expect(one.textContent).toContain('b7d0 aa33 55c1');
    expect(one.textContent).toContain('8 of 8 checks passed');
    expect(one.textContent).toContain('expires Tue 19 Jan');
    expect(one.textContent).toContain('Wed 13 Jan');
    expect(page.getByTestId(`why-${post}`).textContent).toBe(
      'Why it asks you: No standing approval covers posts on this profile.',
    );
    expect(card(note).textContent).toContain('hopsesh 0.9 is out.');
    expect(card(note).textContent).not.toContain('more character');
    expect(card(note).textContent).toContain('and the second reader agreed');
  });

  it('names a newer version, that a check flagged it, and that the request stays', async () => {
    await draw();
    expect(card(post).textContent).toContain('There is a newer version, 3.');
    expect(card(post).textContent).toContain('A check flagged it. This request stays for version 2.');
  });

  it('says what a coding agent got back', async () => {
    await draw();
    expect(card(note).textContent).toContain('The coding agent that asked got pending_approval');
    expect(card(post).textContent).not.toContain('The coding agent that asked');
  });

  it('leads to each request, to its draft and through all of them in order', async () => {
    await draw();
    expect(page.getByTestId('in-order').getAttribute('href')).toBe(`/approvals/${post}?walk=approvals`);
    expect(page.getByTestId(`open-${note}`).getAttribute('href')).toBe(`/approvals/${note}`);
    expect(within(card(post)).getByText('Open the draft').getAttribute('href')).toContain(`/drafts/${draft}`);
    expect(page.getByRole('link', { name: 'Approve from your phone' })).not.toBeNull();
  });

  it('leads to the campaign, to the listing of an experiment and to the conversation of a reply', async () => {
    const campaign = fixedId('campaign', 'launch');
    const thread = fixedId('thread', 'studio');
    await draw({
      'approval.list': listOf([
        request(post, {
          campaign_id: campaign,
          campaign: { id: campaign, name: 'Launch of 0.9' },
          record: { kind: 'store_experiment', id: fixedId('experiment', 'b') },
        }),
        request(note, { record: { kind: 'mail_thread', id: thread } }),
        request(holding, { record: { kind: 'sequence', id: fixedId('sequence', 'wave') }, checks: null }),
      ]),
    });
    const link = (id: string, name: string) => within(card(id)).getByText(name).getAttribute('href');
    expect(link(post, 'Launch of 0.9')).toContain(`/mrfix/campaigns/${campaign}`);
    expect(link(post, 'The experiments of the listing')).toContain('/mrfix/stores');
    expect(card(holding).textContent).toContain('Each email has its own checks.');
    expect(link(note, 'Open the conversation')).toContain(thread);
  });

  it('shows only the tasks of these requests under "If you approve all of them"', async () => {
    await draw();
    expect(page.getByText('The LinkedIn post goes out')).not.toBeNull();
    expect(page.queryByText('Waits, and is asked for later')).toBeNull();
  });

  it('filters by a product, in the address', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('products')).getByText('Pad'));
    await drawn.settle();
    expect(drawn.address()).toBe('/approvals?product=pad');
    expect(drawn.api.callsOf('approval.list').at(-1)?.input).toMatchObject({ product_id: pad });
    expect(page.queryByTestId(`approval-${post}`)).toBeNull();
    expect(card(note)).not.toBeNull();
  });
});

describe('approve', () => {
  it('asks first, and sends the hash of the card only after the yes', async () => {
    const drawn = await draw({ 'approval.give': needsConfirm('The post leaves on Wed 13 Jan.') });
    await press(drawn, `approve-${post}`);
    expect(drawn.api.callsOf('approval.give').map(({ confirm }) => confirm)).toEqual([false]);
    expect(page.getByTestId('confirm').textContent).toContain('The post leaves on Wed 13 Jan.');
    drawn.api.answer({
      'approval.give': ok(
        sample('approval.give', {
          approval: { ...waitingPost, state: 'approved' },
        }),
      ),
      'approval.list': listOf([waitingNote, { ...waitingPost, state: 'approved' }]),
    });
    await press(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('approval.give').at(-1)).toMatchObject({
      input: { approval_id: post, fingerprint: hash },
      confirm: true,
    });
    expect(text()).toContain('Approved. It stands under the last decisions');
    expect(within(page.getByTestId('last-decisions')).getByTestId(`approval-${post}`)).not.toBeNull();
    expect(page.queryByTestId(`approve-${post}`)).toBeNull();
  });

  it('reads "Approve only this one" where a standing approval is proposed, and opens the proposal', async () => {
    await draw();
    expect(page.getByTestId(`approve-${note}`).textContent).toBe('Approve only this one');
    const proposed = page.getByTestId(`proposed-${note}`);
    expect(proposed.textContent).toContain('Weekly posts on Bluesky.');
    expect(proposed.textContent).toContain('Until Mon 8 Feb');
    expect(within(proposed).getByRole('link').getAttribute('href')).toBe(
      `/standing/${standing}?approval=${note}`,
    );
  });

  it('is off with the rule in words for who is left out', async () => {
    await draw({
      'approval.list': listOf([
        { ...waitingPost, may_approve: { allowed: false, why: 'Only an admin approves here.' } },
      ]),
    });
    expect(page.getByTestId(`approve-${post}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId(`go-send-back-${post}`).getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('Only an admin approves here.');
  });

  it('says why the server refused', async () => {
    const drawn = await draw({ 'approval.give': refused('expired', 'It expired this morning.') });
    await press(drawn, `approve-${post}`);
    expect(text()).toContain('It expired this morning.');
  });
});

describe('send back, withdraw and stop', () => {
  it('sends the note back, and says so where the card was', async () => {
    const drawn = await draw({ 'approval.send_back': ok({ ...waitingPost, state: 'sent_back' }) });
    await press(drawn, `go-send-back-${post}`);
    expect(page.getByTestId(`send-back-${post}`).getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(page.getByTestId(`note-${post}`), 'Say it in half.');
    await press(drawn, `send-back-${post}`);
    expect(drawn.api.callsOf('approval.send_back')[0]?.input).toEqual({
      approval_id: post,
      note: 'Say it in half.',
    });
    expect(text()).toContain('Sent back: How a plan review catches clashes');
  });

  it('keeps a note that is being written when the list is read again', async () => {
    const drawn = await draw();
    await press(drawn, `go-send-back-${post}`);
    await drawn.user.type(page.getByTestId(`note-${post}`), 'Half a');
    const before = drawn.api.callsOf('approval.list').length;
    await drawn.event('approval.approved', { kind: 'approval', id: note });
    expect(drawn.api.callsOf('approval.list').length).toBeGreaterThan(before);
    expect((page.getByTestId(`note-${post}`) as HTMLTextAreaElement).value).toBe('Half a');
  });

  it('withdraws a request', async () => {
    const drawn = await draw({ 'approval.cancel': ok({ ...waitingPost, state: 'cancelled' }) });
    await press(drawn, `withdraw-${post}`);
    expect(drawn.api.callsOf('approval.cancel')[0]?.input).toEqual({ approval_id: post });
    expect(text()).toContain('It does not go out.');
  });

  it('stops what a standing approval let go and what has not left', async () => {
    const drawn = await draw({ 'approval.cancel': broken });
    const row = within(page.getByTestId('last-decisions')).getByTestId(`approval-${holding}`);
    expect(row.textContent).toContain('Leaves Tue 12 Jan');
    await press(drawn, `stop-${holding}`);
    expect(drawn.api.callsOf('approval.cancel')[0]?.input).toEqual({ approval_id: holding });
    expect(page.getByTestId(`stop-${holding}`)).not.toBeNull();
  });
});

describe('a standing approval', () => {
  it('is proposed from a card, and opened with its request', async () => {
    const drawn = await draw({
      'standing.propose': ok(
        sample('standing.propose', {
          standing_approval: record(standingApprovalSchema, { id: standing }),
          is_new: true,
        }),
      ),
    });
    await press(drawn, `offer-${post}`);
    fireEvent.change(page.getByTestId('cap-day'), { target: { value: '1' } });
    fireEvent.change(page.getByTestId('standing-budget'), { target: { value: '10' } });
    await drawn.user.type(page.getByTestId('standing-reason'), 'One post a day');
    await press(drawn, 'propose-standing');
    expect(drawn.api.callsOf('standing.propose')[0]?.input).toMatchObject({
      product_id: mrfix,
      kind: 'post_api',
      scope: { text_kinds: ['post'], campaign_id: null },
      caps: { per_day: 1, per_week: null },
      budget_cents: 1000,
      reason: 'One post a day',
    });
    expect(drawn.address()).toBe(`/standing/${standing}?approval=${post}`);
  });
});

describe('who may approve', () => {
  it('shows the rule, who it lets, and a link to Settings without inline editing', async () => {
    await draw({}, {}, 'admin');
    const rule = page.getByTestId('approver-rule');
    expect(rule.textContent).toContain('Any member');
    expect(rule.textContent).toContain('Dana Reyes');
    expect(within(rule).getByText('Settings').getAttribute('href')).toBe('/settings');
    expect(page.queryByTestId('change-rule')).toBeNull();
    expect(page.queryByTestId('set-rule')).toBeNull();
  });

  it('keeps heading levels from jumping h1 to h3', async () => {
    const checkLevels = () => {
      const headings = page.getAllByRole('heading');
      const levels = headings.map((el) => Number(el.getAttribute('aria-level') ?? el.tagName.slice(1)));
      for (let i = 1; i < levels.length; i++)
        expect((levels[i] ?? 1) - (levels[i - 1] ?? 1)).toBeLessThanOrEqual(1);
    };
    const drawn = await draw();
    checkLevels();
    drawn.unmount();
    await draw({
      'approval.list': ok(sample('approval.list', { items: [], next_cursor: null, summary: null, approver })),
    });
    checkLevels();
  });

  it('hides internal chapter citations for never_standing requests', async () => {
    await draw({
      'approval.list': ok(
        sample('approval.list', {
          items: [
            record(approvalSchema, {
              id: post,
              title: 'Needs own yes',
              waits: {
                because: 'never_standing',
                says: 'This kind of item is never covered by a standing approval',
                check: null,
                breakpoint: null,
                held_under: null,
              },
            }),
          ],
          next_cursor: null,
          summary: null,
          approver,
        }),
      ),
    });
    expect(page.getByTestId(`why-${post}`).textContent).not.toContain('28 §2.2');
    expect(page.getByTestId(`why-${post}`).textContent).toContain(
      'This kind always asks for a yes of its own.',
    );
  });

  it('reads every page of draft.list to find a newer flagged draft', async () => {
    await draw({
      'draft.list': ({ cursor }) =>
        ok({
          items:
            cursor === undefined
              ? [record(draftSchema, { id: fixedId('draft', 'other'), version: 1, check_state: 'passed' })]
              : [
                  record(draftSchema, {
                    id: draft,
                    version: 3,
                    version_id: newer,
                    check_state: 'flagged',
                    waiting_approval_id: post,
                  }),
                ],
          next_cursor: cursor === undefined ? 'p2' : null,
        }),
    });
    expect(card(post).textContent).toContain('A check flagged it.');
  });
});

describe('what was decided', () => {
  it('says "Went out by itself" under which one, and what the second reader said', async () => {
    await draw();
    const row = within(page.getByTestId('last-decisions')).getByTestId(`approval-${released}`);
    expect(row.textContent).toContain('Went out by itself');
    expect(within(row).getByText('Weekly posts on Bluesky.').getAttribute('href')).toContain(standing);
    expect(row.textContent).toContain('The second reader: It is the same kind of note.');
  });

  it('says in figures how much was asked, where it was decided and how fast', async () => {
    await draw();
    const figures = page.getByTestId('decided-figures').textContent;
    expect(figures).toContain(
      '37 requests in 28 days · 30 decided in the app · 4 on the phone · 1 ended without a yes',
    );
    expect(figures).toContain('Median time to a decision: 1 hr, 30 mins');
    expect(figures).toContain('12 more left under a standing approval');
  });

  it('leaves out the time to a decision where nothing was decided', async () => {
    await draw({ 'approval.list': listOf(waiting, { minutes_to_decide: null }) });
    expect(page.getByTestId('decided-figures').textContent).not.toContain('Median');
  });

  it('leads to the full record, which a member cannot open', async () => {
    const drawn = await draw();
    expect(page.getByTestId('full-record').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('last-decisions').textContent).toContain('Needs an admin');
    drawn.unmount();
    await draw({}, {}, 'admin');
    expect(page.getByTestId('full-record').getAttribute('href')).toBe('/settings/access-log');
  });

  it('has a tab for what was sent back, with the note', async () => {
    const drawn = await draw({}, { state: 'sent_back' });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('3 requests were sent back.');
    expect(drawn.api.callsOf('approval.list')[0]?.input).toMatchObject({ states: ['sent_back'] });
    expect(card(returned).textContent).toContain('Say it in half.');
    expect(card(returned).textContent).toContain('Sent back by Dana Reyes, Tue 12 Jan, 07:40 · in the app');
    expect(card(returned).textContent).toContain('Fingerprint b7d0 aa33 55c1');
  });

  it('says whether it was seen where it was posted, and that it was taken down', async () => {
    const placed = {
      id: fixedId('placement', 'note'),
      state: 'live',
      url: 'https://bsky.example/note',
      posted_at: at,
      seen_live_at: at,
      last_checked_at: at,
      removed: null,
    };
    const drawn = await draw(
      { 'approval.list': listOf([{ ...byItself, placement: placed }]) },
      { state: 'approved' },
    );
    expect(card(released).textContent).toContain('Seen live Tue 12 Jan, 07:40');
    drawn.unmount();
    const removed = { at, by_whom: null, reason: 'It reads as an advertisement.' };
    await draw(
      { 'approval.list': listOf([{ ...byItself, placement: { ...placed, state: 'removed', removed } }]) },
      { state: 'approved' },
    );
    expect(card(released).textContent).toContain(
      'Removed there Tue 12 Jan, 07:40: It reads as an advertisement.',
    );
  });

  it('says of a void one that nothing was sent', async () => {
    await draw(
      {
        'approval.list': listOf([
          { ...sentBack, state: 'void', decision_note: null, voided: { at, detail: null } },
        ]),
      },
      { state: 'expired' },
    );
    expect(card(returned).textContent).toContain('nothing was sent');
  });
});

describe('the states of the page', () => {
  it('has nothing waiting: one sentence, what went out by itself, and the last decisions', async () => {
    await draw({ 'approval.list': listOf(decidedRows, { waiting: 0, first_expires_at: null }) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Nothing waits for your yes.');
    expect(page.getByTestId('went-out').textContent).toContain('The weekly note');
    expect(page.getByTestId('last-decisions').textContent).toContain('Too long a post');
  });

  it('says that the filter is what empties it', async () => {
    await draw({ 'approval.list': listOf([waitingNote]) }, { product: 'mrfix' });
    expect(page.getByTestId('nothing').textContent).toContain('There is nothing here for MrFix.');
  });

  it('shows a part of a long list, and more of it', async () => {
    const drawn = await draw({
      'approval.list': ({ states = [], cursor }) =>
        !states.includes('pending')
          ? ok({ items: [], next_cursor: null, summary, approver })
          : cursor === undefined
            ? ok({ items: [waitingPost], next_cursor: 'two', summary, approver })
            : ok({ items: [waitingNote], next_cursor: null, summary: null, approver }),
    });
    expect(page.queryByTestId(`approval-${note}`)).toBeNull();
    await drawn.press(/more/i);
    expect(card(note)).not.toBeNull();
    expect(card(post)).not.toBeNull();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('2 requests wait for your yes.');
  });

  it('is loading, without a number', async () => {
    await draw({ 'approval.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Approvals');
    expect(page.queryByTestId('nothing')).toBeNull();
  });

  it('is refused, in the words of the server', async () => {
    await draw({ 'approval.list': refused('role', 'Your role does not read this.') });
    expect(text()).toContain('Your role does not read this.');
  });

  it('could not be refreshed: the last reading stays', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'approval.list': broken });
    await drawn.event('approval.requested', { kind: 'approval', id: post });
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);
    expect(card(post)).not.toBeNull();
  });

  it('is offline: the cards can be read, and write controls are disabled', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'approval.list': away });
    drawn.api.isAway = true;
    drawn.platform.setOnline(false);
    await drawn.event('approval.requested', { kind: 'approval', id: post });
    expect(card(post).textContent).toContain('A door tag says one thing');
    expect(page.getByTestId(`approve-${post}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId(`withdraw-${post}`).getAttribute('aria-disabled')).toBe('true');
  });

  it('says on a card that its text could not be read, and keeps the rest', async () => {
    await draw({ 'approval.get': broken });
    expect(card(post).textContent).toContain('Why it asks you');
    expect(page.getByTestId(`approve-${post}`)).not.toBeNull();
  });
});
