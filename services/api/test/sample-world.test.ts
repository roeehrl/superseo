/**
 * The sample organizations of `@superseo/testing/world/sample`, looked at through every READ of both servers: no
 * READ fails on them, every list of a customer's work has something in it, and a second run changes nothing.
 */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { unwrapped } from '@superseo/api-contract/ops';
import type { AdminOperationName, MainOperationName } from '@superseo/api-contract/registry';
import { prepareQueue } from '@superseo/db/queue';
import { fixedId } from '@superseo/testing';
import { sampleFiles, sampleIds, seedSample, seedSampleJobs } from '@superseo/testing/world/sample';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { LoadedRoute } from '../src/pipeline/routes.ts';

type Input = Record<string, unknown>;
type Outcome = { status: string; data?: unknown; refusal?: { reason: string; message: string } };
type Call = (operation: string, input: Input) => Promise<Outcome>;

let app: TestApp;
let pool: pg.Pool;
let wroteAgain = true;
let before = '';
let after = '';

/** What every table holds, as one text: the count of its rows and the sum of what they say. */
async function contents(): Promise<string> {
  return app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const { rows } = await sql<{ name: string }>`
      select c.relname as name from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition order by 1`.execute(
      trx,
    );
    const lines: string[] = [];
    for (const { name } of rows) {
      const { rows: found } = await sql<{ held: string }>`
        select count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) as held
        from ${sql.table(name)} t`.execute(trx);
      lines.push(`${name} ${found[0]?.held}`);
    }
    return lines.join('\n');
  });
}

/** The first row of a table, of Codonic where the table is a customer's. */
async function first(table: string, where = 'true', column = 'id'): Promise<string> {
  return app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const { rows } = await sql<{ found: string }>`
      select ${sql.ref(column)}::text as found from ${sql.table(table)}
      where ${sql.raw(where)} order by 1 limit 1`.execute(trx);
    const [row] = rows;
    if (row === undefined) throw new Error(`${table} holds no such row`);
    return row.found;
  });
}
const ours = `org_id = '${codonic.id}'`;

beforeAll(async () => {
  app = await createTestApp();
  for (const file of sampleFiles) await app.fakes.files.files.put(file);
  await seedSample(app.owner, app.clock);
  before = await contents();
  wroteAgain = await seedSample(app.owner, app.clock);
  after = await contents();
  pool = new pg.Pool({ connectionString: app.database.url, max: 1 });
  pool.on('error', () => undefined);
  await prepareQueue(pool);
  await seedSampleJobs(pool, app.clock);
}, 180_000);
afterAll(async () => {
  await pool?.end();
  await app?.close();
});

const lastEvent = async () =>
  Number(
    await first('events', `${ours} and number = (select max(number) from events where ${ours})`, 'number'),
  );

const { mrfix, pad, hopsesh } = sampleIds.products;

/** What a READ of one record, or one with a field that it has to have, is asked. */
const asked: Partial<Record<MainOperationName, () => Input | Promise<Input>>> = {
  'account.get': () => ({ account_id: sampleIds.accounts.google_play_codonic }),
  'agent.get': () => ({ agent_id: sampleIds.agents.mrfix }),
  'approval.get': () => ({ approval_id: sampleIds.approvals.linkedin_post }),
  'asset.capture_plan_get': () => ({ product_id: pad }),
  'asset.get': async () => ({ asset_id: await first('assets', ours) }),
  'asset.list': () => ({ product_id: pad }),
  'audience.get': () => ({ audience_id: sampleIds.audiences.small_studios }),
  'browser.recording_get': () => ({ recording_id: sampleIds.recordings.console_read }),
  'browser.session_get': () => ({ session_id: sampleIds.sessions.console_read }),
  'campaign.get': () => ({ campaign_id: sampleIds.campaigns.small_studios }),
  'chat.thread_get': () => ({ thread_id: sampleIds.threads.clash_dispute }),
  'connection.get': () => ({ connection_id: sampleIds.connections.github }),
  'draft.check': () => ({
    draft_id: sampleIds.drafts.linkedin_post,
    body: 'I make MrFix. It reads PDF sheets.',
  }),
  'draft.get': () => ({ draft_id: sampleIds.drafts.linkedin_post }),
  'event.list': async () => ({ after: (await lastEvent()) - 10 }),
  'file.get': () => ({ file_id: sampleIds.files.export }),
  'insight.get': () => ({ insight_id: sampleIds.insights.answers_up }),
  'instruction.get': () => ({ agent_type: 'drafter', product_id: mrfix }),
  'instruction.version_list': () => ({ instruction_id: sampleIds.instructions.mrfix }),
  'knowledge.get': () => ({ knowledge_item_id: sampleIds.knowledge.checkable_facts }),
  'knowledge.used_by': () => ({ knowledge_item_id: sampleIds.knowledge.checkable_facts }),
  'lead.get': () => ({ lead_id: sampleIds.leads.vindfang }),
  'lesson.get': () => ({ lesson_id: sampleIds.lessons.weekday_notes }),
  'lesson.shared_get': () => ({ lesson_id: sampleIds.lessons.weekday_notes }),
  'link.get': () => ({ link_id: sampleIds.links.guide_linkedin }),
  'mcp.operation_get': () => ({ name: 'fact.list' }),
  'metric.get': () => ({ metric: 'search.clicks', product_id: mrfix }),
  'metric.lineage': () => ({ metric: 'search.clicks', product_id: mrfix }),
  'metric.query_group_list': () => ({ product_id: mrfix }),
  'metric.search_report': () => ({ product_id: mrfix }),
  'org.query_run': () => ({ sql: 'select count(*) as n from placements' }),
  'org.search': () => ({ words: 'studio' }),
  'outreach.mailbox_get': () => ({ mailbox_id: sampleIds.mailboxes.dana_reach }),
  'outreach.sequence_get': () => ({ sequence_id: sampleIds.sequences.nordic }),
  'outreach.sequence_preview': () => ({ sequence_id: sampleIds.sequences.nordic }),
  'placement.get': () => ({ placement_id: sampleIds.placements.bluesky_thread }),
  'plan.get': () => ({ product_id: mrfix }),
  'plan.item_get': () => ({ item_id: sampleIds.planItems.clash_page }),
  'plan.version_list': () => ({ product_id: mrfix }),
  'product.diagram_get': () => ({ product_id: mrfix }),
  'product.get': () => ({ product_id: mrfix }),
  'product.profile_get': () => ({ product_id: mrfix }),
  'revision.get': () => ({ revision_id: sampleIds.revisions.move_effort }),
  'run.get': () => ({ run_id: sampleIds.runs.answers_moved }),
  'run.step_get': () => ({ run_id: sampleIds.runs.answers_moved, seq: 1 }),
  'runner.get': () => ({ runner_id: sampleIds.runners.office }),
  'sample.estimate': () => ({ product_id: mrfix }),
  'sample.get': async () => ({ sample_id: await first('samples', ours) }),
  'sample.named_list': () => ({ product_id: mrfix }),
  'sample.prompt_get': async () => ({ prompt_id: await first('prompts', ours) }),
  'sample.round_get': async () => ({ round_id: await first('sample_rounds', ours) }),
  'sample.schedule_get': () => ({ product_id: mrfix }),
  'sample.set_get': () => ({ product_id: mrfix }),
  'sample.source_export': () => ({ product_id: mrfix }),
  'sample.source_get': async () => ({ source_id: await first('cited_sources', ours) }),
  'sample.source_list': () => ({ product_id: mrfix }),
  'source.audit_get': () => ({ product_id: mrfix }),
  'source.pull_request_get': async () => ({
    placement_id: await first('placements', `${ours} and route = 'pull_request'`),
  }),
  'source.page_get': async () => ({ page_id: await first('site_pages', ours) }),
  'source.page_list': () => ({ product_id: mrfix }),
  'source.trial_get': async () => ({ trial_id: await first('agent_trials', ours) }),
  'standing.get': () => ({ standing_approval_id: sampleIds.standing.hopsesh_bluesky }),
  'standing.preview': () => ({ standing_approval_id: sampleIds.standing.hopsesh_bluesky }),
  'standing.release_list': () => ({ standing_approval_id: sampleIds.standing.hopsesh_bluesky }),
  'store.experiment_get': () => ({ experiment_id: sampleIds.storeExperiments.short_description }),
  'store.experiment_list': () => ({ product_id: pad }),
  'store.keyword_list': () => ({ product_id: pad }),
  'store.listing_get': () => ({ product_id: pad, store: 'google_play' }),
  'store.listing_history': () => ({ product_id: pad, store: 'google_play' }),
  'store.review_list': () => ({ product_id: pad }),
  'suppression.check': () => ({ address: 'someone@studio.example' }),
  'task.get': () => ({ task_id: sampleIds.tasks.linkedin_post }),
  'thread.get': () => ({ thread_id: sampleIds.mailThreads.vindfang }),
  'venue.get': async () => ({ venue_id: await first('venues', "network = 'bluesky'") }),
  'venue.listen_get': async () => ({
    product_id: hopsesh,
    venue_id: await first('listening_queries', ours, 'venue_id'),
  }),
  'venue.opportunity_get': async () => ({ opportunity_id: await first('opportunities', ours) }),
};

const askedOfStaff: Partial<Record<AdminOperationName, () => Input | Promise<Input>>> = {
  'abuse.get': () => ({ org_id: codonic.id }),
  'approval.get': async () => ({ approval_id: await first('platform_approvals') }),
  'connector.get': async () => ({ connector_id: await first('provider_apps') }),
  'customer.get': () => ({ org_id: codonic.id }),
  'evaluation.get': () => ({ task: 'drafter.write' }),
  'evaluation.run_get': () => ({ eval_run_id: fixedId('eval_run', 'drafter candidate') }),
  'instruction.get': () => ({ layer: 'base.drafter' }),
  'job.get': async () => {
    const { items } = await app.staff.owner.ok('job.list', {});
    return { job_id: items[0]?.id, org_id: items[0]?.org_id };
  },
  'knowledge.get': () => ({ knowledge_item_id: sampleIds.knowledge.checkable_facts }),
  'knowledge.history': () => ({ knowledge_item_id: sampleIds.knowledge.checkable_facts }),
  'level.get': () => ({ org_id: codonic.id }),
  'mcp.operation_get': () => ({ name: 'switch.list' }),
  'model.shadow_get': () => ({ task: 'drafter.write' }),
  'model.route_get': () => ({ task: 'drafter.write' }),
  'playbook.get': () => ({ product_type: 'business_platform' }),
  'provider.get': () => ({ provider: 'anthropic' }),
  'release.get': async () => ({ release_id: await first('releases') }),
  'review.get': () => ({ proposal_id: sampleIds.proposals.reddit_api_closes }),
  'runner.get': () => ({ runner_id: sampleIds.runners.office, org_id: codonic.id }),
  'venue.get': async () => ({ venue_id: await first('venues', "network = 'bluesky'") }),
};

/** What no row can answer: a page of the outside, or a browser that a runner works at this moment. */
const reachesOutside = new Set<string>([
  'browser.fetch',
  'browser.frame_get',
  'browser.read',
  'browser.search',
  'product.links_check',
  'source.read',
  'venue.search',
]);

const readsOf = async (server: 'main' | 'admin'): Promise<readonly LoadedRoute[]> =>
  (await app[server].api.routes.loadAll()).filter(
    ({ entry }) => entry.effect === 'READ' && !reachesOutside.has(entry.name),
  );

/** The fields of an input, and whether it takes nothing as an answer. */
const fieldsOf = (route: LoadedRoute): readonly string[] =>
  'input' in route.contract
    ? Object.keys((unwrapped(route.contract.input) as { shape?: object }).shape ?? {})
    : [];

/** Every input that a READ is asked with: nothing, a page of one, each product, and its record. */
async function inputsOf(
  route: LoadedRoute,
  given: (() => Input | Promise<Input>) | undefined,
  products: readonly string[],
): Promise<readonly Input[]> {
  const fields = fieldsOf(route);
  const base = given === undefined ? {} : await given();
  const isOfProduct = given === undefined || (Object.keys(base).length === 1 && 'product_id' in base);
  return [
    base,
    ...(fields.includes('limit') ? [{ ...base, limit: 1 }] : []),
    ...(fields.includes('product_id') && isOfProduct
      ? products.map((product_id) => ({ ...base, product_id }))
      : []),
  ];
}

/** Asks all of it, and gives one line for each answer that is a fault or a refusal. */
async function wrongOf(
  routes: readonly LoadedRoute[],
  given: Readonly<Record<string, (() => Input | Promise<Input>) | undefined>>,
  products: readonly string[],
  call: Call,
  mayRefuse: (operation: string, reason: string, input: Input) => boolean,
): Promise<string[]> {
  const wrong: string[] = [];
  for (const route of routes) {
    const { name } = route.entry;
    for (const input of await inputsOf(route, given[name], products)) {
      const line = `${name} ${JSON.stringify(input)}`;
      try {
        const answer = await call(name, input);
        if (answer.status === 'ok') continue;
        const reason = answer.refusal?.reason ?? answer.status;
        if (!mayRefuse(name, reason, input))
          wrong.push(`${line}: ${reason}: ${JSON.stringify(answer.refusal)}`);
      } catch (error) {
        wrong.push(`${line}: FAULT ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return wrong;
}

test('a second run changes nothing', () => {
  expect(wroteAgain).toBe(false);
  expect(after).toBe(before);
});

describe('every READ answers', () => {
  test('to the owner of Codonic', { timeout: 300_000 }, async () => {
    const wrong = await wrongOf(
      await readsOf('main'),
      asked,
      [mrfix, pad, hopsesh, sampleIds.products.tabkeeper],
      app.as.owner.call as unknown as Call,
      // No browser is open, and an archived product is worked no more.
      (operation, reason, { product_id }) =>
        (operation === 'gui.view_state_get' && reason === 'state') ||
        (product_id === sampleIds.products.tabkeeper && ['not_found', 'state'].includes(reason)),
    );
    expect(wrong).toEqual([]);
  });

  test('to the owner of Tidewater, who reaches no record of Codonic', { timeout: 300_000 }, async () => {
    const wrong = await wrongOf(
      await readsOf('main'),
      asked,
      [sampleIds.products.driftlog],
      app.other.call as unknown as Call,
      (operation, reason) =>
        reason === 'not_found' || (operation === 'gui.view_state_get' && reason === 'state'),
    );
    expect(wrong).toEqual([]);
  });

  test('to the owner of the platform', { timeout: 300_000 }, async () => {
    const wrong = await wrongOf(
      await readsOf('admin'),
      askedOfStaff,
      [],
      app.staff.owner.call as unknown as Call,
      (operation, reason) => operation === 'gui.view_state_get' && reason === 'state',
    );
    expect(wrong).toEqual([]);
  });
});

describe('every table of the work has rows', () => {
  /** Kept by the program alone: the keys that seal secrets, and the answers that it holds back for a day. */
  // `platform_settings` has what the rulebook of `services/db/seed` writes, which a test database goes without.
  const empty = ['idempotency_keys', 'org_keys', 'platform_settings', 'provider_keys'];
  test('but those that the program keeps for itself', () => {
    const none = before.split('\n').flatMap((line) => (/^(\S+) 0 /.exec(line)?.[1] ?? []) as string[]);
    expect(none).toEqual(empty);
  });
});

/** What a list calls its items. */
const itemsOf = (data: unknown): readonly unknown[] => {
  if (Array.isArray(data)) return data;
  const held = data as Record<string, unknown>;
  return (
    Array.isArray(held.items) ? held.items : (Object.values(held).find(Array.isArray) ?? [])
  ) as unknown[];
};

/**
 * What another program says at this moment: a worker that lives, a page that somebody has open, and the invoices
 * of the payment provider, which the plan `internal` has none of.
 */
const isLive = new Set(['worker.list', 'gui.view_list', 'billing.invoice_list']);

describe('every list has something in it', () => {
  test('for Codonic', { timeout: 300_000 }, async () => {
    const call = app.as.owner.call as unknown as Call;
    const none: string[] = [];
    for (const route of await readsOf('main')) {
      const { name } = route.entry;
      if (!/list$/.test(name) || isLive.has(name)) continue;
      const answer = await call(name, (await asked[name as MainOperationName]?.()) ?? {});
      if (itemsOf(answer.data).length === 0) none.push(name);
    }
    expect(none).toEqual([]);
  });

  test('for the team of the platform', { timeout: 300_000 }, async () => {
    const call = app.staff.owner.call as unknown as Call;
    const none: string[] = [];
    for (const route of await readsOf('admin')) {
      const { name } = route.entry;
      if (!/list$/.test(name) || isLive.has(name)) continue;
      const answer = await call(name, {});
      if (itemsOf(answer.data).length === 0) none.push(name);
    }
    expect(none).toEqual([]);
  });
});
