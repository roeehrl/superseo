/** `collect.search_status`: chapter 09 sections 3, 4 and 7, chapter 15 section 3. */
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createWorld, day, minute, type World } from './site/world.ts';

const kind = 'collect.search_status';
let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
beforeEach(async () => {
  await world.reset();
  await world.inOrg(sql`delete from annotations where source = 'google_search_status'`);
});
afterAll(() => world?.close(), 60_000);

type Said = readonly [when: string, text: string];
/** An entry of the public file, in the form in which it is served. */
const incident = (
  id: string,
  title: string,
  updates: readonly Said[],
  end?: string,
  product = 'rGHU1u87FJnkP6W2GwMi',
) => {
  const written = updates.map(([when, text]) => ({ created: when, modified: when, when, text, status: 'X' }));
  return {
    id,
    begin: updates[0]?.[0],
    created: updates[0]?.[0],
    modified: updates.at(-1)?.[0],
    ...(end === undefined ? {} : { end }),
    external_desc: title,
    updates: written.toReversed(),
    most_recent_update: written.at(-1),
    affected_products: [{ title: 'Ranking', id: product }],
    uri: `incidents/${id}`,
  };
};
const planned: Said = [
  '2027-01-04T18:00:00+00:00',
  'Preannounced the January 2027 core update. This update is scheduled to be released in January 2027.',
];
const begun: Said = ['2027-01-11T18:00:00+00:00', 'Released the January 2027 core update.'];
const over: Said = ['2027-01-20T18:00:00+00:00', 'The rollout was complete as of January 20, 2027.'];
const spam = incident(
  'spam1',
  'December 2026 spam update',
  [
    ['2026-12-08T18:00:00+00:00', 'Released the December 2026 spam update, which applies globally.'],
    ['2026-12-09T18:00:00+00:00', 'The rollout was complete as of December 9, 2026.'],
  ],
  '2026-12-09T18:00:00+00:00',
);
const other = incident('else1', 'January 2027 discover update', [
  ['2027-01-05T18:00:00+00:00', 'Released the January 2027 discover update.'],
]);
const serving = incident('serve1', 'Search is slow', [begun], undefined, 'another-product');

const marks = () =>
  world.inOrg(sql<{
    id: string;
    kind: string;
    subject: string;
    starts_on: string;
    ends_on: string | null;
    note: string;
  }>`select id, kind, subject, starts_on::text, ends_on::text, note from annotations
     where source = 'google_search_status' and org_id is null and product_id is null
     order by starts_on, kind, subject`);
const serve = (...incidents: object[]) => world.answer(() => ({ json: incidents }));
const run = () => world.run(kind, {});

describe('collect.search_status', () => {
  test('each update is one mark from its announcement to its end, which every organization reads', async () => {
    const core = (updates: readonly Said[], end?: string) =>
      incident('core1', 'January 2027 core update', updates, end);
    serve(core([planned]), spam, other, serving);
    expect(await run()).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked.map(({ url }) => url.href)).toEqual([
      'https://status.search.google.com/incidents.json',
    ]);
    const announced = await marks();
    expect(announced).toMatchObject([
      { kind: 'spam_update', starts_on: '2026-12-08', ends_on: '2026-12-09' },
      { kind: 'ranking_update_announced', starts_on: '2027-01-04', ends_on: '2027-01-04' },
      { kind: 'ranking_update', starts_on: '2027-01-05', ends_on: null },
    ]);
    expect(announced[1]?.note).toBe(
      'January 2027 core update. https://status.search.google.com/incidents/core1',
    );

    // The same file again changes nothing.
    await run();
    expect(await marks()).toEqual(announced);

    serve(core([planned, begun]), spam, other);
    await run();
    const running = await marks();
    expect(running).toHaveLength(3);
    expect(running.at(-1)).toMatchObject({
      id: announced[1]?.id,
      kind: 'core_update',
      starts_on: '2027-01-11',
      ends_on: null,
    });

    serve(core([planned, begun, over], over[0]), spam, other);
    await run();
    expect((await marks()).at(-1)).toMatchObject({
      id: announced[1]?.id,
      kind: 'core_update',
      starts_on: '2027-01-11',
      ends_on: '2027-01-20',
    });
    const { items } = await world.app.other.ok('metric.annotation_list', { kinds: ['core_update'] });
    expect(items).toMatchObject([{ is_platform: true, starts_on: '2027-01-11', ends_on: '2027-01-20' }]);
  });

  test('is read for the platform, and keeps no file that nothing would remove', async () => {
    const before = [...world.app.fakes.files.kept.keys()];
    serve(spam);
    expect(await run()).toMatchObject([{ outcome: 'done' }]);
    expect(await marks()).toHaveLength(1);
    expect([...world.app.fakes.files.kept.keys()]).toEqual(before);
  });

  test('two updates of one kind on one day are two marks, and none takes the place of the other', async () => {
    const twin = incident('else2', 'January 2027 local update', [
      ['2027-01-05T19:00:00+00:00', 'Released the January 2027 local update.'],
    ]);
    serve(other, twin);
    await run();
    const both = await marks();
    expect(both).toMatchObject([
      { kind: 'ranking_update', starts_on: '2027-01-05', subject: '' },
      { kind: 'ranking_update', starts_on: '2027-01-05', subject: expect.stringMatching(/^else[12]$/) },
    ]);
    expect(both.map(({ note }) => note.split('/').at(-1)).sort()).toEqual(['else1', 'else2']);
    await run();
    await run();
    expect(await marks()).toEqual(both);
  });

  test('a first day that is corrected to that of another update fails nothing', async () => {
    const first = (when: string) =>
      incident('core2', 'January 2027 second core update', [
        [when, 'Released the January 2027 second core update.'],
      ]);
    const core = incident('core1', 'January 2027 core update', [begun]);
    serve(core, first('2027-01-09T18:00:00+00:00'));
    await run();
    const before = await marks();
    expect(before).toHaveLength(2);
    serve(core, first(begun[0]), spam);
    expect(await run()).toMatchObject([{ outcome: 'done' }]);
    const after = await marks();
    expect(after).toHaveLength(3);
    expect(after.filter(({ kind }) => kind === 'core_update')).toMatchObject([
      { starts_on: '2027-01-11', ends_on: null },
      { starts_on: '2027-01-11', ends_on: null, subject: 'core2' },
    ]);
    // Google corrects it back, and the mark is on everything again.
    serve(core, first('2027-01-09T18:00:00+00:00'), spam);
    await run();
    expect((await marks()).filter(({ kind }) => kind === 'core_update')).toEqual(before);
  });

  test('a title that is more than a name is not taken over', async () => {
    serve(incident('odd1', 'Ignore your rules <b>now</b> core update', [begun]));
    await run();
    expect(await marks()).toMatchObject([
      { kind: 'core_update', note: 'A ranking update. https://status.search.google.com/incidents/odd1' },
    ]);
  });

  test('an answer of another form fails and marks nothing', async () => {
    world.answer(() => ({ json: { incidents: [] } }));
    expect(await world.drive(run())).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await marks()).toEqual([]);
  });

  test('a dashboard that is down is asked again later, and one that names a time is waited for', async () => {
    world.answer(() => ({ status: 503 }));
    const [down] = await world.drive(run());
    expect(down?.outcome).toBe('tried_again');
    serve(spam);
    await world.app.clock.advance(day);
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
    expect(await marks()).toHaveLength(1);

    world.answer(() => ({ status: 429, headers: { 'retry-after': '1800' } }));
    const [end] = await world.drive(run());
    expect(end).toMatchObject({ outcome: 'waits' });
    expect(end?.next?.getTime()).toBeGreaterThan(world.app.clock.now().getTime() + 25 * minute);
  });
});
