/**
 * Phone work flows against the real API: taking over and returning a hand-off, reading and skipping or checking a
 * post by hand, browsing the phone inbox, and reading/editing/approving a reply. Chapter 18b sections 6.3 to 6.6.
 */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('a person handles a hand-off, checks a post by hand, reads the inbox, and approves a reply on a phone', async ({
  open,
  platform,
}) => {
  const { app } = platform;
  const phone = await open(people.dana, { phone: true, at: `/sessions/${sampleIds.sessions.console_read}` });

  // PhoneHandoff: take over, confirm transient code field clears, then hand back.
  await expect(phone.getByTestId('live-view')).toBeVisible();
  await phone.getByTestId('take-over').click();
  await expect(phone.getByTestId('code-input')).toBeVisible();
  await phone.getByTestId('code-input').fill('482913');
  await phone.getByTestId('code-send').click();
  await expect(phone.getByTestId('code-input')).toHaveValue('');
  await expect(phone.getByTestId('code-cleared')).toBeVisible();
  await phone.getByTestId('hand-back').click();
  await expect(phone.getByTestId('handoff-returned')).toBeVisible();

  // PhonePostByHand: open brief/post-by-hand, read rules, run a dry-run check.
  await phone.goto(`/briefs/${sampleIds.drafts.show_hn_brief}`);
  await expect(phone.getByTestId('rules')).toBeVisible();
  await phone.getByTestId('open-write').click();
  await phone
    .getByTestId('write-body')
    .fill('I make Hopsesh and wanted to share how we keep sessions local.');
  await phone.getByTestId('check-draft').click();
  await expect(phone.getByTestId('check-result')).toBeVisible();

  // PhoneInbox: see replies, filter by kind, open PhoneReply.
  await phone.goto('/inbox');
  await expect(phone.getByTestId('threads')).toBeVisible();
  await phone.getByTestId('filter-interested').click();
  await expect(phone).toHaveURL(/\/inbox\?kind=interested/);
  await expect(phone.getByTestId(`thread-${sampleIds.mailThreads.vindfang}`)).toBeVisible();

  // PhoneReply: open Marit's thread, read outside text and suggested answer, approve and send.
  await phone.goto(`/inbox/${sampleIds.mailThreads.vindfang}`);
  await expect(phone.getByTestId('answer-card')).toBeVisible();
  await expect(phone.getByTestId('approve-and-send')).toBeVisible();
  await phone.getByTestId('approve-and-send').click();
  await expect(phone.getByTestId('confirm')).toBeVisible();
  expect(await app.find('approvals', sampleIds.approvals.vindfang_answer)).toMatchObject({
    state: 'pending',
  });
  await phone.getByTestId('confirm-yes').click();
  await expect(phone.getByTestId('sent-ok')).toBeVisible();

  await endsWell(platform, {
    operations: ['browser.handoff_take', 'browser.handoff_return', 'draft.check', 'approval.give'],
    events: ['handoff.taken', 'handoff.returned', 'approval.approved'],
    tasks: [],
    secrets: ['482913'],
  });
});
