/** What the tests of `insight` share: a product whose clicks and sessions grew, and an insight about them. */
import type { TestApp } from '@superseo/api/testing';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { before, daysOf, fill, oldProduct, org_id, window } from '../metric/world.ts';

/** The clicks doubled and so did the sessions, in two sources that know nothing of each other. */
export async function grown(app: TestApp) {
  const product = await oldProduct(app);
  const put = async (metric_key: string, source: string, was: number, is: number) => {
    await fill(app, daysOf(before), { product_id: product.id, metric_key, source, value: was });
    await fill(app, daysOf(window), { product_id: product.id, metric_key, source, value: is });
    return (await app.as.viewer.ok('metric.get', { metric: metric_key, product_id: product.id })).lineage;
  };
  return {
    product,
    impressions: await put('search.impressions', 'search_console', 100, 200),
    clicks: await put('search.clicks', 'search_console', 10, 20),
    sessions: await put('site.sessions', 'analytics', 30, 60),
  };
}

/** A supervisor of the product, and the Analyst's run that it started: 15 section 12.1. */
export async function supervised(app: TestApp, product_id: string) {
  const own = await buildRun(app.build, { org_id, product_id });
  const child = (more: object = {}) =>
    buildRun(app.build, { org_id, product_id, agent_type: 'analyst', parent_run_id: own.id, ...more });
  const caller = app.caller({
    kind: 'platform_agent',
    server: 'main',
    channel: null,
    orgId: org_id,
    agentType: 'supervisor',
    runId: own.id,
    productId: product_id,
    operations: new Set(['insight.save', 'metric.query']),
  });
  return { own, child, caller };
}

export const words = (lineage: string) => ({
  surface: 'search' as const,
  kind: 'change' as const,
  sentence: 'Clicks went from {before} to {now} in 28 days.',
  slots: [
    { slot: 'before', lineage, value: 'before' as const },
    { slot: 'now', lineage, value: 'now' as const },
  ],
  evidence: [lineage],
  confidence: 'possible' as const,
  confidence_reason: 'It rests on one source.',
  mechanism: 'The comparison page was found.',
  other_explanations: ['The season'],
});
