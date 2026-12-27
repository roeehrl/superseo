import { appendFileSync } from 'node:fs';
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildInsight, buildRevision } from '@superseo/testing/builders/measurement';
import { buildCampaign, buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, test } from 'vitest';
import { createPlaces } from './approval/world.ts';
let app: TestApp;
const org_id = codonic.id;
beforeAll(async () => { app = await createTestApp(); });
afterAll(() => app.close());
const day = 86_400_000;
const log = (name: string, v: unknown) => appendFileSync('/tmp/claude-0/s/395672907396/scratchpad/half2b.log', `## ${name} ${JSON.stringify(v)}\n`);
for (const kind of ['standing', 'person']) test(`b ${kind}`, async () => {
  const own = await createPlaces(app);
  const { id: plan_id } = await buildPlan(app.build, { org_id, product_id: own.product.id });
  const item = await buildPlanItem(app.build, { org_id, product_id: own.product.id, plan_id, state: 'accepted', default_action: 'accept', answer_by: app.build.at(-day), defaulted_at: app.build.at(-day) });
  const task = await own.task({ plan_item_id: item.id, state: 'needs_person', queue_group: 'approve', kind: 'community.weekly_post' });
  const st = kind === 'standing' ? await own.give({ hold_minutes: 600 } as never) : null;
  const { version, answer } = await own.ask({}, { task_id: task.id });
  let id = '';
  if (st) id = (await own.readAgain(version.id, st.id, 'agreed', 'fits')).released[0] ?? '';
  else {
    id = (answer as any).approval.id;
    const { fingerprint } = await app.as.owner.ok('approval.get', { approval_id: id });
    await app.as.owner.ok('approval.give', { approval_id: id, fingerprint });
  }
  const a: any = id === '' ? null : await app.find('approvals', id);
  log(`b ${kind}`, [app.clock.now(), id, a?.state, a?.leaves_at, a?.sending_since, (await app.find('tasks', task.id))?.state]);
  log(`b ${kind} undo`, await app.as.member.call('decision.undo', { decision_id: `plan_item:${item.id}` }));
});
test('e', async () => {
  const own = await createPlaces(app);
  const st = await own.give();
  const { version } = await own.ask();
  const [id = ''] = (await own.readAgain(version.id, st.id, 'agreed', 'fits')).released;
  await own.change('approvals', id, { refused_at: app.build.at() } as never);
  log('e list', (await app.as.member.ok('standing.release_list', { standing_approval_id: st.id })).counts);
  log('e get', ((await app.as.member.ok('standing.get', { standing_approval_id: st.id })) as any).leaves_later);
});
test('g', async () => {
  const { id: product_id } = await buildProduct(app.build, { org_id });
  const { id: audience_id } = await buildAudience(app.build, { org_id, product_id });
  const { id: campaign_id } = await buildCampaign(app.build, { org_id, product_id, audience_id, state: 'active', brief: 'Before' });
  const insight = await buildInsight(app.build, { org_id, product_id });
  const { id } = await buildRevision(app.build, { org_id, product_id, campaign_id, insight_ids: [insight.id], state: 'accepted', default_action: 'accept', answer_by: app.build.at(-day), defaulted_at: app.build.at(-day) });
  const agent = app.platformAgent('supervisor', { productId: product_id });
  await agent.ok('campaign.save', { campaign_id, revision_id: id, brief: 'After' });
  log('g row', await app.find('revisions', id));
  log('g undo', await app.as.member.call('decision.undo', { record_kind: 'revision', record_id: id }));
  log('g after', [(await app.find('campaigns', campaign_id))?.brief, (await app.find('revisions', id))?.state]);
  log('g back1', await agent.call('campaign.save', { campaign_id, brief: 'Before' }));
  log('g back2', await agent.call('campaign.save', { campaign_id, brief: 'Before', revision_id: id }));
});
