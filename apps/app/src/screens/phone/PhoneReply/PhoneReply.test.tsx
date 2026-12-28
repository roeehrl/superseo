import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { leadFullSchema, leadSchema } from '@superseo/api-contract/ops/main/lead';
import {
  mailMessageSchema,
  mailThreadFullSchema,
  mailThreadSchema,
} from '@superseo/api-contract/ops/main/thread';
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
import { act, fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type FullThread = DataOf<'main', 'thread.get'>;
type Lead = DataOf<'main', 'lead.get'>;
type Approval = DataOf<'main', 'approval.get'>;

const threadId = fixedId('thread', 'vindfang');
const leadId = fixedId('lead', 'vindfang');
const msgId = fixedId('message', 'marit');
const draftId = fixedId('draft', 'vindfang');
const versionId = fixedId('draft_version', 'vindfang1');
const approvalId = fixedId('approval', 'vindfang');
const fingerprint = 'abcd1234ef56';

const outsideMsg = {
  from: 'email',
  source: `mail ${msgId}`,
  read_at: '2027-01-12T08:12:00.000Z',
  text: 'Hi Dana, could you show it on one of our own sets? Thursday or Friday works.',
};

const makeThread = (more: Partial<FullThread> = {}): FullThread =>
  record(mailThreadFullSchema, {
    id: threadId,
    lead_id: leadId,
    lead: { id: leadId, name: 'Vindfang Arkitekter', stage: 'replied', snoozed_until: null },
    person: { id: fixedId('person', 'marit'), name: 'Marit S.', role: 'Partner' },
    mailbox: { id: fixedId('mailbox', 'dana'), address: 'dana@reach.codonic.dev' },
    state: 'needs_answer',
    reply: {
      message_id: msgId,
      at: '2027-01-12T08:12:00.000Z',
      to_step: 1,
      reply_kind: 'interested',
      reply_detail: 'wants_to_go_on',
      confidence: 0.95,
      sorted_by: 'model',
      sorted: null,
      is_complaint: false,
      is_hostile: false,
      return_date: null,
      later_date: null,
      named_colleague: null,
    },
    answer: {
      draft_id: draftId,
      version_id: versionId,
      version: 1,
      state: 'ready',
      words: 35,
      written_at: '2027-01-12T08:20:00.000Z',
      cost_micros: 1200,
      check_state: 'passed',
      checks: { passed: 8, of: 8 },
      request: null,
    },
    messages: [
      record(mailMessageSchema, {
        id: msgId,
        direction: 'inbound',
        from_address: 'marit@vindfang.example',
        happened_at: '2027-01-12T08:12:00.000Z',
        text: null,
        reply_kind: 'interested',
      }),
    ],
    answer_text: 'Hi Marit, Friday at 13:00 works.',
    ...more,
  });

const makeLead = (more: Partial<Lead> = {}): Lead =>
  record(leadFullSchema, {
    id: leadId,
    name: 'Vindfang Arkitekter',
    stage: 'replied',
    ...more,
  });

const makeApproval = (more: Partial<Approval> = {}): Approval => ({
  ...sample('approval.get', {
    id: approvalId,
    state: 'pending',
    payload_hash: 'abcd1234ef567890abcd1234ef567890abcd1234ef567890abcd1234ef567890',
    fingerprint,
    expires_at: '2027-01-19T09:00:00.000Z',
    payload: { to: 'marit@vindfang.example' },
    may_approve: { allowed: true, why: null },
  }),
  ...more,
});

const threadRow = record(mailThreadSchema, {
  id: threadId,
  lead_id: leadId,
  lead: { id: leadId, name: 'Vindfang Arkitekter', stage: 'replied', snoozed_until: null },
  person: { id: fixedId('person', 'marit'), name: 'Marit S.', role: 'Partner' },
  mailbox: { id: fixedId('mailbox', 'dana'), address: 'dana@reach.codonic.dev' },
  state: 'needs_answer',
});

const answers: Answers<'main'> = {
  'thread.get': ok(makeThread(), { outside: [outsideMsg] }),
  'lead.get': ok(makeLead()),
  'approval.get': ok(makeApproval()),
  'thread.reply_draft': ok({
    thread: threadRow,
    draft_id: draftId,
    draft_version_id: versionId,
    run: null,
    requests_withdrawn: 0,
  }),
  'thread.reply_send': {
    status: 'pending_approval',
    approval: {
      id: approvalId,
      state: 'pending',
      fingerprint,
      expires_at: '2027-01-19T09:00:00.000Z',
      link: `https://app.superseo.test/approvals/${approvalId}`,
    },
  },
  'approval.give': (_input, { confirm }) =>
    !confirm
      ? needsConfirm('Send this email to Marit S. from dana@reach.codonic.dev.')
      : ok({
          approval: record(approvalSchema, { id: approvalId, state: 'approved' }),
          starts: {
            operation: 'thread.reply_send',
            leaves_at: '2027-01-12T09:01:00.000Z',
            paused: null,
            says: 'The reply leaves from dana@reach.codonic.dev.',
          },
        }),
  'thread.kind_set': ok({
    thread: threadRow,
    message_id: msgId,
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
  'lead.stage_set': ok({
    lead: record(leadSchema, { id: leadId, name: 'Vindfang Arkitekter', stage: 'in_conversation' }),
    people_stopped: 0,
    messages_cancelled: 0,
  }),
};

const draw = (more: Answers<'main'> = {}, person: 'member' | 'viewer' = 'member', onPhone = true) =>
  renderScreen('PhoneReply', {
    params: { thread: threadId },
    answers: { ...answers, ...more },
    person,
    onPhone,
  });

conformsToList('PhoneReply', { params: { thread: threadId }, answers });

describe('PhoneReply', () => {
  it('shows lead info, outside message, suggested answer, checks, and mailbox address', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Marit S.');
    expect(page.getByTestId('lead-link').getAttribute('href')).toBe(`/leads/${leadId}`);
    expect(page.getByTestId(`message-${msgId}`).textContent).toContain('Thursday or Friday works.');
    expect(page.getByTestId('answer-card').textContent).toContain('8 of 8 checks');
    expect(page.getByTestId('answer-text').textContent).toContain('Friday at 13:00 works.');
    expect(page.getByText(/dana@reach\.codonic\.dev/)).not.toBeNull();
  });

  it('sends via thread.reply_send then approval.give, never confirming before user presses yes', async () => {
    const drawn = await draw();
    await drawn.press('Approve and send');
    expect(drawn.api.callsOf('thread.reply_send')).toMatchObject([
      { input: { thread_id: threadId, draft_version_id: versionId } },
    ]);
    // On a phone, no approval.give call may fire before the person presses confirm in the sheet.
    expect(drawn.api.callsOf('approval.give')).toHaveLength(0);

    const sheet = within(page.getByTestId('send-sheet'));
    expect(sheet.getByTestId('sheet-fingerprint').textContent).toContain(fingerprint);
    await drawn.user.click(sheet.getByTestId('send-confirm'));
    await drawn.settle();
    expect(drawn.api.callsOf('approval.give')).toHaveLength(1);
    expect(drawn.api.callsOf('approval.give')[0]?.confirm).toBe(true);
    expect(page.getByTestId('sent-ok').textContent).toContain('Approved.');
  });

  it('approves directly via approval.give when a pending approval request already exists', async () => {
    const base = makeThread();
    if (base.answer === null) throw new Error('Expected base answer');
    const threadWithApproval = makeThread({
      answer: {
        ...base.answer,
        request: {
          id: approvalId,
          state: 'pending',
          waits_because: 'no_standing_approval',
          standing_approval_id: null,
          leaves_at: null,
        },
      },
    });
    // Desktop path: first call sends confirm: false, dialog confirms with confirm: true.
    const drawn = await draw(
      { 'thread.get': ok(threadWithApproval, { outside: [outsideMsg] }) },
      'member',
      false,
    );
    await drawn.press('Approve and send');
    expect(drawn.api.callsOf('thread.reply_send')).toHaveLength(0);
    expect(drawn.api.callsOf('approval.give')[0]?.confirm).toBe(false);
    await drawn.user.click(within(page.getByTestId('confirm')).getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('approval.give')[1]?.confirm).toBe(true);
    expect(page.getByTestId('sent-ok')).not.toBeNull();
  });

  it('edits the answer and preserves dirty edits on live events', async () => {
    const drawn = await draw();
    await drawn.user.click(page.getByTestId('edit-reply'));
    await drawn.settle();
    const area = page.getByTestId('reply-body') as HTMLTextAreaElement;
    await drawn.user.clear(area);
    await drawn.user.type(area, 'Hi Marit, Tuesday at 10:00 works better.');
    await drawn.event('thread.reply_sorted');
    expect(area.value).toContain('Tuesday at 10:00');
    await drawn.press('Save answer');
    expect(drawn.api.callsOf('thread.reply_draft')).toMatchObject([
      { input: { thread_id: threadId, body: 'Hi Marit, Tuesday at 10:00 works better.' } },
    ]);
  });

  it('changes the reply kind and lead stage from the More sheet', async () => {
    const drawn = await draw();
    await drawn.user.click(page.getByTestId('more-button'));
    await drawn.settle();
    const more = within(page.getByTestId('more-sheet'));
    await drawn.user.click(more.getByTestId('more-kind-not_now'));
    await drawn.settle();
    expect(drawn.api.callsOf('thread.kind_set')).toMatchObject([
      { input: { thread_id: threadId, kind: 'not_now' } },
    ]);

    await drawn.user.click(page.getByTestId('more-button'));
    await drawn.settle();
    const stageSheet = within(page.getByTestId('more-sheet'));
    await drawn.user.selectOptions(stageSheet.getByLabelText('New stage'), 'in_conversation');
    await drawn.user.click(stageSheet.getByTestId('stage-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('lead.stage_set')).toMatchObject([
      { input: { lead_id: leadId, stage: 'in_conversation', note: '' } },
    ]);
  });

  it('handles needs_reading, drafting, flagged check, do_not_contact, and complaint states', async () => {
    const base = makeThread();
    if (base.reply === null || base.answer === null) throw new Error('Expected base reply and answer');
    const reading = await draw({
      'thread.get': ok(
        makeThread({
          state: 'needs_reading',
          reply: { ...base.reply, reply_kind: null, sorted_by: null },
          answer: null,
          answer_text: null,
        }),
        { outside: [outsideMsg] },
      ),
    });
    expect(page.getByTestId('needs-reading-note')).not.toBeNull();
    reading.unmount();

    const drafting = await draw({
      'thread.get': ok(
        makeThread({
          answer: { ...base.answer, state: 'drafting' },
          answer_text: null,
        }),
        { outside: [outsideMsg] },
      ),
    });
    expect(page.getByTestId('drafting-note')).not.toBeNull();
    expect(page.getByTestId('write-myself')).not.toBeNull();
    drafting.unmount();

    await draw({
      'thread.get': ok(
        makeThread({
          reply: { ...base.reply, is_complaint: true },
          done: { ...base.done, do_not_contact: true },
        }),
        { outside: [outsideMsg] },
      ),
    });
    expect(page.getByTestId('warned')).not.toBeNull();
    expect(page.getByTestId('do-not-contact')).not.toBeNull();
    expect(page.getByTestId('approve-and-send').getAttribute('aria-disabled')).toBe('true');
  });

  it('handles loading, refused, broken, refresh failure, and offline states', async () => {
    const loading = await draw({ 'thread.get': stuck });
    expect(page.queryByTestId('answer-card')).toBeNull();
    loading.api.answer({ 'thread.get': ok(makeThread(), { outside: [outsideMsg] }) });
    await loading.settle();
    expect(page.getByTestId('answer-card')).not.toBeNull();
    loading.unmount();

    const denied = await draw({ 'thread.get': refused('not_found', 'Thread not found.') });
    expect(page.getByText('Thread not found.')).not.toBeNull();
    denied.unmount();

    const failed = await draw({ 'thread.get': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    failed.unmount();

    const live = await draw();
    live.api.answer({ 'thread.get': away });
    await live.event('approval.approved');
    expect(page.getByTestId('not-refreshed').textContent).toContain('09:00');
    await act(async () => live.platform.setOnline(false));
    await live.settle();
    expect(page.getByTestId('approve-and-send').getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps sent-ok visible after thread.get refreshes to handled state', async () => {
    const drawn = await draw();
    await drawn.press('Approve and send');
    drawn.api.answer({
      'thread.get': ok(makeThread({ state: 'handled' }), { outside: [outsideMsg] }),
    });
    await drawn.user.click(within(page.getByTestId('send-sheet')).getByTestId('send-confirm'));
    await drawn.settle();
    expect(page.queryByTestId('approve-and-send')).toBeNull();
    expect(page.getByTestId('sent-ok').textContent).toContain('Approved.');
  });

  it('gates viewer role across foot-edit, edit-reply, and approve-and-send', async () => {
    await draw({}, 'viewer');
    expect(page.getByTestId('foot-edit').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('edit-reply').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('approve-and-send').getAttribute('aria-disabled')).toBe('true');
  });

  it('waits on pending approval.get instead of falling back to thread.reply_send and disables null answer_text', async () => {
    const base = makeThread();
    if (base.answer === null) throw new Error('Expected base answer');
    const threadWithPending = makeThread({
      answer: {
        ...base.answer,
        request: {
          id: approvalId,
          state: 'pending',
          waits_because: 'no_standing_approval',
          standing_approval_id: null,
          leaves_at: null,
        },
      },
    });
    const stuckApproval = await draw({
      'thread.get': ok(threadWithPending, { outside: [outsideMsg] }),
      'approval.get': stuck,
    });
    expect(page.getByTestId('approve-and-send').getAttribute('aria-disabled')).toBe('true');
    expect(stuckApproval.api.callsOf('thread.reply_send')).toHaveLength(0);
    stuckApproval.unmount();

    const noText = await draw({
      'thread.get': ok(makeThread({ answer_text: null }), { outside: [outsideMsg] }),
    });
    expect(page.getByTestId('approve-and-send').getAttribute('aria-disabled')).toBe('true');
    noText.unmount();

    await draw({ 'thread.get': ok(threadWithPending, { outside: [outsideMsg] }) });
    expect(page.getByTestId('answer-expires').textContent).toContain('Request expires');
  });

  it('handles KindBar unknown actor/null confidence, flagged check with null approval, gone outbound toggle, and MoreSheet stage sync', async () => {
    const base = makeThread();
    if (base.reply === null || base.answer === null) throw new Error('Expected base reply and answer');
    const outboundId = fixedId('message', 'outbound1');
    const edge = await draw({
      'thread.get': ok(
        makeThread({
          reply: { ...base.reply, sorted_by: 'person', sorted: null, confidence: null },
          answer: { ...base.answer, check_state: 'flagged', checks: { passed: 7, of: 8 }, request: null },
          messages: [
            record(mailMessageSchema, {
              id: outboundId,
              direction: 'outbound',
              from_address: 'dana@reach.codonic.dev',
              happened_at: '2027-01-12T07:00:00.000Z',
              text: 'Old body',
              is_gone: true,
              step: 1,
            }),
            ...base.messages,
          ],
        }),
        { outside: [outsideMsg] },
      ),
      'approval.get': refused('not_found', 'No approval'),
      'lead.get': stuck,
    });
    expect(page.getByTestId('kind-bar').textContent).toContain('A team member set this as Interested.');
    expect(page.getByTestId('kind-bar').textContent).not.toContain('Vindfang Arkitekter set this');
    expect(page.getByTestId('check-flagged')).not.toBeNull();
    expect(page.queryByTestId(`toggle-${outboundId}`)).toBeNull();

    // Open MoreSheet while lead.get is still loading, then resolve lead.get with a newer stage.
    await edge.user.click(page.getByTestId('more-button'));
    await edge.settle();
    const select = within(page.getByTestId('more-sheet')).getByLabelText('New stage') as HTMLSelectElement;
    expect(select.value).toBe('replied');
    edge.api.answer({ 'lead.get': ok(makeLead({ stage: 'in_conversation' })) });
    await edge.settle();
    expect(select.value).toBe('in_conversation');
    edge.unmount();

    await draw({
      'thread.get': ok(
        makeThread({
          reply: { ...base.reply, sorted_by: 'model', confidence: null },
        }),
        { outside: [outsideMsg] },
      ),
    });
    expect(page.getByTestId('kind-bar').textContent).toContain('Sorted as Interested.');
    expect(page.getByTestId('kind-bar').textContent).not.toContain('0%');
  });

  it('gates send-confirm with give.whyNot and displays the reason when offline', async () => {
    const drawn = await draw();
    await drawn.press('Approve and send');
    const sheet = within(page.getByTestId('send-sheet'));
    expect(sheet.getByTestId('send-confirm').getAttribute('aria-disabled')).not.toBe('true');

    await act(async () => drawn.platform.setOnline(false));
    await drawn.settle();
    const confirm = sheet.getByTestId('send-confirm');
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    const reasonId = confirm.getAttribute('aria-describedby');
    expect(reasonId).not.toBeNull();
    expect(sheet.getByText('No connection')).not.toBeNull();
    expect(reasonId === null ? null : document.getElementById(reasonId)?.textContent).toBe('No connection');
    fireEvent.click(confirm);
    await drawn.settle();
    expect(drawn.api.callsOf('approval.give')).toHaveLength(0);
  });
});
