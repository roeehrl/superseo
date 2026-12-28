import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildApproval, buildDraft } from '@superseo/testing/builders/draft';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { day, matters, org_id, type StoreWorld, storeWorld } from './world.ts';

let app: TestApp;
let world: StoreWorld;
let play: string;
beforeAll(async () => {
  app = await createTestApp();
  world = storeWorld(app);
  play = (await buildVenue(app.build, { network: 'google_play', name: 'Google Play' })).id;
  await buildVenue(app.build, { network: 'app_store', name: 'App Store' });
});
afterAll(() => app.close());

const eventsOf = async (id: string) =>
  (await app.events()).filter((event) => event.record_id === id).map(({ name }) => name);
const save = (input: object) => app.as.member.refused('store.experiment_save', input as never);

describe('store.experiment_save', () => {
  test('plans one variant of one element, with the size that would matter', async () => {
    const of = await world.listed();
    const one = await world.shot(of, { name: 'One' });
    const two = await world.shot(of);
    const made = await world.planned(of, {
      share_percent: 40,
      planned_start_on: '2027-01-20',
      variant: { name: 'Pen first', note: 'The pen sells it', asset_ids: [two.id, one.id] },
    });
    expect(made).toMatchObject({
      ...of,
      locale: 'en-US',
      element: 'screenshots',
      field: null,
      share_percent: 40,
      size_that_matters: matters,
      confidence_level: 90,
      planned_start_on: '2027-01-20',
      state: 'planned',
      route: 'by_hand',
      lacks: [],
      waits_for: null,
      progress: null,
      result: null,
      created: { by: { id: people.lin.membershipId } },
      variant: { name: 'Pen first', note: 'The pen sells it', text: null, draft: null },
    });
    expect(made.variant.assets.map(({ id, can_be_used }) => [id, can_be_used])).toEqual([
      [two.id, true],
      [one.id, true],
    ]);
    expect(await eventsOf(made.id)).toEqual(['experiment.saved']);
  });

  test('writes the text of a description as a draft, and a new text as its next version', async () => {
    const of = await world.listed();
    const made = await world.planned(of, { element: 'description', variant: { text: 'Draw with any pen' } });
    expect(made).toMatchObject({
      field: 'short_description',
      current: { text: 'Draw on any screen', characters: 18 },
      variant: { name: 'Variant B', text: 'Draw with any pen', characters: 17, characters_most: 80 },
    });
    expect(made.lacks).toHaveLength(1);
    const draft_id = made.variant.draft?.id ?? '';
    expect(await app.find('drafts', draft_id)).toMatchObject({ product_id: of.product_id, venue_id: play });

    const again = await app.as.member.ok('store.experiment_save', {
      experiment_id: made.id,
      variant: { text: 'Draw with a pen' },
    });
    expect(again.variant).toMatchObject({ text: 'Draw with a pen', draft: { id: draft_id } });
    expect(again.variant.draft?.version_id).not.toBe(made.variant.draft?.version_id);
    expect(await eventsOf(made.id)).toEqual(['experiment.saved', 'experiment.saved']);

    await app.as.member.ok('store.experiment_save', {
      experiment_id: made.id,
      variant: { text: 'Draw with a pen' },
    });
    expect(await eventsOf(made.id), 'nothing changed').toHaveLength(2);

    await world.patch('drafts', draft_id, { state: 'discarded', discarded_at: app.build.at() });
    const fresh = await app.as.member.ok('store.experiment_save', {
      experiment_id: made.id,
      variant: { text: 'Draw with a pen' },
    });
    expect(fresh.variant.draft?.id).not.toBe(draft_id);
  });

  test('takes a text that was written before, and no other draft', async () => {
    const of = await world.listed();
    const { draft } = await buildDraft(app.build, { org_id, product_id: of.product_id, venue_id: play });
    const made = await world.planned(of, { element: 'description', variant: { draft_id: draft.id } });
    expect(made.variant.draft?.id).toBe(draft.id);
    const input = {
      product_id: of.product_id,
      store: of.store,
      element: 'description',
      size_that_matters: 'Any',
    };
    const elsewhere = await buildDraft(app.build, { org_id, product_id: of.product_id });
    expect(await save({ ...input, variant: { draft_id: elsewhere.draft.id } })).toMatchObject({
      reason: 'invalid',
      field: 'variant.draft_id',
    });
    const other = await world.listed();
    const theirs = await buildDraft(app.build, { org_id, product_id: other.product_id, venue_id: play });
    expect((await save({ ...input, variant: { draft_id: theirs.draft.id } })).reason).toBe('not_found');
  });

  test('refuses what the store does not test', async () => {
    const of = await world.listed();
    const apple = await world.listed('app_store');
    const good = {
      product_id: of.product_id,
      store: of.store,
      element: 'screenshots',
      size_that_matters: matters,
      variant: { asset_ids: [(await world.shot(of)).id] },
    };
    const icon = await world.shot(of, { kind: 'icon' });
    const german = await world.shot(of, { locale: 'de-DE' });
    const many = await Promise.all(Array.from({ length: 9 }, () => world.shot(of)));
    const text = (words: string) => ({ element: 'description', variant: { text: words } });
    for (const [field, more] of [
      ['store', { store: undefined }],
      ['store', { store: 'chrome_web_store' }],
      ['element', { element: undefined }],
      ['size_that_matters', { size_that_matters: undefined }],
      ['planned_start_on', { planned_start_on: '2027-01-11' }],
      ['field', { field: 'full_description' }],
      ['variant.asset_ids', { variant: undefined }],
      ['variant.asset_ids', { variant: { asset_ids: [icon.id] } }],
      ['variant.asset_ids', { variant: { asset_ids: [german.id] } }],
      ['variant.asset_ids', { variant: { asset_ids: [german.id, german.id] } }],
      ['variant.asset_ids', { variant: { asset_ids: many.map(({ id }) => id) } }],
      ['variant.text', { variant: { text: 'A text' } }],
      ['variant.app_icon_name', { variant: { asset_ids: [icon.id], app_icon_name: 'IconB' } }],
      ['variant.text', text('x'.repeat(81))],
      ['variant.text', { element: 'description', variant: {} }],
      ['variant.text', { element: 'description', variant: { text: 'A', draft_id: icon.id } }],
      ['variant', { element: 'description', variant: { text: 'A', asset_ids: [icon.id] } }],
      ['element', { ...text('A'), product_id: apple.product_id, store: 'app_store' }],
      [
        'variant.app_icon_name',
        { element: 'icon', variant: {}, product_id: apple.product_id, store: 'app_store' },
      ],
    ] as const) {
      expect(await save({ ...good, ...more }), JSON.stringify(more)).toMatchObject({
        reason: 'invalid',
        field,
      });
    }
    const theirs = await world.shot(apple);
    expect((await save({ ...good, variant: { asset_ids: [theirs.id] } })).reason).toBe('not_found');
  });

  test('needs a language while the listing was not read, and an entry of the rulebook for a text', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    await app.build.row('product_sources', {
      org_id,
      product_id,
      kind: 'store_listing',
      store: 'google_play',
      store_item_id: 'com.codonic.unread',
    });
    const input = {
      product_id,
      store: 'google_play',
      element: 'description',
      size_that_matters: matters,
      variant: { text: 'A text' },
    } as const;
    expect(await save(input)).toMatchObject({ reason: 'invalid', field: 'locale' });
    expect(await app.as.member.ok('store.experiment_save', { ...input, locale: 'fr-FR' })).toMatchObject({
      locale: 'fr-FR',
      current: null,
    });
  });

  test('changes a planned one alone, and never its listing', async () => {
    const of = await world.listed();
    const made = await world.planned(of);
    const experiment_id = made.id;
    for (const [field, value] of [
      ['store', 'app_store'],
      ['locale', 'de-DE'],
      ['source_id', made.id],
      ['product_id', made.id],
    ] as const) {
      expect(await save({ experiment_id, [field]: value }), field).toMatchObject({
        reason: 'invalid',
        field,
      });
    }
    const plan = await buildPlan(app.build, { org_id, product_id: of.product_id });
    const item = await buildPlanItem(app.build, { org_id, product_id: of.product_id, plan_id: plan.id });
    expect(
      await app.as.member.ok('store.experiment_save', {
        experiment_id,
        plan_item_id: item.id,
        share_percent: 30,
      }),
    ).toMatchObject({
      share_percent: 30,
      plan_item: { id: item.id, title: item.title },
      variant: made.variant,
    });
    for (const state of ['in_review', 'running', 'ended', 'read', 'stopped']) {
      const row = await world.stored(state);
      expect(await save({ experiment_id: row.id, share_percent: 20 }), state).toMatchObject({
        reason: 'state',
      });
    }
    await world.ask('store.experiment_start', experiment_id);
    expect(await save({ experiment_id, share_percent: 20 })).toMatchObject({
      reason: 'state',
      next: { operation: 'approval.list' },
    });
    const archived = await world.listed();
    const kept = await world.planned(archived);
    await world.archive(archived.product_id);
    expect(await save({ experiment_id: kept.id, share_percent: 20 })).toMatchObject({ reason: 'state' });
  });
});

describe('store.experiment_start', () => {
  test('by hand opens a task with every setting, and the experiment starts when that is done', async () => {
    const of = await world.listed();
    const made = await world.withText(of);
    const { approval_id, answer } = await world.released('store.experiment_start', made.id);
    expect(answer).toMatchObject({
      status: 'ok',
      data: { approval_id, leaves_at: null, experiment: { state: 'waiting_release', route: 'by_hand' } },
    });
    const [task] = await world.tasksOf(made.id);
    expect(task).toMatchObject({
      kind: 'stores.listing_experiment',
      state: 'needs_person',
      queue_group: 'approve',
      route: 'by_hand',
    });
    for (const line of ['Draw with any pen', 'Share of visitors: 50%', 'Confidence level: 90%', matters]) {
      expect(task?.note).toContain(line);
    }
    expect(await app.find('approvals', approval_id)).toMatchObject({ state: 'used', route: null });
    expect(await app.find('store_experiments', made.id)).toMatchObject({
      start_approval_id: approval_id,
      task_id: task?.id,
    });
    expect(
      app.fakes.jobs.of('send.approved').some(({ payload }) => payload.approval_id === approval_id),
    ).toBe(false);
    expect((await app.runApproved(approval_id)).status).toBe('refused');
    expect(await app.as.member.refused('store.experiment_start', { experiment_id: made.id })).toMatchObject({
      reason: 'state',
    });
    await app.as.member.ok('task.complete', {
      task_id: task?.id ?? '',
      proof: { started_on: '2027-01-12' },
    });
    expect(await app.find('store_experiments', made.id)).toMatchObject({
      state: 'running',
      read_after: '2027-01-26',
    });
  });

  test('sends the exact payload of a connected App Store listing by its API', async () => {
    const of = await world.listed('app_store', { connected: true });
    const made = await world.planned(of);
    expect(made.route).toBe('api');
    const approval_id = await world.ask('store.experiment_start', made.id);
    const row = await app.find('approvals', approval_id);
    expect(row).toMatchObject({ route: 'api', record_id: made.id, standing_kind: null });
    expect(row?.payload).toMatchObject({
      experiment_id: made.id,
      route: 'api',
      share_percent: 50,
      size_that_matters: matters,
      start_on: null,
      variant: { assets: made.variant.assets.map(({ id }) => ({ id })) },
      days: { read_after: 14, most: 42 },
    });
    expect(await world.ask('store.experiment_start', made.id), 'asked again').toBe(approval_id);
    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({ status: 'ok', data: { task_id: null } });
    expect(app.fakes.jobs.of('send.approved').at(-1)).toMatchObject({
      payload: { approval_id },
      key: `send.approved:${approval_id}`,
    });
    expect(await app.find('approvals', approval_id)).toMatchObject({ state: 'approved' });
    expect(await app.runApproved(approval_id)).toMatchObject({ status: 'refused' });
  });

  test('goes by the browser where an account is signed in, and waits for the planned day', async () => {
    const account = await world.signedIn(play);
    const of = await world.listed();
    const made = await world.planned(of, { planned_start_on: '2027-01-14' });
    expect(made.route).toBe('browser');
    const approval_id = await world.ask('store.experiment_start', made.id);
    const row = await app.find('approvals', approval_id);
    expect(row).toMatchObject({ route: 'browser', account_id: account.id, venue_id: play });
    expect(row?.payload).toMatchObject({
      route: 'browser',
      account: { id: account.id, handle: account.handle },
      start_on: '2027-01-14',
      // Midnight in the time zone of the organization.
      send_at: '2027-01-13T23:00:00.000Z',
    });
    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({
      status: 'ok',
      data: { leaves_at: '2027-01-13T23:00:00.000Z' },
    });
    const job = app.fakes.jobs.of('send.approved').at(-1);
    expect(job).toMatchObject({ payload: { approval_id }, queue: `account:${account.id}` });
    expect(job?.run_at?.toISOString()).toBe('2027-01-13T23:00:00.000Z');

    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('accounts').set({ removed_at: app.build.at() }).where('id', '=', account.id).execute(),
    );
    const next = await world.planned(await world.listed());
    expect(next.route, 'nobody is signed in').toBe('by_hand');
  });

  test('refuses what lacks something, and names it', async () => {
    const of = await world.listed();
    const start = async (experiment_id: string) =>
      app.as.member.refused('store.experiment_start', { experiment_id });
    const bare = await world.planned(of, { confidence_level: null });
    expect(await start(bare.id)).toMatchObject({
      reason: 'state',
      next: { operation: 'store.experiment_save', text: expect.stringContaining('confidence level') },
    });
    const unchecked = await world.shot(of, { demo_check_result: 'pending' });
    const pending = await world.planned(of, { variant: { asset_ids: [unchecked.id] } });
    expect(pending.lacks).toHaveLength(1);
    expect((await start(pending.id)).reason).toBe('state');

    const text = await world.withText(of);
    const draft = text.variant.draft?.id ?? '';
    const lacks = async () =>
      (await app.as.viewer.ok('store.experiment_get', { experiment_id: text.id })).lacks.join(' ');
    expect(await lacks()).toBe('');
    await world.checked(draft, 'fail');
    expect(await lacks()).toContain('failed');
    expect((await start(text.id)).reason).toBe('state');
    await world.checked(draft);
    await world.patch('drafts', draft, {
      state: 'stale',
      stale_reason: 'A fact changed',
      stale_at: app.build.at(),
    });
    expect(await lacks()).toContain('changed');
    await world.patch('drafts', draft, { state: 'discarded', discarded_at: app.build.at() });
    expect(await lacks()).toContain('Save the new text again');
    const same = await world.withText(of, 'Draw on any screen');
    expect(same.lacks.join(' ')).toContain('already');

    for (const state of ['in_review', 'running', 'ended', 'stopped']) {
      expect((await start((await world.stored(state)).id)).reason, state).toBe('state');
    }
  });

  test('waits for a change of the listing that is under way, and for none that stands behind it', async () => {
    const of = await world.listed();
    const made = await world.planned(of);
    const waits = async () =>
      (await app.as.viewer.ok('store.experiment_get', { experiment_id: made.id })).waits_for;
    const change = await buildTask(app.build, {
      org_id,
      product_id: of.product_id,
      kind: 'stores.listing_change',
      title: 'A shorter name',
      venue_id: play,
      language: 'en-us',
      state: 'needs_person',
    });
    expect(await waits()).toContain('"A shorter name" changes this listing');
    expect(await app.as.member.refused('store.experiment_start', { experiment_id: made.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'store.experiment_list', text: expect.stringContaining('A shorter name') },
    });
    for (const free of [{ language: 'de-DE' }, { language: 'en-US', state: 'scheduled' }]) {
      await world.patch('tasks', change.id, free);
      expect(await waits(), JSON.stringify(free)).toBeNull();
    }
    const { draft, version } = await buildDraft(app.build, {
      org_id,
      product_id: of.product_id,
      venue_id: play,
      text_kind: 'listing_change',
    });
    await world.patch('drafts', draft.id, { title: 'A new subtitle' });
    const asked = await buildApproval(app.build, {
      org_id,
      product_id: of.product_id,
      draft_version_id: version.id,
    });
    expect(await waits()).toContain('A new subtitle');
    await world.patch('drafts', draft.id, { language: 'fr-FR' });
    expect(await waits()).toBeNull();
    await world.patch('drafts', draft.id, { language: null });
    await world.patch('approvals', asked.id, { state: 'expired', expired_at: app.build.at() });
    expect(await waits()).toBeNull();
  });

  test('looks at everything again after the yes', async () => {
    const start = async () => {
      const made = await world.planned(await world.listed());
      return { made, approval_id: await world.ask('store.experiment_start', made.id) };
    };
    const refusedAfter = async (approval_id: string, text: string) => {
      await app.approve(approval_id);
      expect(await app.runApproved(approval_id), text).toMatchObject({
        status: 'refused',
        refusal: { reason: 'state', next: { text: expect.stringContaining(text) } },
      });
    };
    const shown = await start();
    const [first] = shown.made.variant.assets;
    await world.patch('assets', first?.id ?? '', { demo_check_result: 'fail' });
    await refusedAfter(shown.approval_id, 'did not pass its demo-data check');
    expect(await world.tasksOf(shown.made.id), 'nobody is told to upload it').toEqual([]);

    const changed = await start();
    await buildTask(app.build, {
      org_id,
      product_id: changed.made.product_id,
      kind: 'stores.listing_change',
      title: 'A shorter name',
      state: 'needs_person',
    });
    await refusedAfter(changed.approval_id, 'A shorter name');

    const archived = await start();
    await world.archive(archived.made.product_id);
    await refusedAfter(archived.approval_id, 'archived');
  });

  test('is not asked for an archived product, and a stop still is', async () => {
    const of = await world.listed();
    const made = await world.planned(of);
    const running = await world.stored('running');
    await world.archive(of.product_id);
    await world.archive(running.product_id);
    expect(await app.as.member.refused('store.experiment_start', { experiment_id: made.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'product.restore' },
    });
    await world.ask('store.experiment_stop', running.id);
  });

  test('shows no picture that needs an update, though a draft may use it', async () => {
    const of = await world.listed();
    const old = await world.shot(of, { state: 'needs_update', state_reason: 'The old toolbar', name: 'Old' });
    expect((await app.as.viewer.ok('asset.get', { asset_id: old.id })).can_be_used).toBe(true);
    const made = await world.planned(of, { variant: { asset_ids: [old.id] } });
    expect(made.variant.assets).toMatchObject([{ id: old.id, can_be_used: true }]);
    expect(made.lacks).toEqual(['"Old" needs an update. Register the new picture first.']);
    expect((await app.as.member.refused('store.experiment_start', { experiment_id: made.id })).reason).toBe(
      'state',
    );
  });

  test('of a second one on the listing waits for the first, and one left behind holds nothing', async () => {
    const of = await world.listed();
    const running = await world.stored('running', {}, of);
    const next = await world.planned(of);
    expect(next.waits_for).toContain('runs on this listing');
    expect(await app.as.member.refused('store.experiment_start', { experiment_id: next.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'store.experiment_list' },
    });
    await world.patch('store_experiments', running.id, { state: 'stopped', stopped_at: app.build.at() });
    const left = await world.stored('waiting_release', {}, of);
    await world.ask('store.experiment_start', next.id);
    expect(await app.find('store_experiments', left.id)).toMatchObject({ state: 'planned' });
  });

  test("goes on in the supervisor's own task, and drops one that was only planned", async () => {
    const of = await world.listed();
    const made = await world.planned(of);
    const about = {
      org_id,
      product_id: of.product_id,
      kind: 'stores.listing_experiment',
      record_kind: 'store_experiment',
      record_id: made.id,
    };
    const own = await buildTask(app.build, { ...about, state: 'preparing' });
    const idle = await buildTask(app.build, { ...about, state: 'scheduled' });
    const approval_id = await world.ask('store.experiment_start', made.id);
    expect(await app.find('approvals', approval_id)).toMatchObject({ task_id: own.id });
    expect(await app.find('tasks', own.id)).toMatchObject({ state: 'needs_person' });
    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({ status: 'ok', data: { task_id: own.id } });
    expect(await app.find('tasks', own.id)).toMatchObject({ state: 'needs_person', route: 'by_hand' });
    expect(await app.find('tasks', idle.id)).toMatchObject({ state: 'cancelled' });
    expect(await world.tasksOf(made.id)).toHaveLength(2);
  });

  test('is a plan again when its task by hand was cancelled', async () => {
    const made = await world.planned(await world.listed());
    await world.released('store.experiment_start', made.id);
    const [task] = await world.tasksOf(made.id);
    await app.as.member.ok('task.cancel', { task_id: task?.id ?? '', reason: 'The console was down' });
    expect(
      await app.as.member.ok('store.experiment_save', { experiment_id: made.id, share_percent: 20 }),
    ).toMatchObject({ state: 'planned', share_percent: 20 });
    expect((await world.released('store.experiment_start', made.id)).answer).toMatchObject({ status: 'ok' });
  });

  test('does not run what changed after it was asked for', async () => {
    const of = await world.listed();
    const made = await world.planned(of);
    const approval_id = await world.ask('store.experiment_start', made.id);
    await world.patch('store_experiments', made.id, { share_percent: 10 });
    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state', next: { operation: 'store.experiment_start' } },
    });
  });

  test('sent back is a plan again', async () => {
    const made = await world.planned(await world.listed());
    const approval_id = await world.ask('store.experiment_start', made.id);
    await app.as.owner.ok('approval.send_back', { approval_id, note: 'Not now' } as never);
    expect(await app.find('store_experiments', made.id)).toMatchObject({ state: 'planned' });
    expect(await app.as.viewer.ok('store.experiment_get', { experiment_id: made.id })).toMatchObject({
      start_request: { approval_id, state: 'sent_back' },
    });
  });
});

describe('store.experiment_stop', () => {
  test('has no result from the yes on, and a person stops it in the console', async () => {
    const row = await world.stored('running');
    const read = await buildTask(app.build, {
      org_id,
      product_id: row.product_id,
      kind: 'stores.experiment_read',
      record_kind: 'store_experiment',
      record_id: row.id,
    });
    const { approval_id, answer } = await world.released('store.experiment_stop', row.id);
    expect(answer).toMatchObject({ status: 'ok', data: { approval_id, experiment: { state: 'stopped' } } });
    expect(await app.find('store_experiments', row.id)).toMatchObject({
      state: 'stopped',
      stop_approval_id: approval_id,
    });
    expect(await app.find('tasks', read.id)).toMatchObject({ state: 'cancelled' });
    const task = (await world.tasksOf(row.id)).find(({ id }) => id !== read.id);
    expect(task).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    expect(await eventsOf(row.id)).toEqual(['experiment.stopped']);
  });

  test('of an App Store listing goes out by the API, and holds the listing until it has', async () => {
    const of = await world.listed('app_store', { connected: true });
    const row = await world.stored('in_review', {}, of);
    const { approval_id, answer } = await world.released('store.experiment_stop', row.id);
    expect(answer).toMatchObject({ status: 'ok', data: { task_id: null } });
    expect(app.fakes.jobs.of('send.approved').at(-1)?.payload).toMatchObject({ approval_id });
    // An approved row whose effect the sender makes stays `approved` until that has happened (21 section 8).
    await world.patch('approvals', approval_id, { state: 'approved', used_at: null, sends_done: 0 });
    const next = await world.planned(of);
    expect(next.waits_for).toContain('still shows its variant');
    await world.patch('approvals', approval_id, {
      state: 'used',
      used_at: app.build.at(),
      sends_done: 1,
    });
    const { waits_for } = await app.as.viewer.ok('store.experiment_get', { experiment_id: next.id });
    expect(waits_for).toBeNull();
  });

  test('by hand holds the listing until its task is done', async () => {
    const of = await world.listed();
    const row = await world.stored('running', {}, of);
    const { approval_id } = await world.released('store.experiment_stop', row.id);
    expect(await app.find('approvals', approval_id)).toMatchObject({ state: 'used' });
    const next = await world.planned(of);
    expect(next.waits_for).toContain('still shows its variant');
    expect((await app.as.member.refused('store.experiment_start', { experiment_id: next.id })).reason).toBe(
      'state',
    );
    const listing = () =>
      app.as.viewer.ok('store.listing_get', { product_id: of.product_id, store: of.store });
    expect((await listing()).frozen).toMatchObject({ experiment_id: row.id, state: 'stopped' });
    const shot = await world.shot(of, { locale: 'en-US' });
    const move = { product_id: of.product_id, asset_id: shot.id, place: 3 };
    expect(await app.as.member.refused('asset.save', move)).toMatchObject({
      next: { text: expect.stringContaining('being stopped') },
    });
    const [task] = await world.tasksOf(row.id);
    await app.as.member.ok('task.complete', { task_id: task?.id ?? '' });
    expect((await listing()).frozen).toBeNull();
    await world.ask('store.experiment_start', next.id);
  });

  test('needs one that is in review or runs', async () => {
    for (const [state, operation] of [
      ['planned', 'approval.cancel'],
      ['waiting_release', 'approval.cancel'],
      ['ended', 'store.experiment_get'],
      ['stopped', 'store.experiment_get'],
    ] as const) {
      const { id } = await world.stored(state);
      expect(
        await app.as.member.refused('store.experiment_stop', { experiment_id: id }),
        state,
      ).toMatchObject({
        reason: 'state',
        next: { operation },
      });
    }
  });
});

describe('store.experiment_record', () => {
  const good = { verdict: 'better', words: 'Likely to perform better', figures_until: '2027-01-11' } as const;
  const shot = async () =>
    (await buildFile(app.build, { org_id, kind: 'upload', content_type: 'image/png' })).id;
  const ran = (days: number, more: object = {}) =>
    world.stored('running', { started_at: app.build.at(-days * day), ...more });

  test('keeps the store words, the figures and the screenshot, and closes the task', async () => {
    const row = await ran(15);
    const task = await buildTask(app.build, {
      org_id,
      product_id: row.product_id,
      kind: 'stores.experiment_read',
      record_kind: 'store_experiment',
      record_id: row.id,
      state: 'needs_person',
    });
    const file = await buildFile(app.build, { org_id, kind: 'upload', content_type: 'image/png' });
    const answer = await app.as.member.call('store.experiment_record', {
      experiment_id: row.id,
      ...good,
      current: { visitors: 1000, installs: 200 },
      variant: { visitors: 1000, installs: 240 },
      difference_percent: { low: 2.5, high: 31 },
      file_id: file.id,
    });
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(answer.data).toMatchObject({
      outcome: 'recorded',
      experiment: {
        state: 'read',
        result: {
          verdict: 'better',
          figures_until: '2027-01-11',
          variant: { visitors: 1000, installs: 240 },
          difference_percent: { low: 2.5, high: 31 },
          file_id: file.id,
          recorded: { by: { id: people.lin.membershipId } },
        },
      },
    });
    expect(JSON.stringify(answer.outside)).toContain(good.words);
    expect(JSON.stringify(answer.data)).not.toContain(good.words);
    expect(await app.find('store_experiments', row.id)).toMatchObject({
      state: 'read',
      result: { words: good.words },
      result_recorded_by: people.lin.membershipId,
    });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'done' });
    expect(await eventsOf(row.id)).toEqual(['experiment.ended', 'experiment.read']);
    expect(
      await app.as.member.refused('store.experiment_record', { experiment_id: row.id, ...good }),
    ).toMatchObject({ reason: 'state' });
  });

  test('is stored with its screenshot alone', async () => {
    for (const [days, verdict, more] of [
      [15, 'better', {}],
      [42, 'none', { read_after: '2027-01-12', last_day: '2027-01-12' }],
    ] as const) {
      const row = await ran(days, more);
      const input = { experiment_id: row.id, ...good, verdict };
      expect(await app.as.member.refused('store.experiment_record', input), verdict).toMatchObject({
        reason: 'invalid',
        field: 'file_id',
      });
      expect(await app.find('store_experiments', row.id)).toMatchObject({ state: 'running', result: null });
    }
  });

  test('of no difference lets it run on by weeks, for six weeks at most', async () => {
    const none = { ...good, verdict: 'none' } as const;
    const row = await ran(15);
    expect(
      await app.as.member.ok('store.experiment_record', { experiment_id: row.id, ...none }),
    ).toMatchObject({
      outcome: 'runs_on',
      experiment: { state: 'running', result: null, read_after: '2027-01-18', last_day: '2027-01-18' },
    });
    const last = await ran(42, { read_after: '2027-01-12', last_day: '2027-01-12' });
    expect(
      await app.as.member.ok('store.experiment_record', {
        experiment_id: last.id,
        ...none,
        file_id: await shot(),
      }),
    ).toMatchObject({ outcome: 'recorded', experiment: { state: 'read', result: { verdict: 'none' } } });
    expect(await app.find('store_experiments', last.id)).toMatchObject({
      result: { verdict: 'no difference shown' },
    });
    const late = await ran(38, { read_after: '2027-01-11', last_day: '2027-01-11' });
    expect(
      await app.as.member.ok('store.experiment_record', { experiment_id: late.id, ...none }),
    ).toMatchObject({ experiment: { read_after: '2027-01-16' } });
  });

  test('refuses an early look, figures that are not there yet, and a file that is no screenshot', async () => {
    const early = await ran(5);
    const shown = await app.as.viewer.ok('store.experiment_get', { experiment_id: early.id });
    expect(shown.progress).toEqual({ day: 5, of_days: 14, can_be_read: false });
    expect(
      await app.as.member.refused('store.experiment_record', { experiment_id: early.id, ...good }),
    ).toMatchObject({ reason: 'state' });
    const { id: experiment_id, product_id } = await ran(15);
    const record = (more: object) =>
      app.as.member.refused('store.experiment_record', { experiment_id, ...good, ...more });
    for (const figures_until of ['2027-01-09', '2027-01-13']) {
      expect(await record({ figures_until })).toMatchObject({ reason: 'invalid', field: 'figures_until' });
    }
    const file = (values: object) => buildFile(app.build, { org_id, kind: 'upload', ...values } as never);
    const text = await file({ content_type: 'text/plain' });
    expect(await record({ file_id: text.id })).toMatchObject({ reason: 'invalid', field: 'file_id' });
    const gone = await file({ content_type: 'image/png', state: 'failed', failed_reason: 'Too large' });
    expect(await record({ file_id: gone.id })).toMatchObject({ reason: 'state' });
    const other = await buildProduct(app.build, { org_id });
    expect(other.id).not.toBe(product_id);
    const theirs = await file({ content_type: 'image/png', product_id: other.id });
    expect(await record({ file_id: theirs.id })).toMatchObject({ reason: 'not_found' });
    for (const state of ['planned', 'stopped', 'read']) {
      const { id } = await world.stored(state);
      expect(
        await app.as.member.refused('store.experiment_record', { experiment_id: id, ...good }),
        state,
      ).toMatchObject({ reason: 'state' });
    }
  });

  test('refuses a winning or losing verdict on a disturbed experiment, but allows none', async () => {
    const row = await ran(15);
    await app.build.row('annotations', {
      org_id,
      product_id: row.product_id,
      kind: 'experiment_disturbed',
      subject: `store_experiment:${row.id}`,
      starts_on: '2027-01-05',
      source: 'collect.store_listing',
      note: 'Changed outside',
    });
    const file_id = await shot();
    for (const verdict of ['better', 'worse'] as const) {
      expect(
        await app.as.member.refused('store.experiment_record', {
          experiment_id: row.id,
          ...good,
          verdict,
          file_id,
        }),
        verdict,
      ).toMatchObject({ reason: 'invalid', field: 'verdict' });
    }
    expect(
      await app.as.member.ok('store.experiment_record', {
        experiment_id: row.id,
        ...good,
        verdict: 'none',
        file_id,
      }),
    ).toMatchObject({ outcome: 'runs_on' });
  });
});

describe('a running test is a mark on its listing', () => {
  const markOf = (id: string) => app.find('annotations', id);

  test('from the day on which it started to the day on which it was stopped', async () => {
    const of = await world.listed();
    const made = await world.planned(of);
    await world.released('store.experiment_start', made.id);
    expect(await markOf(made.id), 'a yes is no start').toBeUndefined();
    const [task] = await world.tasksOf(made.id);
    await app.as.member.ok('task.complete', {
      task_id: task?.id ?? '',
      proof: { started_on: '2027-01-12' },
    });
    expect(await markOf(made.id)).toMatchObject({
      product_id: of.product_id,
      kind: 'test_running',
      subject: 'google_play/en-US',
      starts_on: '2027-01-12',
      ends_on: null,
      source: 'stores',
    });
    await world.released('store.experiment_stop', made.id);
    expect(await markOf(made.id)).toMatchObject({ starts_on: '2027-01-12', ends_on: '2027-01-12' });
  });

  test('ends with its result, whoever moves the experiment', async () => {
    const row = await world.stored('in_review');
    await world.patch('store_experiments', row.id, {
      state: 'running',
      started_at: app.build.at(-15 * day),
      read_after: '2027-01-11',
      last_day: '2027-01-11',
    });
    expect(await markOf(row.id)).toMatchObject({ starts_on: '2026-12-28', ends_on: null });
    const file = await buildFile(app.build, { org_id, kind: 'upload', content_type: 'image/png' });
    await app.as.member.ok('store.experiment_record', {
      experiment_id: row.id,
      verdict: 'better',
      words: 'Likely to perform better',
      figures_until: '2027-01-11',
      file_id: file.id,
    });
    expect(await markOf(row.id)).toMatchObject({ ends_on: '2027-01-12' });
  });
});

describe('store.experiment_list', () => {
  test('filters, goes on where the page before ended, and shows no result before its day', async () => {
    const of = await world.listed();
    const at = (days: number) => ({ created_at: app.build.at(-days * day) });
    const a = await world.stored('planned', at(1), of);
    const b = await world.stored(
      'running',
      { ...at(2), result: json({ verdict: 'better', words: 'Early' }), started_at: app.build.at(-3 * day) },
      of,
    );
    const c = await world.stored('stopped', { ...at(3), locale: 'de-DE' }, of);
    const list = (more: object = {}) =>
      app.as.viewer.ok('store.experiment_list', { product_id: of.product_id, ...more });
    const ids = async (more: object) => (await list(more)).items.map(({ id }) => id);
    expect(await ids({})).toEqual([a.id, b.id, c.id]);
    expect(await ids({ state: ['running', 'stopped'] })).toEqual([b.id, c.id]);
    expect(await ids({ locale: 'de-DE' })).toEqual([c.id]);
    expect(await ids({ store: 'app_store' })).toEqual([]);
    expect(await ids({ source_id: of.source_id })).toHaveLength(3);
    const page = await list({ limit: 2 });
    expect(page.items.map(({ id }) => id)).toEqual([a.id, b.id]);
    expect(page.items[1]?.result).toBeNull();
    expect(await ids({ limit: 2, cursor: page.next_cursor ?? '' })).toEqual([c.id]);
  });

  test('an agent of one product reaches the experiments of no other', async () => {
    const own = await world.listed();
    const other = await world.stored('running');
    const agent = app.platformAgent('supervisor', { productId: own.product_id });
    for (const [name, input] of [
      ['store.experiment_list', { product_id: other.product_id }],
      ['store.experiment_get', { experiment_id: other.id }],
      ['store.experiment_save', { experiment_id: other.id, share_percent: 20 }],
      ['store.experiment_stop', { experiment_id: other.id }],
    ] as const) {
      expect((await agent.call(name, input as never)).status, name).toBe('refused');
    }
  });
});
