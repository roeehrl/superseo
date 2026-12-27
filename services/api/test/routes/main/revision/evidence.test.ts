import { createTestApp, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildInsight, buildMechanismCheck, buildRevision } from '@superseo/testing/builders/measurement';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { grown, words } from '../insight/world.ts';
import { org_id, window } from '../metric/world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

describe('revision.list', () => {
  test('names what each revision rests on: the sentence with its numbers, its sources and its window', async () => {
    const { product, clicks, sessions } = await grown(app);
    const product_id = product.id;
    const { id: audience_id } = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id });
    const first = await app.as.member.ok('insight.save', {
      product_id,
      ...words(clicks),
      evidence: [clicks, sessions],
    });
    const task = await buildTask(app.build, { org_id, product_id });
    const check = await buildMechanismCheck(app.build, { org_id, product_id, task_id: task.id });
    const second = await buildInsight(app.build, {
      org_id,
      product_id,
      sentence: 'The page was found.',
      evidence: json([`check:${check.id}`]) as never,
    });
    const revision = await buildRevision(app.build, {
      org_id,
      product_id,
      campaign_id: campaign.id,
      insight_ids: [first.id, second.id],
    });
    const { items } = await app.as.viewer.ok('revision.list', { campaign_id: campaign.id });
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe(revision.id);
    expect(items[0]?.rests_on).toEqual([
      {
        insight_id: first.id,
        sentence: 'Clicks went from 280 to 560 in 28 days.',
        confidence: first.confidence,
        sources: [expect.stringContaining('Search Console'), expect.any(String)],
        window,
      },
      {
        insight_id: second.id,
        sentence: 'The page was found.',
        confidence: 'fact',
        sources: ['A mechanism check'],
        window: null,
      },
    ]);
  });
});
