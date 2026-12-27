import { createTestApp, type TestApp } from '@superseo/api/testing';
import { afterAll, beforeAll } from 'vitest';
import { conforms } from '../../conforms.ts';
import { grown, words } from './insight/world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const saved = async () => {
  const { product, clicks } = await grown(app);
  return app.as.member.ok('insight.save', { ...words(clicks), product_id: product.id });
};

conforms('main', 'insight', () => app, {
  'insight.list': async () => ({ product_id: (await saved()).product_id }),
  'insight.get': async () => ({ insight_id: (await saved()).id }),
  'insight.save': async () => {
    const { product, clicks } = await grown(app);
    return { ...words(clicks), product_id: product.id };
  },
  'insight.dispute': async () => ({ insight_id: (await saved()).id, objection: 'The season explains it.' }),
  'insight.dismiss': async () => ({ insight_id: (await saved()).id }),
});
