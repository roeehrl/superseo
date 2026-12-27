/**
 * Each tool over the real routes of everything it uses. A test runs from the day on which the last of its
 * operations is built, and until then it is listed as skipped, with no change here.
 */
import { codonic, people, staff } from '@superseo/api/testing';
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import type { Server } from '@superseo/api-contract/ops';
import { prepareQueue } from '@superseo/db/queue';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildAgent } from '@superseo/testing/builders/knowledge_agents';
import { buildFact, buildNeverSay, buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { type Agent, builtOf, createMcpTest, type McpTest, toolWaitsFor, waitsFor } from './app.ts';

let mcp: McpTest;
let dana: Agent;
let ravi: Agent;
let owner: Agent;
let product: string;
let venue: string;
beforeAll(async () => {
  mcp = await createMcpTest();
  product = (await buildProduct(mcp.app.build, { org_id: codonic.id, key: 'pad' })).id;
  venue = (await buildVenue(mcp.app.build)).id;
  await buildAgent(mcp.app.build, { org_id: codonic.id, kind: 'orchestrator' });
  const pool = new pg.Pool({ connectionString: mcp.app.database.url, max: 1 });
  await prepareQueue(pool);
  await pool.end();
  dana = mcp.agent();
  ravi = mcp.agent('administer', people.ravi.identityId);
  owner = mcp.agent('administer', staff.owner.identityId, 'admin');
});
afterAll(() => mcp.close());
beforeEach(() => mcp.app.fakes.rates.stopUntil(null));

/** What the tests of this file still wait for. */
const skipped: Record<Server, string[]> = { main: [], admin: [] };

/** A test of tools that waits for what they run, and for the operations it calls beside them. */
function over(
  tools: readonly string[],
  name: string,
  work: () => Promise<void>,
  { server = 'main' as Server, beside = [] as string[] } = {},
) {
  const waiting = [...toolWaitsFor(server, ...tools), ...waitsFor(server, ...beside)];
  if (waiting.length > 0) skipped[server].push(...waiting);
  test.skipIf(waiting.length > 0)(name, work);
}

const good = (told: { isError: boolean; answer: { data?: { missing?: unknown } } }) => {
  expect(told.answer).toMatchObject({ status: 'ok' });
  expect(told.answer.data?.missing).toBeUndefined();
};

const buildRun = () =>
  mcp.app.build.row('runs', {
    org_id: codonic.id,
    agent_type: 'learner',
    product_id: product,
    trigger: 'event',
    state: 'running',
    budget_micros: 1_000_000,
    max_steps: 40,
  });

const text = { body: 'Pad opens a large file fast.', title: 'Pad' };
const newDraft = () =>
  dana.use('draft_save', { product_id: product, venue_id: venue, ...text, save_with_problems: true });

/** What the job `draft.run_checks` does with a text that has nothing wrong. */
const passes = (draftId: string, versionId: string) =>
  mcp.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await trx.deleteFrom('guardrail_checks').where('draft_version_id', '=', versionId).execute();
    for (const { key } of guardrailChecks) {
      const about = { org_id: codonic.id, product_id: product, draft_version_id: versionId };
      await trx
        .insertInto('guardrail_checks')
        .values({ ...about, check_key: key, result: 'pass' })
        .execute();
    }
    await trx
      .updateTable('draft_versions')
      .set({ check_state: 'passed' })
      .where('id', '=', versionId)
      .execute();
    await trx.updateTable('drafts').set({ state: 'ready' }).where('id', '=', draftId).execute();
  });

over(['overview'], 'superseo_overview reads the whole organization, and nothing of another', async () => {
  const told = await dana.use('overview');
  good(told);
  expect(JSON.stringify(told.answer.data.organization)).toContain('Codonic');
  expect(told.answer.data.runs_alone).toBeDefined();
  const other = await ravi.use('overview');
  good(other);
  expect(JSON.stringify(other.raw)).not.toContain('Codonic');
});

over(['queue'], 'superseo_queue returns a list, and one task by its id', async () => {
  good(await dana.use('queue'));
  const task = { task_id: '00000000-0000-4000-8000-000000000001' };
  expect((await dana.use('queue', task)).answer.refusal.reason).toBe('not_found');
});

over(['product_register'], 'superseo_product_register registers it and starts its run', async () => {
  const told = await dana.use('product_register', {
    name: 'MrFix',
    links: ['https://mrfix.example', 'https://github.com/codonic/mrfix'],
  });
  good(told);
  expect(told.answer.data.links_added).toHaveLength(1);
  const rows = await mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('products').select('name').where('org_id', '=', codonic.id).execute(),
  );
  expect(rows.map(({ name }) => name)).toContain('MrFix');
});

over(['guide'], 'superseo_guide holds the facts and what must never be said', async () => {
  await buildFact(mcp.app.build, {
    org_id: codonic.id,
    product_id: product,
    state: 'confirmed',
    statement: 'Pad is free for one person.',
  });
  await buildNeverSay(mcp.app.build, { org_id: codonic.id });
  const told = await dana.use('guide', { product_id: product, venue_id: venue, words: 'free' });
  good(told);
  expect(JSON.stringify(told.answer.data.facts)).toContain('Pad is free for one person.');
  expect((await ravi.use('guide', { product_id: product })).answer.data?.facts?.items ?? []).toEqual([]);
});

over(['draft_save'], 'superseo_draft_save checks without saving, and saves', async () => {
  const count = async () =>
    (
      await mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('draft_versions').select('id').where('org_id', '=', codonic.id).execute(),
      )
    ).length;
  const before = await count();
  const dry = await dana.use('draft_save', { product_id: product, venue_id: venue, ...text, dry_run: true });
  expect(dry.answer.data).toMatchObject({ saved: false });
  expect(await count()).toBe(before);
  expect((await newDraft()).answer.data).toMatchObject({ saved: true });
  expect(await count()).toBe(before + 1);
});

over(['draft_save', 'release_request'], "an agent's own text waits for a person", async () => {
  const place = await buildVenue(mcp.app.build, {
    post_route: 'api',
    verify_state: 'verified',
    text_tier: 'draft_ok',
  });
  const account = await buildAccount(mcp.app.build, {
    org_id: codonic.id,
    venue_id: place.id,
    connection_id: (await buildConnection(mcp.app.build, { org_id: codonic.id })).id,
  });
  const saved = await dana.use('draft_save', {
    product_id: product,
    venue_id: place.id,
    body: 'One file holds the whole document.',
    save_with_problems: true,
  });
  const { id: draft_id, version_id } = saved.answer.data.draft;
  await passes(draft_id, version_id);
  const input = { what: 'draft', draft_version_id: version_id, account_id: account.id };
  const asked = await dana.use('release_request', input);
  expect(asked.answer.status).toBe('pending_approval');
  expect((await ravi.use('release_request', input)).answer.refusal.reason).toBe('not_found');
});

over(['placement_record'], 'superseo_placement_record keeps the address of a post', async () => {
  const told = await dana.use('placement_record', {
    product_id: product,
    venue_id: venue,
    url: 'https://news.example/item/1',
  });
  good(told);
});

over(['ask'], 'superseo_ask sends the message and says which run answers', async () => {
  const told = await dana.use('ask', { message: 'What is next?', seconds: 0 });
  good(told);
  expect(told.answer.data).toMatchObject({ settled: false, run_id: expect.any(String) });
});

over(['trace'], 'superseo_trace reads a run of the organization alone', async () => {
  const { id } = await buildRun();
  good(await dana.use('trace', { run_id: id }));
  expect((await ravi.use('trace', { run_id: id })).answer.refusal.reason).toBe('not_found');
});

over(['wait'], 'superseo_wait follows nothing of another organization', async () => {
  const { id } = await buildRun();
  for (const kind of ['run', 'approval', 'standing', 'handoff', 'job']) {
    expect((await ravi.use('wait', { kind, id, seconds: 0 })).answer.refusal.reason, kind).toBe('not_found');
  }
});

over(['file'], 'superseo_file gives a link for a few minutes', async () => {
  const file = await mcp.app.build.row('files', {
    org_id: codonic.id,
    kind: 'export',
    state: 'ready',
    name: 'facts.csv',
    r2_key: `org/${codonic.id}/exports/facts.csv`,
    content_type: 'text/csv',
    size_bytes: 9,
    ready_at: mcp.app.clock.now(),
  });
  const told = await dana.use('file', { file_id: file.id });
  good(told);
  expect(JSON.stringify(told.answer.data)).toContain('https://');
  expect((await ravi.use('file', { file_id: file.id })).answer.refusal.reason).toBe('not_found');
});

for (const server of ['main', 'admin'] as const) {
  const agent = () => (server === 'main' ? dana : owner);

  over(
    ['operations'],
    `the catalog of the ${server} server gives the exact schema`,
    async () => {
      const name = 'approval.list';
      const told = await agent().use('operations', { operation: name });
      good(told);
      expect(told.answer.data.name).toBe(name);
      good(await agent().use('operations', { group: 'approval' }));
    },
    { server },
  );

  over(
    ['gui', 'gui_show', 'gui_state', 'gui_mark', 'open_gui'],
    `without an open page nothing is shown, and that is no failure: ${server}`,
    async () => {
      const screen = server === 'main' ? 'Main' : 'AdminOperations';
      good(await agent().use('gui'));
      for (const [tool, input] of [
        ['gui_show', { screen }],
        ['gui_mark', { clear: true }],
      ] as const) {
        const told = await agent().use(tool, input);
        expect([told.isError, told.answer.data.shown], tool).toEqual([false, false]);
      }
      expect((await agent().use('open_gui', { screen })).answer.data.link).toMatch(/^https:/);
    },
    { server },
  );
}

over(
  ['overview'],
  'superseoadmin_overview reads the platform',
  async () => good(await owner.use('overview')),
  { server: 'admin' },
);

over(
  ['wait'],
  'superseoadmin_wait finds no request that is not there',
  async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect((await owner.use('wait', { kind: 'approval', id, seconds: 0 })).answer.refusal.reason).toBe(
      'not_found',
    );
  },
  { server: 'admin' },
);

test("superseoadmin_file gives the platform's own export, and no file of a customer", async () => {
  const row = (org_id: string | null, r2_key: string) =>
    mcp.app.build.row('files', {
      org_id,
      kind: 'export',
      state: 'ready',
      name: 'audit.csv',
      r2_key,
      content_type: 'text/csv',
      size_bytes: 9,
      ready_at: mcp.app.clock.now(),
    });
  const own = await row(null, 'platform/exports/audit.csv');
  const customers = await row(codonic.id, `org/${codonic.id}/exports/audit.csv`);
  const told = await owner.use('file', { file_id: own.id });
  expect(told.answer.data).toMatchObject({ name: 'audit.csv', link: expect.stringContaining('https://') });
  expect((await owner.use('file', { file_id: customers.id })).answer.refusal.reason).toBe('not_found');
});

test('no test is skipped for an operation that is built', async () => {
  for (const server of ['main', 'admin'] as const) {
    expect(await builtOf(mcp.app, server, skipped[server]), server).toEqual([]);
  }
});
