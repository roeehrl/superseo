/** What marks a page of the site, and what takes the mark away. Chapter 09 section 5.5. */
import { codonic } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildAnnotation, buildReading } from '@superseo/testing/builders/measurement';
import { buildFact, buildProduct } from '@superseo/testing/builders/product';
import {
  buildPageSet,
  buildQueryGroup,
  buildSearchQuery,
  buildSearchRow,
  buildSitePage,
} from '@superseo/testing/builders/search_answers';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { asSupervisor, buildChange, createSourceWorld, patch, type SourceWorld } from './world.ts';

const org_id = codonic.id;
let app: SourceWorld['app'];
beforeAll(async () => {
  app = (await createSourceWorld()).app;
});
afterAll(() => app.close());

/** Three blocks of 28 days, the last of which ends on 9 January 2027. */
const blocks = ['2026-10-18', '2026-11-15', '2026-12-13'] as const;
const dayOf = (start: string, more: number) =>
  new Date(Date.parse(`${start}T00:00:00Z`) + more * 86_400_000).toISOString().slice(0, 10);
const site = 'https://pad.dev';

/** A product whose numbers go back over all three blocks, with a page for each path. */
async function world(paths: readonly string[], more: Record<string, object> = {}) {
  const { id: product_id } = await buildProduct(app.build, { org_id });
  const of = { org_id, product_id };
  const pages: Record<string, string> = {};
  for (const path of paths) {
    const page = await buildSitePage(app.build, {
      ...of,
      url: `${site}${path}`,
      state: 'ok',
      created_at: new Date('2026-09-01T00:00:00Z'),
      ...more[path],
    });
    pages[path] = page.id;
  }
  /** What the search engine counted for a page on the first day of a block, or on another day of it. */
  const counted = (path: string, block: number, values: object, day = 0) =>
    buildSearchRow(app.build, {
      ...of,
      page: `${site}${path}`,
      query: null,
      date: dayOf(blocks[block] ?? '', day),
      data_state: 'final',
      ...values,
    });
  await counted('/any', 0, { impressions: 1 });
  await counted('/any', 2, { impressions: 1 }, 27);
  const read = async (block: number, to = 'read') => {
    const start = blocks[block] ?? '';
    const reading = await buildReading(app.build, { ...of, block_start: start });
    await asSupervisor(app, product_id, (call, machines) =>
      machines.transition(call, {
        table: 'readings',
        id: reading.id,
        from: ['due'],
        to,
        as: 'insight.save',
      }),
    );
  };
  const pageAt = async (path: string) => {
    const row = await app.find('site_pages', pages[path] ?? '');
    return { state: row?.state, reason: row?.state_reason };
  };
  return { ...of, pages, counted, read, pageAt };
}

/** A change of a page that is recorded, and the facts that it states. */
async function change(product_id: string, path: string, facts: readonly string[], state = 'live') {
  const { version_id, venue_id } = await buildChange(
    app,
    { product_id },
    { files: [{ path: `content${path}.md`, before: 'A', after: 'B', url: `${site}${path}` }] },
  );
  await patch(app, 'draft_versions', version_id, {
    facts_used: json(facts.map((fact_id) => ({ claim: 'It opens large files', fact_id }))),
  });
  return buildPlacement(app.build, {
    org_id,
    product_id,
    venue_id,
    route: 'pull_request',
    pr_state: 'merged',
    pr_number: app.build.next(),
    state,
    ...(state === 'live' ? { live_verified_at: app.build.at(), verified_by: 'api' } : {}),
    draft_version_id: version_id,
  });
}

describe('two pages that answer one group of queries', () => {
  /** Two pages that the engine shows for one query, a day each in turn. */
  async function swapping(places: readonly [number, number], days = 6) {
    const at = await world(['/a', '/b', '/small']);
    const { id: group_id } = await buildQueryGroup(app.build, {
      org_id,
      product_id: at.product_id,
      label: 'Open large files',
    });
    const query = `open large files ${group_id}`;
    await buildSearchQuery(app.build, { org_id, product_id: at.product_id, text: query, group_id });
    for (let day = 0; day < days; day += 1) {
      const isFirst = day % 2 === 0;
      const path = isFirst ? '/a' : '/b';
      const position = String(places[isFirst ? 0 : 1]);
      await at.counted(path, 2, { query, impressions: 30, position }, day);
      await at.counted(path, 2, { impressions: 30, position }, day);
      await at.counted('/small', 2, { query, impressions: 2, position: '40' }, day);
    }
    return at;
  }

  test('compete once a block shows that the engine swaps them, until one no longer does', async () => {
    const { pageAt, read, pages } = await swapping([14, 8]);
    await read(2);
    const both = {
      state: 'competing',
      reason: 'It takes turns with another page of the site for: Open large files',
    };
    expect(await pageAt('/a')).toEqual(both);
    expect(await pageAt('/b')).toEqual(both);
    expect((await pageAt('/small')).state, 'under a fifth of the impressions').not.toBe('competing');

    // The next block has nothing of them.
    const { product_id } = (await app.find('site_pages', pages['/a'] ?? '')) as { product_id: string };
    await buildSearchRow(app.build, {
      org_id,
      product_id,
      page: `${site}/a`,
      query: null,
      date: '2027-02-06',
      data_state: 'final',
      impressions: 90,
    });
    const next = await buildReading(app.build, { org_id, product_id, block_start: '2027-01-10' });
    await asSupervisor(app, product_id, (call, machines) =>
      machines.transition(call, {
        table: 'readings',
        id: next.id,
        from: ['due'],
        to: 'read',
        as: 'insight.save',
      }),
    );
    expect(await pageAt('/a')).toEqual({ state: 'ok', reason: '' });
  });

  test('are left alone when both stand in the top 10, and when the page seldom changes', async () => {
    const top = await swapping([4, 8]);
    await top.read(2);
    expect((await top.pageAt('/a')).state).toBe('ok');
    const seldom = await swapping([14, 8], 5);
    await seldom.read(2);
    expect((await seldom.pageAt('/a')).state).toBe('ok');
  });
});

describe('a page that needs a refresh', () => {
  const falling = [
    { impressions: 900, position: '5' },
    { impressions: 700, position: '7' },
    { impressions: 400, position: '9' },
  ];
  test('is one whose impressions and position fell twice, unless a mark explains it', async () => {
    const at = await world(['/falls', '/steady', '/marked', '/left'], { '/left': { left_alone: true } });
    for (const [block, values] of falling.entries()) {
      for (const path of ['/falls', '/marked', '/left']) await at.counted(path, block, values);
      await at.counted('/steady', block, { ...values, position: '5' });
    }
    await buildAnnotation(app.build, {
      org_id,
      product_id: at.product_id,
      subject: `${site}/marked`,
      kind: 'page_refreshed',
      starts_on: '2026-11-20',
      ends_on: '2026-11-20',
    });
    await at.read(2);
    expect(await at.pageAt('/falls')).toEqual({
      state: 'needs_refresh',
      reason: 'Its impressions and its position fell in two windows running',
    });
    for (const path of ['/steady', '/marked', '/left']) expect((await at.pageAt(path)).state).toBe('ok');
  });

  test('is one that is seen in the AI features and seldom clicked, where the source counts clicks', async () => {
    const at = await world(['/seen', '/clicked']);
    const scope = 'generative_ai';
    await at.counted('/seen', 2, { scope, impressions: 500, clicks: 0 });
    await at.counted('/clicked', 2, { scope, impressions: 500, clicks: 20 });
    // Pages with numbers of the block are not weak.
    for (const path of ['/seen', '/clicked']) await at.counted(path, 2, { impressions: 500 });
    await at.read(2);
    expect(await at.pageAt('/seen')).toMatchObject({
      state: 'needs_refresh',
      reason: expect.stringContaining('seldom clicked'),
    });
    expect((await at.pageAt('/clicked')).state).toBe('ok');

    const without = await world(['/seen']);
    await without.counted('/seen', 2, { scope, impressions: 500, clicks: 0 });
    await without.counted('/seen', 2, { impressions: 500 });
    await without.read(2);
    expect((await without.pageAt('/seen')).state, 'no click is counted at all').toBe('ok');
  });

  test('is a page that says a fact, from the moment the fact is retired until the change is live', async () => {
    const at = await world(['/says', '/other']);
    const fact = await buildFact(app.build, {
      org_id,
      product_id: at.product_id,
      statement: 'It opens files of 2 GB',
      state: 'confirmed',
    });
    await change(at.product_id, '/says', [fact.id]);
    await change(at.product_id, '/other', []);
    await app.as.member.ok('fact.retire', { fact_id: fact.id });
    expect(await at.pageAt('/says')).toEqual({
      state: 'needs_refresh',
      reason: 'A fact on it changed: It opens files of 2 GB',
    });
    expect((await at.pageAt('/other')).state).toBe('ok');

    const live = async (facts: string[]) => {
      const { id } = await change(at.product_id, '/says', facts, 'recorded');
      await asSupervisor(app, at.product_id, (call, machines) =>
        machines.transition(call, {
          table: 'placements',
          id,
          from: ['recorded'],
          to: 'live',
          set: { live_verified_at: app.clock.now(), verified_by: 'api' },
          as: 'placement.verify',
        }),
      );
    };
    await live([fact.id]);
    expect((await at.pageAt('/says')).state, 'it still says the fact').toBe('needs_refresh');
    await live([]);
    expect(await at.pageAt('/says')).toEqual({ state: 'ok', reason: '' });
  });

  test('is a comparison whose source changed after it was written', async () => {
    const kind = { kind: 'comparison' };
    const at = await world(['/versus', '/page'], { '/versus': kind });
    const fact = await buildFact(app.build, { org_id, product_id: at.product_id, state: 'confirmed' });
    await change(at.product_id, '/versus', [fact.id]);
    await change(at.product_id, '/page', [fact.id]);
    for (const path of ['/versus', '/page']) await at.counted(path, 2, { impressions: 10 });
    await patch(app, 'facts', fact.id, { source_changed_at: new Date('2027-06-01T00:00:00Z') });
    await at.read(2);
    expect(await at.pageAt('/versus')).toEqual({
      state: 'needs_refresh',
      reason: 'A source behind the comparison changed',
    });
    expect((await at.pageAt('/page')).state).toBe('ok');
  });
});

describe('a weak page', () => {
  test('had no impressions for three blocks, and is weak no longer once it has some', async () => {
    const at = await world(['/silent', '/young', '/hidden', '/heard'], {
      '/young': { created_at: new Date('2026-12-01T00:00:00Z') },
      '/hidden': { index_state: "Excluded by 'noindex' tag" },
      '/heard': { state: 'weak', state_reason: 'It had no impressions for three windows' },
    });
    await at.counted('/heard', 2, { impressions: 3 });
    await at.read(2);
    expect(await at.pageAt('/silent')).toEqual({
      state: 'weak',
      reason: 'It had no impressions for three windows',
    });
    for (const path of ['/young', '/hidden']) expect((await at.pageAt(path)).state).toBe('ok');
    expect(await at.pageAt('/heard')).toEqual({ state: 'ok', reason: '' });
  });

  test('is judged by the newest block alone, and by none whose numbers are not there', async () => {
    const at = await world(['/silent']);
    await buildReading(app.build, {
      org_id,
      product_id: at.product_id,
      block_start: '2027-01-10',
      state: 'read',
    });
    await at.read(2);
    expect((await at.pageAt('/silent')).state).toBe('ok');
  });

  test('open-ended marks starting before the window explain a decline, and silent pilots auto-freeze', async () => {
    const at = await world(['/declined', '/pilot-a']);
    for (const [block, values] of [
      [0, { impressions: 900, position: '5' }],
      [1, { impressions: 700, position: '7' }],
      [2, { impressions: 400, position: '9' }],
    ] as const) {
      await at.counted('/declined', block, values);
    }
    await buildAnnotation(app.build, {
      org_id,
      product_id: at.product_id,
      subject: `${site}/declined`,
      kind: 'page_refreshed',
      starts_on: '2026-09-01',
      ends_on: null,
    });
    const pilot = await buildPageSet(app.build, {
      org_id,
      product_id: at.product_id,
      state: 'pilot',
      pilot_started_at: new Date('2026-09-01T00:00:00Z'),
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('site_pages')
        .set({ page_set_id: pilot.id })
        .where('id', '=', at.pages['/pilot-a'] ?? '')
        .execute(),
    );
    await at.read(2);
    expect((await at.pageAt('/declined')).state).toBe('ok');
    expect(await app.find('page_sets', pilot.id)).toMatchObject({
      state: 'frozen',
      frozen_at: app.clock.now(),
    });
  });
});
