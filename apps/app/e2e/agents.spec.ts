/** Main path end-to-end flow for Agents, Runs, RunDetail, and Diagrams against the real API and sample world. */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('opens Agents, Runs, RunDetail, and Diagrams with sample records', async ({ open, platform }) => {
  const page = await open(people.dana, { at: '/agents' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('agent-tree-card')).toBeVisible();
  await expect(page.getByTestId(`agent-${sampleIds.agents.orchestrator}`)).toBeVisible();
  await expect(page.getByTestId('cost')).toBeVisible();
  await expect(page.getByTestId('pause')).toBeVisible();

  await page.goto(`/agents?agent=${sampleIds.agents.mrfix}`);
  await expect(page.getByTestId('agent-panel')).toBeVisible();

  // Runs: live list, activity chart, filters
  await page.goto('/runs');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('chart')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Runs' })).toBeVisible();

  // RunDetail: step tree, step detail, around card
  await page.goto(`/runs/${sampleIds.runs.second_wave}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('steps-card')).toBeVisible();
  await expect(page.getByTestId('cost')).toBeVisible();
  await expect(page.getByTestId('around')).toBeVisible();

  // Diagrams: product strategy map, agent map, insights reading, coding agent call
  await page.goto('/agents/diagrams?product=mrfix&diagram=strategy');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('diagram-card')).toBeVisible();
  await expect(page.getByTestId('reading')).toBeVisible();
  await expect(page.getByTestId('agents-map-card')).toBeVisible();
  await expect(page.getByTestId('agent-call-card')).toBeVisible();

  await endsWell(platform, { operations: [], events: [], tasks: [], secrets: [] });
});
