/** Main path end-to-end flow for Placements, Leads, and LeadDetail against the real API and sample world. */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('opens Placements, Leads, and LeadDetail with sample records', async ({ open, platform }) => {
  const page = await open(people.dana, { at: '/placements' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Placements' })).toBeVisible();

  await page.goto(`/placements/${sampleIds.placements.bluesky_thread}`);
  await expect(page.getByTestId('placement-drawer')).toBeVisible();
  await expect(page.getByTestId('checks')).toBeVisible();
  await expect(page.getByTestId('replies')).toBeVisible();
  await expect(page.getByTestId('link')).toBeVisible();

  // Leads: 7 stages from chapter 21 section 10 + table with city and team size
  await page.goto('/leads');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('stage-found')).toBeVisible();
  await expect(page.getByTestId('stage-qualified')).toBeVisible();
  await expect(page.getByTestId('stage-in_sequence')).toBeVisible();
  await expect(page.getByTestId('stage-replied')).toBeVisible();
  await expect(page.getByTestId('stage-in_conversation')).toBeVisible();
  await expect(page.getByTestId('stage-won')).toBeVisible();
  await expect(page.getByTestId('stage-closed')).toBeVisible();

  // LeadDetail: open Nordlys Arkitekter, save a note, verify timeline
  await page.goto(`/leads/${sampleIds.leads.nordlys}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nordlys Arkitekter');
  await expect(page.getByTestId('next-step')).toBeVisible();
  await expect(page.getByTestId('timeline')).toBeVisible();
  await page.getByTestId('lead-note-input').fill('Confirmed demo agenda from e2e.');
  await page.getByTestId('lead-note-submit').click();
  await expect(page.getByText('Note saved.')).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Notes' }).getByText('Confirmed demo agenda from e2e.'),
  ).toBeVisible();
  await expect(page.getByTestId('timeline').getByText('Confirmed demo agenda from e2e.')).toBeVisible();

  await endsWell(platform, { operations: ['lead.note_add'], events: [], tasks: [], secrets: [] });
});
