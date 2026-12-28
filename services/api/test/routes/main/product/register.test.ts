/** Registering a product, checking its links, and the Learner. Chapter 21 section 2. */
import { codonic, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createSourceWorld, type SourceWorld } from '../source/world.ts';

let world: SourceWorld;
let app: TestApp;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
beforeAll(async () => {
  world = await createSourceWorld();
  app = world.app;
});
afterAll(() => app.close());

const setSettings = (values: Record<string, unknown>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('org_settings')
      .set(values as never)
      .where('org_id', '=', org_id)
      .execute(),
  );
const pauseAgents = (on: boolean) =>
  setSettings({ agents_paused: on, agents_paused_at: on ? app.clock.now() : null });
const rowsOf = (table: 'agents' | 'product_sources' | 'runs', productId: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom(table).selectAll().where('product_id', '=', productId).orderBy('created_at').execute(),
  ) as Promise<Record<string, unknown>[]>;
const briefOf = async (runId: string) => {
  const rows = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('run_content').select('content').where('run_id', '=', runId).execute(),
  );
  const [row] = rows as { content: { request: { brief: unknown } } }[];
  return row?.content.request.brief;
};
const endRun = (id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('runs')
      .set({ state: 'done', finished_at: app.clock.now() })
      .where('id', '=', id)
      .execute(),
  );

describe('product.links_check', () => {
  test('says for each link what it is, whether it answers and how it is read, and stores nothing', async () => {
    world.outside.pages.set('https://pad.example', { text: 'Pad' });
    world.outside.pages.set('https://apps.apple.com/us/app/id123456789', { status: 403 });
    const { items, likely_type, likely_because } = await app.as.member.ok('product.links_check', {
      links: [
        'pad.example',
        'https://apps.apple.com/us/app/pad/id123456789',
        'https://gone.example/x',
        'not a link',
      ],
    });
    expect(items).toMatchObject([
      {
        given: 'pad.example',
        link: { kind: 'site', url: 'https://pad.example', read_route: 'fetch' },
        reachable: true,
        reason: null,
      },
      {
        link: { kind: 'store_listing', store: 'app_store', store_item_id: '123456789' },
        reachable: false,
        reason: 'It cannot be read without a sign-in',
      },
      { link: { kind: 'site' }, reachable: false, reason: 'Not found' },
      { given: 'not a link', link: null, reachable: false, reason: expect.stringContaining('public web') },
    ]);
    expect(likely_type).toBe('store_app');
    expect(likely_because).toContain('App Store');
  });

  test('reads a repository through the GitHub App that sees it, without opening the page', async () => {
    await buildConnection(app.build, {
      org_id,
      state: 'healthy',
      provider: 'github',
      credential_kind: 'app_installation',
      external_id: '77',
      granted_resources: json([{ kind: 'repository', ref: 'Codonic/Private-Pad' }]) as never,
    });
    world.outside.fetched.length = 0;
    const { items, likely_type } = await app.as.member.ok('product.links_check', {
      links: ['github.com/codonic/private-pad'],
    });
    expect(items).toMatchObject([{ link: { read_route: 'github_app' }, reachable: true, reason: null }]);
    expect(world.outside.fetched).toEqual([]);
    expect(likely_type).toBe('open_source');
  });

  test('does not guess a type from a site alone', async () => {
    const { likely_type, likely_because } = await app.as.member.ok('product.links_check', {
      links: ['https://pad.example'],
    });
    expect([likely_type, likely_because]).toEqual([null, null]);
  });
});

describe('product.register', () => {
  test('makes the product, its sources and its supervisor, and the Learner starts at once', async () => {
    const answer = await app.as.member.ok('product.register', {
      name: 'Codonic Pâd 2',
      links: ['https://pad.example/', 'github.com/codonic/pad', 'https://github.com/Codonic/Pad'],
      type: 'desktop_plugin',
      languages: ['en'],
    });
    expect(answer).toMatchObject({
      product: {
        id: answer.product_id,
        key: 'codonic-pad-2',
        name: 'Codonic Pâd 2',
        type: 'desktop_plugin',
        languages: ['en'],
        state: 'learning',
        state_reason: null,
        onboarding: 'learning',
        weekly_minutes: 40,
        sources: 2,
        supervisor: { name: 'Codonic Pâd 2 supervisor' },
        learner_run: { id: answer.run_id, state: 'queued' },
        created_by: { name: 'Lin Wei' },
      },
      sources: [
        { kind: 'site', url: 'https://pad.example' },
        { kind: 'repository', repository: 'codonic/pad' },
      ],
    });
    expect(await rowsOf('agents', answer.product_id)).toMatchObject([
      { kind: 'supervisor', agent_type: 'supervisor', created_by: people.lin.membershipId },
    ]);
    expect(await rowsOf('runs', answer.product_id)).toMatchObject([
      { id: answer.run_id, agent_type: 'learner' },
    ]);
    const names = (await app.events())
      .filter(({ product_id }) => product_id === answer.product_id)
      .map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['product.registered', 'product.learning_started']));
    expect(names.indexOf('product.registered')).toBeLessThan(names.indexOf('product.learning_started'));
  });

  test('shows the reading while it runs', async () => {
    const answer = await app.as.member.call('product.register', { name: 'Shown', links: ['shown.example'] });
    expect(answer).toMatchObject({
      status: 'ok',
      show: { while: { screen: 'Onboard2Learning', params: { product: 'shown' } } },
    });
  });

  test('gives a second product of the same name its own key, and a name without Latin letters one', async () => {
    const register = (name: string) =>
      app.as.member.ok('product.register', { name, links: ['https://pad.example'] });
    const keys = [];
    for (const name of ['Twin', 'twin!', 'TWIN', 'メモ帳']) keys.push((await register(name)).product.key);
    expect(keys).toEqual(['twin', 'twin-2', 'twin-3', 'product']);
  });

  test('keeps what the links do not say, where the Learner reads it', async () => {
    const note = 'The free plan ends in March.';
    const input = { name: 'Noted', links: ['noted.example'], note };
    const { product_id } = await app.as.member.ok('product.register', input);
    expect(
      await app.platformAgent('learner', { productId: product_id }).ok('product.profile_get', { product_id }),
    ).toMatchObject({ note_for_learner: note });
    expect(await rowsOf('product_sources', product_id)).toHaveLength(1);
  });

  test('stays registered and says why while the agents are paused', async () => {
    await pauseAgents(true);
    const answer = await app.as.member.ok('product.register', { name: 'Held', links: ['held.example'] });
    expect(answer).toMatchObject({
      run_id: null,
      product: {
        state: 'registered',
        state_reason: 'The agents of this organization are paused.',
        learner_run: null,
        supervisor: { state: 'paused', paused_by: 'organization' },
      },
    });
    await pauseAgents(false);
    await app.as.member.ok('product.learn', { product_id: answer.product_id });
    expect(await app.find('products', answer.product_id)).toMatchObject({
      state: 'learning',
      state_reason: null,
    });
  });

  describe('by an agent that needs a yes for the reading', () => {
    const asks = async (name: string) => {
      const row = { value: 'wait', set_by: null, set_at: app.clock.now().toISOString() };
      await setSettings({ autonomy: json({ research_and_drafts: row }) });
      const answer = await app.agent.operate.ok('product.register', { name, links: ['asked.example'] });
      const approval = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .selectFrom('approvals')
          .select(['operation', 'state'])
          .where('product_id', '=', answer.product_id)
          .executeTakeFirstOrThrow(),
      );
      return { answer, approval };
    };
    afterEach(() => setSettings({ autonomy: json({}) }));

    test('makes the product, and says that the reading waits', async () => {
      const { answer, approval } = await asks('Asked');
      expect(answer).toMatchObject({
        run_id: null,
        product: {
          state: 'registered',
          state_reason: 'Reading its sources waits for a yes.',
          learner_run: null,
        },
      });
      expect(approval).toMatchObject({ operation: 'product.learn', state: 'pending' });
      expect(await rowsOf('runs', answer.product_id)).toEqual([]);
    });
  });

  test('refuses a link that is no public address, and leaves nothing behind', async () => {
    for (const link of ['http://localhost:3000', 'just words', 'ftp://pad.example']) {
      expect(
        await app.as.member.refused('product.register', { name: 'Not made', links: [link] }),
      ).toMatchObject({ reason: 'invalid', field: 'links' });
    }
    expect(await app.as.member.refused('product.register', { name: 'Not made', links: [] })).toMatchObject({
      reason: 'invalid',
    });
    expect((await app.as.member.ok('product.list', { key: 'not-made' })).items).toEqual([]);
  });

  test("refuses one more than the plan's limit", async () => {
    const { items } = await app.as.member.ok('product.list', { limit: 100 });
    await app.build.row('plan_limits', {
      org_id,
      source: 'own',
      key: 'products',
      value: items.length,
    } as never);
    expect(
      await app.as.member.refused('product.register', { name: 'Too many', links: ['many.example'] }),
    ).toMatchObject({ reason: 'limit' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.deleteFrom('plan_limits').where('org_id', '=', org_id).where('key', '=', 'products').execute(),
    );
  });
});

describe('product.learn', () => {
  const ready = async (state = 'registered') => {
    const product = await buildProduct(app.build, { org_id, state });
    const first = await buildProductSource(app.build, { org_id, product_id: product.id });
    const second = await buildProductSource(app.build, { org_id, product_id: product.id });
    return { id: product.id, first: first.id, second: second.id };
  };

  test('reads all sources, once for two calls', async () => {
    const { id, first, second } = await ready();
    const started = await app.as.member.ok('product.learn', { product_id: id });
    expect(started).toMatchObject({ product_id: id, state: 'learning', was_running: false });
    expect([...started.source_ids].sort()).toEqual([first, second].sort());
    expect(await briefOf(started.run_id)).toEqual({ source_ids: [] });
    const before = (await app.events()).length;
    // One of them is among all of them, so its run is there too.
    for (const input of [{ product_id: id }, { product_id: id, source_id: first }]) {
      expect(await app.as.member.ok('product.learn', input)).toMatchObject({
        run_id: started.run_id,
        was_running: true,
      });
    }
    expect((await app.events()).length).toBe(before);
    expect(await rowsOf('runs', id)).toHaveLength(1);
  });

  test('reads one source again without moving a product that has a plan', async () => {
    const { id, first } = await ready('planned');
    const started = await app.as.member.ok('product.learn', { product_id: id, source_id: first });
    expect(started).toMatchObject({ state: 'planned', source_ids: [first] });
    expect(await briefOf(started.run_id)).toEqual({ source_ids: [first] });
    // The other one is not in that run.
    expect(await app.as.member.refused('product.learn', { product_id: id })).toMatchObject({
      reason: 'state',
    });
    await endRun(started.run_id);
    const again = await app.as.member.ok('product.learn', { product_id: id });
    expect(again.run_id).not.toBe(started.run_id);
  });

  test('starts again where the last run ended and the product is still learning', async () => {
    const { id } = await ready();
    const started = await app.as.member.ok('product.learn', { product_id: id });
    await endRun(started.run_id);
    const again = await app.as.member.ok('product.learn', { product_id: id });
    expect(again).toMatchObject({ state: 'learning', was_running: false });
  });

  test('is started by the supervisor of the product, and by no agent of another', async () => {
    const { id } = await ready();
    const { id: other } = await ready();
    const agent = app.platformAgent('supervisor', { productId: id });
    expect(await agent.ok('product.learn', { product_id: id })).toMatchObject({ state: 'learning' });
    expect(await agent.refused('product.learn', { product_id: other })).toMatchObject({ reason: 'scope' });
  });

  test('waits where a run would cost more than an agent may start alone', async () => {
    const { id } = await ready();
    const over = (amount_micros: number) => ({
      spend_over: { amount_micros, set_by: null, set_at: app.clock.now().toISOString() },
    });
    const learn = () => app.agent.operate.call('product.learn', { product_id: id });
    await setSettings({ breakpoints: json(over(1)) });
    expect(await learn()).toMatchObject({ status: 'pending_approval' });
    expect(await rowsOf('runs', id)).toEqual([]);
    expect((await app.find('products', id))?.state).toBe('registered');
    await setSettings({ breakpoints: json(over(1_000_000_000)) });
    expect(await learn()).toMatchObject({ status: 'ok', data: { state: 'learning' } });
    // Nothing would start now, so nothing would be spent.
    await setSettings({ breakpoints: json(over(1)) });
    expect(await learn()).toMatchObject({ status: 'ok', data: { was_running: true } });
    await setSettings({ breakpoints: json({}) });
  });

  test('refuses while the agents or the product are paused', async () => {
    const { id } = await ready();
    await pauseAgents(true);
    expect(await app.as.member.refused('product.learn', { product_id: id })).toMatchObject({
      reason: 'switch',
      next: { operation: 'org.agents_resume' },
    });
    await pauseAgents(false);
    expect((await app.find('products', id))?.state).toBe('registered');
    const paused = await buildProduct(app.build, { org_id, paused: true, paused_at: app.build.at() });
    await buildProductSource(app.build, { org_id, product_id: paused.id });
    expect(await app.as.member.refused('product.learn', { product_id: paused.id })).toMatchObject({
      reason: 'switch',
      next: { operation: 'product.resume' },
    });
  });

  test('refuses an archived product, one without a source, and a source that is not its own', async () => {
    const archived = await ready('archived');
    expect(await app.as.member.refused('product.learn', { product_id: archived.id })).toMatchObject({
      reason: 'state',
    });
    const empty = await buildProduct(app.build, { org_id });
    expect(await app.as.member.refused('product.learn', { product_id: empty.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.add' },
    });
    const { id, first } = await ready();
    const { first: foreign } = await ready();
    const learn = (source_id: string) =>
      app.as.member.refused('product.learn', { product_id: id, source_id });
    expect(await learn(foreign)).toMatchObject({ reason: 'invalid', field: 'source_id' });
    expect(await learn(missing)).toMatchObject({ reason: 'not_found' });
    await app.as.member.ok('source.remove', { source_id: first });
    expect(await learn(first)).toMatchObject({ reason: 'state' });
  });

  test('forwards traceContext from product.register into the started Learner run', async () => {
    const traceContext = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const answer = await app.main.api.pipeline.call({
      caller: {
        kind: 'person',
        server: 'main',
        name: 'Lin Wei',
        channel: 'app',
        orgId: codonic.id,
        identityId: people.lin.identityId,
        membershipId: people.lin.membershipId,
        role: 'member',
        sessionId: null,
        scopeOrgIds: null,
        signedInAt: app.clock.now(),
      },
      operation: 'product.register',
      input: { name: 'Traced Product', links: ['https://traced.example/'] },
      idempotencyKey: 'trace-product-register-001',
      traceContext,
    });
    expect(answer.status).toBe('ok');
    if (answer.status !== 'ok') throw new Error('expected ok');
    const data = answer.data as { run_id: string | null };
    expect(data.run_id).toBeTruthy();
    expect(await app.find('runs', data.run_id ?? '')).toMatchObject({
      agent_type: 'learner',
      trace_context: traceContext,
    });
  });
});
