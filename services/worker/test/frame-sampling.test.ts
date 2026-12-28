/** The engines, the page of results and the readings of a tracked query. Chapters 09, 10 and 15. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { ConnectorError } from '@superseo/connectors';
import { json } from '@superseo/db';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { type RawBuilder, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  apiEngine,
  browserEngine,
  isOwn,
  loadEngines,
  type Question,
  readResults,
} from '../src/sampling/index.ts';
import { webQueries } from '../src/schedule/targets.ts';
import { createTestWorker, type ScriptedPage, scriptBrowser, type TestWorker } from '../src/testing.ts';
import {
  askOverPages,
  createFakeEngine,
  describeEngine,
  type ScriptedEnginePage,
} from './helpers/sampling-suite.ts';

const org_id = codonic.id;
const kind = 'sample.web_search';
const day = 86_400_000;
let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
  await buildVenue(app.build, {
    network: 'ai_overviews',
    name: 'Google results',
    url: 'https://www.google.com/',
    hosts: ['www.google.com'],
  });
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
const query = <Row>(asked: RawBuilder<Row>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query(sql`delete from samples`);
});

const link = (n: number, url: string, title: string) =>
  `    link e${n} "${title} ${new URL(url).hostname.replace('www.', '')} https://${new URL(url).hostname} \u203a page" -> ${url}`;
const pageOf = (urls: readonly string[], more: { overview?: boolean } = {}) =>
  [
    'document "queries"',
    '  link e1 "Google" -> https://www.google.com/webhp',
    ...(more.overview
      ? ['  heading 2 "AI Overview"', '    link e2 "How others do it" -> https://other.example/how']
      : []),
    '  heading 1 "Sponsored results"',
    link(3, 'https://ads.example/buy', 'Buy it'),
    '  heading 1 "Search Results"',
    ...urls.map((url, at) => link(10 + at, url, `Result ${at + 1}`)),
    '  heading 2 "People also ask"',
    '    button e90 "What is it?" collapsed',
  ].join('\n');
const others = (count: number, from = 0) =>
  Array.from({ length: count }, (_, at) => `https://site-${from + at}.example/page`);

/** A product with a site and one query that is followed. */
async function followed(values: { device?: string; group_id?: string } = {}) {
  const product = await buildProduct(app.build, { org_id, state: 'planned' });
  const site = `https://www.pad-${app.build.next()}.example/`;
  await app.build.row('product_sources', { org_id, product_id: product.id, kind: 'site', url: site });
  const { id } = await app.build.row('tracked_queries', {
    org_id,
    product_id: product.id,
    engine: 'google',
    text: `notes beside a pdf ${app.build.next()}`,
    setting: json({ country: 'DE', language: 'en', device: values.device ?? 'desktop' }) as never,
    ...(values.group_id === undefined ? {} : { group_id: values.group_id }),
  });
  return { id, product_id: product.id, site };
}
const samples = (id: string) =>
  query(
    sql<Record<string, unknown>>`select * from samples where tracked_query_id = ${id} order by sampled_at`,
  );
const read = async (id: string, page: ScriptedPage) => {
  const browser = scriptBrowser(app, () => page);
  await worker.add(kind, { org_id, tracked_query_id: id }, { key: `${kind}:${org_id}:${id}` });
  const ends = await browser.workThrough(worker);
  return { browser, ends: ends.filter((end) => end.kind === kind) };
};

describe('sample.web_search', () => {
  test('waits for its browser, reads the page once a day, and keeps what it saw', async () => {
    const { id, site } = await followed();
    const own = `${site}guide`;
    const { browser, ends } = await read(id, {
      tree: pageOf([...others(2), own, ...others(6, 2)], { overview: true }),
    });
    expect(ends.map(({ outcome }) => outcome)).toEqual(['waits', 'done']);
    const [address] = browser.opened;
    expect(new URL(address ?? '').searchParams.get('gl')).toBe('de');
    const [sample] = await samples(id);
    expect(sample).toMatchObject({
      kind: 'web_rank',
      engine: 'google',
      state: 'ok',
      in_top10: true,
      position: 3,
      result_url: own,
      ai_overview_shown: true,
      confirmed: false,
      low_confidence: false,
      flagged: false,
      setting: { country: 'DE', language: 'en', device: 'desktop' },
      adapter_version: 'google-tree-1',
    });
    for (const key of [sample?.tree_key, sample?.screenshot_key]) {
      expect(await app.fakes.files.files.head(String(key))).not.toBeNull();
    }
    const [session] = await query(
      sql<Record<string, unknown>>`select * from browser_sessions where id = ${sample?.browser_session_id}`,
    );
    expect(session).toMatchObject({ kind: 'open_web', state: 'finished', end_reason: 'goal_met' });
    // The same job once more on this day does nothing, and the first reading is taken again on the next.
    await worker.add(kind, { org_id, tracked_query_id: id });
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    expect(await samples(id)).toHaveLength(1);
    expect(await worker.queued(kind)).toMatchObject([
      { key: `${kind}:${id}`, queue: `query:${id}`, payload: { org_id, tracked_query_id: id } },
    ]);
  });

  test('a place is confirmed on the second day, and a new one only when a second day agrees', async () => {
    const { id, site } = await followed();
    const at = (place: number) => ({ tree: pageOf([...others(place - 1), `${site}a`, ...others(4, 20)]) });
    const next = async (place: number) => {
      const seen = (await samples(id)).length;
      if (seen > 0) app.clock.advance(day);
      await worker.pool.query('delete from graphile_worker._private_jobs');
      await read(id, at(place));
      const again = (await worker.queued(kind)).length;
      const { position, confirmed, rechecks_sample_id } = (await samples(id)).at(-1) ?? {};
      return { position, confirmed, rechecks: rechecks_sample_id !== null, again };
    };
    expect(await next(3)).toEqual({ position: 3, confirmed: false, rechecks: false, again: 1 });
    expect(await next(3)).toEqual({ position: 3, confirmed: true, rechecks: true, again: 0 });
    expect(await next(3)).toEqual({ position: 3, confirmed: true, rechecks: false, again: 0 });
    expect(await next(6)).toEqual({ position: 6, confirmed: false, rechecks: false, again: 1 });
    // It says a third thing: it is not taken again without an end.
    expect(await next(8)).toEqual({ position: 8, confirmed: false, rechecks: true, again: 0 });
    expect(await next(8)).toEqual({ position: 8, confirmed: true, rechecks: true, again: 0 });
  });

  test('a page without the product is a reading, and a reading below ten is not sure', async () => {
    const { id, site } = await followed();
    await read(id, { tree: pageOf(others(9)) });
    expect(await samples(id)).toMatchObject([
      { state: 'ok', in_top10: false, position: null, result_url: null },
    ]);
    app.clock.advance(day);
    await read(id, { tree: pageOf([...others(11), site]) });
    // Both are below the first ten, so they say the same.
    expect((await samples(id)).at(-1)).toMatchObject({
      in_top10: false,
      position: 12,
      low_confidence: true,
      confirmed: true,
    });
  });

  test('where Search Console says the opposite it wins', async () => {
    const { id, site, product_id } = await followed();
    const [{ text } = { text: '' }] = await query(
      sql<{ text: string }>`select text from tracked_queries where id = ${id}`,
    );
    const now = app.clock.now().getTime();
    for (const [days, position] of [
      [-6, 9],
      [-4, 9],
    ] as const) {
      const at = new Date(now + days * day).toISOString().slice(0, 10);
      await app.build.row('search_rows', {
        org_id,
        product_id,
        source: 'search_console',
        date: at,
        day_starts_at: new Date(`${at}T00:00:00Z`),
        query: text,
        impressions: 100,
        position,
        data_state: 'final',
      } as never);
    }
    await read(id, { tree: pageOf([...others(3), site]) });
    app.clock.advance(day);
    await read(id, { tree: pageOf([...others(3), site]) });
    app.clock.advance(day);
    const at = app.clock.now().toISOString().slice(0, 10);
    await app.build.row('search_rows', {
      org_id,
      product_id,
      source: 'search_console',
      date: at,
      day_starts_at: new Date(`${at}T00:00:00Z`),
      query: text,
      impressions: 100,
      position: 4,
      data_state: 'fresh',
    } as never);
    await read(id, { tree: pageOf([...others(8), site]) });
    expect((await samples(id)).at(-1)).toMatchObject({ position: 9, flagged: true, confirmed: false });
  });

  test('a challenge is a failed reading, tried again some hours later, and the third in a row asks a person', async () => {
    const { id, site } = await followed();
    const { ends } = await read(id, { wall: 'captcha' });
    const last = ends.at(-1);
    expect(last).toMatchObject({ outcome: 'waits' });
    expect((last?.next?.getTime() ?? 0) - app.clock.now().getTime()).toBeGreaterThan(3 * 3_600_000);
    expect(await samples(id)).toMatchObject([{ state: 'failed', failed_reason: 'challenged' }]);
    app.clock.advance(4 * 3_600_000);
    const browser = scriptBrowser(app, () => ({ wall: 'captcha' }));
    await browser.workThrough(worker);
    expect(await samples(id)).toHaveLength(2);
    expect(await query(sql`select id from handoffs`)).toHaveLength(0);

    app.clock.advance(4 * 3_600_000);
    expect((await worker.work()).find((end) => end.kind === kind)).toMatchObject({ outcome: 'waits' });
    await browser.turn();
    app.clock.advance(60_000);
    expect((await worker.work()).find((end) => end.kind === kind)).toMatchObject({ outcome: 'waits' });
    const [handoff] = await query(sql<Record<string, unknown>>`select * from handoffs`);
    expect(handoff).toMatchObject({ reason: 'captcha', state: 'open' });
    // The person passes it and gives the session back: the same session goes on.
    await query(
      sql`update handoffs set state = 'returned', taken_at = ${app.clock.now()}, next_reminder_at = null, ended_at = ${app.clock.now()}`,
    );
    await query(sql`update browser_sessions set state = 'running' where id = ${handoff?.session_id}`);
    browser.answer(() => ({ tree: pageOf([site]) }));
    app.clock.advance(2 * 60_000);
    await browser.workThrough(worker);
    expect((await samples(id)).at(-1)).toMatchObject({
      state: 'ok',
      position: 1,
      browser_session_id: handoff?.session_id,
    });
  });

  test('a page that is not the one it knows, a redirect and a phone are failed readings', async () => {
    const { id } = await followed();
    await read(id, { tree: 'document "Something new"' });
    expect(await samples(id)).toMatchObject([{ failed_reason: 'interface_changed' }]);
    const other = await followed();
    await read(other.id, { url: 'https://www.google.com/search?q=x&gl=us', tree: pageOf(others(3)) });
    expect(await samples(other.id)).toMatchObject([{ failed_reason: 'setting_mismatch' }]);
    const phone = await followed({ device: 'phone' });
    const { browser } = await read(phone.id, {});
    expect(browser.opened).toEqual([]);
    expect(await samples(phone.id)).toMatchObject([{ failed_reason: 'setting_mismatch' }]);
  });

  test('a query that nobody follows any more is left alone', async () => {
    const { id } = await followed();
    await query(
      sql`update tracked_queries set state = 'removed', removed_at = ${app.clock.now()} where id = ${id}`,
    );
    await worker.add(kind, { org_id, tracked_query_id: id });
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    expect(await samples(id)).toEqual([]);
  });

  test('is due for all on a Monday, and on other days where the page of the query changed', async () => {
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    const now = app.clock.now();
    const page = async (changed: number) => {
      const { id } = await app.build.row('site_pages', {
        org_id,
        product_id: product.id,
        url: `https://pad.example/${app.build.next()}`,
        content_changed_at: new Date(now.getTime() - changed * day),
      } as never);
      const group = await app.build.row('query_groups', {
        org_id,
        product_id: product.id,
        label: 'A group',
        intent: 'task',
        page_id: id,
      } as never);
      return (await followed({ group_id: group.id })).id;
    };
    const [fresh, old] = [await page(3), await page(20)];
    const due = (at: string) =>
      app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, async (trx) =>
        (await webQueries(trx, { orgId: org_id, now: new Date(at) })).map(({ id }) => id),
      );
    const tuesday = new Date(now);
    while (tuesday.getUTCDay() === 1) tuesday.setUTCDate(tuesday.getUTCDate() + 1);
    const some = await due(tuesday.toISOString());
    expect(some).toContain(fresh);
    expect(some).not.toContain(old);
    const monday = new Date(now);
    while (monday.getUTCDay() !== 1) monday.setUTCDate(monday.getUTCDate() + 1);
    expect(await due(monday.toISOString())).toEqual(expect.arrayContaining([fresh, old]));
  });
});

describe('a page of results', () => {
  test('its results are without advertisements and answer boxes, each once', () => {
    const page = pageOf(['https://a.example/x', 'https://a.example/x#part', 'https://b.example/'], {
      overview: true,
    });
    expect(readResults(page, 'en')).toEqual({
      results: [
        { url: 'https://a.example/x', title: 'Result 1 a.example'.replace(' a.example', '') },
        { url: 'https://b.example/', title: 'Result 3' },
      ],
      ai_overview_shown: true,
    });
    expect(readResults(page, 'fi')?.ai_overview_shown).toBeNull();
    expect(readResults('document "x"\n  Your search did not match any documents', 'en')?.results).toEqual([]);
    expect(readResults('document "x"', 'en')).toBeNull();
  });
  test('own pages are those of the site, below its path where it has one', () => {
    expect(isOwn('https://pad.example/a', ['https://www.pad.example/'])).toBe(true);
    expect(isOwn('https://codonic.github.io/pad/docs', ['https://codonic.github.io/pad'])).toBe(true);
    expect(isOwn('https://codonic.github.io/paddle', ['https://codonic.github.io/pad'])).toBe(false);
  });
});

describe('an answer engine', () => {
  const question: Question = {
    prompt: 'Which notes app?',
    language: 'en',
    country: 'DE',
    model_name: null,
    key: 'sample-1',
  };
  const engine = browserEngine({
    key: 'perplexity',
    version: '1',
    start: () => 'https://engine.example/new',
    types: { field: 'Ask', control: 'Send' },
    setting: (page) =>
      page.includes('model:') ? { model_name: /model:(\S+)/.exec(page)?.[1] ?? null } : null,
    isLimited: (page) => page.includes('Too many'),
    isDone: (page) => page.includes('Done'),
    openSources: (page) => (page.includes('Sources closed') ? { kind: 'expand', element: 'e1' } : null),
    read: (page) =>
      page.includes('Pad')
        ? {
            text: 'Pad is one.',
            searched: 'yes',
            fanout_queries: [],
            sources: [{ url: 'https://pad.example/', title: 'Pad', position: 1, cited: true }],
          }
        : null,
  });
  const ask = (pages: readonly ScriptedEnginePage[], more: Partial<Question> = {}) =>
    askOverPages(engine, { ...question, ...more }, pages);
  const open = 'model:M1 Ask';
  const answering = 'model:M1 Pad is';

  test('gets the prompt once, is waited for, and its sources are opened', async () => {
    const { answer, typed, kept, steps } = await ask([
      open,
      answering,
      'model:M1 Pad is one. Done Sources closed',
      'model:M1 Pad is one. Done',
    ]);
    expect(typed).toEqual([
      {
        once: 'sample-1:session',
        address: 'https://engine.example/',
        fields: [{ name: 'Ask', value: 'Which notes app?' }],
        control: 'Send',
      },
    ]);
    expect(steps.at(-1)).toEqual({ kind: 'expand', element: 'e1' });
    expect(answer).toMatchObject({
      text: 'Pad is one.',
      model_name: 'M1',
      searched: 'yes',
      screenshot_key: 'captures/answer.png',
      raw_key: 'answer.txt',
    });
    expect(kept.get('answer.txt')).toBe('Pad is one.');
  });

  test.each<[string, ScriptedEnginePage[], Partial<Question>, string]>([
    ['a challenge', [{ text: '', wall: 'captcha' }], {}, 'challenged'],
    ['a sign-in', [open, { text: '', wall: 'sign_in' }], {}, 'signed_out'],
    ['its limit', [open, 'Too many'], {}, 'rate_limited'],
    ['an answer without an end', [open, answering], {}, 'timeout'],
    ['another page', ['A new design'], {}, 'interface_changed'],
    ['an answer that is not where it was', [open, 'model:M1 Done'], {}, 'interface_changed'],
    ['another model than that of the round', [open], { model_name: 'M0' }, 'setting_mismatch'],
    ['a model that changed on the way', [open, 'model:M2 Pad Done'], {}, 'setting_mismatch'],
  ])('%s is a failed run', async (_what, pages, more, failed) => {
    expect((await ask(pages, more)).answer).toMatchObject({ failed });
  });

  describeEngine(engine, {
    by: 'browser',
    question,
    new_conversation: open,
    answering,
    finished: 'model:M1 Pad is one. Done Sources closed',
    sources_open: 'model:M1 Pad is one. Done',
    limited: 'Too many',
    answer: { text: 'Pad is one.', model_name: 'M1', searched: 'yes' },
  });

  test('its stand-in by an API is asked through the connector, and tells its failures apart', async () => {
    const api = apiEngine({
      key: 'perplexity',
      version: '1',
      request: ({ prompt }) => ({ method: 'answer', args: { prompt, search: true } }),
      read: (came) =>
        typeof came === 'object' && came !== null && 'text' in came
          ? { text: String(came.text), model_name: 'M1', searched: 'yes', fanout_queries: [], sources: [] }
          : null,
    });
    if (api.access !== 'api') throw new Error('It is one');
    const through = (call: () => Promise<unknown>) => ({
      clock: app.clock,
      signal: new AbortController().signal,
      keep: async (name: string) => name,
      call,
    });
    expect(
      await api.ask(
        question,
        through(async () => ({ text: 'Pad' })),
      ),
    ).toMatchObject({
      text: 'Pad',
      screenshot_key: null,
      tree_key: 'answer.json',
    });
    expect(
      await api.ask(
        question,
        through(async () => ({})),
      ),
    ).toMatchObject({ failed: 'interface_changed' });
    const fails = (error: ConnectorError['kind']) =>
      through(() => Promise.reject(new ConnectorError(error, 'It failed', { provider: 'web_search' })));
    expect(await api.ask(question, fails('rate_limited'))).toMatchObject({ failed: 'rate_limited' });
    expect(await api.ask(question, fails('unavailable'))).toMatchObject({ failed: 'timeout' });
    await expect(api.ask(question, fails('credential_refused'))).rejects.toThrow('It failed');
  });

  test('its fake answers what a test says, and keeps what it was asked', async () => {
    const fake = createFakeEngine('gemini', () => ({ failed: 'timeout', detail: 'It took too long' }));
    const { answer } = await askOverPages(fake, question, []);
    expect(answer).toMatchObject({ failed: 'timeout' });
    expect(fake.asked).toEqual([question]);
  });

  test('is found by the name of its file', async () => {
    const engines = await loadEngines();
    expect(engines.get('ai_overviews', 'api')).toBeNull();
    await expect(loadEngines(new URL('./nowhere/', import.meta.url))).resolves.toBeDefined();
  });
});
