import { createHash } from 'node:crypto';
import { codonic, people } from '@superseo/api/testing';
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import { RefusedError } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildPageSet, buildSitePage } from '@superseo/testing/builders/search_answers';
import { buildAsset } from '@superseo/testing/builders/stores_oss';
import { buildOrgVenueOverride, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  indexNowToSubmit,
  pullRequestToOpen,
  recordIndexNow,
  recordMerged,
  recordPullRequest,
  recordReplaced,
  refuseRepository,
} from '../../../../src/domain/sources/index.ts';
import {
  accepts,
  asJob,
  buildChange,
  buildRepository,
  capabilities,
  createSourceWorld,
  guideChange,
  patch,
  type SourceWorld,
  type TestRepository,
} from './world.ts';

const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
let app: SourceWorld['app'];
beforeAll(async () => {
  app = (await createSourceWorld()).app;
});
afterAll(() => app.close());

const open = (draft_id: string) => app.as.member.ok('source.pull_request_open', { draft_id });
const refused = (draft_id: string) => app.as.member.refused('source.pull_request_open', { draft_id });
const get = (input: object) => app.as.viewer.ok('source.pull_request_get', input);
const newTask = (product_id: string, state = 'preparing') =>
  buildTask(app.build, { org_id, product_id, kind: 'search.site_fix', state });

/** What the job does when GitHub opened it. */
async function opened(draftId: string, number: number, { repository }: TestRepository) {
  const url = `https://github.com/${repository}/pull/${number}`;
  return asJob(app, 'send.pull_request', (call, machines) =>
    recordPullRequest(call, machines, draftId, { number, url }),
  );
}
const toOpen = (draftId: string) =>
  asJob(app, 'send.pull_request', (call) => pullRequestToOpen(call, draftId));

/** The draft was changed, and the change passed its checks. */
async function newVersion({ product_id }: Pick<TestRepository, 'product_id'>, draft_id: string) {
  const version = await app.build.row('draft_versions', {
    org_id,
    draft_id,
    version: 2,
    author_kind: 'platform_agent',
    author_agent_type: 'drafter',
    body: 'Better',
    check_state: 'passed',
    change_set: json([guideChange]) as never,
  });
  for (const { key } of guardrailChecks) {
    const values = { org_id, product_id, draft_version_id: version.id, check_key: key, result: 'pass' };
    await app.build.row('guardrail_checks', values);
  }
  return version;
}
/** What the job reads when it asks again whether all still holds. */
const toOpenRefused = async (draftId: string) => {
  const failed = await toOpen(draftId).then(
    () => null,
    (error: unknown) => error,
  );
  if (!(failed instanceof RefusedError)) throw new Error('It was not refused', { cause: failed });
  return failed.refusal;
};
const page = (values: { product_id: string; url: string } & Partial<Parameters<typeof buildSitePage>[1]>) =>
  buildSitePage(app.build, { org_id, ...values });

describe('source.pull_request_open', () => {
  test('changes no page that is to be left alone, also when it was marked meanwhile', async () => {
    const repository = await buildRepository(app);
    const { product_id } = repository;
    const change = { path: 'content/other.md', before: 'a', after: 'b' };
    const marked = { product_id, left_alone: true };
    await page({ ...marked, url: 'https://pad.dev/file', repo_path: 'content/file.md' });
    await page({ ...marked, url: 'https://pad.dev/address/' });
    for (const files of [
      [change, { ...change, path: 'content/file.md' }],
      [{ ...change, url: 'https://pad.dev/address' }],
    ]) {
      const { draft_id } = await buildChange(app, repository, { files });
      expect(await refused(draft_id)).toMatchObject({
        reason: 'state',
        next: { operation: 'source.page_update', text: expect.stringContaining('left alone') },
      });
    }
    const own = await page({ product_id, url: 'https://pad.dev/later', repo_path: change.path });
    const { draft_id } = await buildChange(app, repository, { files: [change] });
    await open(draft_id);
    expect(await toOpen(draft_id)).not.toBeNull();
    await app.as.member.ok('source.page_update', { page_id: own.id, left_alone: true });
    expect(await toOpenRefused(draft_id)).toMatchObject({ next: { operation: 'source.page_update' } });
  });

  test.each(['cancelled', 'skipped', 'done', 'held'])('a task that is %s gets none', async (state) => {
    const repository = await buildRepository(app);
    const task = await newTask(repository.product_id);
    const { draft_id } = await buildChange(app, repository, { task_id: task.id });
    await patch(app, 'tasks', task.id, { state, held_reason: 'x', skip_reason: 'x', cancel_reason: 'x' });
    expect(await refused(draft_id)).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining(state) },
    });
    await patch(app, 'tasks', task.id, { state: 'preparing' });
    await open(draft_id);
    await patch(app, 'tasks', task.id, { state, held_reason: 'x', skip_reason: 'x', cancel_reason: 'x' });
    expect(await toOpenRefused(draft_id), 'nor when it ended after the call').toMatchObject({
      reason: 'state',
    });
  });

  test('a task that was still scheduled waits for the merge too', async () => {
    const repository = await buildRepository(app);
    const task = await newTask(repository.product_id, 'scheduled');
    const { draft_id } = await buildChange(app, repository, { task_id: task.id });
    await open(draft_id);
    await opened(draft_id, 3, repository);
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    expect((await app.events()).slice(-3).map(({ name }) => name)).toEqual([
      'task.preparing',
      'task.needs_person',
      'pull_request.opened',
    ]);
  });

  test('the job asks nothing that stopped being allowed after the call', async () => {
    const waiting = async () => {
      const repository = await buildRepository(app);
      const { draft_id } = await buildChange(app, repository);
      await open(draft_id);
      return { repository, draft_id };
    };
    const newer = await waiting();
    await newVersion(newer.repository, newer.draft_id);
    expect(await toOpenRefused(newer.draft_id)).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('newer version') },
    });
    const undone = await waiting();
    await patch(app, 'drafts', undone.draft_id, { state: 'drafting' });
    expect(await toOpenRefused(undone.draft_id)).toMatchObject({ reason: 'state' });
    const narrowed = await waiting();
    await patch(app, 'product_sources', narrowed.repository.source_id, { pr_paths: ['docs'] });
    expect(await toOpenRefused(narrowed.draft_id)).toMatchObject({ reason: 'guardrail' });
    const full = await waiting();
    const venue_id = (await buildVenue(app.build)).id;
    for (const pr_number of [1, 2, 3]) {
      const url = `https://github.com/${full.repository.repository}/pull/${pr_number}`;
      const { product_id } = full.repository;
      await buildPlacement(app.build, {
        org_id,
        product_id,
        venue_id,
        route: 'pull_request',
        url,
        pr_number,
      });
    }
    expect(await toOpenRefused(full.draft_id)).toMatchObject({ reason: 'limit' });
  });

  test('a second draft of a task takes the place of the first, on a branch of its own', async () => {
    const repository = await buildRepository(app);
    const task = await newTask(repository.product_id);
    const { draft_id: first } = await buildChange(app, repository, { task_id: task.id });
    await open(first);
    const second = await buildChange(app, repository, { task_id: task.id });
    expect(await refused(second.draft_id), 'one task is one pull request').toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining(first) },
    });
    const placement = await opened(first, 1, repository);
    expect(await app.as.member.call('source.pull_request_open', { draft_id: second.draft_id })).toMatchObject(
      {
        would: { what: expect.stringContaining('It closes pull request 1, which it replaces. 0 of 3') },
      },
    );
    await open(second.draft_id);
    expect(await toOpen(second.draft_id)).toMatchObject({
      write: { args: { branch: `superseo/${task.id}-${second.version_id.slice(0, 8)}` } },
      replaces: { placement_id: placement, number: 1 },
    });
  });

  test('new pages of a set wait for its pilot, and stop when it is frozen', async () => {
    const repository = await buildRepository(app);
    const { product_id } = repository;
    const setIn = (values: object) => buildPageSet(app.build, { org_id, product_id, ...values });
    const added = (page_set_id: string, from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        path: `content/${page_set_id}/${from + i}.md`,
        before: null,
        after: 'A',
        url: `https://pad.dev/${page_set_id}/${from + i}`,
        page_set_id,
      }));
    const change = async (files: readonly object[]) =>
      (await buildChange(app, repository, { files })).draft_id;
    const over = { pilot_reviewed_at: app.build.at(), pilot_review: 'Read ten' };
    for (const values of [{ state: 'proposed' }, { state: 'frozen', ...over }, { state: 'retired' }]) {
      const set = await setIn(values);
      expect(await refused(await change(added(set.id, 0, 1))), values.state).toMatchObject({
        reason: 'state',
        next: { operation: 'source.page_set_update' },
      });
      const update = added(set.id, 0, 1).map((file) => ({ ...file, before: 'B' }));
      const updated = await change(update);
      expect(await open(updated), 'a page that is there may change').toMatchObject({ state: 'opening' });
      await asJob(app, 'send.pull_request', (call) => refuseRepository(call, updated, 'Enough'));
    }

    const pilot = await setIn({ state: 'pilot', pilot_size: 25, pilot_started_at: app.build.at() });
    await page({ product_id, url: `https://pad.dev/${pilot.id}/0`, page_set_id: pilot.id });
    const first = await change(added(pilot.id, 0, 20));
    await open(first);
    await opened(first, 1, repository);
    expect(await refused(await change(added(pilot.id, 20, 6)))).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('would have 26 pages, and its pilot has 25') },
    });
    const last = await change(added(pilot.id, 20, 5));
    expect(await open(last), 'one that is there already is counted once').toMatchObject({ state: 'opening' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('page_sets').set({ state: 'frozen' }).where('id', '=', pilot.id).execute(),
    );
    expect(await toOpenRefused(last)).toMatchObject({ reason: 'state' });

    const growing = await setIn({ state: 'expanding', ...over });
    await asJob(app, 'send.pull_request', (call) => refuseRepository(call, last, 'Frozen'));
    expect(await open(await change(added(growing.id, 0, 40)))).toMatchObject({ state: 'opening' });
  });

  test('says what it would do, waits for a confirmation, and queues the job', async () => {
    const repository = await buildRepository(app);
    const task = await newTask(repository.product_id);
    const { draft_id } = await buildChange(app, repository, { task_id: task.id });
    const asked = await app.as.member.call('source.pull_request_open', { draft_id });
    expect(asked).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: `Opens a pull request on ${repository.repository} that changes 1 file: “Rewrite the guide”. 0 of 3 are open there now. Merging it stays with you.`,
        cost_micros: 0,
      },
    });
    expect((await app.find('drafts', draft_id))?.repository_state).toBeNull();

    expect(await open(draft_id)).toEqual({
      placement_id: null,
      draft_id,
      product_id: repository.product_id,
      repository: repository.repository,
      number: null,
      title: 'Rewrite the guide',
      url: null,
      state: 'opening',
      reason: null,
      files: 1,
      task: { id: task.id, title: task.title, state: 'preparing', group: null },
      opened: {
        by: { id: people.lin.membershipId, name: people.lin.name, via: null },
        at: app.clock.now().toISOString(),
      },
      closes_at: null,
      live_at: null,
    });
    expect(app.fakes.jobs.of('send.pull_request').at(-1)).toMatchObject({
      payload: { org_id, draft_id },
      key: `send.pull_request:${draft_id}`,
    });
    expect(await refused(draft_id)).toMatchObject({
      reason: 'state',
      next: { operation: 'source.pull_request_get' },
    });
  });

  test('the job writes the files with what they were, on a branch of the task', async () => {
    const repository = await buildRepository(app, { source: { pr_base_branch: 'develop' } });
    const task = await newTask(repository.product_id);
    const files = [
      guideChange,
      { path: 'content/new.md', before: null, after: 'Fresh\n' },
      { path: 'content/old.md', before: 'Gone\n', after: null },
    ];
    const { draft_id, version_id } = await buildChange(app, repository, { task_id: task.id, files });
    expect(await toOpen(draft_id), 'nothing waits').toBeNull();
    await open(draft_id);
    const blob = (text: string) => createHash('sha1').update(`blob ${text.length}\0${text}`).digest('hex');
    await accepts('github', (await toOpen(draft_id))?.write);
    expect(await toOpen(draft_id)).toMatchObject({
      from: { product_id: repository.product_id, route: 'pull_request' },
      write: {
        connection_id: repository.connection_id,
        method: 'open_pull_request',
        key: version_id,
        args: {
          repository: repository.repository,
          title: 'Rewrite the guide',
          body: 'Why the guide changes',
          branch: `superseo/${task.id}`,
          base: 'develop',
          commit_message: 'Rewrite the guide',
          files: [
            { path: 'content/guide.md', text: 'New\n', expected_sha: blob('Old\n') },
            { path: 'content/new.md', text: 'Fresh\n', expected_sha: null },
            { path: 'content/old.md', is_deleted: true, expected_sha: blob('Gone\n') },
          ],
        },
      },
      replaces: null,
    });

    const placementId = (await opened(draft_id, 41, repository)) ?? '';
    expect(await app.find('placements', placementId)).toMatchObject({
      state: 'recorded',
      route: 'pull_request',
      draft_version_id: version_id,
      task_id: task.id,
      pr_number: 41,
      pr_state: 'open',
      pr_close_at: new Date(app.clock.now().getTime() + 30 * 86_400_000),
      recorded_by: people.lin.membershipId,
      is_promotional: false,
    });
    expect(await app.find('tasks', task.id), 'the task waits for the merge').toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
    const events = (await app.events()).slice(-3);
    expect(events.map(({ name }) => name)).toEqual([
      'placement.recorded',
      'task.needs_person',
      'pull_request.opened',
    ]);
    // What the notice to the person is made from.
    expect(events.at(-1)).toMatchObject({
      record_kind: 'placement',
      record_id: placementId,
      params: { number: 41, closes_at: new Date(app.clock.now().getTime() + 30 * 86_400_000).toISOString() },
    });
    expect(await opened(draft_id, 41, repository), 'a second run finds it done').toBeNull();
    expect(await get({ draft_id })).toMatchObject({ placement_id: placementId, number: 41, state: 'open' });
    expect(await refused(draft_id), 'one version is one pull request').toMatchObject({
      reason: 'state',
      next: { operation: 'source.pull_request_get' },
    });
  });

  test('an address that was recorded by hand meanwhile is taken over', async () => {
    const repository = await buildRepository(app);
    const { draft_id, version_id, venue_id } = await buildChange(app, repository);
    await open(draft_id);
    const { id } = await buildPlacement(app.build, {
      org_id,
      product_id: repository.product_id,
      venue_id,
      route: 'by_hand',
      posted_by: people.dana.membershipId,
      url: `https://github.com/${repository.repository}/pull/7`,
    });
    expect(await opened(draft_id, 7, repository)).toBe(id);
    expect(await app.find('placements', id), 'it counts and is watched as one of the platform').toMatchObject(
      {
        draft_version_id: version_id,
        route: 'pull_request',
        posted_by_kind: 'platform',
        posted_by: null,
        pr_number: 7,
        pr_state: 'open',
        pr_close_at: new Date(app.clock.now().getTime() + 30 * 86_400_000),
      },
    );
    expect(await get({ placement_id: id })).toMatchObject({ number: 7, state: 'open', draft_id });
    const { items } = await app.as.viewer.ok('source.pull_request_list', {
      product_id: repository.product_id,
    });
    expect(items).toHaveLength(1);
  });

  test('a later version replaces the one that is open', async () => {
    const repository = await buildRepository(app);
    const task = await newTask(repository.product_id);
    const { draft_id } = await buildChange(app, repository, { task_id: task.id });
    await open(draft_id);
    const first = (await opened(draft_id, 1, repository)) ?? '';
    const version = await newVersion(repository, draft_id);
    expect(await app.as.member.call('source.pull_request_open', { draft_id })).toMatchObject({
      would: { what: expect.stringContaining('It closes pull request 1, which it replaces. 0 of 3') },
    });
    await app.clock.advance(60_000);
    await open(draft_id);
    expect(await toOpen(draft_id)).toMatchObject({
      write: { key: version.id, args: { branch: `superseo/${task.id}-${version.id.slice(0, 8)}` } },
      replaces: { placement_id: first, repository: repository.repository, number: 1 },
    });
    const second = await opened(draft_id, 2, repository);
    await asJob(app, 'send.pull_request', (call, machines) => recordReplaced(call, machines, first, 2));
    await asJob(app, 'send.pull_request', (call, machines) => recordReplaced(call, machines, first, 2));
    expect(await app.find('placements', first)).toMatchObject({ pr_state: 'closed', state: 'removed' });
    expect(await get({ placement_id: first })).toMatchObject({
      state: 'closed',
      reason: 'Pull request 2 took its place.',
      closes_at: null,
    });
    expect((await get({ draft_id })).placement_id, 'the newest of the draft').toBe(second);
  });

  test('once it is merged, the demo recording that its README shows is linked there', async () => {
    const repository = await buildRepository(app);
    const { product_id } = repository;
    const asset = (kind: string) =>
      buildAsset(app.build, { org_id, product_id, kind, state: 'current', demo_check_result: 'pass' });
    const demo = await asset('demo_recording');
    const icon = await asset('icon');
    const readme = { path: 'content/README.md', before: 'Pad', after: 'Pad ![demo](demo.gif)' };
    const { draft_id, version_id } = await buildChange(app, repository, { files: [readme] });
    await patch(app, 'draft_versions', version_id, { asset_ids: [demo.id, icon.id] });
    await open(draft_id);
    const id = (await opened(draft_id, 9, repository)) ?? '';
    const merged = () => asJob(app, 'placement.check_live', (call) => recordMerged(call, id));
    expect(await merged()).toBe(true);
    expect(await merged(), 'only once').toBe(false);
    expect(await app.find('placements', id)).toMatchObject({ pr_state: 'merged', pr_close_at: null });
    expect(await app.find('assets', demo.id)).toMatchObject({
      where_used: [{ kind: 'readme', name: 'content/README.md' }],
    });
    expect(await app.find('assets', icon.id)).toMatchObject({ where_used: [] });
  });

  test('what GitHub refuses stands on the draft, and may be asked for again', async () => {
    const repository = await buildRepository(app);
    const { draft_id } = await buildChange(app, repository);
    await open(draft_id);
    await asJob(app, 'send.pull_request', (call) =>
      refuseRepository(call, draft_id, 'content/guide.md changed since it was read'),
    );
    expect(await get({ draft_id })).toMatchObject({
      state: 'refused',
      reason: 'content/guide.md changed since it was read',
      placement_id: null,
    });
    expect(await toOpen(draft_id)).toBeNull();
    expect(await open(draft_id)).toMatchObject({ state: 'opening', reason: null });
  });

  test('refuses a draft that is not ready for it', async () => {
    const repository = await buildRepository(app);
    const change = () => buildChange(app, repository);
    const wrong = async (table: 'drafts' | 'draft_versions', values: object, reason: object) => {
      const { draft_id, version_id } = await change();
      await patch(app, table, table === 'drafts' ? draft_id : version_id, { ...values });
      expect(await refused(draft_id)).toMatchObject(reason);
    };
    await wrong('drafts', { route: 'api' }, { reason: 'state' });
    await wrong('drafts', { state: 'drafting' }, { reason: 'state', next: { operation: 'draft.get' } });
    await wrong('drafts', { title: '' }, { reason: 'state', next: { operation: 'draft.save' } });
    await wrong('draft_versions', { change_set: json([]) }, { reason: 'state' });
    await wrong('draft_versions', { body: 'a'.repeat(65_001) }, { reason: 'state' });
    await wrong('draft_versions', { open_slots: json([{ key: 'why' }]) }, { reason: 'state' });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });

    const check = async (key: string, values: object) => {
      const { draft_id, version_id } = await change();
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('guardrail_checks')
          .set(values)
          .where('draft_version_id', '=', version_id)
          .where('check_key', '=', key)
          .execute(),
      );
      return draft_id;
    };
    const failed = await check('never_say', {
      result: 'fail',
      flags: json([{ id: 'a', reason: 'No proof' }]),
    });
    expect(await refused(failed)).toMatchObject({ reason: 'guardrail', field: 'never_say' });
    const paced = await check('pacing', { result: 'fail' });
    expect(await open(paced), 'the open ones are counted anew').toMatchObject({ state: 'opening' });
  });

  test('refuses files outside the agreed folders, and too many of them', async () => {
    const repository = await buildRepository(app);
    for (const path of ['src/a.ts', 'content-2/a.md', 'content/../src/a.ts', '/content/a.md']) {
      const { draft_id } = await buildChange(app, repository, { files: [{ ...guideChange, path }] });
      expect(await refused(draft_id), path).toMatchObject({
        reason: 'guardrail',
        next: { operation: 'source.update' },
      });
    }
    const many = (n: number, url?: string) =>
      Array.from({ length: n }, (_, i) => ({
        path: `content/${i}.md`,
        before: null,
        after: 'A',
        ...(url === undefined ? {} : { url: `${url}/${i}` }),
      }));
    for (const files of [many(101), many(51, 'https://pad.dev')]) {
      const { draft_id } = await buildChange(app, repository, { files });
      expect(await refused(draft_id)).toMatchObject({ reason: 'guardrail', field: 'mechanical' });
    }
    const unagreed = await buildRepository(app, { source: { pr_paths: [] } });
    expect(await refused((await buildChange(app, unagreed)).draft_id)).toMatchObject({
      reason: 'state',
      next: { operation: 'source.update' },
    });
  });

  test('needs one repository that the GitHub App may write on', async () => {
    const without = { product_id: (await buildProduct(app.build, { org_id })).id };
    const to = async (repository: { product_id: string }, fields?: object) =>
      refused((await buildChange(app, repository, fields === undefined ? {} : { fields })).draft_id);
    expect(await to(without)).toMatchObject({ reason: 'state', next: { operation: 'source.add' } });
    const connect = { reason: 'state', next: { operation: 'connection.connect' } };
    expect(await to(await buildRepository(app, { connection: { state: 'lost' } }))).toMatchObject(connect);
    expect(
      await to(await buildRepository(app, { connection: { granted_resources: json([]) as never } })),
    ).toMatchObject(connect);
    const renew = { reason: 'state', next: { operation: 'connection.reconnect' } };
    expect(await to(await buildRepository(app, { connection: { can_write: false } }))).toMatchObject(renew);
    const denied = { 'pull_requests.write': { state: 'refused', reason: 'Not permitted' } };
    expect(
      await to(await buildRepository(app, { connection: { capabilities: { ...capabilities, ...denied } } })),
    ).toMatchObject({ next: { text: expect.stringContaining('Not permitted') } });

    const first = await buildRepository(app);
    const second = await buildRepository(app, { product_id: first.product_id });
    expect(await to(first), 'two, and none is named').toMatchObject({ reason: 'state' });
    expect(await to(first, { repository: 'other/name' })).toMatchObject({ reason: 'state' });
    const named = await buildChange(app, first, { fields: { repository: second.repository } });
    expect(await open(named.draft_id)).toMatchObject({ repository: second.repository });
  });

  test('at most three are open on one repository, and a rule can only lower that', async () => {
    const repository = await buildRepository(app);
    const change = async (venue_id?: string) =>
      (await buildChange(app, repository, venue_id === undefined ? {} : { venue_id })).draft_id;
    const first = await change();
    await open(first);
    await opened(first, 1, repository);
    await open(await change());

    const pacing = { open_pull_requests_most: 2 };
    const strict = await buildVenue(app.build, { pacing });
    expect(await refused(await change(strict.id))).toMatchObject({ reason: 'limit' });
    const own = await buildVenue(app.build, { pacing: { open_pull_requests_most: 9 } });
    await buildOrgVenueOverride(app.build, { org_id, venue_id: own.id, pacing });
    expect(await refused(await change(own.id))).toMatchObject({ reason: 'limit' });

    await open(await change());
    const last = await change();
    expect(await refused(last)).toMatchObject({
      reason: 'limit',
      next: { text: expect.stringContaining('3 of 3') },
    });
    const { draft_id } = await buildChange(app, await buildRepository(app));
    expect(await open(draft_id), 'another repository has its own').toMatchObject({ state: 'opening' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('placements')
        .set({ pr_state: 'merged' })
        .where('product_id', '=', repository.product_id)
        .execute(),
    );
    expect(await open(last)).toMatchObject({ state: 'opening' });
  });

  test('an agent of the platform opens one for a task, on its own product', async () => {
    const repository = await buildRepository(app);
    const agent = app.platformAgent('supervisor', { productId: repository.product_id });
    const { draft_id } = await buildChange(app, repository);
    expect(await agent.refused('source.pull_request_open', { draft_id })).toMatchObject({ reason: 'state' });
    const task = await newTask(repository.product_id);
    const answer = await buildChange(app, repository, { task_id: task.id });
    expect(await agent.ok('source.pull_request_open', { draft_id: answer.draft_id })).toMatchObject({
      state: 'opening',
    });
    const other = await buildChange(app, await buildRepository(app));
    expect(await agent.refused('source.pull_request_open', { draft_id: other.draft_id })).toMatchObject({
      reason: 'scope',
    });
    expect(await agent.refused('source.pull_request_get', { draft_id: other.draft_id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('source.pull_request_list and source.pull_request_get', () => {
  test('goes over those that wait and those that are open, newest first, in pages', async () => {
    const repository = await buildRepository(app);
    const { product_id } = repository;
    const venue_id = (await buildVenue(app.build)).id;
    const made = async (minutes: number, pr_state: string, more = {}) =>
      (
        await buildPlacement(app.build, {
          org_id,
          product_id,
          venue_id,
          route: 'pull_request',
          url: `https://github.com/${repository.repository}/pull/${minutes}`,
          pr_number: minutes,
          pr_state,
          created_at: app.build.at(-minutes * 60_000),
          ...more,
        })
      ).id;
    const task = await newTask(product_id, 'needs_person');
    const closed = await made(30, 'closed');
    const merged = await made(20, 'merged', { last_checked_at: app.build.at() });
    const first = await made(10, 'open', { task_id: task.id, pr_close_at: app.build.at(60_000) });
    const waiting = (await buildChange(app, repository)).draft_id;
    await open(waiting);

    const list = (input: object) => app.as.viewer.ok('source.pull_request_list', { product_id, ...input });
    const idsOf = ({ items }: Awaited<ReturnType<typeof list>>) =>
      items.map(({ placement_id, draft_id }) => placement_id ?? draft_id);
    const page = await list({ limit: 2 });
    expect(idsOf(page)).toEqual([waiting, first]);
    const rest = await list({ limit: 2, cursor: page.next_cursor });
    expect(idsOf(rest)).toEqual([merged, closed]);
    expect(rest.next_cursor).toBeNull();
    expect(idsOf(await list({ states: ['opening', 'merged'] }))).toEqual([waiting, merged]);
    expect(idsOf(await list({ repository: repository.repository.toUpperCase() }))).toHaveLength(4);
    expect(idsOf(await list({ repository: 'other/name' }))).toEqual([]);
    expect(page.items[1]).toMatchObject({
      number: 10,
      title: 'Pull request 10',
      files: null,
      task: { id: task.id, state: 'needs_person', group: 'approve' },
      closes_at: app.build.at(60_000).toISOString(),
    });
    expect((await get({ placement_id: merged })).checked_at).toBe(app.build.at().toISOString());

    const other = (await buildProduct(app.build, { org_id })).id;
    const agent = app.platformAgent('supervisor', { productId: other });
    expect((await agent.ok('source.pull_request_list', {})).items).toEqual([]);
    expect(await agent.refused('source.pull_request_get', { placement_id: merged })).toMatchObject({
      reason: 'scope',
    });
  });

  test('shows the change set of one', async () => {
    const repository = await buildRepository(app);
    const files = [
      guideChange,
      { path: 'content/new.md', before: null, after: 'Fresh' },
      { path: 'content/old.md', before: 'Gone', after: null },
    ];
    const { draft_id } = await buildChange(app, repository, { files });
    expect(await app.as.viewer.refused('source.pull_request_get', { draft_id })).toMatchObject({
      reason: 'not_found',
    });
    await open(draft_id);
    expect(await get({ draft_id })).toMatchObject({
      description: 'Why the guide changes',
      files: 3,
      change_set: [
        { ...guideChange, change: 'changed' },
        { path: 'content/new.md', change: 'added', before: null, after: 'Fresh', url: null },
        { path: 'content/old.md', change: 'removed', before: 'Gone', after: null, url: null },
      ],
      checked_at: null,
    });
    for (const input of [{}, { draft_id, placement_id: missing }]) {
      expect(await app.as.viewer.refused('source.pull_request_get', input)).toMatchObject({
        reason: 'invalid',
      });
    }
  });
});

describe('source.indexnow_submit', () => {
  const submit = (placement_id: string) => app.as.member.ok('source.indexnow_submit', { placement_id });
  const not = (placement_id: string) => app.as.member.refused('source.indexnow_submit', { placement_id });
  const merged = async (url: string | undefined, more: object = {}) => {
    const { product_id } = await buildRepository(app);
    const site = await buildProductSource(app.build, { org_id, product_id, url: 'https://pad.dev/home' });
    const files = [{ path: 'content/a.md', before: null, after: 'A', ...(url === undefined ? {} : { url }) }];
    const { version_id, venue_id } = await buildChange(app, { product_id }, { files });
    const placement = await buildPlacement(app.build, {
      org_id,
      product_id,
      venue_id,
      route: 'pull_request',
      pr_state: 'merged',
      state: 'live',
      live_verified_at: app.build.at(),
      verified_by: 'api',
      draft_version_id: version_id,
      ...more,
    });
    return { product_id, site_id: site.id, id: placement.id };
  };

  const answer = (
    id: string,
    notice: { readonly source_id: string; readonly asked_at: string },
    said: Parameters<typeof recordIndexNow>[3],
  ) => asJob(app, 'send.indexnow', (call) => recordIndexNow(call, id, notice, said));

  test('gives the site its key first, and then queues the notice', async () => {
    const { id, product_id, site_id } = await merged('https://pad.dev/one');
    // The page that is made from the file counts too, and one of a host that is no site of the product does not.
    const of = { org_id, product_id, repo_path: 'content/a.md' };
    await buildSitePage(app.build, { ...of, url: 'https://pad.dev/two' });
    await buildSitePage(app.build, { ...of, url: 'https://else.dev/three' });
    const first = await submit(id);
    const key = (await app.find('product_sources', site_id))?.indexnow_key ?? '';
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    const urls = ['https://pad.dev/one', 'https://pad.dev/two'];
    const key_file = { url: `https://pad.dev/${key}.txt`, text: key };
    const left_out = [{ url: 'https://else.dev/three', reason: 'no_site' }];
    const site = { source_id: site_id, urls, key_file };
    expect(first).toEqual({ placement_id: id, sites: [{ ...site, state: 'needs_key_file' }], left_out });
    expect(app.fakes.jobs.of('send.indexnow')).toHaveLength(0);

    expect(await submit(id)).toEqual({ placement_id: id, sites: [{ ...site, state: 'queued' }], left_out });
    expect(app.fakes.jobs.of('send.indexnow').at(-1)).toMatchObject({
      payload: { org_id, placement_id: id },
    });
    expect(await not(id)).toMatchObject({
      reason: 'limit',
      next: { retry_at: new Date(app.clock.now().getTime() + 600_000).toISOString() },
    });

    const asked = await asJob(app, 'send.indexnow', (call) => indexNowToSubmit(call, id));
    const [notice] = asked?.notices ?? [];
    if (notice === undefined) throw new Error('Nothing waits');
    await accepts('indexnow', notice.write);
    const asked_at = app.clock.now().toISOString();
    expect(asked).toEqual({
      product_id,
      notices: [
        {
          source_id: site_id,
          asked_at,
          write: {
            provider: 'indexnow',
            method: 'submit',
            args: { host: 'pad.dev', key, key_location: key_file.url, urls },
            key: `${id}:${site_id}:${asked_at}`,
          },
        },
      ],
    });
    const told = { source_id: site_id, origin: 'https://pad.dev', urls, asked_at, error: null };
    expect((await get({ placement_id: id })).indexnow).toEqual([{ ...told, state: 'queued' }]);
    await answer(id, notice, { outcome: 'received' });
    expect((await get({ placement_id: id })).indexnow).toEqual([{ ...told, state: 'received' }]);
    expect(await asJob(app, 'send.indexnow', (call) => indexNowToSubmit(call, id))).toBeNull();
    await answer(id, notice, { error: 'Too late' });
    expect((await get({ placement_id: id })).indexnow, 'an answer stands').toMatchObject([
      { state: 'received', error: null },
    ]);
  });

  test('each site is told of its own addresses, with its own key', async () => {
    const { id, product_id, site_id } = await merged('https://pad.dev/several');
    const docs = await buildProductSource(app.build, {
      org_id,
      product_id,
      kind: 'documents',
      url: 'https://docs.pad.dev',
      indexnow_key: 'docs-key-1',
    });
    await patch(app, 'product_sources', site_id, { indexnow_key: 'site-key-1' });
    await page({ product_id, repo_path: 'content/a.md', url: 'https://docs.pad.dev/several' });
    expect((await submit(id)).sites).toMatchObject([
      { source_id: site_id, state: 'queued', urls: ['https://pad.dev/several'] },
      { source_id: docs.id, state: 'queued', urls: ['https://docs.pad.dev/several'] },
    ]);
    const asked = await asJob(app, 'send.indexnow', (call) => indexNowToSubmit(call, id));
    expect(asked?.notices.map(({ write }) => write.args)).toMatchObject([
      { host: 'pad.dev', key: 'site-key-1' },
      { host: 'docs.pad.dev', key: 'docs-key-1' },
    ]);
    const [, second] = asked?.notices ?? [];
    if (second === undefined) throw new Error('One notice is missing');
    await accepts('indexnow', second.write);
    await answer(id, second, { error: 'The key file is not there' });
    expect((await get({ placement_id: id })).indexnow).toMatchObject([
      { origin: 'https://pad.dev', state: 'queued', error: null },
      { origin: 'https://docs.pad.dev', state: 'refused', error: 'The key file is not there' },
    ]);
    // The one that was refused goes again at once, and the other address keeps its ten minutes.
    await app.clock.advance(60_000);
    expect(await submit(id)).toMatchObject({
      sites: [{ source_id: docs.id, state: 'queued' }],
      left_out: [{ url: 'https://pad.dev/several', reason: 'told_lately' }],
    });

    await patch(app, 'product_sources', docs.id, { removed_at: app.clock.now() });
    const left = await asJob(app, 'send.indexnow', (call) => indexNowToSubmit(call, id));
    expect(left?.notices.map(({ source_id }) => source_id)).toEqual([site_id]);
    expect((await get({ placement_id: id })).indexnow[0]).toMatchObject({
      source_id: docs.id,
      state: 'refused',
      error: expect.stringContaining('no source of the product'),
    });
  });

  test('an address that another change sent waits its ten minutes', async () => {
    const { id, site_id, product_id } = await merged('https://pad.dev/shared');
    await patch(app, 'product_sources', site_id, { indexnow_key: 'a1b2c3d4e5f6' });
    await submit(id);
    const venue_id = (await buildVenue(app.build)).id;
    const { version_id } = await buildChange(
      app,
      { product_id },
      {
        files: [{ path: 'content/b.md', before: 'B', after: 'C', url: 'https://pad.dev/shared' }],
      },
    );
    const { id: other } = await buildPlacement(app.build, {
      org_id,
      product_id,
      venue_id,
      route: 'pull_request',
      pr_state: 'merged',
      state: 'live',
      live_verified_at: app.build.at(),
      verified_by: 'api',
      draft_version_id: version_id,
    });
    expect(await not(other)).toMatchObject({ reason: 'limit' });
    await app.clock.advance(600_000);
    expect((await submit(other)).sites).toMatchObject([{ state: 'queued' }]);
  });

  test('refuses what is not live, no change to the site, or without an address of it', async () => {
    const recorded = await merged('https://pad.dev/x', { state: 'recorded', live_verified_at: null });
    expect(await not(recorded.id)).toMatchObject({ reason: 'state', next: { operation: 'placement.check' } });
    const post = await merged('https://pad.dev/x', { route: 'api', pr_number: null, pr_state: null });
    expect(await not(post.id)).toMatchObject({ reason: 'state' });
    expect(await not((await merged(undefined)).id)).toMatchObject({ reason: 'state' });
    expect(await not((await merged('https://else.dev/x')).id)).toMatchObject({
      reason: 'state',
      next: { operation: 'source.add' },
    });
    expect(await not(missing)).toMatchObject({ reason: 'not_found' });
  });

  test('is done by itself once the change is seen live, for a site that has its key', async () => {
    const waiting = { state: 'recorded', live_verified_at: null, verified_by: null };
    const seen = async (id: string) => {
      await app.as.member.ok('placement.verify', { placement_id: id });
      expect((await app.find('placements', id))?.state).toBe('live');
      return app.fakes.jobs.of('send.indexnow').filter(({ payload }) => payload.placement_id === id);
    };
    const without = await merged('https://pad.dev/unkeyed', waiting);
    expect(await seen(without.id)).toEqual([]);

    const { id, site_id } = await merged('https://pad.dev/live', waiting);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('product_sources')
        .set({ indexnow_key: 'a'.repeat(32) })
        .where('id', '=', site_id)
        .execute(),
    );
    expect(await seen(id)).toHaveLength(1);
    expect((await app.find('placements', id))?.indexnow_notices).toMatchObject([
      { source_id: site_id, urls: ['https://pad.dev/live'], state: 'queued' },
    ]);
    // By hand it is refused now: the engines are told of an address once in ten minutes.
    expect(await not(id)).toMatchObject({ reason: 'limit' });
  });
});
