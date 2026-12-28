/**
 * A minute on the phone: Today says how long the platform runs alone and what would move faster, one request is
 * approved and one is sent back, a task comes back later, and an Admin pauses the agents. Chapter 18b sections 6.1, 6.2
 * and 6.7.
 */
import { buildTask } from '../../../packages/testing/src/builders/plans.ts';
import { createPlaces } from '../../../services/api/test/routes/main/approval/world.ts';
import { codonic, days, endsWell, expect, people, test } from './support/index.ts';

test('a person gives a yes on the phone, sends one back, and pauses the agents', async ({
  open,
  platform,
}) => {
  const { app } = platform;
  const places = await createPlaces(app);
  const first = await places.waiting({ send_at: app.build.at(days(2)).toISOString() });
  const second = await places.waiting({ send_at: app.build.at(days(3)).toISOString() });
  const task = await buildTask(app.build, {
    org_id: codonic.id,
    product_id: places.product.id,
    kind: 'communities.community_reply',
    title: 'Answer a question about door tags',
    reason: 'Somebody asks, and nobody has answered.',
    state: 'needs_person',
    queue_group: 'post_by_hand',
    route: 'by_hand',
  });

  const phone = await open(people.dana, { phone: true, at: '/today' });
  const title = phone.getByRole('heading', { level: 1 });
  await expect(phone.getByTestId(`request-${first.id}`)).toBeVisible();
  await expect(phone.getByTestId(`task-${task.id}`)).toContainText('Answer a question about door tags');

  // It comes back in an hour, and nothing waits for it.
  await phone.getByTestId(`remind-${task.id}`).click();
  await phone.getByTestId('remind-do').click();
  await expect(phone.getByTestId('told')).toContainText('It comes back');
  await expect(phone.getByTestId(`task-${task.id}`)).toHaveCount(0);

  // The tab opens the first request that waits, and the walk goes to the next.
  await phone.goto('/approvals');
  await expect(phone).toHaveURL(/\/approvals\/[0-9a-f-]{36}\?walk=approvals/);
  await expect(title).toHaveText('Approval 1 of 2');
  await phone.goto(`/approvals/${first.id}?walk=approvals`);
  await expect(phone.getByTestId('fingerprint')).toBeVisible();
  await phone.getByTestId('approve').click();
  await expect(phone.getByTestId('confirm')).toBeVisible();
  expect(await app.find('approvals', first.id)).toMatchObject({ state: 'pending' });
  await phone.getByTestId('confirm-yes').click();
  await expect(phone.getByTestId('approved')).toBeVisible();
  await expect(phone.getByTestId('approve')).toHaveCount(0);
  expect(await app.find('approvals', first.id)).toMatchObject({
    state: 'approved',
    decided_by: people.dana.membershipId,
  });

  await phone.goto(`/approvals/${second.id}`);
  await phone.getByTestId('open-send-back').click();
  await phone.getByTestId('send-back-note').fill('Name the price.');
  await phone.getByTestId('send-back').click();
  await expect(phone.getByTestId('ended')).toContainText('Name the price.');
  expect(await app.find('approvals', second.id)).toMatchObject({
    state: 'sent_back',
    decision_note: 'Name the price.',
  });

  await phone.goto('/approvals');
  await expect(title).toHaveText('Nothing waits for your yes.');

  // Status is the narrow layout of the agents. Nothing is paused before the yes.
  await phone.goto('/agents');
  await expect(phone.getByTestId('yours')).toContainText('Nothing would move faster with you now.');
  await phone.getByTestId('pause').click();
  await expect(phone.getByTestId('confirm')).toBeVisible();
  await expect(phone.getByTestId('resume')).toHaveCount(0);
  await phone.getByTestId('confirm-yes').click();
  await expect(phone.getByText(/^All agents are paused\./).first()).toBeVisible();

  await endsWell(platform, {
    operations: ['task.snooze', 'approval.give', 'approval.send_back', 'org.agents_pause'],
    events: ['approval.approved', 'approval.sent_back', 'pause.started'],
    tasks: [],
    secrets: [],
  });
});
