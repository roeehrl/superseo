/** `insight.dispute` and `insight.dismiss`. Chapter 15 section 12.3, chapter 21 section 19. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildInsight, buildRevision } from '@superseo/testing/builders/measurement';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { oldProduct, org_id } from '../metric/world.ts';
import { agentWith } from '../source/world.ts';
import { grown, words } from './world.ts';

let app: TestApp;
let product_id: string;
beforeAll(async () => {
  app = await createTestApp();
  product_id = (await oldProduct(app)).id;
});
afterAll(() => app.close());

const missing = '00000000-0000-4000-8000-000000000001';
const objection = 'The season explains it.';
const insight = (values: object = {}) => buildInsight(app.build, { org_id, product_id, ...values });
const newest = async (name: string) => (await app.events()).filter((event) => event.name === name).at(-1);

describe('insight.dispute', () => {
  test('sends it back with the objection, for the Analyst to answer', async () => {
    const { id } = await insight();
    const made = await app.as.member.ok('insight.dispute', { insight_id: id, objection });
    expect(made).toMatchObject({ id, state: 'disputed', objection });
    expect(await newest('insight.disputed')).toMatchObject({ record_id: id, product_id });
    expect((await app.audit('insight.dispute')).at(-1)).toMatchObject({ reason: objection });
    const shown = await app.as.viewer.ok('insight.get', { insight_id: id });
    expect(shown.disputed?.by?.name).toBeTruthy();
    expect((await app.as.viewer.ok('insight.list', { states: ['disputed'] })).items).toMatchObject([{ id }]);
  });

  test('makes a revision that rests on it wait for a person', async () => {
    const { id: audience_id } = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id });
    const one = await insight();
    const two = await insight();
    const revision = (insight_ids: string[], values: object = {}) =>
      buildRevision(app.build, { org_id, product_id, campaign_id: campaign.id, insight_ids, ...values });
    const resting = await revision([two.id, one.id]);
    const apart = await revision([two.id]);
    const applied = await revision([one.id], { state: 'applied' });
    await app.as.member.ok('insight.dispute', { insight_id: one.id, objection });
    expect(await app.find('revisions', resting.id)).toMatchObject({
      state: 'proposed',
      default_action: 'wait',
    });
    expect(await app.find('revisions', apart.id)).toMatchObject({ default_action: 'accept' });
    expect(await app.find('revisions', applied.id)).toMatchObject({
      state: 'applied',
      default_action: 'accept',
    });
    expect((await app.audit('insight.dispute')).at(-1)?.details).toMatchObject({
      waiting_revision_ids: [resting.id],
    });
  });

  test('is answered by saving it again, and can be disputed once more', async () => {
    const { product, clicks } = await grown(app);
    const saved = await app.as.member.ok('insight.save', { ...words(clicks), product_id: product.id });
    const dispute = () => app.as.member.ok('insight.dispute', { insight_id: saved.id, objection });
    await dispute();
    const answered = await app.as.member.ok('insight.save', { ...words(clicks), answers_id: saved.id });
    expect(answered).toMatchObject({ id: saved.id, state: 'new' });
    expect(await dispute()).toMatchObject({ state: 'disputed' });
  });

  test.each(['disputed', 'dismissed', 'acted', 'superseded'])(
    'is refused for one that is %s',
    async (state) => {
      const { id } = await insight({ state });
      for (const [name, input] of [
        ['insight.dispute', { insight_id: id, objection }],
        ['insight.dismiss', { insight_id: id }],
      ] as const) {
        expect(await app.as.member.refused(name, input)).toMatchObject({ reason: 'state' });
      }
      expect(await app.find('insights', id)).toMatchObject({ state });
    },
  );

  test('needs an objection, and an insight of the caller', async () => {
    const { id } = await insight();
    const refused = (input: object) => app.as.member.refused('insight.dispute', { insight_id: id, ...input });
    expect(await refused({})).toMatchObject({ reason: 'invalid', field: 'objection' });
    expect(await refused({ objection: '  ' })).toMatchObject({ reason: 'invalid', field: 'objection' });
    expect(await refused({ insight_id: missing, objection })).toMatchObject({ reason: 'not_found' });
    const { id: other } = await oldProduct(app);
    for (const name of ['insight.dispute', 'insight.dismiss'] as const) {
      const agent = await agentWith(app, other, name);
      const input = { insight_id: id, ...(name === 'insight.dispute' ? { objection } : {}) };
      expect(await agent.refused(name, input)).toMatchObject({ reason: 'scope' });
    }
    const archived = await oldProduct(app, { state: 'archived' });
    const old = await insight({ product_id: archived.id });
    expect(await refused({ insight_id: old.id, objection })).toMatchObject({ reason: 'state' });
  });
});

test('insight.dismiss marks it as seen and not acted on', async () => {
  const { id } = await insight();
  expect(await app.as.member.ok('insight.dismiss', { insight_id: id })).toMatchObject({
    id,
    state: 'dismissed',
  });
  expect(await newest('insight.dismissed')).toMatchObject({ record_id: id, product_id });
  const shown = await app.as.viewer.ok('insight.get', { insight_id: id });
  expect(shown.dismissed?.by?.name).toBeTruthy();
});
