/** Starting, stopping and copying runs. */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildAgent, buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { askedRun, stored, tracedRun, tracedStep } from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const org_id = codonic.id;
const brief = { question: 'Which directories take developer tools?' };
const requestOf = (run_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const { content } = await trx
      .selectFrom('run_content')
      .select('content')
      .where('org_id', '=', org_id)
      .where('run_id', '=', run_id)
      .where('kind', '=', 'job')
      .executeTakeFirstOrThrow();
    return (content as { request: Record<string, unknown> }).request;
  });
/** The supervisor of a product, in a run that works. */
async function supervisorOf(product_id: string) {
  const agent = await buildAgent(app.build, { org_id, product_id });
  const run = await buildRun(app.build, {
    org_id,
    product_id,
    agent_id: agent.id,
    agent_type: 'supervisor',
    state: 'running',
    budget_micros: 2_000_000,
    max_steps: 60,
  });
  return { run, agent, calls: app.platformAgent('supervisor', { productId: product_id, runId: run.id }) };
}

describe('run.start', () => {
  test('queues a run with its brief, held to the budget that was asked', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const audience = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id });
    const started = await app.as.member.ok('run.start', {
      agent_type: 'researcher',
      product_id,
      campaign_id: campaign.id,
      brief,
      becomes: 'an insight',
      budget_micros: 30_000,
    });
    expect(started).toMatchObject({
      state: 'queued',
      agent_type: 'researcher',
      product_id,
      budget_micros: 30_000,
    });
    expect(await app.find('runs', started.run_id)).toMatchObject({
      state: 'queued',
      trigger: 'person',
      started_by: people.lin.membershipId,
      parent_run_id: null,
    });
    expect(await requestOf(started.run_id)).toMatchObject({
      brief,
      becomes: 'an insight',
      campaign_id: campaign.id,
    });
    expect(app.fakes.jobs.of('run.step')).toContainEqual(
      expect.objectContaining({ payload: expect.objectContaining({ run_id: started.run_id }) }),
    );
    expect((await app.audit('run.start')).at(-1)).toMatchObject({
      details: { agent_type: 'researcher', budget_micros: 30_000 },
    });
  });

  test('refuses what the type does not take', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const { id: archived } = await buildProduct(app.build, { org_id, state: 'archived' });
    const { id: elsewhere } = await buildProduct(app.build, { org_id });
    const audience = await buildAudience(app.build, { org_id, product_id: elsewhere });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id: elsewhere,
      audience_id: audience.id,
    });
    const nobody = '00000000-0000-4000-8000-0000000000ff';
    const good = { agent_type: 'researcher', product_id, brief } as const;
    const refused = (input: object) => app.as.member.refused('run.start', { ...good, ...input });
    expect(await refused({ brief: { ask: 'x' } })).toMatchObject({ reason: 'invalid', field: 'brief' });
    expect(await refused({ mode: 'fast' })).toMatchObject({ reason: 'invalid', field: 'mode' });
    expect(await refused({ needs: ['switch.set'] })).toMatchObject({ reason: 'state' });
    expect(await refused({ agent_type: 'custom' })).toMatchObject({ field: 'own_type_id' });
    expect(await refused({ own_type_id: nobody })).toMatchObject({ field: 'own_type_id' });
    expect(await refused({ product_id: nobody })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ product_id: archived })).toMatchObject({ reason: 'state' });
    expect(await refused({ campaign_id: nobody })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ campaign_id: campaign.id })).toMatchObject({ field: 'campaign_id' });
    expect(await refused({ parent_run_id: nobody })).toMatchObject({ reason: 'not_found' });
    const ended = await askedRun(app, {}, { product_id });
    expect(await refused({ parent_run_id: ended.id })).toMatchObject({ reason: 'state' });
  });

  test('an agent starts for its own run, inside its product and its budget', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const { id: other } = await buildProduct(app.build, { org_id });
    const { run, calls } = await supervisorOf(product_id);
    const task = await buildTask(app.build, { org_id, product_id });
    const elsewhere = await buildTask(app.build, { org_id, product_id: other });
    const start = { agent_type: 'drafter', brief: { task_id: task.id } } as const;
    const started = await calls.ok('run.start', start);
    expect(await app.find('runs', started.run_id)).toMatchObject({
      parent_run_id: run.id,
      trigger: 'parent',
      product_id,
    });
    // The task that the Drafter writes for is being prepared now.
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'preparing' });
    // A second start finds it so, and leaves it.
    await calls.ok('run.start', start);
    expect((await calls.refused('run.start', { ...start, brief: { task_id: elsewhere.id } })).reason).toBe(
      'not_found',
    );
    expect(await calls.refused('run.start', { ...start, parent_run_id: elsewhere.id })).toMatchObject({
      reason: 'invalid',
      field: 'parent_run_id',
    });
    expect((await calls.refused('run.start', { ...start, product_id: other })).reason).toBe('scope');
    // The Orchestrator hands work to two types alone, and a Drafter is none of them.
    const above = await buildRun(app.build, { org_id, state: 'running', budget_micros: 2_000_000 });
    expect(
      (
        await app
          .platformAgent('orchestrator', { runId: above.id })
          .refused('run.start', { ...start, product_id })
      ).reason,
    ).toBe('never');
    // A person who starts a Drafter by hand leaves the task where it stands.
    const byHand = await buildTask(app.build, { org_id, product_id });
    await app.as.member.ok('run.start', {
      agent_type: 'drafter',
      product_id,
      brief: { task_id: byHand.id },
    });
    expect(await app.find('tasks', byHand.id)).toMatchObject({ state: 'scheduled' });
  });

  test('is refused while its supervisor is paused', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const agent = await buildAgent(app.build, { org_id, product_id, paused: true });
    const run = await askedRun(
      app,
      {},
      { product_id, agent_id: agent.id, agent_type: 'supervisor', state: 'failed' },
    );
    expect((await app.as.member.refused('run.retry', { run_id: run.id })).reason).toBe('switch');
  });
});

describe('the breakpoint spend_over', () => {
  const breakAt = (amount_micros: number | null) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_settings')
        .set({
          breakpoints: stored(
            amount_micros === null
              ? {}
              : { spend_over: { set_by: null, set_at: '2027-01-12T09:00:00.000Z', amount_micros } },
          ),
        })
        .where('org_id', '=', org_id)
        .execute(),
    );
  afterEach(() => breakAt(null));

  /** A call of each line that makes a run, with a budget of more than one cent. */
  async function lines() {
    const { run, product_id } = await tracedRun(app);
    return {
      product_id,
      calls: [
        ['run.start', { agent_type: 'researcher', product_id, brief, budget_micros: 50_000 }],
        ['run.retry', { run_id: run.id }],
        ['run.replay', { run_id: run.id, seq: 0 }],
        ['run.fork', { run_id: run.id, seq: 0 }],
      ] as const,
    };
  }
  const runsOf = async (product_id: string) =>
    (await app.as.viewer.ok('run.list', { product_id })).items.length;

  test('holds each run of an agent that may cost more, and makes none', async () => {
    const { product_id, calls } = await lines();
    await breakAt(10_000);
    const before = { runs: await runsOf(product_id), jobs: app.fakes.jobs.of('run.step').length };
    for (const [name, input] of calls) {
      const answer = await app.agent.operate.call(name, input as never);
      expect([name, answer.status]).toEqual([name, 'pending_approval']);
      if (answer.status !== 'pending_approval') continue;
      expect(await app.find('approvals', answer.approval.id)).toMatchObject({
        kind: 'breakpoint',
        breakpoint: 'spend_over',
        operation: name,
        product_id,
      });
    }
    expect({ runs: await runsOf(product_id), jobs: app.fakes.jobs.of('run.step').length }).toEqual(before);
  });

  test('compares the budget that the run would get, and not the one that was asked for', async () => {
    const { product_id } = await lines();
    const { calls } = await supervisorOf(product_id);
    const start = { agent_type: 'researcher', product_id, brief } as const;
    // Nothing is asked for, so the run gets the budget of its type.
    await breakAt(10_000);
    expect((await calls.call('run.start', start)).status).toBe('pending_approval');
    // More is asked for than the type may cost: what it gets is under the amount.
    const { budget_micros } = await app.as.member.ok('run.start', start);
    await breakAt(budget_micros);
    expect((await calls.call('run.start', { ...start, budget_micros: budget_micros * 100 })).status).toBe(
      'ok',
    );
    await breakAt(budget_micros - 1);
    expect((await calls.call('run.start', start)).status).toBe('pending_approval');
  });

  test('runs once a person has said yes', async () => {
    const { calls, product_id } = await lines();
    await breakAt(10_000);
    const [[name, input]] = calls;
    const asked = await app.agent.operate.call(name, input);
    if (asked.status !== 'pending_approval') throw new Error(asked.status);
    const before = await runsOf(product_id);
    await app.approve(asked.approval.id);
    await app.runApproved(asked.approval.id);
    expect(await runsOf(product_id)).toBe(before + 1);
  });

  test('stops no person in the page, and nobody while it is off', async () => {
    const { calls } = await lines();
    for (const [name, input] of calls) await app.agent.operate.ok(name, input as never);
    await breakAt(10_000);
    for (const [name, input] of calls) await app.as.member.ok(name, input as never);
  });
});

describe('run.stop', () => {
  test('stops the run with what it started, and keeps the reason', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id, name: 'Verbatune' });
    const run = await askedRun(app, {}, { product_id, state: 'running' });
    const waits = await askedRun(app, {}, { product_id, state: 'queued', parent_run_id: run.id });
    const done = await askedRun(app, {}, { product_id, state: 'done', parent_run_id: run.id });
    const answer = await app.as.member.call(
      'run.stop',
      { run_id: run.id, reason: 'Not needed' },
      { confirm: true },
    );
    expect(answer).toMatchObject({ status: 'ok', data: { run_id: run.id, state: 'stopped' } });
    if (answer.status !== 'ok') throw new Error(answer.status);
    expect([...answer.data.stopped_run_ids].sort()).toEqual([run.id, waits.id].sort());
    expect(await app.find('runs', run.id)).toMatchObject({
      state: 'stopped',
      state_reason: 'Not needed',
      stopped_by: people.lin.membershipId,
    });
    expect(await app.find('runs', waits.id)).toMatchObject({ state: 'stopped' });
    expect(await app.find('runs', done.id)).toMatchObject({ state: 'done' });
    expect((await app.audit('run.stop')).at(-1)).toMatchObject({ reason: 'Not needed' });
    expect((await app.as.member.refused('run.stop', { run_id: run.id })).reason).toBe('state');
  });

  test('says what would stop, and stops nothing', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id, name: 'Lingolens' });
    const run = await askedRun(app, {}, { product_id, state: 'running' });
    const below = await askedRun(app, {}, { product_id, state: 'queued', parent_run_id: run.id });
    expect(await app.as.member.call('run.stop', { run_id: run.id })).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Stops the run of the Researcher for Lingolens and the run it started. What was already recorded stays.',
      },
    });
    expect(await app.find('runs', run.id)).toMatchObject({ state: 'running' });
    expect(await app.find('runs', below.id)).toMatchObject({ state: 'queued' });
  });
});

describe('a copy of a run', () => {
  /** A run that asked for a tool, got its answer and ended. */
  async function endedRun(state = 'failed') {
    const { run, product_id } = await tracedRun(app, { state });
    await tracedStep(app, run.id, {
      seq: 1,
      key: 'tool:0:0:0',
      input: { input: { state: 'confirmed' }, confirm: false },
      output: { answer: { status: 'ok', data: { items: [], next_cursor: null } }, text: '{"items":[]}' },
      values: { name: 'fact.list', operation: 'fact.list' },
    });
    return { run, product_id };
  }

  test('retry asks the same again', async () => {
    const { run, product_id } = await endedRun();
    const again = await app.as.member.ok('run.retry', { run_id: run.id });
    expect(await app.find('runs', again.run_id)).toMatchObject({
      state: 'queued',
      product_id,
      source_run_id: run.id,
      source_kind: 'retry',
      started_by: people.lin.membershipId,
    });
    expect(await requestOf(again.run_id)).toMatchObject({ brief });
    expect(app.fakes.jobs.of('run.step')).toContainEqual(
      expect.objectContaining({ payload: expect.objectContaining({ run_id: again.run_id }) }),
    );
  });

  test.each(['done', 'stopped', 'stopped_budget'])('retry is refused for a run that is %s', async (state) => {
    const { run } = await endedRun(state);
    expect(await app.as.member.refused('run.retry', { run_id: run.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'run.replay', text: expect.stringContaining(state.replace('_', ' ')) },
    });
  });

  test('retry never makes a live run of a replay', async () => {
    const { run } = await endedRun();
    const replay = await app.as.member.ok('run.replay', { run_id: run.id, seq: 0, note: 'CHANGED' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('runs')
        .set({ state: 'failed', finished_at: app.build.at() })
        .where('org_id', '=', org_id)
        .where('id', '=', replay.run_id)
        .execute(),
    );
    expect(await app.as.member.refused('run.retry', { run_id: replay.run_id })).toMatchObject({
      reason: 'state',
      // It says which run to replay again.
      next: { operation: 'run.replay', text: expect.stringContaining(run.id) },
    });
  });

  test('replay begins at a step, with another input or a note', async () => {
    const { run } = await endedRun();
    const tool = await app.as.member.ok('run.replay', {
      run_id: run.id,
      seq: 1,
      input: { state: 'proposed' },
    });
    expect(await app.find('runs', tool.run_id)).toMatchObject({
      source_run_id: run.id,
      source_kind: 'replay',
      source_step_seq: 1,
    });
    await app.as.member.ok('run.replay', { run_id: run.id, seq: 0, note: 'Look at the public ones' });
    const refused = (input: object) =>
      app.as.member.refused('run.replay', { run_id: run.id, seq: 0, ...input });
    expect(await refused({ input: { state: 'x' } })).toMatchObject({ reason: 'invalid', field: 'input' });
    expect(await refused({ seq: 1, note: 'No' })).toMatchObject({ reason: 'invalid', field: 'note' });
    expect(await refused({ seq: 7 })).toMatchObject({ reason: 'not_found' });
  });

  test('fork goes on after a step', async () => {
    const { run } = await endedRun('done');
    // A note is said at the model call that follows, and none follows this step yet.
    expect(
      await app.as.member.refused('run.fork', { run_id: run.id, seq: 1, note: 'Try the other way' }),
    ).toMatchObject({ reason: 'invalid', field: 'note' });
    await tracedStep(app, run.id, {
      seq: 2,
      key: 'model:0:1',
      kind: 'model_call',
      output: { parts: [], text: 'Done', output: null },
      values: { task: 'researcher.search' },
    });
    const forked = await app.as.member.ok('run.fork', { run_id: run.id, seq: 1, note: 'Try the other way' });
    expect(await app.find('runs', forked.run_id)).toMatchObject({
      source_run_id: run.id,
      source_kind: 'fork',
      source_step_seq: 1,
    });
  });

  test('a run that waits can be tried differently, and stays as it is', async () => {
    const { run } = await endedRun('waiting');
    const replay = await app.as.member.ok('run.replay', {
      run_id: run.id,
      seq: 1,
      input: { state: 'proposed' },
    });
    const fork = await app.as.member.ok('run.fork', { run_id: run.id, seq: 1 });
    for (const { run_id } of [replay, fork]) {
      expect(await app.find('runs', run_id)).toMatchObject({ state: 'queued', source_run_id: run.id });
    }
    expect(await app.find('runs', run.id)).toMatchObject({ state: 'waiting' });
    const working = await endedRun('running');
    expect((await app.as.member.refused('run.fork', { run_id: working.run.id, seq: 1 })).reason).toBe(
      'state',
    );
  });

  test('replay takes another brief for a hand-off, and nothing else of it', async () => {
    const { run, product_id } = await endedRun('done');
    const child = await askedRun(app, {}, { product_id, state: 'done', parent_run_id: run.id });
    const input = { agent_type: 'researcher', product_id, brief };
    await tracedStep(app, run.id, {
      seq: 2,
      key: 'tool:0:0:1',
      kind: 'handoff',
      input: { input, confirm: false },
      output: { answer: { status: 'ok', data: { run_id: child.id } } },
      values: { name: 'run.start', operation: 'run.start', child_run_id: child.id },
    });
    const other = { ...input, brief: { question: 'Who is cheaper?' } };
    const made = await app.as.member.ok('run.replay', { run_id: run.id, seq: 2, input: other });
    expect(await requestOf(made.run_id)).toMatchObject({ changed: { key: 'tool:0:0:1', input: other } });
    for (const wrong of [
      { ...other, agent_type: 'drafter' },
      { ...other, brief: { ask: 'x' } },
    ]) {
      expect(
        await app.as.member.refused('run.replay', { run_id: run.id, seq: 2, input: wrong }),
      ).toMatchObject({ reason: 'invalid', field: 'input' });
    }
  });

  test('needs a run that has ended and whose job is still kept', async () => {
    const running = await askedRun(app, {}, { state: 'running' });
    expect((await app.as.member.refused('run.retry', { run_id: running.id })).reason).toBe('state');
    const bare = await buildRun(app.build, { org_id, agent_type: 'researcher', state: 'failed' });
    for (const [name, input] of [
      ['run.retry', { run_id: bare.id }],
      ['run.replay', { run_id: bare.id, seq: 0 }],
      ['run.fork', { run_id: bare.id, seq: 0 }],
    ] as const) {
      expect(await app.as.member.refused(name, input)).toMatchObject({
        reason: 'state',
        next: { text: expect.stringContaining('no longer kept') },
      });
    }
  });
});
