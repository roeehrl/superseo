/**
 * `collect.github_repository`, `collect.community_profile` and `collect.security_scorecard`: chapter 12 sections 4.2
 * and 5.1, chapter 15 sections 4.2 and 7.5.
 */
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildTask } from '@superseo/testing/builders/plans';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { buildChange, patch } from '../../api/test/routes/main/source/world.ts';
import {
  at,
  broken,
  day,
  facts,
  freshWorld,
  github,
  got,
  hour,
  left,
  openWorld,
  org_id,
  pad,
  page,
  pen,
  penFacts,
  productOf,
  profile,
  type Row,
  readsPen,
  releases,
  snapshots,
  type World,
  work,
  workThrough,
} from './github/world.ts';

let world: World;
beforeAll(async () => {
  world = await openWorld({}, left);
}, 60_000);
afterAll(() => world?.close());
beforeEach(() => freshWorld(world));

const release = (tag: string, published_at: string, files: Record<string, number>, more: object = {}) =>
  github.release(tag, {
    published_at,
    assets: Object.entries(files).map(([name, download_count], id) => ({
      id,
      name,
      download_count,
      size: 1,
      created_at: published_at,
    })),
    ...more,
  });

describe('collect.github_repository', () => {
  const kind = 'collect.github_repository';
  const historyUrl = `${at}/stargazers/history?per_page=30`;
  // From Sunday 10 January, and from the one before.
  const history = got(historyUrl, [
    { week: 1_799_539_200, total: 6, days: [1, 3, 2, 0, 0, 0, 0] },
    { week: 1_798_934_400, total: 5, days: [0, 0, 0, 0, 1, 4, 0] },
  ]);
  async function source() {
    const { product_id } = await productOf(world);
    const made = await buildMetricSource(world.app.build, {
      org_id,
      product_id,
      source: 'github_repository',
      target: pad,
      connection_id: world.connection_id,
    });
    return { product_id, id: made.id };
  }
  const run = async (metric_source_id: string) => {
    await world.worker.add(kind, { org_id, metric_source_id }, { key: `${kind}:${metric_source_id}` });
    return work(world, kind);
  };
  const v14 = release('v1.4.0', '2027-01-05T10:00:00Z', { 'pad.dmg': 120, 'pad.exe': 80 });

  test('keeps stars with their history, forks, and the running total of each file', async () => {
    const { id, product_id } = await source();
    await world.app.as.member.ok('metric.collect', { metric_source_id: id });
    expect(world.app.fakes.jobs.of(kind).at(-1)).toMatchObject({ payload: { org_id, metric_source_id: id } });
    world.github.put(
      ...facts(),
      releases(
        v14,
        release('v1.5.0', '2027-01-06T10:00:00Z', { 'pad.dmg': 9 }, { prerelease: true }),
        release('v0.1.0', '2026-01-06T10:00:00Z', {}),
        release('v2.0.0', '2027-01-06T10:00:00Z', {}, { draft: true, published_at: null }),
      ),
      history,
    );
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    const stars = await snapshots(world, product_id, 'github.stars');
    expect(stars.slice(-6).map(({ day: on, value }) => [on, value])).toEqual([
      ['2027-01-07', 406 - 4 + 0],
      ['2027-01-08', 406],
      ['2027-01-09', 406],
      ['2027-01-10', 407],
      ['2027-01-11', 410],
      ['2027-01-12', 412],
    ]);
    expect(await snapshots(world, product_id, 'github.forks')).toMatchObject([
      { day: '2027-01-12', value: 31, dimensions: { repository: 'codonic/pad' } },
    ]);
    const files = await snapshots(world, product_id, 'github.release_downloads');
    expect(files.map(({ value, dimensions }) => [value, dimensions])).toEqual(
      expect.arrayContaining([
        [120, { repository: 'codonic/pad', release: 'v1.4.0', file: 'pad.dmg' }],
        [80, { repository: 'codonic/pad', release: 'v1.4.0', file: 'pad.exe' }],
        [9, { repository: 'codonic/pad', release: 'v1.5.0', file: 'pad.dmg', prerelease: 'true' }],
        [0, { repository: 'codonic/pad', release: 'v0.1.0' }],
      ]),
    );
    expect(files).toHaveLength(4);
    expect(await world.find('metric_sources', id)).toMatchObject({ state: 'ok' });
    // Nothing is new on a repository that is read for the first time.
    expect(await world.worker.queued('run.audit')).toEqual([]);

    const before = await world.query(sql`select id from metric_snapshots where product_id = ${product_id}`);
    world.github.reset();
    world.github.put(...facts(), releases(v14));
    expect(await run(id), 'the history is read once in a week').toMatchObject([{ outcome: 'done' }]);
    expect(world.github.askedFor('/stargazers')).toEqual([]);
    expect(await world.query(sql`select id from metric_snapshots where product_id = ${product_id}`)).toEqual(
      before,
    );
  });

  test('a new release audits the repository again, ends the task of its notes and opens the gates', async () => {
    const { id, product_id } = await source();
    world.github.put(...facts(), releases(v14), history);
    await run(id);
    const task = await buildTask(world.app.build, {
      org_id,
      product_id,
      kind: 'oss.release_notes',
      state: 'needs_person',
      queue_group: 'unblock',
    });
    const { draft_id } = await buildChange(world.app, { product_id }, { task_id: task.id });
    await patch(world.app, 'drafts', draft_id, {
      repository_state: 'done',
      repository_asked_at: world.app.clock.now(),
      release_tag: 'v1.5.0',
    });
    const gate = {
      id: '00000000-0000-4000-8000-000000000111',
      key: 'release_tagged',
      says: 'The release is out.',
      state: 'not_met',
      needs: 'The release is published.',
      opens_on: null,
      value: 'v1.5.0',
      record: null,
      evidence: null,
      checked_at: null,
      answered_by: null,
    };
    const launch = await buildTask(world.app.build, {
      org_id,
      product_id,
      kind: 'communities.community_post',
      state: 'scheduled',
      gates: JSON.stringify([gate]) as never,
    });
    world.app.clock.advance(hour);
    world.github.reset();
    const at15 = world.app.clock.now().toISOString();
    world.github.put(...facts(), releases(release('v1.5.0', at15, { 'pad.dmg': 3 }), v14));
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.find('tasks', task.id)).toMatchObject({ state: 'done' });
    const audits = await world.worker.queued('run.audit');
    expect(audits).toMatchObject([
      { payload: { org_id, product_id, engine: 'oss' }, key: `run.audit:${product_id}:oss` },
    ]);
    const [source_of] = await world.query(
      sql`select id from product_sources where product_id = ${product_id}`,
    );
    expect(await world.worker.queued('collect.install_test')).toMatchObject([
      {
        payload: { org_id, product_source_id: source_of?.id, tag: 'v1.5.0' },
        key: `collect.install_test:${source_of?.id}:v1.5.0`,
      },
    ]);
    expect(await world.worker.queued('trial.run')).toMatchObject([
      { payload: { org_id, product_id, release_tag: 'v1.5.0' }, key: `trial.run:${product_id}:v1.5.0` },
    ]);
    const { gates } = await world.find('tasks', launch.id);
    expect(gates).toMatchObject([{ key: 'release_tagged', state: 'met' }]);
    await world.worker.pool.query('delete from graphile_worker._private_jobs');
    await run(id);
    expect(await world.worker.queued('run.audit'), 'a release is new once').toEqual([]);
  });

  test('two repositories of one product keep numbers of their own', async () => {
    const { id, product_id } = await source();
    await readsPen(world, product_id);
    const second = await buildMetricSource(world.app.build, {
      org_id,
      product_id,
      source: 'github_repository',
      target: pen,
      connection_id: world.connection_id,
    });
    const theirs = release('v1.4.0', '2027-01-05T10:00:00Z', { 'pad.dmg': 7 });
    world.github.put(...facts(), releases(v14), history, ...penFacts(50, 4, theirs));
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await run(second.id)).toMatchObject([{ outcome: 'done' }]);
    const today = async (metric: string) =>
      (await snapshots(world, product_id, metric))
        .filter((row) => row.day === '2027-01-12')
        .map(({ value, dimensions }) => [dimensions.repository, value]);
    expect(await today('github.stars')).toEqual([
      [pad, 412],
      [pen, 50],
    ]);
    expect(await today('github.forks')).toEqual([
      [pad, 31],
      [pen, 4],
    ]);
    const files = await today('github.release_downloads');
    expect(files).toHaveLength(3);
    expect(files).toContainEqual([pen, 7]);
    expect(files).toContainEqual([pad, 120]);

    // The same tag is new in the one repository, whatever the other has had for long.
    world.app.clock.advance(hour);
    const published = world.app.clock.now().toISOString();
    world.github.put(releases(release('v1.6.0', published, {}), v14));
    await run(id);
    await world.worker.pool.query('delete from graphile_worker._private_jobs');
    world.github.put(...penFacts(50, 4, release('v1.6.0', published, {}), theirs));
    await run(second.id);
    expect(await world.worker.queued('run.audit')).toHaveLength(1);
  });

  test('tells a rate limit, a provider that is down, a refusal and nonsense apart', async () => {
    const { id } = await source();
    const state = async () => (await world.find('metric_sources', id)) as Row;
    world.github.put(broken(at, 429, { 'retry-after': '3600' }));
    expect(await run(id)).toMatchObject([{ outcome: 'waits' }]);
    expect((await world.worker.queued(kind))[0]).toMatchObject({ attempts: 0 });

    await freshWorld(world);
    world.app.clock.advance(day);
    world.github.put(broken(at, 503));
    await world.worker.add(kind, { org_id, metric_source_id: id }, { key: `${kind}:${id}` });
    expect((await workThrough(world, kind))[0]?.outcome).toBe('tried_again');
    expect(await world.worker.queued(kind)).toHaveLength(1);

    await freshWorld(world);
    world.app.clock.advance(day);
    world.github.put(got(at, { ...github.facts, stargazers_count: 'many' }));
    expect((await run(id))[0]?.outcome).not.toBe('done');
    const [ended] = await world.query(sql`select state, error, raw_file_key from collector_runs
      where metric_source_id = ${id} order by created_at desc limit 1`);
    expect(ended).toMatchObject({
      state: 'failed',
      error: expect.any(String),
      raw_file_key: expect.any(String),
    });

    await freshWorld(world);
    world.app.clock.advance(day);
    world.github.put(broken(at, 401));
    expect((await run(id))[0]?.outcome).toBe('failed');
    expect(await state()).toMatchObject({ state_reason: expect.any(String) });
  });
});

const check = async (product_id: string, name: string) =>
  world.query(sql`select f.*, a.source_id, a.results, a.finished_at from audit_findings f
    join audits a on a.id = f.audit_id where f.product_id = ${product_id} and f.check = ${name}`);

describe('collect.community_profile', () => {
  const kind = 'collect.community_profile';
  const run = async (product_source_id: string) => {
    await world.worker.add(kind, { org_id, product_source_id }, { key: `${kind}:${product_source_id}` });
    return work(world, kind);
  };
  const there = (name: string) => ({ url: 'x', html_url: `${page}/blob/main/${name}` });

  test('says what is missing as the check community_files, and that it is there afterwards', async () => {
    const { product_id, source_id } = await productOf(world);
    world.github.put(...profile({ contributing: there('CONTRIBUTING.md') }));
    expect(await run(source_id)).toMatchObject([{ outcome: 'done' }]);
    const [first, ...none] = await check(product_id, 'community_files');
    expect(none).toEqual([]);
    expect(first).toMatchObject({
      engine: 'oss',
      result: 'fail',
      state: 'open',
      fix: 'pull_request',
      severity: 'minor',
      source_id,
      evidence: {
        address: page,
        what: 'The repository is without issue templates, a code of conduct, a security policy.',
      },
      results: [{ finding_id: first?.id, result: 'fail' }],
      finished_at: expect.any(Date),
    });
    const { items } = (await world.app.as.member.ok('source.finding_list', { product_id })) as unknown as {
      items: Row[];
    };
    expect(items).toMatchObject([{ check: 'community_files', state: 'open' }]);

    await run(source_id);
    expect(await check(product_id, 'community_files')).toMatchObject([
      { id: first?.id, first_failed_at: first?.first_failed_at },
    ]);

    world.github.put(
      ...profile(
        { contributing: there('CONTRIBUTING.md'), code_of_conduct_file: there('CODE_OF_CONDUCT.md') },
        { isSecurityPolicyEnabled: true, issueTemplates: [{ filename: 'bug.yml' }] },
      ),
    );
    await run(source_id);
    expect(await check(product_id, 'community_files')).toMatchObject([
      { id: first?.id, result: 'pass', state: 'fixed' },
    ]);
    world.github.put(...profile({}));
    await run(source_id);
    expect(await check(product_id, 'community_files')).toMatchObject([{ result: 'fail', state: 'open' }]);
  });

  test('a finding that a person dismissed stays dismissed', async () => {
    const { product_id, source_id } = await productOf(world);
    world.github.put(...profile({}));
    await run(source_id);
    await world.query(sql`update audit_findings set state = 'dismissed', dismissed_reason = 'Not for us',
      dismissed_at = app.now() where product_id = ${product_id}`);
    await run(source_id);
    expect(await check(product_id, 'community_files')).toMatchObject([
      { result: 'fail', state: 'dismissed' },
    ]);
  });

  test('a source that was removed, or that no connection reads, asks for nothing', async () => {
    const { product_id, source_id } = await productOf(world);
    await world.query(sql`update connections set state = 'lost' where id = ${world.connection_id}`);
    expect(await run(source_id)).toMatchObject([{ outcome: 'done' }]);
    await world.query(sql`update connections set state = 'healthy' where id = ${world.connection_id}`);
    await world.query(sql`update product_sources set removed_at = app.now() where id = ${source_id}`);
    expect(await run(source_id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.github.asked).toEqual([]);
    expect(await check(product_id, 'community_files')).toEqual([]);
  });

  test('tells the failures apart', async () => {
    const { source_id } = await productOf(world);
    const url = `${at}/community/profile`;
    world.github.put(broken(url, 429, { 'retry-after': '600' }));
    expect(await run(source_id)).toMatchObject([{ outcome: 'waits' }]);
    await freshWorld(world);
    const other = await productOf(world);
    world.app.clock.advance(hour);
    world.github.put(broken(url, 503));
    await world.worker.add(kind, { org_id, product_source_id: other.source_id });
    expect((await workThrough(world, kind))[0]?.outcome).toBe('tried_again');
    expect(await world.worker.queued(kind)).toHaveLength(1);
    await freshWorld(world);
    const third = await productOf(world);
    world.app.clock.advance(hour);
    world.github.put(broken(url, 401), broken(github.token.request.url, 401));
    expect((await run(third.source_id))[0]?.outcome).toBe('failed');
  });
});

describe('collect.security_scorecard', () => {
  const kind = 'collect.security_scorecard';
  const url = `https://api.scorecard.dev/projects/github.com/${pad}`;
  const run = async (product_source_id: string) => {
    await world.worker.add(kind, { org_id, product_source_id }, { key: `${kind}:${product_source_id}` });
    return work(world, kind);
  };
  const card = (checks: readonly [name: string, score: number, reason: string][]) =>
    got(url, {
      date: '2027-01-11',
      repo: { name: `github.com/${pad}`, commit: 'a'.repeat(40) },
      scorecard: { version: 'v5.7.0', commit: 'd'.repeat(40) },
      score: 6.4,
      checks: checks.map(([name, score, reason]) => ({
        name,
        score,
        reason,
        details: null,
        documentation: { short: 'x', url: 'https://github.com/ossf/scorecard' },
      })),
    });

  test('keeps the score as a note, with the words of the scorecard as text from outside', async () => {
    const { product_id, source_id } = await productOf(world);
    world.github.put(
      card([
        ['Token-Permissions', 0, 'detected GitHub workflow tokens with excessive permissions'],
        ['License', 10, 'license file detected'],
        ['Branch-Protection', -1, 'internal error'],
      ]),
    );
    expect(await run(source_id)).toMatchObject([{ outcome: 'done' }]);
    const [found] = await check(product_id, 'scorecard');
    expect(found).toMatchObject({
      result: 'warn',
      severity: 'note',
      state: 'open',
      fix: 'person',
      evidence: {
        what: 'The scorecard of 2027-01-11 gives the repository a score of 6.4 of 10. 1 of its 3 checks are below 10.',
        passage: {
          from: 'OpenSSF Scorecard',
          quote: 'Token-Permissions, 0 of 10: detected GitHub workflow tokens with excessive permissions',
        },
      },
    });
    const answer = await world.app.as.member.call('source.finding_list', { product_id });
    expect(JSON.stringify((answer as { outside?: unknown }).outside)).toContain('excessive permissions');
    await run(source_id);
    expect(await check(product_id, 'scorecard')).toHaveLength(1);
    world.github.put(card([['License', 10, 'license file detected']]));
    await run(source_id);
    expect(await check(product_id, 'scorecard')).toMatchObject([{ result: 'pass', state: 'fixed' }]);
  });

  test('a repository that the service never looked at is no failure', async () => {
    const { product_id, source_id } = await productOf(world);
    expect(await run(source_id)).toMatchObject([{ outcome: 'done' }]);
    expect(await check(product_id, 'scorecard')).toMatchObject([
      {
        result: 'could_not_check',
        result_reason: 'The public service never looked at this repository',
        first_failed_at: null,
      },
    ]);
  });

  test('an answer in another form fails and says where', async () => {
    const { product_id, source_id } = await productOf(world);
    world.github.put(got(url, { date: '2027-01-11' }));
    expect((await run(source_id))[0]?.outcome).not.toBe('done');
    expect(await check(product_id, 'scorecard')).toEqual([]);
  });
});
