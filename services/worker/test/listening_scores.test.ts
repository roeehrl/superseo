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
