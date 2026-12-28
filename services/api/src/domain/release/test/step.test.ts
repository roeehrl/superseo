/** The six conditions of the release step, one by one. Chapter 23 section 12.1. */
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { finishReading, giveUpReading, recheckWaiting, spend } from '../index.ts';
import { localTime } from '../zone.ts';
import { createReleaseWorld, type ReleaseWorld } from './world.ts';

const minute = 60_000;
const hour = 60 * minute;
let world: ReleaseWorld;
beforeEach(async () => {
  world = await createReleaseWorld();
});
afterEach(() => world.app.close());

/** Asks for the release, and answers the row that was stored. */
async function ask(item: unknown, by = world.supervisor) {
  const answer = (await by.call('approval.request', item, { confirm: true })) as unknown as {
    status: string;
    approval?: { id: string; state: string; fingerprint: string };
    released_under?: { approval_id: string; leaves_at: string };
  };
  const id = answer.approval?.id ?? answer.released_under?.approval_id;
  if (id === undefined) throw new Error(JSON.stringify(answer));
  return { answer, row: await world.row(id) };
}
const read = (versionId: string, standingId: string, reading: Parameters<typeof finishReading>[2]) =>
  world.asWorker(
    (desk) => finishReading(desk, { draft_version_id: versionId, standing_approval_id: standingId }, reading),
    'release.second_reader',
  );
const tasksOf = (draftId: string) =>
  world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('tasks')
      .selectAll()
      .where('record_kind', '=', 'draft')
      .where('record_id', '=', draftId)
      .execute(),
  );
/** From the request to the released row: the reader agrees. */
async function release(versionId: string, standingId: string) {
  const { released } = await read(versionId, standingId, { said: 'agreed' });
  const [id] = released;
  if (id === undefined) throw new Error('Nothing was released');
  return world.row(id);
}

describe('condition 1: a standing approval that is active, and the item is inside it', () => {
  it('waits for a person when there is none', async () => {
    const version = await world.draft();
    const { answer, row } = await ask(world.post(version));
    expect(answer.status).toBe('pending_approval');
    expect(row).toMatchObject({ kind: 'item', waits_because: 'no_standing', state: 'pending' });
    expect(row.expires_at?.getTime()).toBe(world.clock.now().getTime() + 7 * 24 * hour);
    expect((await world.app.find('drafts', version.draft_id))?.state).toBe('waiting_approval');
    expect(world.did).toEqual([]);
  });

  it('waits when one field of the scope differs', async () => {
    await world.standing();
    const other = await world.draft({ text_kind: 'launch' });
    expect((await ask(world.post(other, { text_kind: 'launch' }))).row.waits_because).toBe('no_standing');
    const account = await world.accountWith();
    const version = await world.draft();
    expect((await ask(world.post(version, { account_id: account.id }))).row.waits_because).toBe(
      'no_standing',
    );
  });

  it('waits when the one that covers it is paused', async () => {
    const { id } = await world.standing();
    await world.agent.ok('standing.pause', { id });
    const { row } = await ask(world.post(await world.draft()));
    expect(row).toMatchObject({ waits_because: 'standing_paused', held_under_id: null });
  });

  it('never covers the first use of an account, nor an item of a kind that has no standing approval', async () => {
    const fresh = await world.accountWith({ first_used_at: null });
    await world.standing({ account_id: fresh.id });
    const version = await world.draft();
    expect((await ask(world.post(version, { account_id: fresh.id }))).row.waits_because).toBe(
      'never_standing',
    );
    const other = await world.draft();
    expect((await ask(world.post(other, { standing_kind: null }))).row.waits_because).toBe('never_standing');
  });

  it('pauses the standing approval when the person who gave it may no longer approve', async () => {
    const { id } = await world.standing();
    await world.change('org_settings', { approver_rule: 'account_owner' });
    await world.change('accounts', { owner_id: people.lin.membershipId }, world.account.id);
    const { row } = await ask(world.post(await world.draft()));
    expect(row.waits_because).toBe('standing_paused');
    expect(await world.standingRow(id)).toMatchObject({ state: 'paused', trip: null });
  });
});

describe('condition 2: all eight checks pass, and none was overridden', () => {
  it('asks a person where a warning stands or a flag was accepted, and names the check', async () => {
    const { id } = await world.standing();
    for (const [check, result] of [
      ['mechanical', 'warn'],
      ['reviewer', 'overridden'],
    ] as const) {
      const { row } = await ask(world.post(await world.draft({ checks: { [check]: result } })));
      expect(row).toMatchObject({ waits_because: 'check', waits_check: check, held_under_id: id });
    }
    expect((await world.standingRow(id)).miss_streak).toBe(2);
  });

  it('refuses a version with a check that failed, could not run or has not run, for every caller', async () => {
    for (const result of ['fail', 'not_run', 'pending'] as const) {
      const version = await world.draft({ checks: { rulebook: result } });
      for (const by of [world.owner, world.agent, world.supervisor]) {
        const refusal = await by.refused('approval.request', world.post(version));
        expect(refusal.reason).toBe('guardrail');
        expect(refusal.next?.text).toContain('The check Rulebook');
      }
    }
  });

  it('trips at the third miss in a row', async () => {
    const { id } = await world.standing();
    for (let miss = 0; miss < 3; miss += 1) {
      await ask(world.post(await world.draft({ checks: { mechanical: 'warn' } })));
    }
    expect(await world.standingRow(id)).toMatchObject({ state: 'paused', trip: 'sent_back' });
    const [event] = await world.events('standing.paused');
    expect(event?.params).toMatchObject({ trip: 'sent_back' });
  });
});

describe('condition 3: the second reader', () => {
  it('is asked first, and tells no person while it reads', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    expect(row).toMatchObject({
      waits_because: 'second_reader',
      second_reader: 'not_run',
      held_under_id: id,
    });
    expect(await world.events('approval.requested')).toEqual([]);
    expect(world.app.fakes.jobs.of('release.second_reader').at(-1)).toMatchObject({
      payload: { draft_version_id: version.id, standing_approval_id: id },
    });
    expect(world.did).toEqual([]);
  });

  it('releases the item when it agrees', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row: request } = await ask(world.post(version));
    const row = await release(version.id, id);
    expect(row).toMatchObject({
      kind: 'standing',
      state: 'approved',
      standing_approval_id: id,
      payload_hash: request.payload_hash,
      second_reader: 'agreed',
      decided_by: null,
      waits_because: null,
      asked_by_kind: 'job',
    });
    expect(await world.row(request.id)).toMatchObject({ state: 'cancelled', replaced_by_id: row.id });
    expect((await world.app.find('drafts', version.draft_id))?.state).toBe('approved');
    expect(await world.events('approval.requested')).toEqual([]);
    const [event] = await world.events('standing.released');
    expect(event?.params).toEqual({ approval_id: row.id, standing_approval_id: id });
  });

  it('asks a person with its reason when it disagrees, and counts a miss', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    await read(version.id, id, { said: 'disagreed', reason: 'It promises a date', words: ['on Friday'] });
    expect(await world.row(row.id)).toMatchObject({
      state: 'pending',
      waits_because: 'second_reader',
      second_reader: 'disagreed',
      second_reader_reason: 'It promises a date',
      second_reader_words: ['on Friday'],
    });
    expect((await world.standingRow(id)).miss_streak).toBe(1);
    expect(await world.events('approval.requested')).toHaveLength(1);
  });

  it('tries again every 5 minutes for an hour, then asks a person, and trips nothing', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    let tries = 0;
    for (;;) {
      const { retry_at } = await read(version.id, id, { said: 'not_run' });
      tries += 1;
      if (retry_at === null) break;
      expect(retry_at.getTime()).toBe(world.clock.now().getTime() + 5 * minute);
      expect(await world.events('approval.requested')).toEqual([]);
      world.clock.advance(5 * minute);
    }
    expect(tries).toBe(13);
    expect(await world.row(row.id)).toMatchObject({ state: 'pending', second_reader: 'not_run' });
    expect(await world.events('approval.requested')).toHaveLength(1);
    expect(await world.standingRow(id)).toMatchObject({ state: 'active', miss_streak: 0 });
  });

  it('has a next try from the start, and tells once that it gave up, with a task in Unblock', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    const draft = () => world.app.find('drafts', version.draft_id);
    expect((await draft())?.second_reader_retry_at).toEqual(
      new Date(world.clock.now().getTime() + 5 * minute),
    );
    const giveUp = () =>
      world.asWorker((desk) =>
        giveUpReading(desk, { draft_version_id: version.id, standing_approval_id: id }),
      );
    await giveUp();
    await giveUp();
    expect((await draft())?.second_reader_retry_at).toBeNull();
    expect(await world.row(row.id)).toMatchObject({
      state: 'pending',
      second_reader: 'not_run',
      second_reader_reason: 'The second reader could not run',
    });
    expect(await world.events('approval.requested')).toHaveLength(1);
    expect(await tasksOf(version.draft_id)).toMatchObject([
      { state: 'needs_person', queue_group: 'unblock' },
    ]);
    // A try that was under way when it was given up begins no new hour.
    expect(await read(version.id, id, { said: 'not_run' })).toEqual({ released: [], retry_at: null });
  });

  it('moves the task of the item to Unblock, and raises no other', async () => {
    const { id } = await world.standing();
    const task = await world.build.row('tasks', {
      org_id: world.org_id,
      product_id: world.product.id,
      kind: 'communities.community_post',
      engine: 'communities',
      title: 'A note',
      reason: 'It is Tuesday',
      due_date: '2027-01-12',
      state: 'preparing',
    });
    const version = await world.draft({ task_id: task.id });
    await ask(world.post(version, { task_id: task.id }));
    world.clock.advance(hour);
    await read(version.id, id, { said: 'not_run' });
    expect(await world.app.find('tasks', task.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
    expect(await tasksOf(version.draft_id)).toEqual([]);
  });

  it('waits for the next day when the day’s model budget is spent, and a person may be faster', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    const { time_zone } = (await world.app.find('organizations', world.org_id)) ?? {};
    expect(time_zone).toBeDefined();
    const spent = { said: 'not_run', because: 'budget', reason: 'The budget of the day is spent' } as const;
    for (const day of [1, 2]) {
      const { retry_at } = await read(version.id, id, spent);
      const local = localTime(retry_at ?? new Date(0), String(time_zone));
      expect(local).toEqual({ date: `2027-01-${12 + day}`, minutes: 0 });
      expect(await world.app.find('drafts', version.draft_id)).toMatchObject({
        second_reader_retry_at: retry_at,
        second_reader_since: retry_at,
      });
      // Told of it once.
      expect(await world.events('approval.requested')).toHaveLength(1);
      expect(await tasksOf(version.draft_id)).toEqual([]);
      world.clock.advanceTo(retry_at ?? world.clock.now());
    }
    expect(await world.row(row.id)).toMatchObject({ state: 'pending', waits_because: 'second_reader' });
    expect((await release(version.id, id)).kind).toBe('standing');
  });

  it('holds the world against the item again after it agreed', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    await world.change('products', { paused: true, paused_at: world.clock.now() }, world.product.id);
    expect((await read(version.id, id, { said: 'agreed' })).released).toEqual([]);
    expect(await world.row(row.id)).toMatchObject({ waits_because: 'pause', second_reader: 'agreed' });
    expect(await world.events('approval.requested')).toHaveLength(1);
  });
});

describe('condition 4: the caps and the budget', () => {
  it('lets a full cap wait for a later day, and not for a person', async () => {
    const { id } = await world.standing(
      {
        kind: 'reply_api',
        caps: { per_day: 1 },
        scope: { text_kinds: ['reply'], campaign: null },
      },
      await Promise.all([1, 2, 3].map(async () => (await world.draft({ text_kind: 'reply' })).id)),
    );
    const leaves: string[] = [];
    for (let item = 0; item < 3; item += 1) {
      const version = await world.draft({ text_kind: 'reply' });
      await ask(world.post(version, { standing_kind: 'reply_api', text_kind: 'reply' }));
      const row = await release(version.id, id);
      leaves.push(row.leaves_at?.toISOString() ?? '');
    }
    expect(leaves).toEqual([
      '2027-01-12T09:00:00.000Z',
      '2027-01-13T09:00:00.000Z',
      '2027-01-14T09:00:00.000Z',
    ]);
  });

  it('waits out the hold', async () => {
    const { id } = await world.standing({ hold_minutes: 45 });
    const version = await world.draft();
    await ask(world.post(version));
    expect((await release(version.id, id)).leaves_at?.toISOString()).toBe('2027-01-12T09:45:00.000Z');
  });

  it('pauses itself when its budget is spent', async () => {
    const { id } = await world.standing({ budget_cents: 2 });
    const version = await world.draft();
    await ask(world.post(version));
    await world.asWorker((desk) => spend(desk, id, 15_000));
    expect(await world.standingRow(id)).toMatchObject({
      state: 'active',
      spent_cents: 1,
      spent_part_micros: 5000,
    });
    await world.asWorker((desk) => spend(desk, id, 5000));
    expect(await world.standingRow(id)).toMatchObject({ state: 'paused', trip: 'budget', spent_cents: 2 });
    expect((await read(version.id, id, { said: 'agreed' })).released).toEqual([]);
  });
});

describe('condition 5: breakpoints and pauses', () => {
  it('stores a request of the kind breakpoint for a person as well', async () => {
    const { id } = await world.standing();
    await world.change('org_settings', {
      breakpoints: JSON.stringify({ new_venue: { set_by: null, set_at: '2027-01-12T09:00:00.000Z' } }),
    });
    const { row } = await ask(world.post(await world.draft()), world.owner);
    expect(row).toMatchObject({ kind: 'breakpoint', breakpoint: 'new_venue', held_under_id: id });
  });

  it('waits while all outbound work is paused', async () => {
    await world.standing();
    await world.change('org_settings', {
      outbound_paused: true,
      outbound_paused_at: world.clock.now(),
    });
    expect((await ask(world.post(await world.draft()))).row.waits_because).toBe('pause');
  });

  it('waits while a switch of the platform is on', async () => {
    await world.standing();
    await world.build.row('feature_switches', { key: 'kill.outbound', is_on: true, reason: 'A test' });
    expect((await ask(world.post(await world.draft()))).row.waits_because).toBe('pause');
  });
});

describe('condition 6: who wrote the text', () => {
  it('always waits for text that a coding agent supplied, whoever asks', async () => {
    await world.standing();
    for (const by of [world.agent, world.owner, world.supervisor]) {
      const { row } = await ask(world.post(await world.draft({ author: 'person_agent' })), by);
      expect(row.waits_because).toBe('agent_text');
    }
  });

  it('lets out the text of a member that their agent asks for', async () => {
    const { id } = await world.standing();
    const version = await world.draft({ author: 'person' });
    await ask(world.post(version), world.agent);
    expect((await release(version.id, id)).kind).toBe('standing');
  });
});

describe('a standing approval that becomes active', () => {
  it('looks again at the requests that wait inside it', async () => {
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    const { id } = await world.standing();
    expect(world.app.fakes.jobs.of('release.recheck')).toMatchObject([
      { payload: { standing_approval_id: id } },
    ]);
    const { asked } = await world.asWorker((desk) => recheckWaiting(desk, id), 'release.recheck');
    expect(asked).toEqual([row.id]);
    const released = await release(version.id, id);
    expect(await world.row(row.id)).toMatchObject({ state: 'cancelled', replaced_by_id: released.id });
  });

  it('does not ask the reader again about a text that it refused', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    const { row } = await ask(world.post(version));
    await world.agent.ok('standing.pause', { id });
    await read(version.id, id, { said: 'disagreed', reason: 'It promises a date' });
    expect(await world.row(row.id)).toMatchObject({
      waits_because: 'standing_paused',
      second_reader: 'disagreed',
    });
    await world.owner.ok('standing.resume', { id });
    expect((await world.asWorker((desk) => recheckWaiting(desk, id))).asked).toEqual([]);
  });

  it('leaves one that does not pass as it is', async () => {
    const { row } = await ask(world.post(await world.draft({ author: 'person_agent' })));
    const { id } = await world.standing();
    expect((await world.asWorker((desk) => recheckWaiting(desk, id))).asked).toEqual([]);
    expect(await world.row(row.id)).toMatchObject({ state: 'pending', waits_because: 'no_standing' });
  });
});

describe('what no yes can let out', () => {
  it('refuses a paused account, a removed one, and a draft that was sent back', async () => {
    const paused = await world.accountWith({ paused_at: world.build.at() });
    const refusal = await world.member.refused(
      'approval.request',
      world.post(await world.draft(), { account_id: paused.id }),
    );
    expect(refusal.reason).toBe('switch');
    const removed = await world.accountWith({ removed_at: world.build.at() });
    expect(
      (
        await world.member.refused(
          'approval.request',
          world.post(await world.draft(), { account_id: removed.id }),
        )
      ).reason,
    ).toBe('state');
    const back = await world.draft({ state: 'sent_back' });
    expect((await world.member.refused('approval.request', world.post(back))).reason).toBe('state');
  });
});
