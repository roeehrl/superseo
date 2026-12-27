/** `send.pull_request`: the model of a write on the organization's own repository. Chapter 12 section 5.2. */
import { generateKeyPairSync } from 'node:crypto';
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { entriesQuery } from '../../../packages/connectors/src/providers/github/queries.ts';
import * as github from '../../../packages/connectors/test/github.recordings.ts';
import { buildChange, capabilities, patch } from '../../api/test/routes/main/source/world.ts';
import { connectProvider, createTestOutside, createTestWorker, type TestWorker } from '../src/testing.ts';

const { at, call, got, missing, pad, page, pull, scopes } = github;
const org_id = codonic.id;
const kind = 'send.pull_request';
const outside = createTestOutside();
let app: TestApp;
let worker: TestWorker;
let product_id: string;
beforeAll(async () => {
  app = await createTestApp({ outside: outside.fetch });
  worker = await createTestWorker(app);
  product_id = (await buildProduct(app.build, { org_id, state: 'planned' })).id;
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  await connectProvider(app, {
    org_id,
    provider: 'github',
    credential: { installation_id: '4711' },
    app: {
      client_id: 'Iv23liExample',
      client_secret: 'the-secret-of-the-app',
      slug: 'superseo-example',
      private_key: privateKey,
    },
    values: {
      external_id: '4711',
      external_name: 'codonic',
      scopes,
      capabilities,
      granted_resources: json([{ ref: pad, name: pad, kind: 'repository' }]) as never,
      selected_resources: [pad],
    },
  });
  await app.build.row('product_sources', {
    org_id,
    product_id,
    kind: 'repository',
    url: page,
    repository: pad,
    pr_paths: ['content'],
  });
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query(sql`update connections set last_error = null, state = 'healthy' where provider = 'github'`);
  await query(sql`update placements set pr_state = 'merged', pr_close_at = null where pr_state = 'open'`);
});
const query = <Row>(asked: RawBuilder<Row>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);
const work = async () => (await worker.work()).filter((end) => end.kind === kind);
const draftOf = async (id: string) => (await app.find('drafts', id)) as Record<string, unknown>;
const pullsOf = (draft_id: string) =>
  query(sql<
    Record<string, unknown>
  >`select p.* from placements p join draft_versions v on v.id = p.draft_version_id
    where v.draft_id = ${draft_id} order by p.created_at, p.pr_number`);

const head = 'b'.repeat(40);
const made = 'd'.repeat(40);
/** What GitHub is asked for one new file on a branch of its own. */
const opens = (branch: string, title: string, number: number, end?: ReturnType<typeof call>) => [
  got(at, github.facts),
  missing(`${at}/git/ref/heads/${branch}`),
  got(`${at}/git/ref/heads/main`, { ref: 'refs/heads/main', object: { type: 'commit', sha: head } }),
  got(`${at}/git/commits/${head}`, { sha: head, message: 'Zoom', tree: { sha: 'e'.repeat(40) } }),
  github.asked(
    entriesQuery(1),
    { owner: 'codonic', name: 'pad', e0: `${head}:content` },
    { repository: { e0: { entries: [{ name: 'old.md', mode: 0o100644, oid: 'f'.repeat(40) }] } } },
  ),
  call(
    'POST',
    `${at}/git/trees`,
    {
      base_tree: 'e'.repeat(40),
      tree: [{ path: 'content/new.md', mode: '100644', type: 'blob', content: 'New\n' }],
    },
    { sha: '4'.repeat(40) },
    201,
  ),
  call(
    'POST',
    `${at}/git/commits`,
    { message: title, tree: '4'.repeat(40), parents: [head] },
    { sha: made },
    201,
  ),
  call(
    'POST',
    `${at}/git/refs`,
    { ref: `refs/heads/${branch}`, sha: made },
    { ref: `refs/heads/${branch}`, object: { sha: made } },
    201,
  ),
  end ??
    call(
      'POST',
      `${at}/pulls`,
      { title, body: 'Why the guide changes', head: branch, base: 'main' },
      pull(number, { title, head: { label: `codonic:${branch}`, ref: branch, sha: made } }),
      201,
    ),
];
const token = {
  ...github.token,
  response: {
    ...github.token.response,
    json: { ...(github.token.response.json as object), expires_at: '2027-02-13T09:00:00Z' },
  },
};
let asked = 0;
/** A change that a person asked for as a pull request, over the operation. */
async function change(task_id?: string) {
  asked += 1;
  const title = `Change ${asked}`;
  const { draft_id, version_id } = await buildChange(
    app,
    { product_id },
    {
      title,
      files: [{ path: 'content/new.md', before: null, after: 'New\n', url: null }],
      ...(task_id === undefined ? {} : { task_id }),
    },
  );
  const answer = await app.as.member.call('source.pull_request_open', { draft_id } as never, {
    confirm: true,
  });
  expect(answer).toMatchObject({ status: 'ok' });
  const [job] = app.fakes.jobs.of(kind).slice(-1);
  expect(job).toMatchObject({ payload: { draft_id } });
  await worker.add(kind, { org_id, draft_id }, { key: `${kind}:${draft_id}` });
  return { draft_id, version_id, title, branch: `superseo/${task_id ?? draft_id}` };
}

describe('send.pull_request', () => {
  test('opens it once, and it is a placement whose task waits for the customer', async () => {
    const task = await buildTask(app.build, { org_id, product_id, kind: 'oss.repo_fix', state: 'preparing' });
    const { draft_id, version_id, title, branch } = await change(task.id);
    outside.play(token, ...opens(branch, title, 40));
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(outside.left()).toEqual([]);
    expect(await draftOf(draft_id)).toMatchObject({ repository_state: 'done', repository_error: null });
    expect(await pullsOf(draft_id)).toMatchObject([
      {
        draft_version_id: version_id,
        route: 'pull_request',
        url: `${page}/pull/40`,
        pr_number: 40,
        pr_state: 'open',
        posted_by_kind: 'platform',
        task_id: task.id,
      },
    ]);
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    const names = (await app.events()).map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['placement.recorded', 'task.needs_person']));
    // The job comes once more, and asks GitHub nothing.
    outside.play();
    await worker.add(kind, { org_id, draft_id });
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(await pullsOf(draft_id)).toHaveLength(1);
  });

  test('one that GitHub opened and never answered for is found by its branch', async () => {
    const { draft_id, title, branch } = await change();
    const lost = call(
      'POST',
      `${at}/pulls`,
      { title, body: 'Why the guide changes', head: branch, base: 'main' },
      {
        message: 'Bad gateway',
      },
      502,
    );
    outside.play(token, ...opens(branch, title, 41, lost));
    expect(await work()).toMatchObject([{ outcome: 'waits' }]);
    expect(await draftOf(draft_id)).toMatchObject({ repository_state: 'queued' });
    app.clock.advance(11 * 60_000);
    await query(sql`update connections set last_error = null where provider = 'github'`);
    const its = pull(41, { title, head: { label: `codonic:${branch}`, ref: branch, sha: made } });
    outside.play(
      token,
      got(`${at}/pulls?head=${encodeURIComponent(`codonic:${branch}`)}&state=all&per_page=100`, [
        { ...its, created_at: '2027-01-12T09:00:00Z' },
      ]),
    );
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(await pullsOf(draft_id)).toMatchObject([{ pr_number: 41, pr_state: 'open' }]);
  });

  test('the older one of the same task is closed for it, also when the job was cut between the two', async () => {
    const task = await buildTask(app.build, { org_id, product_id, kind: 'oss.repo_fix', state: 'preparing' });
    const first = await change(task.id);
    outside.play(token, ...opens(first.branch, first.title, 50));
    await work();
    const { draft_id, version_id, title } = await change(task.id);
    // GitHub does not answer the close.
    outside.play(token, ...opens(`${first.branch}-${version_id.slice(0, 8)}`, title, 51));
    const [cut] = await work();
    expect(cut?.outcome).not.toBe('done');
    expect(await pullsOf(first.draft_id)).toMatchObject([{ pr_state: 'open' }]);
    expect(await pullsOf(draft_id)).toMatchObject([{ pr_number: 51, pr_state: 'open' }]);

    const words = `Pull request 51 takes the place of this one: ${page}/pull/51`;
    const own = github.user('superseo-example[bot]', 'Bot');
    app.clock.advance(3 * 3_600_000);
    await query(sql`update connections set last_error = null where provider = 'github'`);
    outside.play(
      token,
      token,
      got(`${at}/pulls/50`, pull(50)),
      got(`${at}/pulls/50`, pull(50)),
      got(`${at}/issues/50/comments?per_page=100`, []),
      call(
        'POST',
        `${at}/issues/50/comments`,
        { body: words },
        github.comment(1, { body: words, user: own }),
        201,
      ),
      call(
        'PATCH',
        `${at}/pulls/50`,
        { state: 'closed' },
        pull(50, { state: 'closed', closed_at: '2027-01-12T09:00:00Z' }),
      ),
    );
    await worker.add(kind, { org_id, draft_id });
    expect((await work()).at(-1)).toMatchObject({ outcome: 'done' });
    expect(await pullsOf(first.draft_id)).toMatchObject([
      { pr_state: 'closed', state: 'removed', removed_reason: 'Pull request 51 took its place.' },
    ]);
  });

  test('what GitHub refuses for good stands on the draft, and so does what stopped being allowed', async () => {
    const { draft_id, title, branch } = await change();
    const refused = call(
      'POST',
      `${at}/pulls`,
      { title, body: 'Why the guide changes', head: branch, base: 'main' },
      { message: 'Validation Failed', errors: [{ message: 'No commits between main and it' }] },
      422,
    );
    outside.play(token, ...opens(branch, title, 0, refused));
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(await draftOf(draft_id)).toMatchObject({
      repository_state: 'refused',
      repository_error: expect.stringContaining('No commits between'),
    });

    const other = await change();
    await patch(app, 'drafts', other.draft_id, { title: ' ' });
    outside.play();
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(await draftOf(other.draft_id)).toMatchObject({
      repository_state: 'refused',
      repository_error: 'It is without a title. Give it one.',
    });
  });

  test('waits while everything that leaves is paused', async () => {
    const { draft_id } = await change();
    outside.play();
    await app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    expect(await work()).toMatchObject([{ outcome: 'waits' }]);
    expect(await draftOf(draft_id)).toMatchObject({ repository_state: 'queued' });
    await app.as.owner.ok('org.outbound_resume', {} as never);
  });
});
