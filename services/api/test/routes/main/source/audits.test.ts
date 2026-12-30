import { codonic, people } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildMetricSnapshot } from '@superseo/testing/builders/measurement';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAudit, buildAuditFinding, buildSitePage } from '@superseo/testing/builders/search_answers';
import { buildAsset, buildInstallPath } from '@superseo/testing/builders/stores_oss';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  type AuditToRecord,
  type ReturnedFinding,
  recordAudit,
  recordAuditRun,
} from '../../../../src/domain/sources/index.ts';
import { asSupervisor, createSourceWorld, type SourceWorld } from './world.ts';

const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
let app: SourceWorld['app'];
let pad: string;
let other: string;
beforeAll(async () => {
  app = (await createSourceWorld()).app;
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
});
afterAll(() => app.close());

const newSource = (values: Partial<Parameters<typeof buildProductSource>[1]> = {}) =>
  buildProductSource(app.build, { org_id, product_id: pad, ...values });

const finding = (check: string, address: string, more: Partial<ReturnedFinding> = {}): ReturnedFinding => ({
  check,
  result: 'fail',
  severity: 'minor',
  what: `The check ${check} says so.`,
  evidence: { address, passage: null, screenshot_file_id: null },
  fix: 'pull_request',
  ...more,
});

/** A run of an Auditor that ended with these findings, recorded. */
async function audited(
  sourceId: string,
  findings: readonly ReturnedFinding[],
  more: Partial<AuditToRecord> = {},
) {
  app.clock.advance(60_000);
  const run = await buildRun(app.build, {
    org_id,
    product_id: pad,
    agent_type: 'auditor',
    state: 'done',
    spent_micros: 210_000,
  });
  return asSupervisor(app, pad, (call, machines) =>
    recordAudit(call, machines, {
      run_id: run.id,
      product_id: pad,
      source_id: sourceId,
      engine: 'search',
      complete: true,
      findings,
      ...more,
    }),
  );
}

/** A run of an Auditor as the engine keeps it: what it was asked, and what it returned. */
async function auditorRun(sourceId: string, engine: string, values: object, result?: object) {
  const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'auditor', ...values });
  const brief = { source_id: sourceId, engine };
  const piece = (kind: string, direction: string, content: object) =>
    app.build.row('run_content', {
      org_id,
      run_id: run.id,
      direction,
      kind,
      seq: 0,
      content: content as never,
    });
  await piece('job', 'input', { request: { brief } });
  // The engine stores the words of its prompt beside what was asked, and the result by its name.
  await piece('job', 'input', { title: 'The job', text: `Audit the source ${sourceId}.` });
  if (result !== undefined) await piece('result', 'output', result);
  return run;
}

describe('an image that a release made out of date', () => {
  test('needs an update once the Auditor says so, and no other one does', async () => {
    const shot = () => buildAsset(app.build, { org_id, product_id: pad, state: 'current' });
    const [old, same, theirs] = [
      await shot(),
      await shot(),
      await buildAsset(app.build, { org_id, product_id: other, state: 'current' }),
    ];
    const listing = await newSource({ kind: 'store_listing', store: 'app_store' });
    const says = (asset_id: string, more: Partial<ReturnedFinding> = {}) =>
      finding('assets_current', 'https://apps.example/pad', {
        what: 'Version 3 has another tool bar.',
        fix: 'listing_edit',
        asset_id,
        ...more,
      });
    await audited(listing.id, [says(old.id), says(same.id, { result: 'pass', fix: null }), says(theirs.id)], {
      engine: 'stores',
    });
    expect(await app.find('assets', old.id)).toMatchObject({
      state: 'needs_update',
      state_reason: 'Version 3 has another tool bar.',
    });
    expect((await app.find('assets', same.id))?.state).toBe('current');
    expect((await app.find('assets', theirs.id))?.state).toBe('current');
    expect((await app.as.viewer.ok('asset.list', { product_id: pad })).counts.needs_update).toBe(1);
  });
});

describe('source.audit_start', () => {
  test('starts a run of the Auditor for the engine of the source, and writes the audit', async () => {
    const site = await newSource({ indexnow_key: 'abc123key' });
    await buildSitePage(app.build, {
      org_id,
      product_id: pad,
      source_id: site.id,
      url: 'https://pad.dev/stored-page',
      title: 'Stored page',
    });
    const asked = await app.as.member.call('source.audit_start', { source_id: site.id });
    if (asked.status !== 'ok') throw new Error('It was refused');
    const started = asked.data;
    expect(started.engine).toBe('search');
    expect(asked, 'the screen of a run has the product in its address').toMatchObject({
      show: { while: { screen: 'RunDetail', params: { product: 'pad', run: started.run_id } } },
    });
    expect(await app.find('audits', started.audit_id)).toMatchObject({
      product_id: pad,
      source_id: site.id,
      engine: 'search',
      run_id: started.run_id,
      started_at: app.clock.now(),
      finished_at: null,
    });
    const brief = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('run_content').select('content').where('run_id', '=', started.run_id).execute(),
    );
    expect(JSON.stringify(brief)).toContain(site.id);
    expect(JSON.stringify(brief)).toContain('abc123key');
    expect(JSON.stringify(brief)).toContain('https://pad.dev/stored-page');
    expect((await app.events()).at(-1)).toMatchObject({ name: 'source.audit_start', record_kind: 'audit' });

    expect(await app.as.member.refused('source.audit_start', { source_id: site.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.audit_get' },
    });
    const answers = { source_id: site.id, engine: 'answers' as const };
    expect((await app.as.member.ok('source.audit_start', answers)).engine).toBe('answers');
    expect(await app.as.viewer.ok('source.audit_get', { audit_id: started.audit_id })).toMatchObject({
      audit: { state: 'running', finished_at: null, stopped_reason: null },
      findings: [],
    });

    const repo = await newSource({
      kind: 'repository',
      repository: 'codonic/pad',
      learned: { description: 'Fast pad app', topics: ['cli', 'notes'] },
    });
    await buildInstallPath(app.build, {
      org_id,
      product_id: pad,
      name: 'npm-pad',
      install_line: 'npm i -g pad',
    });
    const ossStarted = await app.as.member.ok('source.audit_start', { source_id: repo.id, engine: 'oss' });
    const ossBrief = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('run_content').select('content').where('run_id', '=', ossStarted.run_id).execute(),
    );
    expect(JSON.stringify(ossBrief)).toContain('"install_paths_count":1');
    expect(JSON.stringify(ossBrief)).toContain('"description":"Fast pad app"');
    expect(JSON.stringify(ossBrief)).toContain('"topics":["cli","notes"]');
  });

  test('waits for a yes where the reading of an agent does, and runs with it', async () => {
    const site = await newSource();
    const wait = { value: 'wait', set_by: null, set_at: app.clock.now().toISOString() };
    const autonomy = (value: object) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('org_settings')
          .set({ autonomy: json(value) as never })
          .where('org_id', '=', org_id)
          .execute(),
      );
    await autonomy({ research_and_drafts: wait });
    const asked = await app.agent.operate.call('source.audit_start', { source_id: site.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const audits = () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('audits').select('id').where('source_id', '=', site.id).execute(),
      );
    expect(await audits()).toEqual([]);
    await app.approve(asked.approval.id);
    expect(await app.runApproved(asked.approval.id)).toMatchObject({
      status: 'ok',
      data: { engine: 'search' },
    });
    expect(await audits()).toHaveLength(1);
    await autonomy({});
  });

  test('a run that ended without a result makes room for the next', async () => {
    const site = await newSource();
    const run = await buildRun(app.build, {
      org_id,
      product_id: pad,
      state: 'failed',
      state_reason: 'It stopped at /pricing',
    });
    const audit = await buildAudit(app.build, {
      org_id,
      product_id: pad,
      source_id: site.id,
      run_id: run.id,
    });
    expect(await app.as.viewer.ok('source.audit_get', { audit_id: audit.id })).toMatchObject({
      audit: { state: 'stopped', stopped_reason: 'It stopped at /pricing' },
    });
    await app.as.member.ok('source.audit_start', { source_id: site.id });
  });

  test.each([
    ['repository', 'oss', 'search'],
    ['store_listing', 'stores', 'answers'],
  ] as const)('a source of the kind %s is audited for %s, and not for %s', async (kind, engine, wrong) => {
    const source = await newSource({ kind });
    expect(
      await app.as.member.refused('source.audit_start', { source_id: source.id, engine: wrong }),
    ).toMatchObject({ reason: 'invalid', field: 'engine' });
    expect(await app.as.member.ok('source.audit_start', { source_id: source.id })).toMatchObject({ engine });
  });

  test('documents are no surface, so they are not audited', async () => {
    const docs = await newSource({ kind: 'documents', url: 'https://docs.pad.dev' });
    for (const input of [{ source_id: docs.id }, { source_id: docs.id, engine: 'answers' as const }]) {
      expect(await app.as.member.refused('source.audit_start', input)).toMatchObject({
        reason: 'invalid',
        field: 'source_id',
      });
    }
  });

  test('waits for a run that the supervisor started by itself, whose audit is not written yet', async () => {
    const site = await newSource();
    const run = await auditorRun(site.id, 'search', { state: 'running' });
    expect(await app.as.member.refused('source.audit_start', { source_id: site.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'run.get', text: expect.stringContaining(run.id) },
    });
    const answers = { source_id: site.id, engine: 'answers' as const };
    expect(await app.as.member.ok('source.audit_start', answers)).toMatchObject({ engine: 'answers' });
  });

  test('refuses a source that was removed, and one that is not there', async () => {
    const gone = await newSource({ removed_at: app.build.at() });
    const refused = (source_id: string) => app.as.member.refused('source.audit_start', { source_id });
    expect(await refused(gone.id)).toMatchObject({ reason: 'state' });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
  });
});

describe('what an Auditor returns', () => {
  test('is recorded once for each run, by page, by address and by template', async () => {
    const site = await newSource();
    const page = await buildSitePage(app.build, { org_id, product_id: pad, url: 'https://pad.dev/guide' });
    const started = await app.as.member.ok('source.audit_start', { source_id: site.id });
    const passage = {
      quote: '<title></title>',
      from: 'pad.dev',
      source: 'https://pad.dev/guide',
      read_at: app.clock.now().toISOString(),
    };
    const given: AuditToRecord = {
      run_id: started.run_id,
      product_id: pad,
      source_id: site.id,
      engine: 'search',
      complete: true,
      pages_read: 42,
      findings: [
        finding('titles', 'https://pad.dev/guide/', {
          what: 'No title.',
          evidence: { address: 'https://pad.dev/guide/', passage, screenshot_file_id: null },
        }),
        finding('titles', 'https://pad.dev/guide', { what: 'Two headings.', severity: 'serious' }),
        finding('robots', 'https://pad.dev/robots.txt', { result: 'warn' }),
        finding('canonical', 'https://pad.dev/a', { template: 'post.html' }),
        finding('hreflang', 'https://pad.dev', { result: 'not_applicable', fix: null }),
        finding('sitemap', 'https://pad.dev/sitemap.xml', { result: 'pass', fix: null }),
      ],
    };
    const record = () => asSupervisor(app, pad, (call, machines) => recordAudit(call, machines, given));
    const done = await record();
    expect(done).toMatchObject({ audit_id: started.audit_id, fixed: [] });
    expect(done.opened).toHaveLength(3);
    expect(await record()).toEqual({ audit_id: started.audit_id, opened: [], fixed: [] });

    const answer = await app.as.viewer.call('source.audit_get', { audit_id: started.audit_id });
    expect(answer).toMatchObject({
      data: {
        audit: {
          state: 'finished',
          engine: 'search',
          pages_read: 42,
          counts: { pass: 1, fail: 2, warn: 1, not_applicable: 1, could_not_check: 0 },
        },
        findings_total: 5,
      },
      outside: [{ from: 'pad.dev', text: '<title></title>' }],
    });
    if (answer.status !== 'ok') throw new Error('It was refused');
    expect(answer.data.findings.map(({ check, state }) => [check, state])).toEqual([
      ['canonical', 'open'],
      ['titles', 'open'],
      ['robots', 'open'],
      ['hreflang', null],
      ['sitemap', null],
    ]);
    const [canonical, titles, robots] = answer.data.findings;
    expect(titles).toMatchObject({
      what: 'No title. Two headings.',
      severity: 'serious',
      page: { id: page.id, url: 'https://pad.dev/guide' },
      template: null,
      first_failed_at: app.clock.now().toISOString(),
    });
    expect(canonical).toMatchObject({ template: 'post.html', address: 'https://pad.dev/a', page: null });
    expect(robots).toMatchObject({ template: null, address: 'https://pad.dev/robots.txt' });
    expect(JSON.stringify(answer.data)).not.toContain('<title>');
  });

  test('is fixed only by a later whole audit, opens again, and stays dismissed', async () => {
    const site = await newSource();
    const at = 'https://pad.dev/x';
    const checks = ['one', 'two', 'three', 'four'];
    const first = await audited(
      site.id,
      checks.map((check) => finding(check, at)),
    );
    const idOf = Object.fromEntries(
      await Promise.all(
        first.opened.map(async (id) => [(await app.find('audit_findings', id))?.check, id] as const),
      ),
    ) as Record<'one' | 'two' | 'three' | 'four', string>;
    const stateOf = async (check: keyof typeof idOf) =>
      (await app.find('audit_findings', idOf[check]))?.state;
    const failedAt = (await app.find('audit_findings', idOf.one))?.first_failed_at;
    await app.as.member.ok('source.finding_update', {
      finding_id: idOf.four,
      action: 'dismiss',
      reason: 'It is meant so',
    });

    const half = await audited(site.id, [finding('one', at)], { complete: false, stopped_reason: 'budget' });
    expect(half).toMatchObject({ opened: [], fixed: [] });
    expect(await stateOf('two'), 'half an audit passes nothing').toBe('open');
    const unreached = await audited(site.id, [finding('reachable', at, { result: 'could_not_check' })]);
    expect(unreached.fixed, 'a site that was not read passes nothing').toEqual([]);

    expect(unreached.opened, 'what could not be checked did not fail').toEqual([]);
    const [reachable] = (
      await app.as.viewer.ok('source.finding_list', { source_id: site.id, results: ['could_not_check'] })
    ).items;
    expect(reachable).toMatchObject({
      check: 'reachable',
      state: null,
      first_failed_at: null,
      result_reason: 'The check reachable says so.',
    });
    expect(
      await app.as.member.refused('source.finding_update', {
        finding_id: reachable?.id ?? '',
        action: 'dismiss',
        reason: 'No reason',
      }),
    ).toMatchObject({ reason: 'state' });

    const second = await audited(site.id, [
      finding('one', at),
      finding('two', at, { result: 'could_not_check', result_reason: 'It took too long' }),
      finding('four', at),
    ]);
    expect(second.fixed).toContain(idOf.three);
    expect(second.fixed).not.toContain(idOf.two);
    expect([
      await stateOf('one'),
      await stateOf('two'),
      await stateOf('three'),
      await stateOf('four'),
    ]).toEqual(['open', 'open', 'fixed', 'dismissed']);
    expect((await app.find('audit_findings', idOf.one))?.first_failed_at).toEqual(failedAt);

    const third = await audited(site.id, [finding('three', at)]);
    expect(third.opened).toEqual([idOf.three]);
    expect(third.fixed.toSorted()).toEqual([idOf.one, idOf.two].toSorted());
    expect(await stateOf('four')).toBe('dismissed');

    const old = await app.as.viewer.ok('source.audit_get', { audit_id: first.audit_id });
    expect(old.audit?.counts, 'an old audit answers as it ended').toMatchObject({ pass: 0, fail: 4 });
    expect(old.findings.map(({ result }) => result)).toEqual(['fail', 'fail', 'fail', 'fail']);
    expect((await app.as.viewer.ok('source.audit_get', { audit_id: half.audit_id })).audit).toMatchObject({
      state: 'stopped',
      stopped_reason: 'budget',
    });
  });

  test('a finding that was kept by its address goes on when the page is known', async () => {
    const site = await newSource();
    const url = 'https://pad.dev/later';
    const first = await audited(site.id, [finding('titles', url)]);
    const page = await buildSitePage(app.build, { org_id, product_id: pad, url });
    const second = await audited(site.id, [finding('titles', url)]);
    expect(second).toMatchObject({ opened: [], fixed: [] });
    expect(await app.find('audit_findings', first.opened[0] ?? '')).toMatchObject({
      page_id: page.id,
      template: null,
      audit_id: second.audit_id,
    });
  });

  test('is recorded from what the run stored, by the job that ends the run', async () => {
    const site = await newSource();
    const {
      result_reason: _,
      template: __,
      ...unread
    } = finding('robots', 'https://pad.dev/robots.txt', {
      result: 'could_not_check',
      what: 'It answered with the error 503.',
    });
    const findings = [finding('titles', 'https://pad.dev/run'), unread];
    const ended = await auditorRun(
      site.id,
      'search',
      { state: 'done' },
      { value: { findings }, values: { audit: { findings } }, recorded: [], partial: false },
    );
    const record = (runId: string) =>
      asSupervisor(app, pad, (call, machines) => recordAuditRun(call, machines, runId));
    const asTheJob = (runId: string) =>
      asSupervisor(app, pad, ({ caller: _caller, ...call }, machines) =>
        recordAuditRun(
          {
            ...call,
            caller: { kind: 'job', server: 'main', channel: null, orgId: org_id, jobKind: 'run.step' },
          },
          machines,
          runId,
        ),
      );
    const recorded = await asTheJob(ended.id);
    expect(recorded?.opened).toHaveLength(1);
    expect(await record(ended.id), 'a second run of the job').toMatchObject({ opened: [], fixed: [] });
    expect(await app.as.viewer.ok('source.audit_get', { source_id: site.id })).toMatchObject({
      audit: { run_id: ended.id, state: 'finished', counts: { fail: 1, could_not_check: 1 } },
      findings: [
        { check: 'titles', state: 'open' },
        { check: 'robots', state: null, result_reason: 'It answered with the error 503.' },
      ],
    });

    const failed = await auditorRun(site.id, 'search', {
      state: 'failed',
      state_reason: 'The site was down',
    });
    expect(await record(failed.id)).toMatchObject({ opened: [], fixed: [] });
    const partial = await auditorRun(
      site.id,
      'search',
      { state: 'done', partial: true },
      { value: { findings: [] }, recorded: [], partial: true },
    );
    expect((await record(partial.id))?.fixed, 'half an audit passes nothing').toEqual([]);
    expect((await app.find('audits', (await record(failed.id))?.audit_id ?? ''))?.stopped_reason).toBe(
      'The site was down',
    );
    expect((await app.find('audits', (await record(partial.id))?.audit_id ?? ''))?.stopped_reason).toMatch(
      /before its end/,
    );
    const running = await auditorRun(site.id, 'search', { state: 'running' });
    expect(await record(running.id)).toBeNull();
    const another = await buildRun(app.build, {
      org_id,
      product_id: pad,
      agent_type: 'learner',
      state: 'done',
    });
    expect(await record(another.id)).toBeNull();
  });

  test('goes on with the findings of the same address after it was removed and added again', async () => {
    const url = 'https://again.pad.dev';
    const site = await newSource({ url });
    const first = await audited(site.id, [finding('titles', url), finding('robots', url)]);
    const [titles = '', robots = ''] = first.opened;
    await app.as.member.ok('source.finding_update', {
      finding_id: robots,
      action: 'dismiss',
      reason: 'Meant so',
    });
    const open = (input: object = {}) =>
      app.as.viewer.ok('source.finding_list', { product_id: pad, states: ['open'], ...input });
    const idsOf = ({ items }: Awaited<ReturnType<typeof open>>) => items.map(({ id }) => id);
    expect(idsOf(await open())).toContain(titles);
    await app.as.member.ok('source.remove', { source_id: site.id });
    expect(idsOf(await open()), 'nothing can fix it now').not.toContain(titles);
    expect(idsOf(await open({ source_id: site.id }))).toEqual([titles]);

    const back = await app.as.member.ok('source.add', { product_id: pad, url });
    const second = await audited(back.id, [finding('titles', url), finding('robots', url)]);
    expect(second.opened, 'they are the same two').toEqual([]);
    expect(idsOf(await open())).toContain(titles);
    expect((await app.find('audit_findings', robots))?.state).toBe('dismissed');
    expect((await audited(back.id, [finding('robots', url)])).fixed).toEqual([titles]);
  });

  test('an audit of another engine or source leaves it alone, and a source has to be there', async () => {
    const site = await newSource();
    const first = await audited(site.id, [finding('titles', 'https://pad.dev/y')]);
    await audited(site.id, [], { engine: 'answers' });
    await audited((await newSource()).id, []);
    expect((await app.find('audit_findings', first.opened[0] ?? ''))?.state).toBe('open');
    await expect(audited(missing, [])).rejects.toMatchObject({ refusal: { reason: 'not_found' } });
  });
});

describe('source.audit_get', () => {
  test('gives the newest of a product, a source or an engine, with what one more would cost', async () => {
    const product = (await buildProduct(app.build, { org_id, key: 'fresh' })).id;
    const get = (input: object) => app.as.viewer.ok('source.audit_get', input);
    expect(await get({ product_id: product })).toEqual({
      audit: null,
      findings: [],
      findings_total: 0,
      estimate: { cost_micros: 2_500_000, from_audits: 0 },
      speed: [],
    });
    const site = await newSource({ product_id: product });
    const made = async (minutes: number, spent: number, engine = 'search', more = {}) => {
      const run = await buildRun(app.build, {
        org_id,
        product_id: product,
        state: 'done',
        spent_micros: spent,
      });
      const at = app.build.at(minutes * 60_000);
      const values = { source_id: site.id, engine, run_id: run.id, started_at: at, finished_at: at };
      return buildAudit(app.build, { org_id, product_id: product, ...values, ...more });
    };
    await made(1, 100_000);
    await made(2, 300_000);
    const newest = await made(3, 210_000);
    const answers = await made(4, 50_000, 'answers', { stopped_reason: 'budget', source_id: null });
    expect(await get({ product_id: product, engine: 'search' })).toMatchObject({
      audit: { id: newest.id, cost_micros: 210_000, state: 'finished', pages_read: null },
      estimate: { cost_micros: 210_000, from_audits: 3 },
    });
    expect((await get({ product_id: product })).audit?.id).toBe(answers.id);
    expect((await get({ source_id: site.id })).audit?.id).toBe(newest.id);
    expect((await get({ audit_id: answers.id })).estimate, 'one that stopped tells no price').toEqual({
      cost_micros: 2_500_000,
      from_audits: 0,
    });
  });

  test('has speed as visitors felt it beside the audit of a site, each measure against its bar', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const day = '2027-01-09';
    const felt = (measure: string, values: object, dimensions: object = { site: 'https://pad.example' }) =>
      buildMetricSnapshot(app.build, {
        org_id,
        product_id,
        metric_key: 'site.speed_field',
        source: 'crux',
        day,
        dimensions: { device: 'phone', measure, ...dimensions },
        ...values,
      });
    await felt('lcp', { value: 3_000, day: '2027-01-02' });
    await felt('lcp', { value: 2_100 });
    await felt('cls', { value: 0.19 });
    await felt('inp', { withheld: true });
    // One page of it is a finding of the audit, and not the speed of the site.
    await felt('lcp', { value: 9_000 }, { page: 'https://pad.example/slow' });
    const { speed } = await app.as.viewer.ok('source.audit_get', { product_id });
    const site = { site: 'https://pad.example', device: 'phone', last_day: day };
    expect(speed).toMatchObject([
      { ...site, measure: 'largest_paint', value: 2_100, good_up_to: 2_500, is_good: true },
      { site: 'https://pad.example', measure: 'interaction', value: null, is_good: null },
      { ...site, measure: 'layout_shift', value: 0.19, good_up_to: 0.1, is_good: false },
    ]);
    expect(speed[0]?.source).toBe('Chrome UX Report');
    expect((await app.as.viewer.ok('source.audit_get', { product_id, engine: 'oss' })).speed).toEqual([]);
  });

  test('refuses a call that names nothing, what is not there, and another product', async () => {
    expect(await app.as.viewer.refused('source.audit_get', {})).toMatchObject({ field: 'audit_id' });
    expect(await app.as.viewer.refused('source.audit_get', { audit_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const foreign = await buildAudit(app.build, { org_id, product_id: other });
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(await agent.refused('source.audit_get', { audit_id: foreign.id })).toMatchObject({
      reason: 'scope',
    });
  });
});

describe('source.finding_list', () => {
  test('lists by check, page, state, result, engine and source, in pages', async () => {
    const product = (await buildProduct(app.build, { org_id, key: 'findings' })).id;
    const of = { org_id, product_id: product };
    const site = await newSource({ product_id: product });
    const audit = await buildAudit(app.build, { ...of, source_id: site.id });
    const page = await buildSitePage(app.build, { ...of, title: 'The guide' });
    const task = await buildTask(app.build, of);
    const venue = await buildVenue(app.build);
    const pull = (pr_number: number, pr_state: string, minutes: number) =>
      buildPlacement(app.build, {
        ...of,
        venue_id: venue.id,
        task_id: task.id,
        route: 'pull_request',
        url: `https://github.com/codonic/pad/pull/${pr_number}`,
        pr_number,
        pr_state,
        posted_at: app.build.at(minutes * 60_000),
      });
    await pull(6, 'closed', -20);
    await pull(7, 'open', -10);
    const make = (minutes: number, values: object) =>
      buildAuditFinding(app.build, {
        ...of,
        audit_id: audit.id,
        created_at: app.build.at(minutes * 60_000),
        ...values,
      });
    const titles = await make(-5, {
      check: 'titles',
      page_id: page.id,
      state: 'task_queued',
      task_id: task.id,
      fix: 'pull_request',
      first_failed_at: app.build.at(-1000),
      evidence: json({ address: page.url, what: 'No title.', screenshot_file_id: null, passage: null }),
    });
    const robots = await make(-4, { check: 'robots', result: 'warn', engine: 'answers' });
    const fixed = await make(-3, {
      check: 'canonical',
      result: 'pass',
      state: 'fixed',
      first_failed_at: app.build.at(-1000),
    });
    const passed = await make(-2, { check: 'sitemap', result: 'pass' });

    const ids = async (input: object) =>
      (await app.as.viewer.ok('source.finding_list', { product_id: product, ...input })).items.map(
        ({ id }) => id,
      );
    expect(await ids({}), 'a check that never failed is no finding').toEqual([
      fixed.id,
      robots.id,
      titles.id,
    ]);
    expect(await ids({ checks: ['titles', 'sitemap'] })).toEqual([titles.id]);
    expect(await ids({ page_id: page.id })).toEqual([titles.id]);
    expect(await ids({ states: ['open'] })).toEqual([robots.id]);
    expect(await ids({ states: ['open', 'fixed'] })).toEqual([fixed.id, robots.id]);
    expect(await ids({ results: ['pass'] })).toEqual([passed.id, fixed.id]);
    expect(await ids({ engine: 'answers' })).toEqual([robots.id]);
    expect(await ids({ source_id: site.id })).toHaveLength(3);
    expect(await ids({ source_id: (await newSource({ product_id: product })).id })).toEqual([]);

    const first = await app.as.viewer.ok('source.finding_list', { product_id: product, limit: 2 });
    const second = await app.as.viewer.ok('source.finding_list', {
      product_id: product,
      limit: 2,
      cursor: first.next_cursor ?? '',
    });
    expect(second).toMatchObject({
      next_cursor: null,
      items: [
        {
          id: titles.id,
          state: 'task_queued',
          what: 'No title.',
          address: page.url,
          page: { id: page.id, title: 'The guide' },
          task_id: task.id,
          fix: 'pull_request',
          pull_request: { number: 7, state: 'open', url: 'https://github.com/codonic/pad/pull/7' },
          dismissed: null,
        },
      ],
    });
    for (const input of [{ product_id: missing }, { source_id: missing }, { page_id: missing }]) {
      expect(await app.as.viewer.refused('source.finding_list', input)).toMatchObject({
        reason: 'not_found',
      });
    }
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(await agent.refused('source.finding_list', { page_id: page.id })).toMatchObject({
      reason: 'scope',
    });
  });
});

describe('source.finding_update', () => {
  const made = async (values: object = {}) => {
    const audit = await buildAudit(app.build, { org_id, product_id: pad });
    return buildAuditFinding(app.build, { org_id, product_id: pad, audit_id: audit.id, ...values });
  };

  test('dismisses one with its reason, and opens it again', async () => {
    const row = await made({ state: 'task_queued', check: 'titles' });
    const reason = 'We want this title';
    const input = { finding_id: row.id, action: 'dismiss' as const, reason };
    expect(await app.as.member.ok('source.finding_update', input)).toMatchObject({
      state: 'dismissed',
      dismissed: { by: { name: 'Lin Wei' }, at: app.clock.now().toISOString(), reason },
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'source.finding_update',
      record_kind: 'audit_finding',
      record_id: row.id,
      membership_id: people.lin.membershipId,
    });
    expect((await app.audit('source.finding_update')).at(-1)).toMatchObject({
      reason,
      record_name: 'titles',
    });
    expect(await app.as.member.refused('source.finding_update', input)).toMatchObject({ reason: 'state' });

    const again = { ...input, action: 'reopen' as const, reason: 'It was an error' };
    expect(await app.as.member.ok('source.finding_update', again)).toMatchObject({
      state: 'open',
      dismissed: null,
    });
    expect(await app.find('audit_findings', row.id)).toMatchObject({
      dismissed_reason: null,
      dismissed_at: null,
      dismissed_by: null,
    });
    expect(await app.as.member.refused('source.finding_update', again)).toMatchObject({ reason: 'state' });
  });

  test('opens none again that the last audit passed', async () => {
    const values = { state: 'dismissed', dismissed_reason: 'Meant so', dismissed_at: app.build.at() };
    const reopen = async (more: object) => ({
      finding_id: (await made({ ...values, first_failed_at: app.build.at(), ...more })).id,
      action: 'reopen' as const,
      reason: 'It was an error',
    });
    for (const result of ['pass', 'not_applicable']) {
      expect(await app.as.member.refused('source.finding_update', await reopen({ result }))).toMatchObject({
        reason: 'state',
        next: { text: expect.stringContaining('passed it') },
      });
    }
    expect(
      await app.as.member.ok('source.finding_update', await reopen({ result: 'could_not_check' })),
    ).toMatchObject({ state: 'open' });
  });

  test('refuses one that is fixed or never failed, no reason, and one that is not there', async () => {
    const refused = (finding_id: string, reason = 'Because of this') =>
      app.as.member.refused('source.finding_update', { finding_id, action: 'dismiss', reason });
    const fixed = await made({ state: 'fixed', result: 'pass', first_failed_at: app.build.at() });
    expect(await refused(fixed.id)).toMatchObject({ reason: 'state' });
    expect(await refused((await made({ result: 'pass' })).id)).toMatchObject({ reason: 'state' });
    expect(await refused((await made()).id, ' ')).toMatchObject({ reason: 'invalid', field: 'reason' });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
  });
});
