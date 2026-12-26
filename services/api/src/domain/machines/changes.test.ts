/** What a change carries beside the state: the times of the timers, the side fields, the guards and the events. */

import type { MachineTable, Transition } from '@superseo/api-contract/ports';
import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { callers, createWorld, idOf, jobCaller, type World } from './world.fixture.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const start = new Date(SAMPLE_NOW);
const at = (ms: number) => new Date(start.getTime() + ms);

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world?.close());
beforeEach(() => {
  world.clock.set(start);
});
afterEach(() => world.reset());

const job = jobCaller('sweep.timers');
const change = (caller: Parameters<World['as']>[0], operation: string, asked: Transition) =>
  world.as(caller, operation, (call) => world.machines.transition(call, asked));

describe('the times of the timers', () => {
  it('are set when a record enters a state, and cleared when it leaves', async () => {
    const id = await world.insert('products', { state: 'learning' });
    await change(callers.supervisor, 'product.profile_save', {
      table: 'products',
      id,
      to: 'profile_proposed',
    });
    expect(await world.row('products', id)).toMatchObject({
      profile_reminder_at: at(2 * day),
      profile_go_on_at: at(5 * day),
    });
    await change(callers.owner, 'product.profile_confirm', { table: 'products', id, to: 'planning' });
    expect(await world.row('products', id)).toMatchObject({
      profile_reminder_at: null,
      profile_go_on_at: null,
    });
  });

  it('count the hour of a check from the first time it could not run', async () => {
    const id = await world.insert('guardrail_checks', {});
    const notRun = {
      table: 'guardrail_checks',
      id,
      to: 'not_run',
      set: { not_run_reason: 'No answer' },
    } as const;
    await change(job, 'draft.run_checks', notRun);
    world.clock.set(at(5 * minute));
    await change(job, 'sweep.timers', { table: 'guardrail_checks', id, to: 'pending' });
    await change(job, 'draft.run_checks', notRun);
    expect(await world.row('guardrail_checks', id)).toMatchObject({
      not_run_since: start,
      retry_at: at(10 * minute),
    });
  });

  it('give an approved request 72 hours, and take the person, the session and the channel', async () => {
    const id = await world.insert('approvals', { expires_at: at(7 * day) });
    await change(callers.owner, 'approval.give', { table: 'approvals', id, to: 'approved' });
    expect(await world.row('approvals', id)).toMatchObject({
      use_by: at(72 * hour),
      leaves_at: start,
      decided_at: start,
      decided_by: world.membershipId,
      decided_session_id: idOf('session'),
      decided_channel: 'app',
    });
  });

  it('are given to a record that was just made', async () => {
    await world.as(callers.owner, 'lead.add', async (call) => {
      const { id } = await call.trx
        .insertInto('leads')
        .values({
          org_id: call.orgId ?? '',
          product_id: world.productId,
          kind: 'buyer',
          name: 'Ada',
          source: 'run',
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const number = await world.machines.created(
        { ...call, operation: 'lead.add' },
        { table: 'leads', id, state: 'found' },
      );
      expect(number).not.toBeNull();
    });
  });

  it('remind of a hand-off after 5 and after 20 minutes, and not again', async () => {
    const id = await world.insert('handoffs', {
      opened_at: start,
      next_reminder_at: at(5 * minute),
      lapses_at: at(hour),
    });
    world.clock.set(at(5 * minute));
    await change(job, 'sweep.timers', { table: 'handoffs', id, to: 'open' });
    expect((await world.row('handoffs', id)).next_reminder_at).toEqual(at(20 * minute));
    world.clock.set(at(20 * minute));
    await change(job, 'sweep.timers', { table: 'handoffs', id, to: 'open' });
    expect(await world.row('handoffs', id)).toMatchObject({
      next_reminder_at: null,
      reminded_at: [at(5 * minute), at(20 * minute)],
    });
  });

  it('do not lengthen a login of the level Administer when its token is refreshed', async () => {
    const login = { state: 'active', identity_id: idOf('identity'), approved_at: start };
    const administer = await world.insert('mcp_logins', {
      ...login,
      level: 'administer',
      expires_at: at(hour),
    });
    const operate = await world.insert('mcp_logins', { ...login, level: 'operate', expires_at: at(hour) });
    for (const id of [administer, operate]) {
      await change(job, 'sweep.timers', { table: 'mcp_logins', id, to: 'active' });
    }
    expect((await world.row('mcp_logins', administer)).expires_at).toEqual(at(hour));
    expect((await world.row('mcp_logins', operate)).expires_at).toEqual(at(30 * day));
  });
});

describe('a change', () => {
  it('and its event are undone together', async () => {
    const id = await world.insert('leads', { stage: 'found' });
    const failed = world.as(callers.owner, 'lead.qualify', async (call) => {
      await world.machines.transition(call, { table: 'leads', id, to: 'qualified' });
      throw new Error('later');
    });
    await expect(failed).rejects.toThrow('later');
    expect((await world.row('leads', id)).stage).toBe('found');
    expect(await world.events(id)).toEqual([]);
  });

  it('is made once when two callers ask for it at the same time', async () => {
    const id = await world.insert('invitations', { expires_at: start });
    const expire = () => change(job, 'sweep.timers', { table: 'invitations', id, to: 'expired' });
    const settled = await Promise.allSettled([expire(), expire()]);
    expect(settled.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(settled.find((one) => one.status === 'rejected')).toMatchObject({
      reason: { refusal: { reason: 'state' } },
    });
  });

  it('is not found for a record of another organization', async () => {
    const id = await world.insert('leads', { org_id: idOf('another organization') });
    await expect(
      change(callers.owner, 'lead.qualify', { table: 'leads', id, to: 'qualified' }),
    ).rejects.toMatchObject({ refusal: { reason: 'not_found' } });
  });

  it('names the state and the operation that fits', async () => {
    const id = await world.insert('tasks', { state: 'cancelled', cancel_reason: 'No' });
    await expect(
      change(callers.owner, 'task.complete', { table: 'tasks', id, to: 'done' }),
    ).rejects.toMatchObject({
      refusal: { reason: 'state', next: { text: expect.stringContaining('cancelled') } },
    });
    const item = await world.insert('plan_items', {});
    await expect(
      change(callers.owner, 'plan.item_withdraw', { table: 'plan_items', id: item, to: 'accepted' }),
    ).rejects.toMatchObject({ refusal: { reason: 'state', next: { operation: 'plan.item_accept' } } });
  });

  it('is refused when the handler expected another state', async () => {
    const id = await world.insert('leads', { stage: 'found' });
    await expect(
      change(callers.owner, 'lead.qualify', { table: 'leads', id, to: 'qualified', from: ['replied'] }),
    ).rejects.toMatchObject({ refusal: { reason: 'state' } });
  });

  it('needs its reason', async () => {
    const id = await world.insert('tasks', {
      state: 'needs_person',
      queue_group: 'unblock',
      needs_person_at: start,
    });
    await expect(
      change(callers.owner, 'task.skip', { table: 'tasks', id, to: 'skipped' }),
    ).rejects.toMatchObject({ refusal: { reason: 'invalid' } });
  });

  it('says who decided, and through which login', async () => {
    const id = await world.insert('plan_items', {});
    await change(callers.agentOfOwner, 'plan.item_accept', { table: 'plan_items', id, to: 'accepted' });
    expect(await world.row('plan_items', id)).toMatchObject({
      accepted_at: start,
      accepted_by: world.membershipId,
      defaulted_at: null,
    });
  });
});

describe('the guards', () => {
  const refusals: readonly [
    name: string,
    table: MachineTable,
    row: Record<string, unknown>,
    to: string,
    operation: string,
    reason: string,
  ][] = [
    [
      'a request that expired is not approved',
      'approvals',
      { expires_at: at(-minute) },
      'approved',
      'approval.give',
      'expired',
    ],
    [
      'a mailbox that Gmail held back is not resumed within 24 hours',
      'mailboxes',
      { state: 'paused_itself', resume_not_before: at(hour) },
      'ramping',
      'outreach.mailbox_resume',
      'limit',
    ],
    [
      'a skipped task whose window passed is not opened again',
      'tasks',
      { state: 'skipped', skip_reason: 'No', window_ends_at: at(-hour) },
      'scheduled',
      'task.reopen',
      'state',
    ],
    [
      'an experiment is not read before its date',
      'store_experiments',
      { state: 'running', started_at: start, read_after: '2027-01-26', result: '{}' },
      'read',
      'store.experiment_record',
      'state',
    ],
    [
      'a notice that asks for nothing is not left until later',
      'notifications',
      { urgency: 'fyi', event: 'plan_item.accepted' },
      'snoozed',
      'notification.snooze',
      'state',
    ],
    [
      'a campaign is not confirmed without its audience',
      'campaigns',
      {},
      'active',
      'campaign.confirm',
      'state',
    ],
  ];
  it.each(refusals)('%s', async (_name, table, row, to, operation, reason) => {
    const id = await world.insert(table, row);
    const before = await world.row(table, id);
    await expect(change(callers.owner, operation, { table, id, to })).rejects.toMatchObject({
      refusal: { reason },
    });
    expect(await world.row(table, id)).toEqual(before);
  });

  it('a task whose browser was handed over 3 times waits for the person', async () => {
    const id = await world.insert('tasks', {
      state: 'needs_person',
      queue_group: 'unblock',
      needs_person_at: start,
      handoff_tries: 3,
    });
    await expect(change(job, 'sweep.timers', { table: 'tasks', id, to: 'scheduled' })).rejects.toMatchObject({
      refusal: { reason: 'state' },
    });
  });
});
