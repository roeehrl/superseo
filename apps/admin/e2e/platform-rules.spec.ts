/** The platform team opens instructions, knowledge review and the rulebook over the sample world. 18b §5.11–5.13. */
import { endsWell, expect, staff, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('opens AdminInstructions, AdminKnowledge and AdminRulebook with sample data', async ({
  open,
  platform,
}) => {
  const instructions = await open(staff.owner, { at: '/instructions' });
  await expect(instructions.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(instructions.getByTestId('assembly')).toBeVisible();
  await instructions.close();

  const knowledge = await open(staff.owner, { at: '/knowledge' });
  await expect(knowledge.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(knowledge.getByTestId('queue')).toBeVisible();
  await knowledge.close();

  const rulebook = await open(staff.owner, { at: '/rulebook' });
  await expect(rulebook.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(rulebook.getByTestId('places-table')).toBeVisible();
  await expect(rulebook.getByTestId('due')).toBeVisible();
  await rulebook.close();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
