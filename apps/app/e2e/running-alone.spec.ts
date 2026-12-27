/**
 * The weekly review: a person reads what went out by itself, gives a standing approval, renews one, pauses one, and
 * closes the week. Chapter 28 sections 2.5 and 7, chapter 18a sections 8.9 to 8.11.
 */
import { oneWeek, question } from './shots/WeeklyReview.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test('a person reads the week, gives and renews what may go out, and closes it', async ({
  open,
  platform,
}) => {
  const world = await oneWeek(platform);
  const { working, paused, proposed } = world;
  const page = await open(people.dana, { at: '/review' });
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('4 things went out by themselves. One decision was made without you.');
  await expect(page.getByTestId('went-out')).toContainText('Links in answers are not welcome here.');
  await expect(page.getByTestId('held')).toContainText('no fact says that');

  // What the platform decided is taken back, and waits for a person again.
  await page.getByRole('button', { name: /^Undo Write the page on dry hopping/ }).click();
  await expect(page.getByText('It is undone, and waits for a person again.')).toBeVisible();

  // The question is answered with a statement, which is proposed as a fact.
  const asked = page.getByTestId('question-windows');
  await expect(asked).toContainText(question);
  await page.getByTestId('answer-windows').fill('Yes, as experimental');
  await page.getByTestId('fact-windows').fill('hopsesh runs on Windows, as experimental.');
  await page.getByTestId('send-windows').click();
  await expect(page.getByText(/^It is answered\./)).toBeVisible();

  // The one that ends on Thursday is renewed, and nothing was before the yes.
  await page.getByTestId(`renew-${working.id}`).click();
  await expect(page.getByTestId('confirm')).toBeVisible();
  const before = await platform.app.find('standing_approvals', working.id);
  expect(before?.ends_at).toEqual(working.ends_at);
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText('It is renewed.')).toBeVisible();

  // The proposal is read whole and given from its own page.
  await page.getByTestId(`give-${proposed.id}`).click();
  await expect(title).toHaveText(/^Posts through the API for hopsesh, in Bluesky, until/);
  await expect(page.getByTestId('example-3')).toContainText('8 of 8 checks');
  await expect(page.getByTestId('fingerprint')).toContainText(proposed.fingerprint);
  await page.getByTestId('give').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText(/^It is given\./)).toBeVisible();
  await expect(page.getByTestId('state')).toHaveText('Active');
  expect(await platform.app.find('standing_approvals', proposed.id)).toMatchObject({
    state: 'active',
    given_by: people.dana.membershipId,
  });

  // The list has both, and the one that stopped itself is resumed by a person.
  await page.goto('/standing');
  await expect(title).toHaveText('2 standing approvals are working. One is paused.');
  await page.getByTestId('tab-paused').click();
  await expect(page.getByTestId(`standing-${paused.id}`)).toContainText('removed by the place');
  await page.getByTestId(`resume-${paused.id}`).click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText('It works again.')).toBeVisible();
  await page.getByTestId('tab-active').click();
  await page.getByTestId(`pause-${working.id}`).click();
  await expect(page.getByText('It is paused. What had not left yet is cancelled.')).toBeVisible();

  await page.goto('/review');
  await page.getByTestId('close-review').click();
  await expect(page.getByText('The review is closed.')).toBeVisible();
  await expect(page.getByTestId('review')).toContainText('Closed');

  await endsWell(platform, {
    operations: [
      'decision.undo',
      'product.question_answer',
      'standing.renew',
      'standing.give',
      'standing.resume',
      'standing.pause',
      'weekly.close',
    ],
    events: ['standing.renewed', 'standing.given', 'standing.resumed', 'standing.paused'],
    tasks: [],
    secrets: [],
  });
});
