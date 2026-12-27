import { codonic } from '@superseo/api/testing';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildPageSet } from '@superseo/testing/builders/search_answers';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { agentWith, createSourceWorld, type SourceWorld } from './world.ts';

const org_id = codonic.id;
let app: SourceWorld['app'];
let pad: string;
beforeAll(async () => {
  app = (await createSourceWorld()).app;
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
});
afterAll(() => app.close());

const update = (input: object) => app.as.member.ok('source.page_set_update', input);
const refused = (input: object) => app.as.member.refused('source.page_set_update', input);
const plan = {
  name: 'Open a format',
  dataset_source: 'The formats table',
  required_fields: ['format', 'limit'],
  completeness_min: 0.9,
  pilot_size: 30,
  kill_rule: 'Remove it with no impressions after three windows',
};
const { pilot_size: _, ...planShown } = plan;
const newSet = (state: string) =>
  buildPageSet(app.build, { org_id, product_id: pad, name: 'Formats', state });

describe('source.page_set_update', () => {
  test('plans a set, and starts its pilot', async () => {
    const set = await update({ product_id: pad, ...plan });
    expect(set).toMatchObject({
      ...planShown,
      product_id: pad,
      state: 'proposed',
      intent: '',
      pilot: { size: 30, started_at: null, reviewed: null },
      pages: { total: 0, indexed: 0, retired: 0 },
    });
    const pilot = await update({ page_set_id: set.id, state: 'pilot' });
    expect(pilot).toMatchObject({
      state: 'pilot',
      pilot: { started_at: app.clock.now().toISOString(), reviewed: null },
    });
    expect((await app.audit('source.page_set_update')).at(-1)).toMatchObject({
      record_id: set.id,
      details: { from: 'proposed', to: 'pilot', changed: ['state'] },
    });
  });

  test('a new set needs its product and every field but the intent', async () => {
    expect(await refused(plan)).toMatchObject({ reason: 'invalid', field: 'page_set_id' });
    for (const field of Object.keys(plan)) {
      const { [field as keyof typeof plan]: _, ...others } = plan;
      expect(await refused({ product_id: pad, ...others })).toMatchObject({ reason: 'invalid', field });
    }
    for (const wrong of [{ pilot_size: 24 }, { pilot_size: 51 }, { completeness_min: 0 }]) {
      expect(await refused({ product_id: pad, ...plan, ...wrong })).toMatchObject({ reason: 'invalid' });
    }
  });

  test('does not leave the pilot without a recorded review', async () => {
    const { id } = await newSet('pilot');
    expect(await refused({ page_set_id: id, state: 'expanding' })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.page_set_update' },
    });
    expect((await app.find('page_sets', id))?.state).toBe('pilot');
    const reviewed = await update({ page_set_id: id, review: 'Ten pages read. Two were thin.' });
    expect(reviewed).toMatchObject({
      state: 'pilot',
      pilot: {
        reviewed: {
          by: { via: null },
          at: app.clock.now().toISOString(),
          review: 'Ten pages read. Two were thin.',
        },
      },
    });
    expect(await update({ page_set_id: id, state: 'expanding' })).toMatchObject({ state: 'expanding' });
    const other = await newSet('pilot');
    expect(
      await update({ page_set_id: other.id, state: 'expanding', review: 'Ten pages read. All fine.' }),
      'both in one call',
    ).toMatchObject({ state: 'expanding' });
  });

  test('an agent of the platform records no review and expands nothing', async () => {
    const agent = await agentWith(app, pad, 'source.page_set_update');
    const { id } = await newSet('pilot');
    const review = 'It looks fine.';
    expect(await agent.refused('source.page_set_update', { page_set_id: id, review })).toMatchObject({
      reason: 'role',
    });
    await update({ page_set_id: id, review: 'Ten pages read.' });
    expect(
      await agent.refused('source.page_set_update', { page_set_id: id, state: 'expanding' }),
    ).toMatchObject({ reason: 'state' });
    expect(await agent.ok('source.page_set_update', { page_set_id: id, state: 'frozen' })).toMatchObject({
      state: 'frozen',
    });
  });

  test('a set that was frozen goes on only after a review that was made since', async () => {
    const { id } = await newSet('pilot');
    const review = 'Ten pages read.';
    const reviewed = await update({ page_set_id: id, review });
    await app.clock.advance(60_000);
    await update({ page_set_id: id, state: 'frozen' });
    await app.clock.advance(60_000);
    expect(await refused({ page_set_id: id, state: 'expanding' })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.page_set_update' },
    });
    // The same words again are a review of what is there now.
    const again = await update({ page_set_id: id, review });
    expect(again.pilot.reviewed?.at).not.toBe(reviewed.pilot.reviewed?.at);
    expect(await update({ page_set_id: id, state: 'expanding' })).toMatchObject({ state: 'expanding' });
  });

  test('freezes, expands again and is given up for good', async () => {
    const { id } = await newSet('expanding');
    expect(await update({ page_set_id: id, state: 'frozen' })).toMatchObject({ state: 'frozen' });
    const again = { page_set_id: id, state: 'expanding', review: 'The thin pages were rewritten.' };
    expect(await update(again)).toMatchObject({ state: 'expanding' });
    expect(await update({ page_set_id: id, state: 'retired' })).toMatchObject({ state: 'retired' });
    expect(await refused({ page_set_id: id, state: 'pilot' })).toMatchObject({ reason: 'state' });
    expect(await refused({ page_set_id: id, name: 'Other' })).toMatchObject({ reason: 'state' });
  });

  test('refuses a step back, a review of no pilot and an empty call', async () => {
    const { id } = await newSet('proposed');
    expect(await refused({ page_set_id: id, state: 'expanding', review: 'Read.' })).toMatchObject({
      reason: 'state',
    });
    expect(await refused({ page_set_id: id, review: 'Read.' })).toMatchObject({ reason: 'state' });
    expect(await refused({ page_set_id: id, state: 'frozen' })).toMatchObject({ reason: 'state' });
    expect(await refused({ page_set_id: id })).toMatchObject({ reason: 'invalid', field: 'state' });
    const other = (await buildProduct(app.build, { org_id })).id;
    expect(await refused({ page_set_id: id, product_id: other, name: 'A' })).toMatchObject({
      reason: 'invalid',
      field: 'product_id',
    });
    expect(await refused({ page_set_id: other, name: 'A' })).toMatchObject({ reason: 'not_found' });
  });

  test('changes the fields that differ, and says nothing when none does', async () => {
    const { id, name } = await newSet('proposed');
    const changed = await update({ page_set_id: id, name, completeness_min: 0.5, required_fields: ['a'] });
    expect(changed).toMatchObject({ completeness_min: 0.5, required_fields: ['a'] });
    expect((await app.audit('source.page_set_update')).at(-1)).toMatchObject({
      details: { changed: ['required_fields', 'completeness_min'] },
    });
    const events = (await app.events()).length;
    await update({ page_set_id: id, completeness_min: 0.5, state: 'proposed' });
    expect(await app.events()).toHaveLength(events);
  });

  test('an agent of one product sees no set of another', async () => {
    const other = (await buildProduct(app.build, { org_id })).id;
    const agent = await agentWith(app, other, 'source.page_set_update');
    const { id } = await newSet('proposed');
    expect(await agent.refused('source.page_set_update', { page_set_id: id, name: 'A' })).toMatchObject({
      reason: 'scope',
    });
  });
});
