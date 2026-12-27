import { appendFileSync } from 'node:fs';
import { buildSitePage } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { indexed, site } from '../../../packages/connectors/test/google_search_console.recordings.ts';
import { property } from '../../../packages/connectors/test/google_analytics.recordings.ts';
import { analytics } from './search_numbers/analytics.ts';
import { searchConsole } from './search_numbers/google.ts';
import { createWorld, googleError, org_id, type World } from './search_numbers/world.ts';
let world: World;
beforeAll(async () => { world = await createWorld(); }, 60_000);
beforeEach(() => world.reset());
afterAll(() => world?.close());
const credential = { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' };
const log = (...a: unknown[]) => appendFileSync('/tmp/claude-0/s/395672907396/scratchpad/zz_out.txt', `${JSON.stringify(a)}\n`);
const google = (source: string, more: object = {}) =>
  world.source({ source, provider: 'google_search_console', credential, target: site, ...more });

test('1 ai clicks', async () => {
  const { id, product_id } = await google('search_console');
  const g = 'https://codonic.dev/guide';
  world.answer(searchConsole({
    'web overall': { '2027-01-08': { total: [10, 400, 8] } },
    'web generativeAi': { '2027-01-08': { total: [undefined, 700], rows: { page: [[[g], undefined, 700]] } } } }));
  await world.collect('collect.search_console', id);
  log('AI', await world.app.as.viewer.ok('metric.search_report', { product_id, scope: 'generative_ai', window: '28d', by: 'page' } as never));
});
test('2 failed inspection', async () => {
  await world.inOrg(sql`delete from site_pages where org_id = ${org_id}`);
  const { id, product_id } = await google('search_console_inspection', { values: { last_ok_at: new Date('2027-01-11T12:00:00Z') } });
  const base = { org_id, product_id, created_at: new Date('2026-10-01T00:00:00Z'), index_checked_at: new Date('2027-01-05T00:00:00Z'), index_state: 'Submitted and indexed', content_changed_at: new Date('2027-01-11T00:00:00Z') };
  await buildSitePage(world.app.build, { ...base, url: 'https://codonic.dev/bad' } as never);
  await buildSitePage(world.app.build, { ...base, url: 'https://codonic.dev/good' } as never);
  const answer = () => world.answer(({ body }) => String(body.inspectionUrl).endsWith('/bad')
    ? googleError(400, 'INVALID_ARGUMENT', 'Request contains an invalid argument', 'badRequest')
    : { json: indexed(String(body.inspectionUrl)) });
  answer();
  await world.collect('collect.search_console_inspection', id);
  log('INDEXED', await world.values(product_id, 'search.indexed'));
  world.app.clock.set('2027-01-13T12:00:00Z'); answer();
  await world.collect('collect.search_console_inspection', id);
  log('NEXT DAY ASKED', world.asked.map(({ body }) => body.inspectionUrl));
});
test('3 target changed', async () => {
  const { app } = world;
  const other = 'https://other.example/';
  const { id, product_id, connection_id } = await google('search_console');
  await world.inOrg(sql`update connections set selected_resources = array[${site}, ${other}] where id = ${connection_id}`);
  world.answer(searchConsole({ 'web overall': { '2026-12-20': { total: [2, 100, 9] }, '2027-01-10': { total: [5, 90, 7] } } }));
  await world.collect('collect.search_console', id);
  await app.as.admin.ok('metric.source_set', { metric_source_id: id, target: other } as never);
  world.answer(searchConsole({ 'web overall': { '2026-12-20': { total: [200, 1000, 9] }, '2026-12-21': { total: [300, 1000, 9] }, '2027-01-10': { total: [500, 900, 7] } } }));
  log('ENDS', await world.collect('collect.search_console', id));
  log('RANGE', world.asked[0]?.body, String(world.asked[0]?.url));
  log('CLICKS', (await world.values(product_id, 'search.clicks')).map(({ day, value }) => [day, value]));
  log('MARKS', await world.inOrg(sql`select * from annotations where product_id = ${product_id}`));
});
test('4 own subdomain', async () => {
  const shop = 'https://shop.example/';
  const { id, product_id } = await world.source({ source: 'bing_webmaster', provider: 'bing_webmaster', credential: { api_key: 'made-up-bing-key-9f3c2b7a41d8' }, target: shop });
  world.answer(({ url }) => {
    const m = url.pathname.split('/').at(-1);
    if (m === 'GetLinkCounts') return { json: { d: { Links: [{ Url: shop, Count: 2 }], TotalPages: 1 } } };
    if (m === 'GetUrlLinks') return { json: { d: { Details: [{ Url: 'https://docs.shop.example/a', AnchorText: 'x' }], TotalPages: 1 } } };
    return { json: { d: [] } };
  });
  log(await world.collect('collect.bing_webmaster', id));
  log('EARNED', await world.inOrg(sql`select from_url,to_url from earned_links where product_id=${product_id}`));
});
test('5 shared property no site', async () => {
  await world.inOrg(sql`delete from metric_sources where org_id = ${org_id} and source = 'analytics'`);
  const mk = (name: string) => world.source({ source: 'analytics', provider: 'google_analytics', credential, target: property, name });
  const one = await mk('One');
  const visits = [{ date: '2027-01-08', host: 'www.hopsesh.example', sessions: 5 }, { date: '2027-01-08', host: 'codonic.dev', sessions: 8 }];
  world.answer(analytics(visits as never));
  await world.collect('collect.analytics', one.id);
  const two = await mk('Two');
  await world.collect('collect.analytics', two.id);
  for (const p of [one, two]) log('SHARED', (await world.values(p.product_id, 'site.sessions')).map(({ value, dimensions }) => [value, dimensions]));
  await world.inOrg(sql`insert into product_sources (org_id, product_id, kind, url) values (${org_id}, ${one.product_id}, 'site', 'https://codonic.dev/')`);
  world.answer(analytics(visits as never));
  await world.collect('collect.analytics', one.id);
  log('AFTER', (await world.values(one.product_id, 'site.sessions')).map(({ value, dimensions }) => [value, dimensions]), await world.inOrg(sql`select * from annotations where product_id=${one.product_id}`));
});
test('6 now after a failed try, and raw of a wait', async () => {
  const { id } = await google('search_console_sitemaps');
  world.answer(() => ({ json: { sitemap: 'nonsense' } }));
  log(await world.collect('collect.search_console_sitemaps', id));
  await world.app.as.admin.ok('metric.collect', { metric_source_id: id });
  world.answer(() => ({ json: {} }));
  log('NOW', await world.collect('collect.search_console_sitemaps', id), (await world.runs(id)).map((r) => r.state));
  const files = world.app.main.api.ports.files as never as Record<string, unknown>;
  log(Object.keys(files));
});
test('7 raw of a wait', async () => {
  const { id, product_id } = await google('search_console');
  const whole = searchConsole({ 'web overall': { '2026-12-20': { total: [2, 100, 9], rows: { query: [[['a'], 1, 6, 9]] } }, '2027-01-10': { total: [5, 90, 7], rows: { query: [[['b'], 1, 6, 9]] } } } });
  const kept: string[] = [];
  const files = world.app.main.api.ports.files;
  const put = files.put.bind(files);
  (files as { put: unknown }).put = (f: { key: string }) => { kept.push(f.key); return put(f as never); };
  world.answer((a) => a.body.startDate === '2026-12-20' && a.body.endDate === '2026-12-20' ? ({ ...googleError(403, 'PERMISSION_DENIED', 'Search Analytics load quota exceeded.', 'quotaExceeded'), headers: { date: 'Tue, 12 Jan 2027 09:00:00 GMT' } }) : whole(a));
  const ends = await world.drive(world.collect('collect.search_console', id));
  log(ends, (await world.runs(id)).map((r) => [r.state, r.raw_file_key, r.error]));
  const first = [...kept]; 
  const next = (ends[0] as { next?: Date }).next;
  if (next) world.app.clock.set(next);
  world.answer(whole); await world.inOrg(sql`update connections set slowed_until = null`).catch((e: Error) => log(e.message));
  await world.inOrg(sql`update connections set state='healthy' where org_id=${org_id}`);
  log('SECOND', await world.drive(world.work('collect.search_console')), (await world.runs(id)).map((r) => [r.state, r.raw_file_key, r.error]));
  const { readRaw } = await import('@superseo/connectors');
  const [run] = await world.runs(id);
  const raw = await readRaw(files, String(run?.raw_file_key));
  log('RAW has first pass day 01-10 rows', JSON.stringify(raw).includes('"b"'), 'parts first pass', first.filter((k) => !k.endsWith('index.json')).length);
  let still = 0; for (const k of first) if ((await files.get(k)) !== null) still += 1;
  log('still stored of first pass', still, 'rows', await world.inOrg(sql`select date::text, query, collector_run_id, raw_row from search_rows where product_id=${product_id} and query is not null`));
});
