/**
 * A person's day: Today says what is theirs, they give one yes, leave one task out and move one date.
 * Chapter 18a sections 8.1 to 8.4, chapter 21 sections 3 and 8, chapter 28 section 6.
 */
import { buildTask } from '../../../packages/testing/src/builders/plans.ts';
import { createPlaces } from '../../../services/api/test/routes/main/approval/world.ts';
import { codonic, days, endsWell, expect, people, test } from './support/index.ts';

test('a member gives a yes, skips a task and moves a date', async ({ open, platform }) => {
  const { app } = platform;
  const places = await createPlaces(app);
  const leaves = app.build.at(days(2)).toISOString();
  const { id } = await places.waiting({ send_at: leaves });
  const common = { org_id: codonic.id, product_id: places.product.id };
  const byHand = await buildTask(app.build, {
    ...common,
    kind: 'communities.community_reply',
    title: 'Answer a question about door tags',
    reason: 'Somebody asks, and nobody has answered.',
    state: 'needs_person',
    queue_group: 'post_by_hand',
    route: 'by_hand',
  });
  const dated = await buildTask(app.build, { ...common, title: 'Article on door schedules' });

  // Sam only reads: the control says what it needs, and nothing leaves by it.
  const sam = await open(people.sam, { at: `/approvals/${id}` });
  await expect(sam.getByTestId('approve-now')).toBeDisabled();
  await sam.close();

  const page = await open(people.lin, { at: '/today' });
  await expect(page.getByTestId('queue-head')).toContainText('none of them stops the rest');
  await expect(page.getByTestId(`task-${byHand.id}`)).toContainText('Answer a question about door tags');

  // One yes, bound to what is shown.
  await page.getByTestId(`review-${id}`).click();
  await expect(page).toHaveURL(new RegExp(`/approvals/${id}`));
  await expect(page.getByTestId('fingerprint')).toBeVisible();
  await page.getByTestId('approve-now').click();
  await expect(page.getByTestId('confirm')).toBeVisible();
  expect(await app.find('approvals', id)).toMatchObject({ state: 'pending' });
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('ended')).toBeVisible();
  expect(await app.find('approvals', id)).toMatchObject({
    state: 'approved',
    decided_by: people.lin.membershipId,
    leaves_at: new Date(leaves),
  });

  // It stands among the last decisions, and the button that gives the yes is gone.
  await page.goto(new URL('/approvals', page.url()).href);
  await expect(page.getByTestId('nothing')).toBeVisible();
  await expect(page.getByTestId('last-decisions').getByTestId(`approval-${id}`)).toContainText('Lin Wei');
  await expect(page.getByTestId(`approve-${id}`)).toHaveCount(0);

  // A task is left out, and nothing waits for it.
  await page.goto(new URL('/today', page.url()).href);
  await page.getByTestId(`skip-${byHand.id}`).click();
  await page.getByTestId('ask-reason').fill('The thread is a month old');
  await page.getByTestId('ask-act').click();
  await expect(page.getByTestId('told')).toContainText('Skipped');
  await expect(page.getByTestId(`task-${byHand.id}`)).toHaveCount(0);
  expect(await app.find('tasks', byHand.id)).toMatchObject({
    state: 'skipped',
    skip_reason: 'The thread is a month old',
  });

  // A date is moved, by the keyboard as well as by the hand: there is a button and a day.
  await page.goto(new URL('/calendar?view=list', page.url()).href);
  await page.getByTestId(`move-${dated.id}`).click();
  await page.getByTestId('move-day').locator('input').fill('2027-01-15');
  await page.getByTestId('move-reason').fill('The guide comes first');
  await page.getByTestId('move-act').click();
  await expect(page.getByTestId('day-2027-01-15')).toContainText('Article on door schedules');
  expect(await app.find('tasks', dated.id)).toMatchObject({ due_date: '2027-01-15' });

  await endsWell(platform, {
    operations: ['approval.give', 'task.skip', 'task.update'],
    events: ['approval.approved', 'task.skipped'],
    tasks: [],
    secrets: [],
  });
});
