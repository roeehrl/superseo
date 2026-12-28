/**
 * Outreach flow end to end over the sample world: Sequences, SequenceDetail, and Mailboxes.
 * Chapter 18a sections 11.5 to 11.7.
 */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('outreach screens load cleanly for owner and restrict writes for viewer', async ({ open, platform }) => {
  const viewer = await open(people.sam, { at: '/sequences' });
  await expect(viewer.getByTestId('new-sequence')).toBeDisabled();
  await viewer.goto(new URL('/mailboxes', viewer.url()).href);
  await expect(viewer.getByTestId('dnc-add')).toBeDisabled();
  await viewer.close();

  const page = await open(people.dana, { at: '/sequences' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId(`sequence-${sampleIds.sequences.nordic}`)).toBeVisible();

  await page.goto(new URL(`/sequences/${sampleIds.sequences.nordic}`, page.url()).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('plan')).toBeVisible();
  await expect(page.getByTestId('release')).toBeVisible();
  await expect(page.getByTestId('guards')).toBeVisible();

  await page.goto(new URL(`/mailboxes?mailbox=${sampleIds.mailboxes.dana_reach}`, page.url()).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('checks')).toBeVisible();
  await expect(page.getByTestId(`mailbox-${sampleIds.mailboxes.dana_reach}`)).toBeVisible();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
