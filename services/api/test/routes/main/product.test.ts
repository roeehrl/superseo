import { codonic, people, type TestApp, tidewater } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildAudience, buildProduct, buildProductProfile } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import { createSourceWorld, type SourceWorld } from './source/world.ts';

let world: SourceWorld;
let app: TestApp;
const org_id = codonic.id;
beforeAll(async () => {
  world = await createSourceWorld();
  app = world.app;
});
afterAll(() => app.close());

const product = async (values: Partial<Parameters<typeof buildProduct>[1]> = {}) =>
  (await buildProduct(app.build, { org_id, ...values })).id;
const withSource = async () => {
  const id = await product();
  await app.build.row('product_sources', {
    org_id,
    product_id: id,
    kind: 'site',
    url: `https://${id}.example`,
  });
  return id;
};

conforms(
  'main',
  'product',
  () => app,
  {
    'product.list': async () => {
      await product();
      return {};
    },
    'product.get': async () => ({ product_id: await product() }),
    'product.register': () => ({ name: 'Pad', links: ['https://pad.example'] }),
    'product.links_check': () => ({ links: ['https://pad.example'] }),
    'product.diagram_get': async () => {
      const id = await product();
      await buildAudience(app.build, { org_id, product_id: id });
      return { product_id: id, diagram: 'relationships' as const };
    },
    'product.update': async () => ({ product_id: await product(), name: `Pad ${app.build.next()}` }),
    'product.learn': async () => ({ product_id: await withSource() }),
    'product.profile_get': async () => {
      const id = await product();
      await buildProductProfile(app.build, { org_id, product_id: id });
      return { product_id: id };
    },
    'product.profile_save': async () => {
      const id = await product({ state: 'profile_proposed' });
      return { product_id: id, one_line: 'A pad for sketches' };
    },
    'product.question_answer': async () => {
      const id = await product({ state: 'planned' });
      await buildProductProfile(app.build, {
        org_id,
        product_id: id,
        questions: json([{ id: 'q1', question: 'Does it run on Windows?', choices: ['Yes', 'No'] }]) as never,
      });
      return { product_id: id, question_id: 'q1', answer: 'Yes', fact: 'It runs on Windows' };
    },
    'product.profile_confirm': async () => {
      const id = await product({ state: 'profile_proposed' });
      await buildProductProfile(app.build, {
        org_id,
        product_id: id,
        version: 1,
        proposed_type: 'store_app',
      });
      const { proposed } = await app.as.viewer.ok('product.profile_get', { product_id: id });
      return { product_id: id, version: 1, fingerprint: proposed.fingerprint };
    },
    'product.pause': async () => ({ product_id: await product({ state: 'planned' }) }),
    'product.resume': async () => ({
      product_id: await product({ state: 'planned', paused: true, paused_at: app.build.at() }),
    }),
    'product.archive': async () => ({ product_id: await product({ state: 'planned' }) }),
    'product.restore': async () => ({ product_id: await product({ state: 'archived' }) }),
    'product.delete': async () => ({ product_id: await product({ state: 'archived' }) }),
  },
  {
    // A person may take a source away while the run reads it, so one that is gone is left out of the record.
    unread: { 'product.profile_save': { sources_read: 'it is left out' } },
    anyProduct: { 'product.profile_save': { sources_read: 'it is left out' } },
  },
);

describe('product.list', () => {
  test('gives the newest first, in pages, and leaves out the archived', async () => {
    await app.clock.advance(1000);
    const own = await buildProduct(app.build, { org_id: tidewater.id, name: 'First', key: 'list-first' });
    await app.clock.advance(1000);
    const second = await buildProduct(app.build, {
      org_id: tidewater.id,
      name: 'Second',
      key: 'list-second',
      type: 'open_source',
      state: 'planned',
      paused: true,
      paused_at: app.build.at(),
    });
    const archived = await buildProduct(app.build, { org_id: tidewater.id, state: 'archived' });
    const page = await app.other.ok('product.list', { limit: 1 });
    expect(page.items).toMatchObject([
      {
        id: second.id,
        key: 'list-second',
        type: 'open_source',
        state: 'planned',
        paused: true,
        onboarding: null,
      },
    ]);
    const next = await app.other.ok('product.list', { limit: 50, cursor: page.next_cursor ?? '' });
    expect(next.items[0]).toMatchObject({ id: own.id, onboarding: 'learning', one_line: null, type: null });
    expect(next.items.map(({ id }) => id)).not.toContain(second.id);
    const all = await app.other.ok('product.list', { states: ['archived'] });
    expect(all.items).toMatchObject([{ id: archived.id, state: 'archived', onboarding: null }]);
    const byKey = await app.other.ok('product.list', { key: 'list-first' });
    expect(byKey.items.map(({ id }) => id)).toEqual([own.id]);
  });

  test('gives an agent of one product that product alone', async () => {
    const mine = await product();
    await product();
    const agent = app.platformAgent('supervisor', { productId: mine });
    expect((await agent.ok('product.list', {})).items.map(({ id }) => id)).toEqual([mine]);
    expect((await agent.ok('product.list', { key: 'list-second' })).items).toEqual([]);
  });
});

describe('product.update', () => {
  test('changes what is given, keeps the key and the rest, and says what changed', async () => {
    const { id, key } = await buildProduct(app.build, { org_id, name: 'Old', key: 'old-name' });
    const changed = await app.as.member.ok('product.update', {
      product_id: id,
      name: 'New name',
      type: 'browser_extension',
      languages: ['en', 'pt-BR', 'en'],
      weekly_minutes: 90,
    });
    expect(changed).toMatchObject({
      id,
      key,
      name: 'New name',
      type: 'browser_extension',
      languages: ['en', 'pt-BR'],
      weekly_minutes: 90,
      surfaces: ['search', 'answers', 'stores', 'communities', 'outreach', 'site'],
    });
    expect(await app.find('products', id)).toMatchObject({ key: 'old-name', name: 'New name' });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'product.update',
      record_kind: 'product',
      record_id: id,
      product_id: id,
      membership_id: people.lin.membershipId,
    });
    expect((await app.audit('product.update')).at(-1)?.details).toMatchObject({
      changed: ['name', 'type', 'languages', 'weekly_minutes'],
    });
    const cleared = await app.as.member.ok('product.update', { product_id: id, languages: [] });
    expect(cleared).toMatchObject({ name: 'New name', languages: [], weekly_minutes: 90 });
  });

  test('leaves no event when all is so already', async () => {
    const id = await product();
    await app.as.member.ok('product.update', { product_id: id, weekly_minutes: 15 });
    const before = (await app.events()).length;
    await app.as.member.ok('product.update', { product_id: id, weekly_minutes: 15 });
    expect((await app.events()).length).toBe(before);
  });

  test('refuses no field, a wrong language, and an archived product', async () => {
    const id = await product();
    expect(await app.as.member.refused('product.update', { product_id: id })).toMatchObject({
      reason: 'invalid',
      field: 'name',
    });
    expect(
      await app.as.member.refused('product.update', { product_id: id, languages: ['English'] }),
    ).toMatchObject({ reason: 'invalid' });
    const gone = await buildProduct(app.build, { org_id, state: 'archived' });
    expect(await app.as.member.refused('product.update', { product_id: gone.id, name: 'X' })).toMatchObject({
      reason: 'state',
      next: { operation: 'product.restore' },
    });
  });
});

describe('products.state_changed_at', () => {
  test('moves with the state and with nothing else', async () => {
    const id = await withSource();
    const { state_changed_at: made } = await app.as.member.ok('product.update', {
      product_id: id,
      weekly_minutes: 5,
    });
    await app.clock.advance(60_000);
    const same = await app.as.member.ok('product.update', { product_id: id, weekly_minutes: 6 });
    expect(same.state_changed_at).toBe(made);
    await app.as.member.ok('product.learn', { product_id: id });
    const later = await app.as.member.ok('product.update', { product_id: id, weekly_minutes: 7 });
    expect(Date.parse(later.state_changed_at)).toBe(app.clock.now().getTime());
  });
});
