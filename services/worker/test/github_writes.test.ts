/** `send.release_draft` and `send.labels`: chapter 12 sections 5.1 and 5.5. */
import { buildTask } from '@superseo/testing/builders/plans';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { buildChange, patch } from '../../api/test/routes/main/source/world.ts';
import {
  at,
  call,
  eventsOf,
  freshWorld,
  github,
  got,
  left,
  minute,
  openWorld,
  org_id,
  page,
  productOf,
  type Row,
  releases,
  type World,
  work,
} from './github/world.ts';

let world: World;
beforeAll(async () => {
  world = await openWorld({}, left);
}, 60_000);
afterAll(() => world?.close());
beforeEach(() => freshWorld(world));

describe('send.release_draft', () => {
  const kind = 'send.release_draft';
  const url = `${page}/releases/tag/untagged-1`;
  const body = { tag_name: 'v1.5.0', name: 'v1.5.0', body: 'Why the guide changes', draft: true };
  const draft = github.release('v1.5.0', {
    id: 302,
    name: 'v1.5.0',
    body: body.body,
    html_url: url,
    draft: true,
    published_at: null,
    author: github.user('superseo-example[bot]', 'Bot'),
    assets: [],
  });
  const saves = (status = 201, answer: object = draft) =>
    call('POST', `${at}/releases`, { ...body, target_commitish: 'main' }, answer, status);

  /** From the operation that asks to the job in the queue. */
  async function asked() {
    const { product_id } = await productOf(world);
    const task = await buildTask(world.app.build, {
      org_id,
      product_id,
      kind: 'oss.release_notes',
      state: 'preparing',
    });
    const { draft_id } = await buildChange(world.app, { product_id }, { task_id: task.id });
    await patch(world.app, 'drafts', draft_id, { route: 'api' });
    await world.app.as.member.ok('source.release_draft_save', { draft_id, tag: 'v1.5.0', target: 'main' });
    const job = world.app.fakes.jobs.of(kind).at(-1);
    expect(job).toMatchObject({ payload: { org_id, draft_id } });
    await world.worker.add(kind, job?.payload as never, { key: `${kind}:${draft_id}` });
    return { draft_id, task_id: task.id };
  }

  test('saves a draft release, and the task waits for the maintainer', async () => {
    const { draft_id, task_id } = await asked();
    world.github.put(releases(github.release('v1.4.0')), saves());
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('drafts', draft_id)).toMatchObject({
      repository_state: 'done',
      release_url: url,
      repository_error: null,
    });
    expect(await world.find('tasks', task_id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
    expect(await eventsOf(world, task_id)).toContain('task.needs_person');
    const [sent] = world.github.asked.filter(
      ({ method, url }) => method === 'POST' && url === `${at}/releases`,
    );
    expect(sent?.body).toMatchObject({ draft: true });

    world.github.reset();
    await world.worker.add(kind, { org_id, draft_id });
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.asked).toEqual([]);
  });

  test('a release that is published already is left alone, and the draft and its task say so', async () => {
    const { draft_id, task_id } = await asked();
    world.github.put(releases(github.release('v1.5.0')));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    const row = await world.find('drafts', draft_id);
    expect(row).toMatchObject({ repository_state: 'refused', release_url: null });
    expect(row.repository_error).toContain('v1.5.0');
    expect(await world.find('tasks', task_id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
  });

  test('a lost answer is looked for at GitHub, and nothing is saved twice', async () => {
    const { draft_id } = await asked();
    world.github.put(releases(), saves(502, { message: 'Bad gateway' }));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'waits' }]);
    expect(await world.find('drafts', draft_id)).toMatchObject({ repository_state: 'queued' });
    world.app.clock.advance(11 * minute);
    await world.query(sql`update connections set last_error = null where provider = 'github'`);
    world.github.reset();
    world.github.put(releases(draft));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('drafts', draft_id)).toMatchObject({
      repository_state: 'done',
      release_url: url,
    });
    expect(world.github.asked.filter(({ url }) => url === `${at}/releases`)).toEqual([]);
  });

  test('a repository that was taken off the connection ends it with the reason', async () => {
    const { draft_id } = await asked();
    await world.query(sql`update connections set state = 'lost', state_reason = 'The App was removed'
      where id = ${world.connection_id}`);
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('drafts', draft_id)).toMatchObject({ repository_state: 'refused' });
    expect(world.github.asked).toEqual([]);
  });
});

describe('send.labels', () => {
  const kind = 'send.labels';
  const known = got(`${at}/labels?per_page=100`, [{ name: 'good first issue' }, { name: 'help wanted' }]);
  const sets = (number: number, label: string) => [
    call('POST', `${at}/issues/${number}/labels`, { labels: [label] }, [{ name: label }]),
    got(`${at}/issues/${number}/labels?per_page=100`, [{ name: label }]),
  ];
  const issues = [
    { number: 12, add: ['good first issue'], remove: [] },
    { number: 15, add: ['help wanted'], remove: [] },
  ];
  async function asked() {
    const { product_id } = await productOf(world);
    const task = await buildTask(world.app.build, {
      org_id,
      product_id,
      kind: 'oss.first_issues',
      state: 'needs_person',
    });
    await world.app.as.member.ok('source.label_set', { task_id: task.id, issues });
    const job = world.app.fakes.jobs.of(kind).at(-1);
    expect(job).toMatchObject({ payload: { org_id, task_id: task.id } });
    await world.worker.add(kind, job?.payload as never, { key: `${kind}:${task.id}` });
    return task.id;
  }
  const changes = async (id: string) => (await world.find('tasks', id)).label_changes as Row;

  test('sets those of each issue, and the task is done', async () => {
    const id = await asked();
    world.github.put(known, ...sets(12, 'good first issue'), ...sets(15, 'help wanted'));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('tasks', id)).toMatchObject({ state: 'done', labels_state: 'done' });
    expect(await changes(id)).toMatchObject({
      issues: [
        { number: 12, labels: ['good first issue'], error: null },
        { number: 15, labels: ['help wanted'], error: null },
      ],
    });
    expect(await eventsOf(world, id)).toContain('task.done');
    world.github.reset();
    await world.worker.add(kind, { org_id, task_id: id });
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.asked).toEqual([]);
  });

  test('a refusal stands with its issue, and the other issue is done', async () => {
    const id = await asked();
    const none = got(`${at}/labels?per_page=100`, [{ name: 'help wanted' }]);
    world.github.put(none, ...sets(15, 'help wanted'));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('tasks', id)).toMatchObject({ state: 'needs_person', labels_state: 'refused' });
    expect(await changes(id)).toMatchObject({
      issues: [
        { number: 12, labels: null, error: expect.stringContaining('no label good first issue') },
        { number: 15, labels: ['help wanted'], error: null },
      ],
    });
  });

  test('a rate limit waits, and only what is left is asked for afterwards', async () => {
    const id = await asked();
    world.github.put(known, ...sets(12, 'good first issue'));
    world.github.put(
      call('POST', `${at}/issues/15/labels`, { labels: ['help wanted'] }, { message: 'Slow down' }, 429, {
        'retry-after': '120',
      }),
    );
    expect(await work(world, kind)).toMatchObject([{ outcome: 'waits' }]);
    expect(await world.find('tasks', id)).toMatchObject({ labels_state: 'queued', state: 'needs_person' });
    world.app.clock.advance(11 * minute);
    await world.query(sql`update connections set last_error = null where provider = 'github'`);
    world.github.reset();
    world.github.put(known, ...sets(15, 'help wanted'));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('tasks', id)).toMatchObject({ labels_state: 'done', state: 'done' });
    expect(world.github.askedFor('/issues/12/')).toEqual([]);
  });

  test('without the connection every issue has the reason', async () => {
    const id = await asked();
    await world.query(sql`update connections set state = 'lost' where id = ${world.connection_id}`);
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('tasks', id)).toMatchObject({ labels_state: 'refused' });
    const { issues: after } = (await changes(id)) as { issues: { error: string | null }[] };
    expect(after.map(({ error }) => error !== null)).toEqual([true, true]);
  });

  test('a pause of what leaves holds it, and it goes on afterwards', async () => {
    const id = await asked();
    await world.app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    expect((await work(world, kind)).map(({ outcome }) => outcome)).not.toContain('done');
    expect(world.github.asked).toEqual([]);
    await world.app.as.owner.ok('org.outbound_resume', {} as never);
    world.app.clock.advance(2 * minute);
    world.github.put(known, ...sets(12, 'good first issue'), ...sets(15, 'help wanted'));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('tasks', id)).toMatchObject({ state: 'done' });
  });

  test('labels that a pause held are not set once their task was called off', async () => {
    const id = await asked();
    await world.app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    await work(world, kind);
    await world.app.as.member.ok('task.cancel', { task_id: id, reason: 'We label them ourselves' } as never);
    await world.app.as.owner.ok('org.outbound_resume', {} as never);
    world.app.clock.advance(2 * minute);
    world.github.put(known, ...sets(12, 'good first issue'), ...sets(15, 'help wanted'));
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.asked.filter(({ url }) => url.includes('/issues/'))).toEqual([]);
    expect(await world.find('tasks', id)).toMatchObject({ state: 'cancelled', labels_state: 'refused' });
    const { issues: after } = (await changes(id)) as { issues: { error: string | null }[] };
    expect(after.map(({ error }) => error !== null)).toEqual([true, true]);
  });
});

test('a confirmed repository update reaches the connector once without completing the separate social preview', async () => {
  const { product_id } = await productOf(world);
  const task = await buildTask(world.app.build, {
    org_id,
    product_id,
    kind: 'oss.repo_settings',
    route: 'by_hand',
    state: 'held',
  });
  const fields = { description: 'A test app', homepage: 'https://pad.dev', topics: ['swift'] };
  const input = { ...fields, repository: github.pad, task_id: task.id };
  const result = await world.app.as.admin.ok('source.metadata_set', input);
  expect(result.state).toBe('queued');
  const job = world.app.fakes.jobs.of('send.labels').at(-1);
  const repo = { full_name: github.pad, archived: false, private: false };
  world.github.put(
    got(at, { ...repo, homepage: null, description: null, topics: ['macos'] }),
    call('PATCH', at, { description: fields.description, homepage: fields.homepage }, repo),
    call('PUT', `${at}/topics`, { names: ['macos', 'swift'] }, { names: ['macos', 'swift'] }),
    got(at, { ...repo, ...fields, topics: ['macos', 'swift'] }),
  );
  for (const key of ['initial', 'repeated']) {
    await world.worker.add('send.labels', job?.payload as never, { key });
    expect(await work(world, 'send.labels')).toMatchObject([{ outcome: 'done' }]);
    const row = await world.app.as.owner.ok('task.get', { task_id: task.id });
    expect(row).toMatchObject({ state: 'held', proof: null, repository_settings: { state: 'done' } });
  }
});
