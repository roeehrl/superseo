/** Runs of the Listener that end without a score: chapter 13 section 5.1, chapter 22 section 8. */
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { jobCall } from '../src/api.ts';
import { createWorld, day, hour, minute, org_id, type World } from './listening/world.ts';

vi.setConfig({ testTimeout: 60_000 });

let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 120_000);
afterAll(() => world?.close());
beforeEach(() => world.reset());

let last = 0;
const words = 'I need an app that works offline.';
const question = (values: object = {}) => {
  last += 1;
  return world.conversation(world.hn.id, {
    url: `https://news.ycombinator.com/item?id=${7000 + last}`,
    conversation_key: `hacker_news:${7000 + last}`,
    title: 'A notes app?',
    extract: words,
    posted_at: world.ago(hour),
    stale_at: new Date(world.now().getTime() + 5 * day),
    created_at: world.now(),
    ...values,
  });
};
const run = (id: string) => world.run('listen.conversation', { opportunity_id: id });
const read = (id: string) => world.one('opportunities', id);
/** The events of the runs that ended reach the consumer, and what it queues has its time. */
async function settle(rounds = 1) {
  for (let n = 0; n < rounds; n += 1) {
    await world.tick();
    await world.work();
    world.app.clock.advance(11 * minute);
    await world.work();
  }
}
const good = { fit: 0.4, quote: 'works offline' };

/** How often the Listener is asked before a run whose answers have no form fails. */
async function asksOfOneFailure(): Promise<number> {
  const { id } = await question();
  const script = world.script({}, Number.POSITIVE_INFINITY);
  await run(id);
  await world.work();
  const runs = await world.runs();
  expect(runs.map(({ state, source_kind }) => [state, source_kind])).toEqual([
    ['failed', null],
    ['failed', 'retry'],
  ]);
  await world.reset();
  return script.asks() / 2;
}

test('The second try of a run that failed brings the scores of its batch', async () => {
  const asks = await asksOfOneFailure();
  const { id } = await question();
  world.script({ [id]: good }, asks);
  await run(id);
  await settle();
  const runs = await world.runs();
  expect(runs.map(({ state, source_kind }) => [state, source_kind])).toEqual([
    ['failed', null],
    ['done', 'retry'],
  ]);
  expect(await read(id)).toMatchObject({ fit: '0.40', kind: 'question', scored_run_id: runs[1]?.id });
  expect(await world.eventsOf(id)).toEqual(['opportunity.found']);
});

test('After two failures the batch goes to one other run, together', async () => {
  const asks = await asksOfOneFailure();
  const [one, two] = [await question(), await question()];
  world.script({ [one.id]: good, [two.id]: good }, 2 * asks);
  await run(one.id);
  await settle(2);
  expect((await world.runs()).map(({ state }) => state)).toEqual(['failed', 'failed', 'done']);
  expect(await read(one.id)).toMatchObject({ fit: '0.40' });
  expect(await read(two.id)).toMatchObject({ fit: '0.40' });
});

test('A person who tries the last run again gets its scores', async () => {
  const { id } = await question();
  world.script({}, Number.POSITIVE_INFINITY);
  await run(id);
  await settle(5);
  const failed = await world.runs();
  // Three were started, and each was tried twice.
  expect(failed).toHaveLength(6);
  const left = await read(id);
  expect(left).toMatchObject({ state: 'new', fit: null });
  expect(left.risks).toContainEqual({
    risk: 'The Listener could not score it, so a person decides.',
    is_blocking: false,
  });
  world.script({ [id]: good });
  await world.app.as.owner.ok('run.retry', { run_id: String(failed.at(-1)?.id) });
  const step = world.app.fakes.jobs.of('run.step').at(-1);
  await world.worker.add('run.step', step?.payload ?? {});
  await world.work();
  await world.worker.add('event.dispatch');
  await world.work();
  expect(await read(id)).toMatchObject({ fit: '0.40' });
});

test('A run that somebody stopped, or whose budget ended, leaves nothing behind for good', async () => {
  for (const state of ['stopped', 'stopped_budget'] as const) {
    const { id } = await question();
    const ended = await buildRun(world.app.build, {
      org_id,
      product_id: world.pad.id,
      agent_type: 'listener',
      state,
    });
    await world.app.build.row('run_content', {
      org_id,
      run_id: ended.id,
      direction: 'input',
      kind: 'job',
      content: JSON.stringify({ request: { brief: { candidates: [{ opportunity_id: id }] } } }),
    } as never);
    await world.query(sql`update opportunities set scored_run_id = ${ended.id} where id = ${id}`);
    const { api } = world.app.main;
    await api.database.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      jobCall({
        trx,
        jobKind: 'run.step',
        orgId: org_id,
        clock: world.app.clock,
        ids: api.ids,
        jobs: api.ports.jobs,
      }).emit({ name: `run.${state}`, record: { kind: 'run', id: ended.id }, product_id: world.pad.id }),
    );
    await world.worker.add('event.dispatch');
    await world.work();
    expect(await read(id)).toMatchObject({ scored_run_id: null });
    world.script({ [id]: good });
    world.app.clock.advance(11 * minute);
    await world.work();
    await world.tick();
    await world.work();
    expect(await read(id)).toMatchObject({ fit: '0.40' });
  }
});

test('A conversation that a run left out is scored by the next, and after three it says so', async () => {
  const [kept, left] = [await question(), await question()];
  world.script({ [kept.id]: good, [left.id]: { fit: 0.4, quote: 'nobody wrote these words' } });
  await run(kept.id);
  await settle(1);
  expect(await read(kept.id)).toMatchObject({ fit: '0.40' });
  expect(await read(left.id)).toMatchObject({ fit: null });
  await settle(4);
  expect(await world.runs()).toHaveLength(3);
  const row = await read(left.id);
  expect(row).toMatchObject({ state: 'new', fit: null });
  expect(row.risks).toHaveLength(1);
  expect(await world.eventsOf(left.id)).toEqual([]);
});

test('opportunity.dismissed proposes a decision and wakes supervisor at 3 dismissals, and only records own-run eval cases', async () => {
  const { buildListeningQuery } = await import('@superseo/testing/builders/venue');
  const { buildPlan } = await import('@superseo/testing/builders/plans');
  const listeningQuery = await buildListeningQuery(world.app.build, {
    org_id,
    product_id: world.pad.id,
    venue_id: world.hn.id,
  });
  await buildPlan(world.app.build, { org_id, product_id: world.pad.id });
  const listenerRun = await buildRun(world.app.build, {
    org_id,
    product_id: world.pad.id,
    agent_type: 'listener',
    state: 'done',
  });
  await world.query(sql`delete from evaluations where task = 'listener.score'`);

  const opps = await Promise.all([
    question({ listening_query_id: listeningQuery.id, scored_run_id: listenerRun.id }),
    question({ listening_query_id: listeningQuery.id, scored_run_id: listenerRun.id }),
    question({ listening_query_id: listeningQuery.id, scored_run_id: listenerRun.id }),
    question({ listening_query_id: listeningQuery.id, scored_run_id: listenerRun.id }),
  ]);

  let supervisorWoke = false;
  const dismiss = async (oppId: string) => {
    const { api } = world.app.main;
    await api.database.transaction({ kind: 'job', app: 'app', orgId: org_id }, async (trx) => {
      await trx
        .updateTable('opportunities')
        .set({ state: 'dismissed', dismissal_reason: 'wrong_audience', dismissed_at: world.now() })
        .where('org_id', '=', org_id)
        .where('id', '=', oppId)
        .execute();
      await jobCall({
        trx,
        jobKind: 'event.dispatch',
        orgId: org_id,
        clock: world.app.clock,
        ids: api.ids,
        jobs: api.ports.jobs,
      }).emit({
        name: 'opportunity.dismissed',
        record: { kind: 'opportunity', id: oppId },
        product_id: world.pad.id,
      });
    });
    await world.worker.add('event.dispatch');
    const ended = await world.work();
    const { rows: pending } = await world.worker.pool.query<{ payload: { product_id?: string } }>(
      `select j.payload from graphile_worker._private_jobs j
       join graphile_worker._private_tasks t on t.id = j.task_id
       where t.identifier = 'run.supervisor_turn'`,
    );
    if (
      ended.some((job) => job.kind === 'run.supervisor_turn') ||
      pending.some((job) => job.payload.product_id === world.pad.id)
    ) {
      supervisorWoke = true;
    }
  };

  // Customer run must not enter platform evaluations.
  for (const opp of opps) await dismiss(opp.id);
  const items = await world.query<{ title: string; state: string; default_action: string }>(
    sql`select title, state, default_action from plan_items where org_id = ${org_id} and product_id = ${world.pad.id}`,
  );
  expect(items).toEqual([
    {
      title: 'Review listening query after 3 "wrong audience" dismissals',
      state: 'proposed',
      default_action: 'wait',
    },
  ]);
  expect(supervisorWoke).toBe(true);
  expect(await world.query(sql`select task from evaluations where task = 'listener.score'`)).toEqual([]);

  // Platform owner's own run IS recorded as an evaluation case.
  const [owner] = await world.query<{ identity_id: string; email: string }>(
    sql`select m.identity_id, i.email from memberships m
        join identities i on i.id = m.identity_id
        where m.org_id = ${org_id} and m.role = 'owner' and m.removed_at is null limit 1`,
  );
  await world.query(
    sql`insert into platform_staff (identity_id, email, role, state, joined_at)
        values (${owner?.identity_id}, ${owner?.email}, 'owner', 'active', ${world.now()})
        on conflict (identity_id) do update set role = 'owner', state = 'active', joined_at = excluded.joined_at`,
  );
  try {
    const own = await question({ listening_query_id: listeningQuery.id, scored_run_id: listenerRun.id });
    await dismiss(own.id);
    const [suite] = await world.query<{ cases: { key: string; came_from: string }[] }>(
      sql`select cases from evaluations where task = 'listener.score'`,
    );
    expect(suite?.cases.map(({ key, came_from }) => ({ key, came_from }))).toEqual([
      { key: `dismissed_${own.id}`, came_from: `own_run:${listenerRun.id}` },
    ]);
  } finally {
    await world.query(sql`delete from platform_staff where identity_id = ${owner?.identity_id}`);
  }
});
