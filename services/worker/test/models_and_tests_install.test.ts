/** `collect.install_test`: chapter 12 sections 5.3 and 5.6, chapter 19 section 16. */
import { json } from '@superseo/db';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { compareTags } from '../src/models_and_tests_jobs/install-test.ts';
import {
  at,
  broken,
  eventsOf,
  freshWorld,
  github,
  got,
  openWorld,
  org_id,
  productOf,
  type Row,
  releases,
  type World,
  work,
  workThrough,
} from './github/world.ts';

const kind = 'collect.install_test';
const tag = 'v1.4.0';
const { job, release, run } = github;
let world: World;
beforeAll(async () => {
  world = await openWorld();
}, 60_000);
afterAll(() => world?.close());
beforeEach(async () => {
  world.app.clock.set('2027-01-12T09:00:00Z');
  await freshWorld(world);
});

const runsUrl = `${at}/actions/workflows/install-test.yml/runs?branch=${tag}&per_page=100`;
const passed = { conclusion: 'success', steps: [] };
const runs = (...found: object[]) =>
  got(runsUrl, { total_count: found.length, workflow_runs: found.map((more) => ({ ...run, ...more })) });
/** One machine: its job, and what it printed. */
const machine = (id: number, more: object, log?: string) => ({
  job: { ...job, id, ...more },
  exchanges:
    log === undefined
      ? []
      : [
          {
            request: { method: 'GET', url: `${at}/actions/jobs/${id}/logs` },
            response: { status: 200, headers: { 'content-type': 'text/plain' }, text: log },
          },
          got(`${at}/actions/jobs/${id}`, { ...job, id, ...more }),
        ],
});
const mac = (more: object = passed, log?: string) =>
  machine(1, { name: 'macos', labels: ['macos-latest'], ...more }, log);
const windows = (more: object = passed, log?: string) =>
  machine(2, { name: 'windows', labels: ['windows-latest'], ...more }, log);
const linux = (more: object = passed, log?: string) =>
  machine(3, { name: 'linux', labels: ['ubuntu-latest'], ...more }, log);
const failed = { conclusion: 'failure' };
function tested(machines: readonly ReturnType<typeof machine>[], more: object = {}) {
  const id = (more as { id?: number }).id ?? 900;
  world.github.put(
    runs({ conclusion: 'success', ...more }),
    got(`${at}/actions/runs/${id}/jobs?filter=latest&per_page=100`, {
      total_count: machines.length,
      jobs: machines.map((one) => one.job),
    }),
    ...machines.flatMap(({ exchanges }) => exchanges),
  );
}

async function pathOf(product_id: string, values: Row = {}): Promise<string> {
  const row = {
    kind: 'homebrew_tap',
    name: 'The Homebrew tap',
    install_line: 'brew install codonic/tap/pad',
    check_command: 'pad --version',
    state: 'planned',
    ...values,
  };
  const [made] = await world.query<{ id: string }>(sql`insert into install_paths
    (org_id, product_id, kind, name, install_line, check_command, state)
    values (${org_id}, ${product_id}, ${row.kind}, ${row.name}, ${row.install_line}, ${row.check_command}, ${row.state})
    returning id`);
  return made?.id ?? '';
}
const waitingTask = (product_id: string, value = tag) =>
  world.app.as.member.ok('task.create', {
    product_id,
    kind: 'oss.repo_fix',
    title: 'Tell people about the release',
    why: 'It is out.',
    due_date: '2027-01-14',
    gates: [{ key: 'install_tested', says: 'It installs.', value }],
  } as never);
const tasksAbout = (path_id: string) =>
  world.query(
    sql`select * from tasks where record_kind = 'install_path' and record_id = ${path_id} order by created_at`,
  );
const queue = (product_source_id: string) =>
  world.worker.add(kind, { org_id, product_source_id, tag }, { key: `${kind}:${product_source_id}:${tag}` });
async function read(source_id: string) {
  await queue(source_id);
  return work(world, kind);
}

describe('the three systems', () => {
  test('all pass: the path is live, and the task that waited goes on', async () => {
    const { product_id, source_id } = await productOf(world);
    const id = await pathOf(product_id);
    const task = await waitingTask(product_id);
    const other = await waitingTask(product_id, 'v9.9.9');
    expect(task.state).toBe('held');
    tested([mac(), windows(), linux()]);

    expect(await read(source_id)).toMatchObject([{ outcome: 'done' }]);
    const path = await world.find('install_paths', id);
    expect(path).toMatchObject({
      state: 'live',
      tested_systems: ['macOS', 'Windows', 'Linux'].map((system) => ({
        system,
        result: 'passed',
        output: null,
        tag,
      })),
      last_tested_at: new Date('2027-01-05T10:06:00Z'),
    });
    expect(await world.find('tasks', task.id)).toMatchObject({ state: 'scheduled' });
    expect(await world.find('tasks', other.id)).toMatchObject({ state: 'held' });
    expect(await eventsOf(world, task.id)).toContain('task.released');
    // Nothing failed, so no log was read.
    expect(world.github.askedFor('/logs')).toEqual([]);

    world.app.clock.set('2027-01-12T10:00:00Z');
    const events = (await world.app.events()).length;
    expect(await read(source_id)).toMatchObject([{ outcome: 'done' }]);
    expect((await world.app.events()).filter(({ name }) => name === 'task.released')).toHaveLength(1);
    expect((await world.app.events()).length).toBe(events);
    expect((await world.find('install_paths', id)).updated_at).toEqual(path.updated_at);
  });

  test('one fails: the path is broken, its task waits, and the fix is asked for once', async () => {
    const { product_id, source_id } = await productOf(world);
    const id = await pathOf(product_id, { state: 'live' });
    await world.query(
      sql`update install_paths set tested_systems = ${json(
        ['macOS', 'Windows', 'Linux'].map((system) => ({ system, result: 'passed', output: null, tag })),
      )} where id = ${id}`,
    );
    const task = await waitingTask(product_id);
    expect(task.state).toBe('scheduled');
    tested([mac(), windows(failed, '\u001b[31mpad: not found\u001b[0m\r\nexit 1\u0000'), linux()], {
      conclusion: 'failure',
    });

    expect(await read(source_id)).toMatchObject([{ outcome: 'done' }]);
    const path = await world.find('install_paths', id);
    expect(path.state).toBe('broken');
    expect(path.tested_systems).toContainEqual({
      system: 'Windows',
      result: 'failed',
      output: 'pad: not found\nexit 1',
      tag,
    });
    expect(await world.find('tasks', task.id)).toMatchObject({ state: 'held' });
    expect(await eventsOf(world, task.id)).toContain('task.held');
    const [fix, ...more] = await tasksAbout(id);
    expect(more).toEqual([]);
    expect(fix).toMatchObject({ kind: 'oss.repo_fix', state: 'scheduled', product_id });
    expect(fix?.reason).toContain('failed on Windows');
    // What the test printed is text from outside, and stands in no words of ours.
    expect(fix?.reason).not.toContain('not found');
    expect(await eventsOf(world, String(fix?.id))).toEqual(['task.created']);

    await read(source_id);
    expect(await tasksAbout(id)).toHaveLength(1);
    // The fix was made. The same run says nothing new, so it is not asked for again.
    await world.query(sql`update tasks set state = 'done' where id = ${String(fix?.id)}`);
    await read(source_id);
    expect(await tasksAbout(id)).toHaveLength(1);

    tested([mac(), windows(), linux()], { id: 901, updated_at: '2027-01-06T10:06:00Z' });
    await read(source_id);
    expect(await world.find('install_paths', id)).toMatchObject({ state: 'live' });
    expect(await world.find('tasks', task.id)).toMatchObject({ state: 'scheduled' });

    // The older run, read late, does not break it again.
    tested([mac(), windows(failed, 'no'), linux()], { conclusion: 'failure' });
    await read(source_id);
    expect(await world.find('install_paths', id)).toMatchObject({ state: 'live' });
  });

  test('two systems are not three: the path stays planned, and the task waits', async () => {
    const { product_id, source_id } = await productOf(world);
    const id = await pathOf(product_id);
    const task = await waitingTask(product_id);
    tested([
      mac(),
      windows({ conclusion: 'cancelled' }),
      linux(),
      machine(4, { ...passed, labels: ['ubuntu-22.04'] }),
    ]);
    await read(source_id);
    const path = await world.find('install_paths', id);
    expect(path.state).toBe('planned');
    expect((path.tested_systems as Row[]).map(({ system }) => system)).toEqual(['macOS', 'Linux']);
    expect(await world.find('tasks', task.id)).toMatchObject({ state: 'held' });
  });

  test('with several paths, each has what its own machines said', async () => {
    const { product_id, source_id } = await productOf(world);
    const brew = await pathOf(product_id);
    const npm = await pathOf(product_id, { kind: 'npm', name: 'npm', install_line: 'npm install -g pad' });
    const scoop = await pathOf(product_id, {
      kind: 'scoop_bucket',
      name: 'Scoop',
      install_line: 'scoop install pad',
    });
    const closed = await pathOf(product_id, {
      kind: 'homebrew_core',
      name: 'Core',
      install_line: 'brew install pad',
      state: 'gate_not_met',
    });
    tested(
      [
        mac(passed, '##[group]Run brew  install codonic/tap/pad\n1.4.0'),
        windows({ ...failed, name: 'npm on windows' }, `${'x'.repeat(200_000)}\nnpm ERR!`),
        linux(passed, 'Run npm install -g pad'),
      ],
      { conclusion: 'failure' },
    );
    await read(source_id);
    expect(await world.find('install_paths', brew)).toMatchObject({
      state: 'planned',
      tested_systems: [{ system: 'macOS', result: 'passed' }],
    });
    expect(await world.find('install_paths', npm)).toMatchObject({
      state: 'broken',
      tested_systems: [
        { system: 'Windows', result: 'failed', output: 'npm ERR!' },
        { system: 'Linux', result: 'passed' },
      ],
    });
    for (const id of [scoop, closed]) {
      expect(await world.find('install_paths', id)).toMatchObject({
        last_tested_at: null,
        tested_systems: [],
      });
    }
  });
});

describe('releases', () => {
  test('the test of an old release that is run again changes nothing of a newer one', async () => {
    const { product_id, source_id } = await productOf(world);
    const id = await pathOf(product_id);
    tested([mac(), windows(), linux()]);
    await read(source_id);
    const path = await world.find('install_paths', id);
    expect(path.state).toBe('live');

    const old = 'v0.1.0';
    const oldRuns = `${at}/actions/workflows/install-test.yml/runs?branch=${old}&per_page=100`;
    const broke = [mac(), windows(failed, 'no'), linux()];
    world.github.put(
      got(oldRuns, {
        total_count: 1,
        workflow_runs: [{ ...run, id: 950, conclusion: 'failure', updated_at: '2027-01-12T08:00:00Z' }],
      }),
      got(`${at}/actions/runs/950/jobs?filter=latest&per_page=100`, {
        total_count: 3,
        jobs: broke.map((one) => one.job),
      }),
      ...broke.flatMap(({ exchanges }) => exchanges),
    );
    await world.worker.add(kind, { org_id, product_source_id: source_id, tag: old });
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.askedFor('/runs/950/jobs')).toHaveLength(1);
    expect(await world.find('install_paths', id)).toEqual(path);
    expect(await tasksAbout(id)).toEqual([]);
  });

  test('are ordered by their versions', () => {
    const order = ['v0.1.0', 'v1.4.0-rc.2', 'v1.4.0-rc.10', 'v1.4.0', '1.10', 'v2.0.0'];
    for (const [first, one] of order.entries()) {
      for (const [second, other] of order.entries()) {
        expect(Math.sign(compareTags(one, other) ?? Number.NaN), `${one} ${other}`).toBe(
          Math.sign(first - second),
        );
      }
    }
    expect(compareTags('cli-v1.0.0', 'cli-v1.2.0')).toBe(-1);
    expect(compareTags('cli-v1.0.0', 'app-v1.2.0')).toBeNull();
    expect(compareTags('nightly', 'v1.2.0')).toBeNull();
  });
});

describe('what is not there yet', () => {
  test('a test that runs is waited for, and one that never ends is not', async () => {
    const { product_id, source_id } = await productOf(world);
    const id = await pathOf(product_id);
    world.github.put(runs({ status: 'in_progress', conclusion: null, created_at: '2027-01-12T08:58:00Z' }));
    expect(await read(source_id)).toMatchObject([{ outcome: 'waits' }]);
    expect((await world.worker.queued(kind))[0]).toMatchObject({ run_at: new Date('2027-01-12T09:05:00Z') });

    tested([mac(), windows(), linux()], { updated_at: '2027-01-12T09:04:00Z' });
    world.app.clock.set('2027-01-12T09:05:00Z');
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('install_paths', id)).toMatchObject({ state: 'live' });

    world.github.put(runs({ status: 'queued', conclusion: null, created_at: '2027-01-12T03:00:00Z' }));
    expect(await read(source_id)).toMatchObject([{ outcome: 'waits' }]);
    expect((await world.worker.queued(kind))[0]).toMatchObject({ run_at: new Date('2027-01-12T10:05:00Z') });
    world.app.clock.set('2027-01-15T10:05:00Z');
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.worker.queued(kind)).toEqual([]);
  });

  test('a new tag gives its test an hour to begin', async () => {
    const { product_id, source_id } = await productOf(world);
    await pathOf(product_id);
    world.github.put(runs(), releases(release(tag, { published_at: '2027-01-12T08:50:00Z' })));
    expect(await read(source_id)).toMatchObject([{ outcome: 'waits' }]);
    world.app.clock.set('2027-01-12T10:00:00Z');
    expect(await work(world, kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.worker.queued(kind)).toEqual([]);
  });

  test('nothing is done without a workflow, a path, the permission or the repository', async () => {
    const { product_id, source_id } = await productOf(world);
    expect(await read(source_id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.asked).toEqual([]);
    const id = await pathOf(product_id);
    expect(await read(source_id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.askedFor('/runs')).toHaveLength(1);

    const [{ scopes } = { scopes: [] }] = await world.query<{ scopes: string[] }>(
      sql`select scopes from connections where id = ${world.connection_id}`,
    );
    const set = (list: readonly string[]) =>
      world.query(
        sql`update connections set scopes = ${sql.val([...list])}::text[] where id = ${world.connection_id}`,
      );
    await set(scopes.filter((scope) => !scope.startsWith('actions:')));
    expect(await read(source_id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.askedFor('/runs')).toHaveLength(1);
    await set(scopes);

    await world.query(sql`update product_sources set removed_at = app.now() where id = ${source_id}`);
    expect(await read(source_id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.askedFor('/runs')).toHaveLength(1);
    expect(await world.find('install_paths', id)).toMatchObject({ state: 'planned', last_tested_at: null });
  });
});

describe('GitHub does not answer', () => {
  const ready = async () => {
    const { product_id, source_id } = await productOf(world);
    const id = await pathOf(product_id);
    return { source_id, id };
  };

  test('a limit is waited for without a try, and what is down is tried again', async () => {
    const { source_id, id } = await ready();
    world.github.put(broken(runsUrl, 429, { 'retry-after': '3600' }));
    await queue(source_id);
    expect(await workThrough(world, kind)).toMatchObject([{ outcome: 'waits' }]);
    await freshWorld(world);
    await world.query(sql`update product_sources set removed_at = null where id = ${source_id}`);
    world.app.clock.set('2027-01-13T09:00:00Z');
    world.github.put(broken(runsUrl, 503));
    await queue(source_id);
    expect(await workThrough(world, kind)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await world.find('install_paths', id)).toMatchObject({ state: 'planned' });
  });

  test('a refused sign-in ends the tries, and an answer in another form is a failure with its reason', async () => {
    world.app.clock.set('2027-01-14T09:00:00Z');
    const { source_id } = await ready();
    world.github.put(got(runsUrl, { workflow_runs: 'none' }));
    expect(await read(source_id)).toMatchObject([{ outcome: 'tried_again' }]);
    await world.worker.pool.query('delete from graphile_worker._private_jobs');
    world.github.put(broken(runsUrl, 401));
    await queue(source_id);
    expect(await workThrough(world, kind)).toMatchObject([{ outcome: 'failed' }]);
  });
});
