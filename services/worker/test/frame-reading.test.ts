/** Reading a page, a session that a job works by itself, and one that an Operator works. Chapters 04, 19 and 21. */

import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { refuse } from '@superseo/api-contract/ops';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { type RawBuilder, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import type { JobContext } from '../src/context.ts';
import { type AnyJob, defineJob, type Later } from '../src/define.ts';
import {
  isLater,
  mayCrawl,
  type PageToRead,
  readPage,
  readWhole,
  readWithOperator,
  rulesFor,
  withSession,
} from '../src/reading/index.ts';
import { createTestWorker, scriptBrowser, type TestWorker, webPage } from '../src/testing.ts';

const org_id = codonic.id;
const kind = 'collect.site_logs';
let app: TestApp;
let worker: TestWorker;
let product_id: string;
let venue_id: string;
/** What the job of the test does. It gives back what the frame answered, and `came` keeps the last of it. */
let work: (ctx: JobContext) => Promise<unknown>;
let came: unknown;
const job: AnyJob = defineJob({
  kind,
  payload: z.looseObject({}),
  async run(ctx) {
    came = await work(ctx);
    return isLater(came) ? (came as Later) : undefined;
  },
});
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app, { jobs: [job] });
  product_id = (await buildProduct(app.build, { org_id, state: 'planned' })).id;
  venue_id = (
    await buildVenue(app.build, {
      network: 'the-forum',
      name: 'The forum',
      url: 'https://forum.example/',
      hosts: ['forum.example'],
    })
  ).id;
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
const query = <Row>(asked: RawBuilder<Row>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  came = undefined;
});
const own = <End extends { kind: string }>(ends: readonly End[]) => ends.filter((end) => end.kind === kind);
const add = () => worker.add(kind, { org_id, product_id });
const sessions = () =>
  query(sql<Record<string, unknown>>`select * from browser_sessions order by queued_at, created_at`);

describe('robots.txt', () => {
  const robots = [
    '# all',
    'User-agent: *',
    'Disallow: /private',
    'Allow: /private/open',
    'Disallow: /*.pdf$',
    'Disallow:',
    '',
    'User-Agent: other-bot',
    'User-Agent: SuperSEO-Fetcher',
    'Disallow: /closed # to it alone',
  ].join('\r\n');
  test('its own group is read, and only without one that for everybody', () => {
    const own = rulesFor(robots);
    expect(mayCrawl(own, 'https://a.example/closed/x')).toBe(false);
    expect(mayCrawl(own, 'https://a.example/private')).toBe(true);
    const all = rulesFor(robots, 'somebody');
    expect(mayCrawl(all, 'https://a.example/private/x')).toBe(false);
    expect(mayCrawl(all, 'https://a.example/private/open/x')).toBe(true);
    expect(mayCrawl(all, 'https://a.example/a/b.pdf')).toBe(false);
    expect(mayCrawl(all, 'https://a.example/a/b.pdf?x=1')).toBe(true);
    expect(mayCrawl(rulesFor(''), 'https://a.example/')).toBe(true);
  });
});

describe('readPage', () => {
  const long = 'Pad keeps your notes beside the pages of a paper, and it works offline. '.repeat(5);
  const html = `<html><head><title>Pad &amp; paper</title><link rel="canonical" href="/pad?a=1&amp;b=2"></head><body><p>${long}</p></body></html>`;
  const read = async (asked: PageToRead, browser = scriptBrowser(app, () => ({}))) => {
    work = (ctx) => readPage(ctx, asked);
    await add();
    const ends = await browser.workThrough(worker);
    return { came, browser, ends };
  };

  test('is fetched, and its text comes as text from outside', async () => {
    const browser = scriptBrowser(app, () => ({}));
    browser.serve('https://a.example/pad', html);
    await read({ org_id, url: 'https://a.example/pad' }, browser);
    expect(came).toMatchObject({
      ok: true,
      by: 'fetch',
      url: 'https://a.example/pad',
      status: 200,
      title: 'Pad & paper',
      canonical: 'https://a.example/pad?a=1&b=2',
      markup: html,
      screenshot_key: null,
      text: {
        from: 'a.example',
        source: 'https://a.example/pad',
        text: expect.stringContaining('works offline'),
      },
      content_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(browser.fetched).toEqual(['https://a.example/robots.txt', 'https://a.example/pad']);
  });

  test.each<[string, string, Parameters<ReturnType<typeof scriptBrowser>['serve']>[1], string]>([
    ['is not there', 'gone', webPage('https://a.example/gone', '', { status: 404 }), 'not_found'],
    ['is for members', 'club', webPage('https://a.example/login?next=/club', long), 'login_wall'],
    ['turns us away', 'shut', webPage('https://a.example/shut', 'No', { status: 403 }), 'blocked'],
    ['has a fault', 'broken', webPage('https://a.example/broken', 'No', { status: 502 }), 'unreachable'],
    ['took too long', 'slow', refuse.limit('The page took longer than 20 seconds.'), 'timeout'],
    ['is too large', 'large', refuse.limit('The page is larger than 10 MB.'), 'not_allowed'],
    ['may not be opened', 'local', refuse.guardrail('allow_list', 'Not public.'), 'not_allowed'],
    [
      'is made by scripts',
      'app',
      '<html><body><div id="root"></div><script src="/a.js"></script></body></html>',
      'needs_browser',
    ],
  ])('a page that %s is told apart', async (_what, path, page, reason) => {
    const browser = scriptBrowser(app, () => ({}));
    browser.serve(`https://a.example/${path}`, page);
    await read({ org_id, url: `https://a.example/${path}` }, browser);
    expect(came).toMatchObject({ ok: false, reason });
  });

  test('robots.txt is kept to, is read once in a run, and one that cannot be read closes the site', async () => {
    const browser = scriptBrowser(app, () => ({}));
    browser.serve('https://b.example/robots.txt', 'User-agent: *\nDisallow: /no');
    browser.serve('https://b.example/yes', html);
    work = async (ctx) => [
      await readPage(ctx, { org_id: null, url: 'https://b.example/no' }),
      await readPage(ctx, { org_id: null, url: 'https://b.example/yes' }),
    ];
    await add();
    await worker.work();
    expect(came).toMatchObject([{ reason: 'robots' }, { ok: true }]);
    expect(browser.fetched).toEqual(['https://b.example/robots.txt', 'https://b.example/yes']);
    browser.serve(
      'https://c.example/robots.txt',
      webPage('https://c.example/robots.txt', '', { status: 503 }),
    );
    await read({ org_id, url: 'https://c.example/' }, browser);
    expect(came).toMatchObject({ reason: 'unreachable' });
  });

  test('too many pages in a minute wait, and use up no try', async () => {
    const browser = scriptBrowser(app, () => ({}));
    const at = new Date(app.clock.now().getTime() + 40_000);
    browser.serve('https://d.example/', refuse.limit('60 pages a minute.', at));
    await read({ org_id, url: 'https://d.example/' }, browser).catch(() => undefined);
    expect(came).toMatchObject({ later: at });
  });

  test('what needs a browser is opened in one where the place is named', async () => {
    const browser = scriptBrowser(app, () => ({
      title: 'A thread',
      tree: 'document "A thread"\n  text "Hello"',
    }));
    browser.serve('https://forum.example/t/1', webPage('https://forum.example/t/1', 'No', { status: 403 }));
    const { ends } = await read(
      { org_id, url: 'https://forum.example/t/1', browser: { product_id, venue_id, key: 'page-1' } },
      browser,
    );
    expect(own(ends).map(({ outcome }) => outcome)).toEqual(['waits', 'done']);
    expect(came).toMatchObject({
      ok: true,
      by: 'browser',
      title: 'A thread',
      markup: null,
      text: { from: 'forum.example', text: expect.stringContaining('Hello') },
    });
    const { screenshot_key } = came as { screenshot_key: string };
    expect(await app.fakes.files.files.head(screenshot_key)).toMatchObject({ content_type: 'image/png' });
  });
});

describe('withSession', () => {
  const asked = (key: string) => ({
    org_id,
    product_id,
    venue_id,
    account_id: null,
    goal: 'Read a thread',
    key,
  });
  const address = 'https://forum.example/t/2';
  const end = (values: Record<string, unknown>) =>
    query(sql`update browser_sessions set ended_at = ${app.clock.now()}, state = ${values.state},
      end_reason = ${values.reason} where ended_at is null`);
  /** One turn of the broker, and then one of the job. */
  const next = async (browser: ReturnType<typeof scriptBrowser>, ms = 60_000) => {
    await browser.turn();
    app.clock.advance(ms);
    return own(await worker.work()).at(0)?.outcome;
  };

  test('takes up its own session after each wait, and works it once', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    const before = (await sessions()).length;
    work = (ctx) =>
      withSession(ctx, asked('one'), async (session) => (await session.read({ kind: 'open', address })).url);
    await add();
    const ends = await browser.workThrough(worker);
    expect(own(ends).map(({ outcome }) => outcome)).toEqual(['waits', 'done']);
    expect(came).toEqual({ done: address });
    const all = await sessions();
    expect(all).toHaveLength(before + 1);
    expect(all.at(-1)).toMatchObject({ state: 'finished', end_reason: 'goal_met', goal: 'Read a thread' });
  });

  test('a run that was cut after its session was closed works another one', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    const before = (await sessions()).length;
    let cuts = 1;
    work = async (ctx) => {
      const read = await withSession(
        ctx,
        asked('cut'),
        async (session) => (await session.read({ kind: 'open', address })).step,
      );
      if (!isLater(read) && cuts-- > 0) throw new Error('The worker went away');
      return read;
    };
    await add();
    await browser.workThrough(worker);
    app.clock.advance(10 * 60_000);
    await browser.workThrough(worker);
    expect(came).toMatchObject({ done: expect.any(Number) });
    expect(await sessions()).toHaveLength(before + 2);
  });

  test('a fault in the work closes the session', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    work = (ctx) => withSession(ctx, asked('fault'), () => Promise.reject(new Error('It is a fault')));
    await add();
    const ends = await browser.workThrough(worker);
    expect(own(ends).at(-1)).toMatchObject({ outcome: 'tried_again' });
    expect((await sessions()).at(-1)).toMatchObject({ state: 'finished', end_detail: 'It is a fault' });
  });

  test('a page outside the place ends it, and no try follows', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    work = (ctx) =>
      withSession(ctx, asked('outside'), (session) =>
        session.read({ kind: 'open', address: 'https://else.example/' }),
      );
    await add();
    await browser.workThrough(worker);
    expect(came).toMatchObject({ ended: { reason: 'not_allowed' } });
    expect(browser.opened).toEqual([]);
  });

  test('a browser that breaks is replaced, three times in all', async () => {
    const browser = scriptBrowser(app, () => ({}));
    work = (ctx) => withSession(ctx, asked('breaks'), async () => 'never');
    await add();
    await worker.work();
    for (const _ of [1, 2]) {
      await end({ state: 'failed', reason: 'crashed' });
      app.clock.advance(60_000);
      expect(own(await worker.work()).at(-1)).toMatchObject({ outcome: 'waits' });
    }
    await end({ state: 'failed', reason: 'crashed' });
    app.clock.advance(60_000);
    await worker.work();
    expect(came).toMatchObject({ ended: { reason: 'failed' } });
    expect(browser.opened).toEqual([]);
  });

  test('a hand-off that nobody takes is tried again some hours later, three times in all', async () => {
    const browser = scriptBrowser(app, () => ({ wall: 'captcha' }));
    work = (ctx) =>
      withSession(ctx, asked('nobody'), async (session) => {
        const page = await session.read({ kind: 'open', address });
        return session.askPerson({ reason: 'captcha', detail: 'Is a person there?', address: page.url });
      });
    await add();
    await worker.work();
    for (const last of [false, false, true]) {
      expect(await next(browser)).toBe('waits');
      const [handoff] = await query(
        sql<Record<string, unknown>>`select * from handoffs order by created_at desc, id desc limit 1`,
      );
      expect(handoff).toMatchObject({ state: 'open', reason: 'captcha' });
      // While the person has it, the job looks and changes nothing.
      app.clock.advance(5 * 60_000);
      expect(own(await worker.work()).at(0)?.outcome).toBe('waits');
      await query(
        sql`update handoffs set state = 'lapsed', next_reminder_at = null, ended_at = ${app.clock.now()} where state = 'open'`,
      );
      await end({ state: 'stopped', reason: 'handoff_lapsed' });
      app.clock.advance(5 * 60_000);
      const outcome = own(await worker.work()).at(0)?.outcome;
      expect(outcome).toBe(last ? 'done' : 'waits');
      if (last) break;
      app.clock.advance(4 * 3_600_000);
      expect(own(await worker.work()).at(0)?.outcome).toBe('waits');
    }
    expect(came).toMatchObject({ ended: { reason: 'nobody_came' } });
  });

  test('one that gets no place for half a day is given up', async () => {
    work = (ctx) => withSession(ctx, asked('no place'), async () => 'never');
    await add();
    await worker.work();
    app.clock.advance(13 * 3_600_000);
    await worker.work();
    expect(came).toMatchObject({ ended: { reason: 'no_place' } });
    const { session_id } = (came as { ended: { session_id: string } }).ended;
    expect(await app.find('browser_sessions', session_id)).toMatchObject({ state: 'stopped' });
  });

  test('a pause of the organization waits for its end', async () => {
    scriptBrowser(app, () => ({}));
    work = (ctx) => withSession(ctx, asked('paused'), async () => 'never');
    await app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    await add();
    const ends = await worker.work();
    await app.as.owner.ok('org.outbound_resume', {} as never);
    expect(own(ends).at(-1)).toMatchObject({ outcome: 'waits' });
  });

  test('words are typed once, at the place of the session', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    work = (ctx) =>
      withSession(ctx, asked('types'), async (session) => {
        const { url } = await session.read({ kind: 'open', address });
        return session.submit({
          once: 'sample-1',
          address: url,
          fields: [{ name: 'Ask', value: 'Hi' }],
          control: 'Send',
        });
      });
    await add();
    await browser.workThrough(worker);
    expect(came).toEqual({ done: true });
    expect(browser.typed).toMatchObject([
      {
        once: 'sample-1',
        control: 'Send',
        rules: { hosts: ['forum.example'], platform_hosts: ['api.example.com'] },
      },
    ]);
  });

  test('a long page is read to its end, and nothing twice', async () => {
    const parts = ['T\n\ndocument "x"\n  a\n  b', 'T\n\ndocument "x"\n  b\n  c', 'T\n\ndocument "x"\n  d'];
    const page = (at: number) => ({
      url: address,
      text: parts[at] ?? '',
      is_cut: at < 2,
      wall: null,
      step: at,
    });
    let at = 0;
    const read = async () => {
      at += 1;
      return page(at);
    };
    const whole = await readWhole({ read }, page(0));
    expect(whole.text).toBe('T\n\ndocument "x"\n  a\n  b\n  c\n  d');
  });
});

describe('readWithOperator', () => {
  test('starts one run for the work, waits for it and reads what it recorded', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    const found = {
      outcome: 'goal_met',
      value: '42',
      url: 'https://forum.example/stats',
      evidence: { passage: null, screenshot_file_id: null },
      why: 'It stands there',
      handoff_reason: null,
    };
    for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
      provider.script('operator.act', { output: found });
    }
    work = (ctx) =>
      readWithOperator(ctx, {
        org_id,
        product_id,
        venue_id,
        account_id: null,
        goal: 'Read the number',
        key: 'stats-1',
      });
    await add();
    const ends = await browser.workThrough(worker);
    expect(own(ends).map(({ outcome }) => outcome)).toEqual(['waits', 'done']);
    expect(came).toMatchObject({ found, run_id: expect.any(String) });
    const runs = await query(sql<Record<string, unknown>>`select * from runs where agent_type = 'operator'`);
    expect(runs).toMatchObject([{ state: 'done' }]);
  });

  test('opens no session while paused, and never reuses a closed session', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    const found = {
      outcome: 'goal_met',
      value: '7',
      url: 'https://forum.example/stats',
      evidence: { passage: null, screenshot_file_id: null },
      why: 'Found it',
      handoff_reason: null,
    };
    for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
      provider.script('operator.act', { output: found });
    }
    const pausedProduct = await buildProduct(app.build, {
      org_id,
      state: 'planned',
      paused: true,
      paused_at: app.clock.now(),
    });
    const before = (await sessions()).length;
    work = (ctx) =>
      readWithOperator(ctx, {
        org_id,
        product_id: pausedProduct.id,
        venue_id,
        account_id: null,
        goal: 'Read paused',
        key: 'stats-paused',
      });
    await add();
    const pausedEnds = own(await worker.work());
    expect(pausedEnds.at(-1)).toMatchObject({ outcome: 'waits' });
    expect(await sessions()).toHaveLength(before);

    await query(sql`update products set paused = false where id = ${pausedProduct.id}`);
    app.clock.advance(11 * 60_000);
    const ends = await browser.workThrough(worker);
    expect(own(ends).map(({ outcome }) => outcome)).toEqual(['waits', 'done']);
    expect(came).toMatchObject({ found });
    const after = await sessions();
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)?.state).toBe('running');
  });
});
