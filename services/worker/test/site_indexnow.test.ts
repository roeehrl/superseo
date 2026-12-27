/** `send.indexnow`: chapter 09 sections 4 and 7. */
import { refuse } from '@superseo/api-contract/ops';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildProductSource } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { buildChange } from '../../api/test/routes/main/source/world.ts';
import { webPage } from '../src/testing.ts';
import { createWorld, minute, org_id, type World } from './site/world.ts';

const kind = 'send.indexnow';
let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
beforeEach(() => world.reset());
afterAll(() => world?.close());

/** A change that is merged and live, asked for as a person does: the first time gives the key, the second queues. */
async function asked(more: { readonly withDocs?: boolean } = {}) {
  const { app } = world;
  const site = await world.site();
  const urls = [site.at('/guide')];
  if (more.withDocs) {
    const url = site.origin.replace('https://', 'https://docs.');
    await buildProductSource(app.build, { org_id, product_id: site.product_id, kind: 'documents', url });
    urls.push(`${url}/start`);
  }
  const { version_id, venue_id } = await buildChange(
    app,
    { product_id: site.product_id },
    { files: urls.map((url, at) => ({ path: `content/${at}.md`, before: null, after: 'A', url })) },
  );
  const { id } = await buildPlacement(app.build, {
    org_id,
    product_id: site.product_id,
    venue_id,
    route: 'pull_request',
    pr_state: 'merged',
    state: 'live',
    live_verified_at: app.build.at(),
    verified_by: 'api',
    draft_version_id: version_id,
  });
  const submit = () => app.as.member.ok('source.indexnow_submit', { placement_id: id });
  await submit();
  const { sites } = await submit();
  const queued = app.fakes.jobs.of(kind).at(-1);
  expect(queued).toMatchObject({ payload: { org_id, placement_id: id } });
  return {
    ...site,
    id,
    submit,
    urls,
    keys: sites.map(({ key_file }) => key_file),
    serveKeys: () => {
      for (const { url, text } of sites.map((one) => one.key_file)) {
        world.browser.serve(url, webPage(url, `${text}\n`, { content_type: 'text/plain' }));
      }
    },
    run: () => world.run(kind, { org_id, placement_id: id }),
    notices: async () =>
      (await world.app.as.viewer.ok('source.pull_request_get', { placement_id: id })).indexnow.map(
        ({ state, error, origin }) => ({ state, error, origin }),
      ),
  };
}
const received = () => ({ status: 200 });

describe('send.indexnow', () => {
  test('checks the key file, tells the engines once and says "received" on the placement', async () => {
    const made = await asked();
    made.serveKeys();
    world.answer(received);
    expect(await made.run()).toMatchObject([{ outcome: 'done' }]);
    const [file] = made.keys;
    expect(world.browser.fetched).toContain(file?.url);
    expect(world.asked).toHaveLength(1);
    expect(world.asked[0]).toMatchObject({
      method: 'POST',
      body: {
        host: new URL(made.origin).host,
        key: file?.text,
        keyLocation: file?.url,
        urlList: made.urls,
      },
    });
    expect(world.asked[0]?.url.href).toBe('https://api.indexnow.org/indexnow');
    expect(await made.notices()).toEqual([{ state: 'received', error: null, origin: made.origin }]);

    // A second run finds nothing that waits.
    expect(await made.run()).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toHaveLength(1);
    expect(
      await world.app.as.member.refused('source.indexnow_submit', { placement_id: made.id }),
    ).toMatchObject({ reason: 'limit' });
  });

  test('202 stands as a key that the engines still read', async () => {
    const made = await asked();
    made.serveKeys();
    world.answer(() => ({ status: 202 }));
    await made.run();
    expect(await made.notices()).toMatchObject([{ state: 'key_pending', error: null }]);
  });

  test('without its key file, or with another key in it, nothing leaves and the placement says why', async () => {
    const gone = await asked();
    const [file] = gone.keys;
    world.browser.serve(file?.url ?? '', webPage(file?.url ?? '', 'Not found', { status: 404 }));
    world.answer(received);
    expect(await gone.run()).toMatchObject([{ outcome: 'done' }]);
    expect(await gone.notices()).toMatchObject([
      { state: 'refused', error: expect.stringContaining('is not on the site') },
    ]);

    const other = await asked();
    const [wrong] = other.keys;
    world.browser.serve(
      wrong?.url ?? '',
      webPage(wrong?.url ?? '', 'another-key', { content_type: 'text/plain' }),
    );
    await other.run();
    expect(await other.notices()).toMatchObject([
      { state: 'refused', error: expect.stringContaining('does not hold the key') },
    ]);
    expect(world.asked).toEqual([]);
    // What was refused may be asked again at once.
    expect(await other.submit()).toMatchObject({ sites: [{ state: 'queued' }] });
  });

  test('a site that turns the platform away leaves the proof to the engines', async () => {
    const made = await asked();
    const [file] = made.keys;
    world.browser.serve(file?.url ?? '', webPage(file?.url ?? '', 'Forbidden', { status: 403 }));
    world.answer(() => ({ status: 403, json: { errorCode: 'Refused', message: '', details: [] } }));
    expect(await made.run()).toMatchObject([{ outcome: 'done' }]);
    expect(await made.notices()).toMatchObject([
      { state: 'refused', error: expect.stringContaining('IndexNow answered 403') },
    ]);
  });

  test('a site that is down is tried again, and after the last try the placement says so', async () => {
    const made = await asked();
    const [file] = made.keys;
    world.browser.serve(file?.url ?? '', refuse.state('out of reach', 'The site did not answer.'));
    world.answer(received);
    let ends = await made.run();
    expect(ends).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await made.notices()).toMatchObject([{ state: 'queued' }]);
    for (let tries = 0; tries < 6 && ends[0]?.outcome === 'tried_again'; tries += 1) {
      await world.app.clock.advance(3 * 60 * minute);
      ends = await world.work(kind);
    }
    expect(ends).toMatchObject([{ outcome: 'failed' }]);
    expect(await made.notices()).toMatchObject([
      { state: 'refused', error: expect.stringContaining('could not be read') },
    ]);
    expect(world.asked).toEqual([]);
  });

  test('too many notices wait for the engines without using up a try', async () => {
    const made = await asked();
    made.serveKeys();
    world.answer(() => ({ status: 429 }));
    const [end] = await made.run();
    expect(end).toMatchObject({ outcome: 'waits' });
    expect(end?.next?.getTime()).toBeGreaterThanOrEqual(world.app.clock.now().getTime() + 10 * minute);
    expect(await made.notices()).toMatchObject([{ state: 'queued', error: null }]);
    world.answer(received);
    await world.app.clock.advance(11 * minute);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await made.notices()).toMatchObject([{ state: 'received' }]);
  });

  test('one site that is refused keeps no other from being told, and each goes with its own key', async () => {
    const made = await asked({ withDocs: true });
    made.serveKeys();
    const [first, docs] = made.keys;
    world.browser.serve(docs?.url ?? '', webPage(docs?.url ?? '', 'Not found', { status: 404 }));
    world.answer(received);
    await made.run();
    expect(world.asked.map(({ body }) => body.key)).toEqual([first?.text]);
    expect(await made.notices()).toMatchObject([{ state: 'received' }, { state: 'refused' }]);
  });

  test('a pause holds the notice until it ends', async () => {
    const made = await asked();
    made.serveKeys();
    world.answer(received);
    await world.app.as.admin.ok('org.outbound_pause', { reason: 'Looking at something' });
    expect(await made.run()).toMatchObject([{ outcome: 'waits' }]);
    expect(world.asked).toEqual([]);
    expect(await made.notices()).toMatchObject([{ state: 'queued' }]);
    await world.app.as.owner.ok('org.outbound_resume', {});
    await world.app.clock.advance(60 * minute);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await made.notices()).toMatchObject([{ state: 'received' }]);
  });

  test('a placement that is gone has nothing to tell', async () => {
    const placement_id = crypto.randomUUID();
    expect(await world.run(kind, { org_id, placement_id })).toMatchObject([{ outcome: 'done' }]);
    const left = await world.inOrg(sql`select 1 from placements where id = ${placement_id}`);
    expect(left).toEqual([]);
  });
});
