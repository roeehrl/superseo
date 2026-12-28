import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildCitedSource, buildTrackedQuery } from '@superseo/testing/builders/search_answers';
import { afterAll, beforeAll } from 'vitest';
import { conforms } from '../../conforms.ts';
import {
  account,
  answer,
  aProduct,
  aSet,
  closedRound,
  named,
  org_id,
  prompt,
  released,
  us,
} from './sample/world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
  await account(app, 'chatgpt');
});
afterAll(() => app.close());

const source = async (app: TestApp) => ({
  source_id: (await buildCitedSource(app.build, { org_id, product_id: (await released(app)).product.id })).id,
});

const product = async (app: TestApp) => ({ product_id: (await released(app)).product.id });

conforms('main', 'sample', () => app, {
  'sample.set_get': product,
  'sample.prompt_list': product,
  'sample.prompt_get': async (app) => ({ prompt_id: (await released(app)).ids[0] ?? '' }),
  'sample.prompt_add': async (app) => ({
    product_id: (await aProduct(app)).id,
    setting: us,
    text: 'best software to check architectural drawings before submission',
    need: 'Check a plan set before it goes out',
    kind: 'best_of' as const,
  }),
  'sample.prompt_retire': async (app) => ({ prompt_id: (await released(app)).ids[0] ?? '' }),
  'sample.set_release': async (app) => {
    const { id } = await aProduct(app);
    await aSet(app, id, [(await prompt(app, id)).id]);
    return { product_id: id };
  },
  'sample.schedule_get': product,
  'sample.schedule_set': async (app) => ({ ...(await product(app)), day: 'friday' as const }),
  'sample.estimate': product,
  'sample.run': product,
  'sample.round_list': product,
  'sample.round_get': async (app) => ({
    round_id: (await closedRound(app, (await released(app)).set, 3)).id,
  }),
  'sample.list': product,
  'sample.get': async (app) => {
    const { product, set, ids } = await released(app);
    const round = await closedRound(app, set, 3);
    return {
      sample_id: (await answer(app, product.id, { prompt_id: ids[0] ?? '', round_id: round.id })).id,
    };
  },
  'sample.verdict_set': async (app) => {
    const { product, set, ids } = await released(app);
    const round = await closedRound(app, set, 3);
    return {
      sample_id: (await answer(app, product.id, { prompt_id: ids[0] ?? '', round_id: round.id })).id,
      named: true,
      named_first: false,
      note: 'Verified by hand',
    };
  },
  'sample.share': product,
  'sample.source_list': product,
  'sample.source_get': source,
  'sample.source_check': source,
  'sample.source_export': product,
  'sample.named_list': product,
  'sample.named_update': async (app) => ({
    named_product_id: (await named(app, (await aProduct(app)).id, 'Sheetwise')).id,
    is_competitor: true,
  }),
  'sample.tracked_query_list': product,
  'sample.tracked_query_add': async (app) => ({
    product_id: (await aProduct(app)).id,
    text: 'plan check software',
    ...us,
  }),
  'sample.tracked_query_remove': async (app) => ({
    tracked_query_id: (await buildTrackedQuery(app.build, { org_id, product_id: (await aProduct(app)).id }))
      .id,
  }),
});
