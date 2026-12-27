/** Replies, listing changes and experiments that leave through the API of a store. Chapter 11 sections 5.1 to 5.7. */
import { json } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildStoreReview } from '@superseo/testing/builders/stores_oss';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { type Listed, type StoreWorld, storeWorld } from '../../api/test/routes/main/store/world.ts';
import { nameAtStore } from '../src/approved_sends_jobs/index.ts';
import { createWorld, minute, org_id, type World } from './approved_sends/world.ts';

// Several minutes of the clock pass in one test, with a database behind each of them.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let world: World;
let app: World['app'];
let stores: StoreWorld;
beforeAll(async () => {
  world = await createWorld();
  ({ app } = world);
  stores = storeWorld(app);
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const specs = {
  images: [{ id: 'phone', width: [1290, 1290], height: [2796, 2796] }],
  videos: [{ id: 'phone-video', width: [886, 886], height: [1920, 1920] }],
  groups: [
    { type: 'APP_SCREENSHOT', group: 'IPHONE_67', platform: 'IOS', specs: ['phone'] },
    { type: 'APP_PREVIEW', group: 'IPHONE_67', platform: 'IOS', specs: ['phone-video'] },
  ],
};
/** A picture whose bytes are there. */
async function shot(
  of: Listed,
  size: object = { width_px: 1290, height_px: 2796 },
  bytes: Uint8Array = Buffer.from('a picture'),
) {
  const n = app.build.next();
  const r2_key = `org/${org_id}/assets/${n}`;
  await app.fakes.files.files.put({ key: r2_key, body: Buffer.from(bytes), content_type: 'image/png' });
  const file = await buildFile(app.build, {
    org_id,
    kind: 'upload',
    name: `shot-${n}.png`,
    state: 'ready',
    ready_at: app.build.at(),
    size_bytes: bytes.length,
    content_type: 'image/png',
    r2_key,
  });
  return stores.shot(of, { file_id: file.id, video_url: null, ...size });
}

describe('an experiment on the App Store', () => {
  /** Apple names its apps by a number. */
  async function onApple() {
    const of = await stores.listed('app_store', { connected: true });
    const number = String(app.build.next() + 1000);
    await world.query(sql`update product_sources set store_item_id = ${number} where id = ${of.source_id}`);
    return of;
  }
  /** Two pictures against the listing, and a yes. */
  async function start(size?: object, bytes?: Uint8Array) {
    const of = await onApple();
    const asset_ids = [(await shot(of, size, bytes)).id, (await shot(of, size, bytes)).id];
    const made = await stores.planned(of, { variant: { asset_ids } });
    const approval_id = await stores.ask('store.experiment_start', made.id);
    await app.approve(approval_id);
    const done = await app.runApproved(approval_id);
    if (done.status !== 'ok') throw new Error(JSON.stringify(done));
    return { of, made, approval_id };
  }
  let uploads = 0;
  const said = {
    create_experiment: {
      experiment_id: 'exp-1',
      treatment_id: 'tre-1',
      localizations: [{ locale: 'en-US', id: 'loc-1' }],
    },
    asset_specs: specs,
    upload_asset: () => {
      uploads += 1;
      return { asset_id: `up-${uploads}` };
    },
    asset: { asset_id: 'up', state: 'APPROVED', is_ready: true, problems: [] },
    place_assets: { placement_ids: ['p1', 'p2'] },
    submit_for_review: { submission_id: 'sub-1', state: 'WAITING_FOR_REVIEW' },
  };
  const order = (calls: readonly { method: string }[]) => calls.map(({ method }) => method);

  test('is made, filled and given to Apple for its review', async () => {
    uploads = 0;
    const calls = world.script('app_store_connect', said);
    const { made, approval_id } = await start();
    expect(await world.send(approval_id)).toMatchObject([{ outcome: 'done' }]);
    expect(order(calls)).toEqual([
      'create_experiment',
      'asset_specs',
      'upload_asset',
      'upload_asset',
      'asset',
      'asset',
      'place_assets',
      'submit_for_review',
    ]);
    const { payload } = (await world.approval(approval_id)) as { payload: Parameters<typeof nameAtStore>[0] };
    expect(calls[0]?.args).toMatchObject({
      name: nameAtStore(payload),
      share_percent: 50,
      locales: ['en-US'],
    });
    expect(calls[6]?.args).toMatchObject({
      place: 'experiment',
      localization_id: 'loc-1',
      type: 'APP_SCREENSHOT',
      group: 'IPHONE_67',
      asset_ids: ['up-1', 'up-2'],
    });
    expect(calls[7]?.args).toMatchObject({ items: [{ kind: 'experiment', id: 'exp-1' }] });
    expect(await app.find('store_experiments', made.id)).toMatchObject({
      state: 'in_review',
      start_approval_id: approval_id,
    });
    expect(await world.approval(approval_id)).toMatchObject({ state: 'used' });
    expect(await world.placed(approval_id)).toEqual([]);
    await world.send(approval_id);
    expect(calls).toHaveLength(8);
  });

  test('waits while Apple reads the pictures, and gives no file twice', async () => {
    const calls = world.script('app_store_connect', {
      ...said,
      asset: { asset_id: 'up', state: 'PROCESSING', is_ready: false, problems: [] },
    });
    const { made, approval_id } = await start();
    const at = app.clock.now().getTime();
    expect(await world.send(approval_id)).toMatchObject([{ outcome: 'waits', next: new Date(at + minute) }]);
    expect(order(calls)).not.toContain('place_assets');
    expect(await world.stateOf('store_experiments', made.id)).toBe('waiting_release');
    const more = world.script('app_store_connect', said);
    app.clock.advance(minute);
    expect(await world.work()).toMatchObject([{ outcome: 'done' }]);
    expect(order(more)).toEqual(['asset_specs', 'asset', 'asset', 'place_assets', 'submit_for_review']);
    expect(await world.stateOf('store_experiments', made.id)).toBe('in_review');
  });

  test('sends a large file in the parts that Apple asks for', async () => {
    const bytes = Buffer.alloc(33 * 1024 * 1024, 'x');
    const half = 20 * 1024 * 1024;
    const got: number[] = [];
    let reserved = 0;
    const calls = world.script('app_store_connect', {
      ...said,
      reserve_asset: () => {
        reserved += 1;
        return {
          asset_id: `big-${reserved}`,
          parts: [
            { offset: half, length: bytes.length - half },
            { offset: 0, length: half },
          ],
        };
      },
      upload_asset_part: ({ offset, content }: { offset: number; content: string }) => {
        got.push(Buffer.from(content, 'base64').length);
        return { asset_id: 'big', offset };
      },
      finish_asset: { asset_id: 'big' },
    });
    const { approval_id } = await start(undefined, bytes);
    await world.send(approval_id);
    expect(order(calls).slice(2, 6)).toEqual([
      'reserve_asset',
      'upload_asset_part',
      'upload_asset_part',
      'finish_asset',
    ]);
    expect(got.slice(0, 2)).toEqual([half, bytes.length - half]);
    expect(await world.stateOf('approvals', approval_id)).toBe('used');
  }, 60_000);

  test('goes to a person when no screen has the size of a picture, before a file goes up', async () => {
    const calls = world.script('app_store_connect', said);
    const { made, approval_id } = await start({ width_px: 100, height_px: 100 });
    await world.send(approval_id);
    expect(order(calls)).toEqual(['create_experiment', 'asset_specs']);
    expect((await world.approval(approval_id)).refused_reason).toContain('100 by 100');
    expect(await world.stateOf('store_experiments', made.id)).toBe('waiting_release');
    expect(await world.query(sql`select kind from tasks where record_id = ${approval_id}`)).toEqual([
      { kind: 'stores.listing_experiment' },
    ]);
  });

  /** One that runs, whose stop a person said yes to. */
  async function stop() {
    const of = await onApple();
    const row = await stores.stored('in_review', {}, of);
    const { approval_id } = await stores.released('store.experiment_stop', row.id);
    await stores.patch('approvals', approval_id, { state: 'approved', used_at: null, sends_done: 0 });
    const { payload } = (await world.approval(approval_id)) as { payload: Parameters<typeof nameAtStore>[0] };
    return { approval_id, name: nameAtStore(payload) };
  }
  const listed = (name: string, state: string) => ({
    experiments: [{ id: 'exp-9', name, state, started_at: null, ended_at: null, treatments: [] }],
  });

  test('is stopped by the id that Apple has for its name', async () => {
    const { approval_id, name } = await stop();
    const calls = world.script('app_store_connect', {
      experiments: listed(name, 'ACCEPTED'),
      stop_experiment: {
        experiment_id: 'exp-9',
        started_at: null,
        ended_at: '2027-01-12T09:00:00Z',
        state: 'STOPPED',
      },
    });
    await world.send(approval_id);
    expect(calls).toMatchObject([
      { method: 'experiments' },
      { method: 'stop_experiment', args: { experiment_id: 'exp-9' } },
    ]);
    expect(await world.stateOf('approvals', approval_id)).toBe('used');
  });

  test('that has ended there already needs no stop', async () => {
    const { approval_id, name } = await stop();
    const calls = world.script('app_store_connect', { experiments: listed(name, 'COMPLETED') });
    await world.send(approval_id);
    expect(order(calls)).toEqual(['experiments']);
    expect(await world.stateOf('approvals', approval_id)).toBe('used');
  });

  test('that Apple does not know says that the store goes on showing it', async () => {
    const { approval_id } = await stop();
    world.script('app_store_connect', { experiments: { experiments: [] } });
    await world.send(approval_id);
    expect((await world.approval(approval_id)).refused_reason).toContain('goes on showing the variant');
  });
});

/** A text for a store, whose task is about a record of it. */
async function textFor(
  store: 'app_store' | 'google_play' | 'chrome_web_store',
  given: { of: Listed; task: object; draft?: object; version?: object; connected?: boolean },
) {
  const { of, task, draft = {}, version } = given;
  const provider = store === 'app_store' ? 'app_store_connect' : 'google_play';
  if (store !== 'chrome_web_store' && given.connected !== false) {
    const { id } = await buildConnection(app.build, {
      org_id,
      provider,
      credential_kind: 'api_key',
      state: 'healthy',
      can_write: true,
    });
    await world.query(
      sql`update product_sources set connection_id = ${id}, store_item_id = ${
        store === 'app_store' ? '4242' : 'dev.codonic.editor'
      } where id = ${of.source_id}`,
    );
  }
  const [known] = await world.query(
    sql<{ id: string }>`select id from venues where network = ${store} and community is null`,
  );
  const venue_id = known?.id ?? (await app.build.row('venues', { network: store, name: store } as never)).id;
  await world.query(sql`update venues set text_tier = 'draft_ok', verify_state = 'verified', post_route = 'api',
    reply_route = 'api' where id = ${venue_id}`);
  const row = await buildTask(app.build, {
    org_id,
    product_id: of.product_id,
    venue_id,
    state: 'preparing',
    ...task,
  });
  await world.query(sql`update accounts set owner_id = null where venue_id = ${venue_id}`);
  const account = await world.places.accountWith({ venue_id });
  const made = await world.places.text(
    { task_id: row.id, account_id: account.id, ...draft },
    { venue_id, product_id: of.product_id },
  );
  if (version !== undefined) {
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('draft_versions')
        .set(version as never)
        .where('id', '=', made.version.id)
        .execute(),
    );
  }
  const asked = await app.as.member.call('approval.request', { draft_version_id: made.version.id });
  return { ...made, venue_id, task: row, id: await world.yes(asked) };
}

describe('a reply to a review', () => {
  test.each([
    ['app_store', 'app_store_connect', { reply_id: 'reply-1' }, 'reply-1'],
    ['google_play', 'google_play', { review_id: 'r', text: 'x', replied_at: '2027-01-12T09:00:00Z' }, 'r'],
  ] as const)('on %s is a placement of the review', async (store, provider, answer, ref) => {
    const of = await stores.listed(store);
    const review = await buildStoreReview(app.build, {
      org_id,
      product_id: of.product_id,
      store,
      product_source_id: of.source_id,
    });
    const task = { kind: 'stores.review_reply', record_kind: 'store_review', record_id: review.id };
    const { id, version } = await textFor(store, { of, task });
    const calls = world.script(provider, { reply_to_review: answer });
    expect(await world.send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(calls).toMatchObject([
      {
        method: 'reply_to_review',
        args: {
          review_id: review.external_review_id,
          [store === 'app_store' ? 'body' : 'text']: version.body,
        },
      },
    ]);
    const [placement] = await world.placed(id);
    expect(placement).toMatchObject({
      is_shared_url: true,
      provider_ref: ref,
      state: 'recorded',
      replies_until: null,
    });
    expect((await app.find('store_reviews', review.id))?.placement_id).toBe(placement?.id);
  });
});

describe('a change of a listing', () => {
  const task = async (of: Listed) => {
    const row = await world.only(
      sql<{ id: string }>`select id from store_listings where product_source_id = ${of.source_id}`,
    );
    return { kind: 'stores.listing_change', record_kind: 'store_listing', record_id: row.id };
  };

  test('goes to Google Play in one change, and applies the winner it came from', async () => {
    const of = await stores.listed('google_play');
    const tested = await stores.stored(
      'read',
      {
        element: 'description',
        result: json({ verdict: 'better' }) as never,
      },
      of,
    );
    const { draft } = await world.places.text({}, { product_id: of.product_id, body: 'Draw with any pen' });
    await stores.patch('store_experiments', tested.id, {
      variants: json([{ name: 'Variant B', field: 'short_description', draft_id: draft.id }]),
    });
    const { id } = await textFor('google_play', {
      of,
      task: await task(of),
      version: { fields: json({ short_description: 'Draw with any pen' }) },
    });
    const calls = world.script('google_play', {
      change_listing: {
        package_name: 'dev.codonic.editor',
        locale: 'en-US',
        outcome: 'sent_for_review',
        changed: ['short_description'],
        edit_id: 'e1',
      },
    });
    await world.send(id);
    expect(calls).toMatchObject([
      {
        method: 'change_listing',
        args: {
          package_name: 'dev.codonic.editor',
          locale: 'en-US',
          fields: { short_description: 'Draw with any pen' },
        },
      },
    ]);
    expect(await world.stateOf('approvals', id)).toBe('used');
    expect(await world.placed(id)).toMatchObject([{ is_shared_url: true, state: 'recorded' }]);
    expect(await app.find('store_experiments', tested.id)).toMatchObject({ state: 'applied' });
    expect(await world.eventsOf(tested.id)).toContain('experiment.applied');
  });

  test('that Google may have taken is looked at by a person, and not sent again', async () => {
    const of = await stores.listed('google_play');
    const { id, task: row } = await textFor('google_play', {
      of,
      task: await task(of),
      version: { fields: json({ short_description: 'Draw with a pen' }) },
    });
    const unknown = { package_name: 'p', locale: 'en-US', outcome: 'unknown', changed: [], edit_id: 'e' };
    const calls = world.script('google_play', { change_listing: unknown });
    await world.send(id);
    expect(await world.approval(id)).toMatchObject({ state: 'approved', sending_since: expect.any(Date) });
    expect(await world.stateOf('tasks', row.id)).toBe('needs_person');
    expect(calls).toHaveLength(1);
  });

  test('goes to the next version on the App Store, and the promotional text by itself', async () => {
    const of = await stores.listed('app_store');
    const { id } = await textFor('app_store', {
      of,
      task: await task(of),
      version: {
        fields: json({ subtitle: 'Draw anywhere', keywords: ['pen', 'draw'], promotional_text: 'New pens' }),
      },
    });
    const calls = world.script('app_store_connect', {
      update_listing: { version_id: 'v2', version: '2.0' },
      update_promotional_text: { localization_ids: ['l1'] },
    });
    await world.send(id);
    expect(calls).toMatchObject([
      {
        method: 'update_listing',
        args: { app_id: '4242', locale: 'en-US', subtitle: 'Draw anywhere', keywords: 'pen,draw' },
      },
      { method: 'update_promotional_text', args: { text: 'New pens' } },
    ]);
    expect(await world.stateOf('approvals', id)).toBe('used');
  });

  test('with a field that no application may change is left to a person whole', async () => {
    const of = await stores.listed('google_play');
    const { id } = await textFor('google_play', {
      of,
      task: await task(of),
      version: { fields: json({ short_description: 'Draw', category: 'Art' }) },
    });
    const calls = world.script('google_play', {});
    await world.send(id);
    expect(calls).toEqual([]);
    expect((await world.approval(id)).refused_reason).toContain('category');
  });

  test('says when the store is not connected', async () => {
    const of = await stores.listed('google_play');
    const { id } = await textFor('google_play', {
      of,
      task: await task(of),
      connected: false,
      version: { fields: json({ short_description: 'Draw' }) },
    });
    await world.send(id);
    expect((await world.approval(id)).refused_reason).toContain('not connected');
  });
});
