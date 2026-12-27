/** Deleting an archived product with what is its own. Chapter 20 section 3, chapter 21 section 2, D33. */
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { buildApproval, buildDraft, buildLink, buildPlacement } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildLead, buildLeadPerson, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import {
  buildAudience,
  buildFact,
  buildProduct,
  buildProductProfile,
} from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';

let app: TestApp;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const asOwner = <Row>(query: ReturnType<typeof sql<Row>>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await query.execute(trx)).rows);
const file = (values: object) =>
  app.build.row('files', {
    org_id,
    kind: 'upload',
    state: 'ready',
    name: 'icon.png',
    r2_key: `org/${org_id}/upload/${app.build.next()}`,
    content_type: 'image/png',
    size_bytes: 10,
    ready_at: app.build.at(),
    ...values,
  } as never) as Promise<{ id: string; r2_key: string }>;

test('is refused until the product is archived', async () => {
  const { id: product_id } = await buildProduct(app.build, { org_id, state: 'planned' });
  const refusal = {
    reason: 'state',
    next: { text: 'It is planned. Archive it first.', operation: 'product.archive' },
  };
  expect(await app.as.admin.call('product.delete', { product_id })).toMatchObject({ refusal });
  expect(await app.as.admin.refused('product.delete', { product_id })).toMatchObject(refusal);
  expect(await app.find('products', product_id)).toBeDefined();
});

test('takes its plan, drafts and numbers, and leaves placements and the do-not-contact list', async () => {
  const product = await buildProduct(app.build, { org_id, state: 'archived', name: 'Pad', key: 'pad-gone' });
  const of = { org_id, product_id: product.id };
  const kept = await buildProduct(app.build, { org_id, state: 'planned' });
  const venue_id = (await buildVenue(app.build)).id;
  const run = await buildRun(app.build, { ...of, state: 'done' });
  await buildProductProfile(app.build, { ...of, run_id: run.id });
  await buildFact(app.build, of);
  const audience = await buildAudience(app.build, of);
  const campaign = await buildCampaign(app.build, { ...of, audience_id: audience.id });
  const plan = await buildPlan(app.build, of);
  const item = await buildPlanItem(app.build, { ...of, plan_id: plan.id, campaign_id: campaign.id });
  const task = await buildTask(app.build, { ...of, plan_item_id: item.id, campaign_id: campaign.id });
  const { draft, version } = await buildDraft(app.build, { ...of, venue_id });
  const lead = await buildLead(app.build, { ...of, audience_id: audience.id, campaign_id: campaign.id });
  await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
  // What a kept row points at is gone in three tables at once.
  const placement = await buildPlacement(app.build, {
    ...of,
    venue_id,
    task_id: task.id,
    campaign_id: campaign.id,
    draft_version_id: version.id,
  });
  const link = await buildLink(app.build, { ...of, task_id: task.id, campaign_id: campaign.id });
  const approval = await buildApproval(app.build, {
    ...of,
    task_id: task.id,
    campaign_id: campaign.id,
    draft_version_id: version.id,
    state: 'cancelled',
    cancel_reason: 'It changed',
    cancelled_at: app.build.at(),
  });
  const suppressed = await buildSuppression(app.build, { org_id });
  // Another product's run that this product's runs started, and that repeats one of them.
  const other = await buildRun(app.build, {
    org_id,
    product_id: kept.id,
    parent_run_id: run.id,
    source_run_id: run.id,
    state: 'done',
  });
  const icon = await file({ product_id: product.id });
  const shot = await file({ kind: 'capture' });
  await asOwner(sql`update placements set capture = ${shot.id} where id = ${placement.id}`);
  const upload = await file({});
  await app.build.row('product_sources', { ...of, kind: 'documents', file_id: upload.id } as never);
  const shared = await file({});
  for (const product_id of [product.id, kept.id]) {
    await app.build.row('product_sources', {
      org_id,
      product_id,
      kind: 'documents',
      file_id: shared.id,
    } as never);
  }

  const asks = await app.as.admin.call('product.delete', { product_id: product.id });
  expect(asks.status === 'needs_confirm' ? asks.would.what : '').toMatch(
    /1 fact, 1 plan item, 1 task, 1 draft, 1 lead, 1 run\. Its 1 placement and the do-not-contact list stay/,
  );
  expect(await app.find('products', product.id)).toBeDefined();
  expect(
    await app.as.admin.ok('product.delete', { product_id: product.id, reason: 'It was sold' }),
  ).toMatchObject({
    product_id: product.id,
    key: 'pad-gone',
    name: 'Pad',
    deleted: expect.arrayContaining([{ kind: 'drafts', count: 1 }]),
    placements_kept: 1,
  });

  for (const [table, id] of [
    ['products', product.id],
    ['campaigns', campaign.id],
    ['plan_items', item.id],
    ['tasks', task.id],
    ['drafts', draft.id],
    ['leads', lead.id],
    ['runs', run.id],
  ] as const) {
    expect(await app.find(table, id), table).toBeUndefined();
  }
  expect(await app.find('placements', placement.id)).toMatchObject({
    product_id: null,
    task_id: null,
    campaign_id: null,
    draft_version_id: null,
  });
  expect(await app.find('links', link.id)).toMatchObject({ product_id: null, task_id: null });
  expect(await app.find('approvals', approval.id)).toMatchObject({ product_id: null, state: 'cancelled' });
  expect(await app.find('suppression', suppressed.id)).toBeDefined();
  expect(await app.find('runs', other.id)).toMatchObject({ parent_run_id: null, source_run_id: null });
  for (const { id } of [icon, upload]) {
    expect(await app.find('files', id)).toMatchObject({ state: 'deleted', deleted_at: app.clock.now() });
  }
  for (const { id } of [shot, shared]) expect(await app.find('files', id)).toMatchObject({ state: 'ready' });

  expect((await app.events()).filter(({ record_id }) => record_id === product.id)).toMatchObject([
    { name: 'product.deleted', state_before: 'archived' },
  ]);
  expect((await app.audit('product.delete')).at(-1)).toMatchObject({
    reason: 'It was sold',
  });
  expect(app.fakes.jobs.of('runway.compute').length).toBeGreaterThan(0);
  expect(await app.as.admin.refused('product.delete', { product_id: product.id })).toMatchObject({
    reason: 'not_found',
  });
});

test('gives each raw file of its collectors and samples a row, so that its bytes are removed', async () => {
  const { id: product_id } = await buildProduct(app.build, { org_id, state: 'archived' });
  const key = `org/${org_id}/raw/${app.build.next()}`;
  const [source] = await asOwner<{ id: string }>(sql`insert into metric_sources (org_id, product_id, source)
    values (${org_id}, ${product_id}, 'gsc') returning id`);
  await asOwner(sql`insert into collector_runs (org_id, product_id, metric_source_id, state, raw_file_key,
      started_at, ended_at)
    values (${org_id}, ${product_id}, ${source?.id}, 'ok', ${key}, app.now(), app.now())`);
  await app.as.admin.ok('product.delete', { product_id });
  expect(await asOwner(sql`select state, kind, product_id from files where r2_key = ${key}`)).toEqual([
    { state: 'deleted', kind: 'capture', product_id: null },
  ]);
});

test('no organization reaches the product of another', async () => {
  const { id } = await buildProduct(app.build, { org_id: tidewater.id, state: 'archived' });
  expect(await app.as.admin.refused('product.delete', { product_id: id })).toMatchObject({
    reason: 'not_found',
  });
  expect(await app.find('products', id)).toBeDefined();
});

/** A later table that hangs on a product has to join the list, or the deletion could be refused half way. */
test('the list of what goes has every table, what points at a row before that row', async () => {
  const parts = await asOwner<{ part: number; source: string }>(
    sql`select part, source from app.product_parts()`,
  );
  const placeOf = new Map(parts.map(({ source, part }) => [source, part]));
  const keys = await asOwner<{ child: string; parent: string }>(sql`
    with recursive reached (id) as (
      select 'products'::regclass::oid
      union
      select c.conrelid from reached r join pg_constraint c on c.confrelid = r.id
        join pg_class k on k.oid = c.conrelid and not k.relispartition
        where c.contype = 'f' and c.confdeltype = 'c')
    select distinct c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent
      from pg_constraint c join pg_class k on k.oid = c.conrelid and not k.relispartition
      where c.contype = 'f' and c.confdeltype = 'c' and c.conrelid <> c.confrelid
        and c.confrelid in (select id from reached)`);
  const named = await asOwner<{ source: string }>(sql`select distinct c.conrelid::regclass::text as source
    from pg_constraint c join pg_class k on k.oid = c.conrelid and not k.relispartition
    where c.contype = 'f' and c.confdeltype = 'c' and c.confrelid = 'products'::regclass`);
  expect(named.filter(({ source }) => !placeOf.has(source))).toEqual([]);
  const wrong = keys.filter(({ child, parent }) => {
    const [first, second] = [placeOf.get(child), placeOf.get(parent)];
    return first !== undefined && second !== undefined && first >= second;
  });
  expect(wrong).toEqual([]);
});
