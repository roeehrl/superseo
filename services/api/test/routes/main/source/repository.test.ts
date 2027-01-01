import { codonic, people } from '@superseo/api/testing';
import { buildTask } from '@superseo/testing/builders/plans';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  labelsToSet,
  recordLabels,
  recordReleaseDraft,
  refuseRepository,
  releaseDraftToSave,
} from '../../../../src/domain/sources/index.ts';
import {
  accepts,
  asJob,
  buildChange,
  buildRepository,
  capabilities,
  createSourceWorld,
  patch,
  type SourceWorld,
} from './world.ts';

const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
let app: SourceWorld['app'];
beforeAll(async () => {
  app = (await createSourceWorld()).app;
});
afterAll(() => app.close());

describe('source.release_draft_save', () => {
  const save = (input: object) => app.as.member.ok('source.release_draft_save', input as never);
  const refused = (input: object) => app.as.member.refused('source.release_draft_save', input);
  const notes = async (kind = 'oss.release_notes') => {
    const repository = await buildRepository(app);
    const { product_id } = repository;
    const task = await buildTask(app.build, { org_id, product_id, kind, state: 'preparing' });
    const { draft_id, version_id } = await buildChange(app, repository, { task_id: task.id });
    await patch(app, 'drafts', draft_id, { route: 'api' });
    return { repository, task, draft_id, version_id };
  };
  const toSave = (draftId: string) =>
    asJob(app, 'send.release_draft', (call) => releaseDraftToSave(call, draftId));

  test('asks for a draft release, and the maintainer publishes it', async () => {
    const { repository, task, draft_id } = await notes();
    const asked = await save({ draft_id, tag: 'v0.9.0', target: 'main' });
    expect(asked).toEqual({
      draft_id,
      repository: repository.repository,
      tag: 'v0.9.0',
      name: 'v0.9.0',
      state: 'queued',
      url: null,
      error: null,
      asked: {
        by: { id: people.lin.membershipId, name: people.lin.name, via: null },
        at: app.clock.now().toISOString(),
      },
    });
    expect(app.fakes.jobs.of('send.release_draft').at(-1)).toMatchObject({ payload: { org_id, draft_id } });
    await accepts('github', (await toSave(draft_id))?.write);
    expect(await toSave(draft_id)).toMatchObject({
      product_id: repository.product_id,
      write: {
        connection_id: repository.connection_id,
        method: 'save_release_draft',
        args: {
          repository: repository.repository,
          tag: 'v0.9.0',
          name: 'v0.9.0',
          body: 'Why the guide changes',
          target: 'main',
        },
      },
    });

    const jobs = app.fakes.jobs.of('send.release_draft').length;
    const events = (await app.events()).length;
    expect(await save({ draft_id, tag: 'v0.9.0', target: 'main' })).toEqual(asked);
    expect(app.fakes.jobs.of('send.release_draft')).toHaveLength(jobs);
    expect(await app.events()).toHaveLength(events);
    expect(await refused({ draft_id, tag: 'v0.9.1' }), 'GitHub is still asked').toMatchObject({
      reason: 'state',
    });

    const url = `https://github.com/${repository.repository}/releases/tag/untagged-1`;
    await asJob(app, 'send.release_draft', (call, machines) =>
      recordReleaseDraft(call, machines, draft_id, { url }),
    );
    expect(await save({ draft_id, tag: 'v0.9.0', target: 'main' })).toMatchObject({ state: 'done', url });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    expect(await toSave(draft_id)).toBeNull();
    expect(await save({ draft_id, tag: 'v0.9.0', name: 'Pad 0.9' })).toMatchObject({
      state: 'queued',
      name: 'Pad 0.9',
      url: null,
    });
  });

  test('what GitHub refused says why, and may be asked for again', async () => {
    const { draft_id } = await notes();
    await save({ draft_id, tag: 'v1' });
    await asJob(app, 'send.release_draft', (call) => refuseRepository(call, draft_id, 'v1 is published'));
    expect(await app.find('drafts', draft_id)).toMatchObject({
      repository_state: 'refused',
      repository_error: 'v1 is published',
    });
    expect(await save({ draft_id, tag: 'v1' })).toMatchObject({ state: 'queued', error: null });
  });

  test('refuses what is no release note, is not ready, or has no repository to write on', async () => {
    const tag = 'v1';
    const other = await notes('search.site_fix');
    expect(await refused({ draft_id: other.draft_id, tag })).toMatchObject({ reason: 'state' });
    const pull = await notes();
    await patch(app, 'drafts', pull.draft_id, { route: 'pull_request' });
    expect(await refused({ draft_id: pull.draft_id, tag })).toMatchObject({ reason: 'state' });
    const reply = await notes();
    await patch(app, 'drafts', reply.draft_id, { answers_url: 'https://forum.example/1' });
    expect(await refused({ draft_id: reply.draft_id, tag })).toMatchObject({ reason: 'state' });
    const early = await notes();
    await patch(app, 'drafts', early.draft_id, { state: 'drafting' });
    expect(await refused({ draft_id: early.draft_id, tag })).toMatchObject({ reason: 'state' });
    const empty = await notes();
    await patch(app, 'draft_versions', empty.version_id, { body: ' ' });
    expect(await refused({ draft_id: empty.draft_id, tag })).toMatchObject({
      reason: 'state',
      next: { operation: 'draft.save' },
    });
    const { product_id } = await buildRepository(app, { connection: { can_write: false } });
    const { draft_id } = await buildChange(app, { product_id });
    await patch(app, 'drafts', draft_id, { route: 'api' });
    expect(await refused({ draft_id, tag })).toMatchObject({ next: { operation: 'connection.reconnect' } });
    expect(await refused({ draft_id: missing, tag })).toMatchObject({ reason: 'not_found' });
    for (const wrong of ['a b', '-v1', 'v1..2', 'v1.lock', 'a//b', 'v1/']) {
      expect(await refused({ draft_id: pull.draft_id, tag: wrong }), wrong).toMatchObject({
        reason: 'invalid',
        field: 'tag',
      });
    }
  });

  test('an agent of one product saves none of another', async () => {
    const { draft_id } = await notes();
    const own = await notes();
    const agent = app.platformAgent('supervisor', { productId: own.repository.product_id });
    expect(await agent.refused('source.release_draft_save', { draft_id, tag: 'v1' })).toMatchObject({
      reason: 'scope',
    });
    expect(await agent.ok('source.release_draft_save', { draft_id: own.draft_id, tag: 'v1' })).toMatchObject({
      state: 'queued',
    });
  });

  test('a later save writes over what the last one left, and over nothing else', async () => {
    const { draft_id, version_id } = await notes();
    const saved = (html: string) =>
      asJob(app, 'send.release_draft', (call, machines) =>
        recordReleaseDraft(call, machines, draft_id, {
          url: `https://github.com/codonic/pad/releases/${html}`,
        }),
      );
    await save({ draft_id, tag: 'v2.0.0', name: 'Two' });
    expect((await toSave(draft_id))?.write.args).not.toHaveProperty('replaces');
    await saved('1');
    expect((await app.find('drafts', draft_id))?.release_saved).toEqual({
      tag: 'v2.0.0',
      name: 'Two',
      version_id,
    });
    await save({ draft_id, tag: 'v2.0.0', name: 'Two and a half' });
    const again = (await toSave(draft_id))?.write;
    await accepts('github', again);
    expect(again?.args).toMatchObject({
      name: 'Two and a half',
      replaces: { name: 'Two', body: 'Why the guide changes' },
    });
    await saved('1');
    await save({ draft_id, tag: 'v2.1.0' });
    expect((await toSave(draft_id))?.write.args, 'another tag is another release').not.toHaveProperty(
      'replaces',
    );
  });

  test('the job saves nothing for a task that ended, or of a draft that changed since', async () => {
    const ended = await notes();
    await save({ draft_id: ended.draft_id, tag: 'v1' });
    await patch(app, 'tasks', ended.task.id, { state: 'cancelled', cancel_reason: 'Not wanted' });
    await expect(toSave(ended.draft_id)).rejects.toMatchObject({ refusal: { reason: 'state' } });
    expect(await refused({ draft_id: ended.draft_id, tag: 'v2' })).toMatchObject({ reason: 'state' });
    const changed = await notes();
    await save({ draft_id: changed.draft_id, tag: 'v1' });
    await patch(app, 'drafts', changed.draft_id, { state: 'drafting' });
    await expect(toSave(changed.draft_id)).rejects.toMatchObject({ refusal: { reason: 'state' } });
  });
});

describe('source.label_set', () => {
  const set = (input: object) => app.as.member.ok('source.label_set', input as never);
  const refused = (input: object) => app.as.member.refused('source.label_set', input);
  const issues = [
    { number: 12, add: ['good first issue'], remove: ['triage'] },
    { number: 15, add: ['help wanted'], remove: [] },
  ];
  const listed = async (values: object = {}, given: Parameters<typeof buildRepository>[1] = {}) => {
    const repository = await buildRepository(app, given);
    const { product_id } = repository;
    const kind = 'oss.first_issues';
    const task = await buildTask(app.build, { org_id, product_id, kind, state: 'needs_person', ...values });
    return { repository, task_id: task.id };
  };
  const toSet = (taskId: string) => asJob(app, 'send.labels', (call) => labelsToSet(call, taskId));
  const record = (taskId: string, answers: Parameters<typeof recordLabels>[3]) =>
    asJob(app, 'send.labels', (call, machines) => recordLabels(call, machines, taskId, answers));

  test('says what it would do, and the job sets the labels of each issue', async () => {
    const { repository, task_id } = await listed();
    expect(await app.as.member.call('source.label_set', { task_id, issues })).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: `Changes the labels good first issue, triage, help wanted on 2 issues of ${repository.repository}.`,
        cost_micros: 0,
      },
    });
    const at = `https://github.com/${repository.repository}/issues`;
    expect(await set({ task_id, issues })).toMatchObject({
      task_id,
      repository: repository.repository,
      state: 'queued',
      issues: [
        { ...issues[0], url: `${at}/12` },
        { ...issues[1], url: `${at}/15` },
      ],
      asked: { by: { id: people.lin.membershipId } },
    });
    expect(app.fakes.jobs.of('send.labels').at(-1)).toMatchObject({ payload: { org_id, task_id } });
    const asks = app.fakes.jobs.of('send.labels').length;
    expect(
      await set({ task_id, issues: issues.toReversed() }),
      'the same again says how far it is',
    ).toMatchObject({
      state: 'queued',
      issues: [{ number: 12, labels: null, error: null }, { number: 15 }],
    });
    expect(app.fakes.jobs.of('send.labels')).toHaveLength(asks);
    expect(await refused({ task_id, issues: issues.slice(1) })).toMatchObject({ reason: 'state' });

    await accepts('github', (await toSet(task_id))?.writes[0]?.write);
    expect(await toSet(task_id)).toMatchObject({
      product_id: repository.product_id,
      writes: [
        {
          number: 12,
          write: {
            connection_id: repository.connection_id,
            method: 'set_issue_labels',
            args: { repository: repository.repository, ...issues[0] },
          },
        },
        { number: 15 },
      ],
    });
    await record(task_id, new Map([[12, { labels: ['good first issue'] }]]));
    expect(
      (await toSet(task_id))?.writes.map(({ number }) => number),
      'only what is left',
    ).toEqual([15]);
    expect((await app.find('tasks', task_id))?.state).toBe('needs_person');
    await record(task_id, new Map([[15, { labels: ['help wanted'] }]]));
    expect(await app.find('tasks', task_id)).toMatchObject({ state: 'done', labels_state: 'done' });
    expect(await toSet(task_id)).toBeNull();
    expect(await set({ task_id, issues })).toMatchObject({
      state: 'done',
      issues: [{ labels: ['good first issue'] }, { labels: ['help wanted'], error: null }],
    });
    expect(await app.as.member.call('source.label_set', { task_id, issues })).toMatchObject({
      would: { what: expect.stringMatching(/^Changes nothing/) },
    });
    expect(app.fakes.jobs.of('send.labels')).toHaveLength(asks);
  });

  test('an issue that GitHub refused leaves the task open, and it may be asked for again', async () => {
    const { task_id } = await listed();
    await set({ task_id, issues });
    await record(
      task_id,
      new Map([
        [12, { labels: ['good first issue'] }],
        [15, { error: 'There is no label help wanted' }],
      ]),
    );
    const task = await app.find('tasks', task_id);
    expect(task).toMatchObject({ state: 'needs_person', labels_state: 'refused' });
    expect(task?.label_changes).toMatchObject({
      issues: [{ error: null }, { number: 15, labels: null, error: 'There is no label help wanted' }],
    });
    expect(await app.as.member.call('source.label_set', { task_id, issues })).toMatchObject({
      would: { what: expect.stringMatching(/refused, on .*: issue 15\.$/) },
    });
    await app.clock.advance(60_000);
    expect(await set({ task_id, issues })).toMatchObject({
      state: 'queued',
      issues: [
        { number: 12, labels: ['good first issue'] },
        { number: 15, labels: null, error: null },
      ],
    });
    expect(
      (await toSet(task_id))?.writes.map(({ number }) => number),
      'what was set is not asked again',
    ).toEqual([15]);
  });

  test('an agent of the platform sets what the maintainer accepted, and nothing else', async () => {
    const accepted = { state: 'done', proof: { issues }, completed_by: people.lin.membershipId };
    const { repository, task_id } = await listed(accepted);
    const { product_id } = repository;
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const no = (id: string, given: object[]) =>
      agent.refused('source.label_set', { task_id: id, issues: given });
    expect(await no(task_id, [{ ...issues[0], add: ['bug'] }])).toMatchObject({ reason: 'invalid' });
    expect(await no(task_id, [{ number: 99, add: ['good first issue'] }])).toMatchObject({
      reason: 'invalid',
      field: 'issues',
    });
    const kind = 'oss.first_issues';
    for (const values of [{}, { proof: { issues } }]) {
      const open = await buildTask(app.build, { org_id, product_id, kind, state: 'preparing', ...values });
      expect(await no(open.id, issues), 'nobody accepted it').toMatchObject({
        reason: 'state',
        next: { operation: 'task.complete' },
      });
    }
    expect(await agent.ok('source.label_set', { task_id, issues: issues.slice(1) })).toMatchObject({
      state: 'queued',
    });
    await record(task_id, new Map([[15, { labels: ['help wanted'] }]]));
    expect((await app.find('tasks', task_id))?.labels_state).toBe('done');
    const other = await listed(accepted);
    expect(await no(other.task_id, issues)).toMatchObject({ reason: 'scope' });
  });

  test('the agent of a person sets no list that nobody accepted', async () => {
    const { task_id } = await listed();
    const mine = app.agent.operate;
    expect(await mine.refused('source.label_set', { task_id, issues })).toMatchObject({
      reason: 'state',
      next: { operation: 'task.complete' },
    });
    // A person who confirms the list accepts it, and their agent may then ask again for what GitHub refused.
    await set({ task_id, issues });
    expect((await app.find('tasks', task_id))?.proof).toEqual({ issues });
    await record(
      task_id,
      new Map([
        [12, { error: 'There is no such label' }],
        [15, { labels: ['help wanted'] }],
      ]),
    );
    expect(
      await mine.refused('source.label_set', { task_id, issues: [{ number: 12, add: ['bug'] }] }),
    ).toMatchObject({ reason: 'invalid', field: 'issues' });
    expect(await mine.ok('source.label_set', { task_id, issues })).toMatchObject({ state: 'queued' });
  });

  test('refuses another task, a list that contradicts itself, and a repository it may not label', async () => {
    const { task_id } = await listed();
    const wrong = [[issues[0], issues[0]], [{ number: 3 }], [{ number: 3, add: ['a'], remove: ['a'] }], []];
    for (const list of wrong) {
      expect(await refused({ task_id, issues: list })).toMatchObject({ reason: 'invalid', field: 'issues' });
    }
    const other = await listed({ kind: 'oss.repo_fix' });
    expect(await refused({ task_id: other.task_id, issues })).toMatchObject({ reason: 'invalid' });
    const skipped = await listed({ state: 'skipped' });
    expect(await refused({ task_id: skipped.task_id, issues })).toMatchObject({ reason: 'state' });
    const { 'labels.write': _, ...without } = capabilities;
    const unasked = await listed({}, { connection: { capabilities: without } });
    expect(
      await refused({ task_id: unasked.task_id, issues }),
      'the permission is asked for when it is first used',
    ).toMatchObject({ reason: 'state', next: { operation: 'connection.reconnect' } });
    expect(await refused({ task_id: missing, issues })).toMatchObject({ reason: 'not_found' });
  });

  test('takes the repository that the task is about where the product has two', async () => {
    const { repository, task_id } = await listed();
    const second = await buildRepository(app, { product_id: repository.product_id });
    expect(await refused({ task_id, issues })).toMatchObject({ reason: 'state' });
    await patch(app, 'tasks', task_id, { record_kind: 'product_source', record_id: second.source_id });
    expect(await set({ task_id, issues })).toMatchObject({ repository: second.repository });
  });
});

describe('source.metadata_set', () => {
  const fields = {
    description: 'Test the open source client',
    homepage: 'https://pad.dev',
    topics: ['macos', 'swift'],
  };
  test('requires administrator confirmation and keeps the separate preview hold', async () => {
    const { repository, product_id } = await buildRepository(app, {
      connection: { scopes: ['administration:write'] },
    });
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      kind: 'oss.repo_settings',
      state: 'held',
      route: 'by_hand',
    });
    const input = { ...fields, repository, task_id: task.id };
    expect(await app.as.admin.call('source.metadata_set', input)).toMatchObject({ status: 'needs_confirm' });
    expect(await app.as.admin.ok('source.metadata_set', input)).toMatchObject({
      state: 'queued',
      repository,
    });
    expect(await app.as.member.ok('task.get', { task_id: task.id })).toMatchObject({
      state: 'held',
      proof: null,
      repository_settings: { state: 'queued', fields: { ...fields, repository } },
    });
    expect(app.fakes.jobs.of('send.labels').at(-1)?.payload).toMatchObject({
      org_id,
      task_id: task.id,
      metadata_request: expect.any(String),
    });
    expect(await app.as.admin.refused('source.metadata_set', input)).toMatchObject({ reason: 'state' });
  });
  test('does not enqueue an update on a read-only installation', async () => {
    const { repository, product_id } = await buildRepository(app, {
      connection: { scopes: ['administration:read'] },
    });
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      kind: 'oss.repo_settings',
      state: 'held',
      route: 'by_hand',
    });
    const before = app.fakes.jobs.of('send.labels').length;
    expect(
      await app.as.admin.refused('source.metadata_set', { ...fields, repository, task_id: task.id }),
    ).toMatchObject({ reason: 'state' });
    expect(app.fakes.jobs.of('send.labels')).toHaveLength(before);
  });
});
