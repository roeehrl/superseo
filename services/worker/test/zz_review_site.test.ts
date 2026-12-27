import { refuse } from '@superseo/api-contract/ops';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildProductSource } from '@superseo/testing/builders/product';
import { buildSitePage } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { buildChange } from '../../api/test/routes/main/source/world.ts';
import { webPage } from '../src/testing.ts';
import { html, sitemap, words } from './site/pages.ts';
import { createWorld, day, minute, org_id, type World } from './site/world.ts';
let world: World;
beforeAll(async () => { world = await createWorld(); }, 60_000);
beforeEach(() => world.reset());
afterAll(() => world?.close());
const adv = (ms: number) => world.app.clock.advance(ms);
async function change(site: any) {
  const { app } = world;
  const { version_id, venue_id } = await buildChange(app, { product_id: site.product_id },
    { files: [{ path: `content/a.md`, before: null, after: 'A', url: site.at('/guide') }] });
  const { id } = await buildPlacement(app.build, { org_id, product_id: site.product_id, venue_id, route: 'pull_request',
    pr_state: 'merged', state: 'live', live_verified_at: app.build.at(), verified_by: 'api', draft_version_id: version_id });
  return id as string;
}
const submit = (id: string) => world.app.as.member.ok('source.indexnow_submit', { placement_id: id });
const serveKey = (r: any) => { for (const { key_file } of r.sites) world.browser.serve(key_file.url, webPage(key_file.url, key_file.text, { content_type: 'text/plain' })); };
const notices = async (id: string) => (await world.app.find('placements', id) as any).indexnow_notices;

test('indexnow: unknown outcome then again at once', async () => {
  const site = await world.site();
  const id = await change(site);
  serveKey(await submit(id));
  await submit(id);
  world.answer(() => ({ status: 500 }));
  const e1 = await world.drive(world.run('send.indexnow', { org_id, placement_id: id }));
  console.log('A1', JSON.stringify(e1.map((e) => e.outcome)), JSON.stringify(await notices(id)), world.asked.length);
  world.answer(() => ({ status: 200 }));
  await adv(minute);
  const again = await submit(id).catch((e: any) => e.message);
  console.log('A2', JSON.stringify(again));
  const e2 = await world.drive(world.run('send.indexnow', { org_id, placement_id: id }));
  console.log('A3', JSON.stringify(e2.map((e) => e.outcome)), JSON.stringify(await notices(id)), JSON.stringify(world.asked.map((a) => a.body.urlList)));
});
test('indexnow: two changes of one address held by a pause', async () => {
  const site = await world.site();
  const a = await change(site); const b = await change(site);
  serveKey(await submit(a));
  world.answer(() => ({ status: 200 }));
  await world.app.as.admin.ok('org.outbound_pause', { reason: 'x' });
  await submit(a);
  await world.run('send.indexnow', { org_id, placement_id: a });
  await adv(11 * minute);
  await submit(b);
  await world.run('send.indexnow', { org_id, placement_id: b });
  await world.app.as.owner.ok('org.outbound_resume', {});
  await adv(60 * minute);
  await world.work('send.indexnow');
  console.log('B', JSON.stringify(world.asked.map((x) => x.body.urlList)), JSON.stringify([await notices(a), await notices(b)]));
});
const kind = 'collect.site_crawl' as const;
const payloadOf = (s: any) => ({ org_id, product_id: s.product_id, source_id: s.source_id });
async function toEnd(site: any) {
  let ends = await world.run(kind, payloadOf(site));
  const all = [...ends];
  for (let r = 0; ends.at(-1)?.outcome === 'waits' && r < 40; r += 1) {
    await adv(Math.max(0, (ends.at(-1)?.next ?? world.app.clock.now()).getTime() - world.app.clock.now().getTime()));
    ends = await world.work(kind); all.push(...ends);
  }
  return all.map((e) => e.outcome);
}
const rows = (s: any) => world.inOrg(sql<any>`select url, state, state_reason, title from site_pages where product_id = ${s.product_id} order by url`);
test('crawl: a date without a time', async () => {
  const site = await world.site();
  site.serve('/', html('Pad', words('Home'))); site.serve('/pricing', html('P', words('P')));
  site.serve('/sitemap.xml', sitemap([site.at('/g'), '2027-01-01']));
  site.serve('/g', html('Old', words('Old')));
  await toEnd(site); // 12 Jan 09:00
  site.serve('/sitemap.xml', sitemap([site.at('/g'), '2027-01-12']));
  site.serve('/g', html('New', words('New')));
  for (let d = 0; d < 5; d += 1) { await adv(day); const f = world.browser.fetched.length; const o = await toEnd(site);
    console.log('C', d, o, world.browser.fetched.slice(f).map((u) => u.replace(site.origin, '')), (await rows(site)).find((r) => r.url.endsWith('/g')).title); }
});
test('crawl: files of an abandoned crawl', async () => {
  const site = await world.site();
  const paths = Array.from({ length: 60 }, (_, at) => `/blog/p-${at}`);
  const all = ['/', '/pricing', ...paths];
  for (const p of all) site.serve(p, html(p, words(p)));
  site.serve('/sitemap.xml', sitemap(...paths.map((p) => [site.at(p)] as const)));
  await world.run(kind, payloadOf(site));
  for (const p of all) site.down(p);
  await adv(day);
  await world.worker.pool.query('delete from graphile_worker._private_jobs');
  for (const p of all) site.serve(p, html(p, words(p)));
  console.log('D', await toEnd(site));
  const keys = [...((world.app.fakes.files as any).keys?.() ?? (world.app.fakes.files as any).kept?.keys?.() ?? [])].filter((k: string) => k.includes(site.source_id));
  console.log('D keys', Object.keys(world.app.fakes.files as any), keys);
});
test('crawl: notice on a small site of a product with a large one', async () => {
  const site = await world.site();
  const two = await buildProductSource(world.app.build, { org_id, product_id: site.product_id, kind: 'site', url: 'https://big.example/' });
  for (let i = 0; i < 40; i += 1) await buildSitePage(world.app.build, { org_id, product_id: site.product_id, source_id: two.id, url: `https://big.example/${i}`, state: 'ok' });
  const paths = Array.from({ length: 12 }, (_, at) => `/blog/p-${at}`);
  for (const p of ['/', '/pricing', ...paths]) site.serve(p, html(p, words(p)));
  site.serve('/sitemap.xml', sitemap(...paths.map((p) => [site.at(p)] as const)));
  await toEnd(site);
  await adv(7 * day);
  for (const p of ['/pricing', ...paths]) world.browser.serve(site.at(p), { ...webPage(site.at('/maintenance'), html('Down for now', words('soon'))), redirects: 1 } as any);
  await toEnd(site);
  console.log('E', JSON.stringify((await rows(site)).filter((r) => !r.url.includes('big')).map((r) => [r.url, r.state, r.state_reason])));
});
const inc = (id: string, title: string, ups: [string, string][]) => { const w = ups.map(([when, text]) => ({ created: when, modified: when, when, text, status: 'X' }));
  return { id, begin: ups[0]![0], created: ups[0]![0], modified: ups.at(-1)![0], external_desc: title, updates: w.toReversed(), most_recent_update: w.at(-1), affected_products: [{ title: 'Ranking', id: 'rGHU1u87FJnkP6W2GwMi' }], uri: `incidents/${id}` }; };
const marks = () => world.inOrg(sql<any>`select kind, starts_on::text, ends_on::text, note from annotations where source='google_search_status'`);
test('status: two on one day', async () => {
  const f = [inc('a1', 'A update', [['2027-01-05T18:00:00+00:00', 'Released the A update.']]), inc('b1', 'B update', [['2027-01-05T19:00:00+00:00', 'Released the B update.']])];
  world.answer(() => ({ json: f }));
  for (let i = 0; i < 3; i += 1) { const e = await world.drive(world.run('collect.search_status', {})); console.log('F', e.map((x) => x.outcome), JSON.stringify(await marks())); await adv(day); }
  await world.inOrg(sql`delete from annotations where source = 'google_search_status'`);
});
test('status: two announced together, then one named day', async () => {
  const p = (n: string): [string, string] => ['2027-01-04T18:00:00+00:00', `Preannounced the ${n}. This update is scheduled to be released in January 2027.`];
  const r = (n: string): [string, string] => ['2027-01-11T18:00:00+00:00', `Released the ${n}.`];
  const f1 = [inc('a1', 'A core update', [r('A core update')]), inc('b1', 'B core update', [['2027-01-12T18:00:00+00:00', 'Released the B core update.']])];
  world.answer(() => ({ json: f1 }));
  await world.drive(world.run('collect.search_status', {})); console.log('G1', JSON.stringify(await marks()));
  const f2 = [f1[0], inc('b1', 'B core update', [['2027-01-12T18:00:00+00:00', 'Released the B core update on January 11, 2027.']])];
  world.answer(() => ({ json: f2 }));
  await adv(day);
  const e = await world.drive(world.run('collect.search_status', {})); console.log('G2', JSON.stringify(e), JSON.stringify(await marks()));
});
