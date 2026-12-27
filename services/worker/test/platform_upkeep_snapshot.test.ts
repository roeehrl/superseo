/** The value of `ops.runway_days` at the end of each day, where the organization is. */
import { codonic, tidewater } from '@superseo/api/testing';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorld, day, minute, outcomes, type World } from './platform_upkeep/world.ts';

const org_id = codonic.id;
let world: World;
let product_id: string;
const query = async (text: string, values: unknown[] = []) =>
  (await world.app.database.pool('superseo_owner').query(text, values)).rows;
const kept = (of = org_id) =>
  query(
    `select product_id, day::text as day, value::int as value, source, time_zone, supersedes from metric_snapshots
     where org_id = $1 and metric_key like 'ops.%' order by day, product_id nulls first, fetched_at`,
    [of],
  );
/** The date that `runway.compute` last wrote. */
const runsUntil = async (organization: string | null, product: string | null) => {
  await query('update organizations set runs_alone_until = $2 where id = $1', [org_id, organization]);
  await query('update products set runs_alone_until = $2 where id = $1', [product_id, product]);
};
const at = (moment: string) => world.app.clock.set(moment);
const run = async () => {
  await world.worker.add('metric.ops_snapshot', { org_id }, { key: `metric.ops_snapshot:${org_id}` });
  return outcomes(await world.worker.work(), 'metric.ops_snapshot');
};

beforeAll(async () => {
  world = await createWorld();
  product_id = (await buildProduct(world.app.build, { org_id, name: 'Pad' })).id;
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.worker.pool.query('delete from graphile_worker._private_jobs');
  await query('truncate metric_snapshots');
  await query("update organizations set time_zone = 'Europe/Berlin' where id = $1", [org_id]);
  await runsUntil('2027-01-20T12:00:00Z', '2027-01-15T12:00:00Z');
});

describe('metric.ops_snapshot', () => {
  it('waits for the end of the day where the organization is', async () => {
    // The clock queues it at 23:55 UTC, which is 00:55 of the next day in Berlin.
    at('2027-01-12T23:55:00Z');
    expect(await run()).toEqual(['waits']);
    expect(await kept()).toEqual([]);
    const [job] = await world.worker.queued('metric.ops_snapshot');
    expect(job).toMatchObject({ run_at: new Date('2027-01-13T22:55:00Z'), attempts: 0 });
    await world.app.clock.advanceTo('2027-01-13T22:55:00Z');
    expect(outcomes(await world.worker.work(), 'metric.ops_snapshot')).toEqual(['done']);
    expect(await kept()).toEqual([
      {
        product_id: null,
        day: '2027-01-13',
        value: 7,
        source: 'platform',
        time_zone: 'Europe/Berlin',
        supersedes: null,
      },
      {
        product_id,
        day: '2027-01-13',
        value: 2,
        source: 'platform',
        time_zone: 'Europe/Berlin',
        supersedes: null,
      },
    ]);
  });

  it('writes nothing the second time, and nothing of the numbers that are counted from records', async () => {
    at('2027-01-13T22:55:00Z');
    expect(await run()).toEqual(['done']);
    const rows = await kept();
    expect(rows).toHaveLength(2);
    expect(await run()).toEqual(['done']);
    expect(await kept()).toEqual(rows);
    expect(await query('select distinct metric_key from metric_snapshots')).toEqual([
      { metric_key: 'ops.runway_days' },
    ]);
    expect(await kept(tidewater.id)).toEqual([]);
  });

  it('gives a run just after midnight to the day before, counted from that day', async () => {
    at('2027-01-13T23:20:00Z');
    expect(await run()).toEqual(['done']);
    expect((await kept()).map((row) => [row.day, row.value])).toEqual([
      ['2027-01-13', 7],
      ['2027-01-13', 2],
    ]);
    at('2027-01-13T23:31:00Z');
    expect(await run()).toEqual(['waits']);
    expect(await kept()).toHaveLength(2);
  });

  it('leaves out who has no date: that is not zero days', async () => {
    await runsUntil('2027-01-20T12:00:00Z', null);
    at('2027-01-13T22:55:00Z');
    expect(await run()).toEqual(['done']);
    expect((await kept()).map((row) => row.product_id)).toEqual([null]);
    await runsUntil(null, null);
    at('2027-01-14T22:55:00Z');
    expect(await run()).toEqual(['done']);
    expect(await kept()).toHaveLength(1);
  });

  it('is queued by the schedule for each organization, and is the past that a page reads', async () => {
    await query("update organizations set time_zone = 'UTC' where id = $1", [org_id]);
    at('2027-01-13T23:54:30Z');
    await world.worker.tick();
    await world.app.clock.advance(minute);
    await world.worker.tick();
    expect((await kept()).map((row) => row.day)).toEqual(['2027-01-13', '2027-01-13']);
    // What changes afterwards does not change the day that is over.
    await runsUntil('2027-03-01T12:00:00Z', '2027-03-01T12:00:00Z');
    await world.app.clock.advance(day / 2);
    const { items } = await world.app.as.owner.ok('metric.query', {
      metrics: ['ops.runway_days'],
      series: 'day',
    });
    expect(items.map((item) => [item.product_id, item.series])).toEqual([
      [product_id, [expect.objectContaining({ day: '2027-01-13', value: 2 })]],
      [null, [expect.objectContaining({ day: '2027-01-13', value: 7 })]],
    ]);
  });
});
