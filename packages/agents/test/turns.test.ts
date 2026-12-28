import { randomIds } from '@superseo/api-contract/primitives';
import { beforeEach, describe, expect, it } from 'vitest';
import { resumeHeld } from '../src/runs.ts';
import { scheduledTurn, trigger, wakeAfterPause } from '../src/turns.ts';
import { createWorld, type World } from './world.ts';

let world: World;
beforeEach(async () => {
  world = await createWorld();
});
const planned = () =>
  world.emit({
    name: 'product.planned',
    record: { kind: 'product', id: world.productId },
    product_id: world.productId,
  });
const approved = () =>
  world.emit({
    name: 'approval.approved',
    record: { kind: 'approval', id: randomIds.next() },
    state_after: 'approved',
    product_id: world.productId,
  });
const turns = (type = 'supervisor') =>
  world.query((trx) =>
    trx.selectFrom('runs').selectAll().where('agent_type', '=', type).orderBy('created_at').execute(),
  );
const agent = () =>
  world.query((trx) =>
    trx.selectFrom('agents').selectAll().where('id', '=', world.supervisorId).executeTakeFirstOrThrow(),
  );
const afterWake = async () => {
  await world.clock.advance(30_000);
  await world.drain();
};

describe('a turn', () => {
  it('reads a burst of events at once, 30 seconds after the first', async () => {
    await approved();
    await approved();
    const last = await approved();
    await world.drain();
    expect(await turns()).toHaveLength(0);
    await afterWake();
    const [turn, ...others] = await turns();
    expect(others).toHaveLength(0);
    expect(turn).toMatchObject({ state: 'done', trigger: 'event' });
    expect(world.made('task.update')).toHaveLength(3);
    expect(Number((await agent()).event_cursor)).toBe(last);
    // Every event had its rule, so no model was asked.
    expect(world.asked('supervisor.step')).toHaveLength(0);
    expect(turn?.spent_micros).toBe(0);
  });

  it('asks its model only for the events that no rule settled', async () => {
    world.script('supervisor.step', { text: 'Done' });
    await approved();
    await planned();
    await world.drain();
    await afterWake();
    expect(world.made('task.update')).toHaveLength(1);
    const [request] = world.asked('supervisor.step');
    const system = request?.system.map(({ text }) => text).join('\n') ?? '';
    expect(system).toContain('product.planned');
    expect(system).not.toContain('approval.approved');
  });

  it('is one at a time: what comes in meanwhile is read by the next', async () => {
    world.script('supervisor.step', () => ({ text: 'Done' }));
    let sent = false;
    world.handlers.set('task.update', async () => {
      if (!sent) {
        sent = true;
        await approved();
      }
      return { status: 'ok', data: {} };
    });
    await approved();
    await world.drain();
    await afterWake();
    expect(await turns()).toHaveLength(1);
    await afterWake();
    expect((await turns()).map(({ state }) => state)).toEqual(['done', 'done']);
    expect(world.made('task.update')).toHaveLength(2);
  });

  it('does not begin while another one of the same agent waits', async () => {
    await world.build.row('runs', {
      org_id: world.orgId,
      product_id: world.productId,
      agent_id: world.supervisorId,
      agent_type: 'supervisor',
      trigger: 'event',
      trigger_detail: '{"kind":"turn"}',
      state: 'waiting',
      wait_until: world.build.at(3_600_000),
      budget_micros: 1,
      max_steps: 1,
    });
    const daily = await scheduledTurn(world.deps, { orgId: world.orgId, productId: world.productId });
    expect(await world.work(daily?.runId ?? '')).toEqual({ state: 'held' });
  });

  it('runs by the day without an event', async () => {
    world.script('orchestrator.turn', { text: 'Shares are as they were' });
    world.script('supervisor.step', { text: 'The queue is built' });
    const first = await scheduledTurn(world.deps, { orgId: world.orgId, productId: null });
    const second = await scheduledTurn(world.deps, { orgId: world.orgId, productId: world.productId });
    expect(await world.work(first?.runId ?? '')).toEqual({ state: 'done' });
    expect(await world.work(second?.runId ?? '')).toEqual({ state: 'done' });
    expect((await turns('orchestrator'))[0]).toMatchObject({ trigger: 'schedule', product_id: null });
  });

  it('leaves its events behind the cursor when it fails, tries once more, and then tells a person', async () => {
    world.script('supervisor.step', { toolCalls: [{ name: 'fact__list', input: {} }] });
    const event = await planned();
    await world.drain();
    await afterWake();
    expect(await agent()).toMatchObject({ failed_turns: 1 });
    expect(Number((await agent()).event_cursor)).toBeLessThan(event);
    expect(world.alerts.filter(({ kind }) => kind === 'failed_turns')).toHaveLength(0);
    await afterWake();
    expect(await agent()).toMatchObject({ failed_turns: 2 });
    expect(world.alerts.filter(({ kind }) => kind === 'failed_turns')).toHaveLength(1);
    await afterWake();
    expect(await turns()).toHaveLength(2);
    // The next good turn reads them all.
    world.script('supervisor.step', { text: 'Done' });
    const next = await planned();
    await world.drain();
    await afterWake();
    expect(await agent()).toMatchObject({ failed_turns: 0, event_cursor: next });
  });

  it('does not do again what the rules of a failed turn did', async () => {
    world.script('supervisor.step', { toolCalls: [{ name: 'fact__list', input: {} }] });
    await approved();
    await planned();
    await world.drain();
    await afterWake();
    await afterWake();
    expect(await agent()).toMatchObject({ failed_turns: 2 });
    world.script('supervisor.step', { text: 'Done' });
    await planned();
    await world.drain();
    await afterWake();
    expect(await agent()).toMatchObject({ failed_turns: 0 });
    expect(world.made('task.update')).toHaveLength(1);
  });

  it('does not start under a pause, and wakes when it is lifted', async () => {
    world.script('supervisor.step', { text: 'Done' });
    await world.pauseAgents(true);
    await planned();
    await world.drain();
    await world.clock.advance(10 * 60_000);
    await world.drain();
    expect(await turns()).toHaveLength(0);
    await world.pauseAgents(false);
    await world.asJob({ orgId: world.orgId, jobKind: 'run.trigger' }, async (call) => {
      await resumeHeld(call, { orgId: world.orgId });
      await wakeAfterPause(call, world.deps, world.orgId);
    });
    await afterWake();
    expect(await turns()).toHaveLength(1);
  });
});

describe('the pause of a supervisor', () => {
  it('holds its subagents too, and lets them go on when it is lifted', async () => {
    const pause = (paused: boolean) =>
      world.query((trx) =>
        trx
          .updateTable('agents')
          .set({ paused, paused_at: paused ? world.clock.now() : null })
          .where('org_id', '=', world.orgId)
          .where('id', '=', world.supervisorId)
          .execute(),
      );
    const resume = (agentId: string) =>
      world.asJob({ orgId: world.orgId, jobKind: 'run.trigger' }, (call) =>
        resumeHeld(call, { orgId: world.orgId, agentId }),
      );
    world.script('drafter.write', { output: { text: 'x' } });
    const run = await world.draft();
    await pause(true);
    expect(await world.work(run)).toEqual({ state: 'held' });
    await expect(world.draft()).rejects.toMatchObject({ refusal: { reason: 'switch' } });
    // Another agent's pause was lifted: nothing of this product is queued by it.
    expect(await resume(world.orchestratorId)).toBe(0);
    await pause(false);
    expect(await resume(world.supervisorId)).toBe(1);
    expect(await world.work(run)).toEqual({ state: 'done' });
  });
});

describe('a start by rule', () => {
  it('makes one run for an event, however often it is handed on', async () => {
    world.script('sorter.classify', { output: { kind: 'question' } });
    const thread = randomIds.next();
    const number = await world.emit({
      name: 'thread.opened',
      record: { kind: 'thread', id: thread },
      product_id: world.productId,
    });
    await trigger(world.deps, world.orgId, number);
    await trigger(world.deps, world.orgId, number);
    const [run, ...others] = await turns('sorter');
    expect(others).toHaveLength(0);
    expect(run).toMatchObject({ trigger: 'rule', trigger_detail: { event_number: number } });
    expect(await world.work(run?.id ?? '')).toEqual({ state: 'done' });
    // The Sorter holds no tool.
    expect(world.asked('sorter.classify')[0]?.tools ?? []).toHaveLength(0);
  });

  it('forwards parent run trace_context to rule-triggered child runs and event-triggered turns', async () => {
    world.script('sorter.classify', { output: { kind: 'question' } });
    const traceContext = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const parent = await world.build.row('runs', {
      org_id: world.orgId,
      product_id: world.productId,
      agent_id: world.supervisorId,
      agent_type: 'supervisor',
      trigger: 'person',
      trigger_detail: '{"kind":"job"}',
      state: 'done',
      finished_at: world.clock.now(),
      budget_micros: 1,
      max_steps: 1,
      trace_context: traceContext,
    });
    const ruleEvent = await world.query(async (trx) => {
      const row = await trx
        .insertInto('events')
        .values({
          org_id: world.orgId,
          name: 'thread.opened',
          record_kind: 'thread',
          record_id: randomIds.next(),
          product_id: world.productId,
          params: '{}',
          caller_kind: 'platform_agent',
          run_id: parent.id,
        })
        .returning('number')
        .executeTakeFirstOrThrow();
      return Number(row.number);
    });
    await trigger(world.deps, world.orgId, ruleEvent);
    const [sorterRun] = await turns('sorter');
    expect(sorterRun?.trace_context).toBe(traceContext);

    const turnTrace = '00-9af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
    const turnParent = await world.build.row('runs', {
      org_id: world.orgId,
      product_id: world.productId,
      agent_id: world.supervisorId,
      agent_type: 'supervisor',
      trigger: 'person',
      trigger_detail: '{"kind":"job"}',
      state: 'done',
      finished_at: world.clock.now(),
      budget_micros: 1,
      max_steps: 1,
      trace_context: turnTrace,
    });
    await world.query((trx) =>
      trx
        .insertInto('events')
        .values({
          org_id: world.orgId,
          name: 'product.planned',
          record_kind: 'product',
          record_id: world.productId,
          product_id: world.productId,
          params: '{}',
          caller_kind: 'platform_agent',
          run_id: turnParent.id,
        })
        .execute(),
    );
    world.script('supervisor.step', { text: 'Done' });
    await world.drain();
    await afterWake();
    const supervisorRuns = await turns('supervisor');
    const eventTurn = supervisorRuns.find(({ trigger }) => trigger === 'event');
    expect(eventTurn?.trace_context).toBe(turnTrace);
  });
});
