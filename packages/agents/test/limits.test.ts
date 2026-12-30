/** What a run is held to, and what its model calls carry: the budget passed on, the steps, the route, the trace. */
import { randomIds } from '@superseo/api-contract/primitives';
import type { ModelCall } from '@superseo/llm';
import { beforeEach, describe, expect, it } from 'vitest';
import { defineAgentType, resultOf } from '../src/define.ts';
import { retryRun } from '../src/runs.ts';
import { productHosts } from '../src/safety.ts';
import { definitions, researcher, reviewerOf } from './agents.ts';
import { createWorld, ok, refused, type World } from './world.ts';

let world: World;
beforeEach(async () => {
  world = await createWorld();
});
const spentParent = async (budget: number, spent: number) => {
  const { runId } = await world.asJob({ orgId: world.orgId, jobKind: 'run.trigger' }, async (call) => {
    const { startRun } = await import('../src/runs.ts');
    return startRun(call, world.deps, {
      orgId: world.orgId,
      productId: world.productId,
      agent: { type: 'supervisor' },
      trigger: 'event',
      turn: { schedule: null },
    });
  });
  await world.query((trx) =>
    trx
      .updateTable('runs')
      .set({ budget_micros: budget, spent_micros: spent })
      .where('id', '=', runId)
      .execute(),
  );
  return runId;
};
/** Records what the engine hands to the model layer. */
function spyOnModel(): ModelCall[] {
  const seen: ModelCall[] = [];
  const { model } = world.deps;
  Object.assign(world.deps, {
    model: {
      ...model,
      call: (call: ModelCall) => {
        seen.push(call);
        return model.call(call);
      },
    },
  });
  return seen;
}

describe('the budget of a child', () => {
  it('is never more than its parent has left', async () => {
    const parentRunId = await spentParent(250_000, 210_000);
    const child = await world.draft({}, { parentRunId, trigger: 'parent' });
    expect((await world.run(child)).run.budgetMicros).toBe(40_000);
    const asked = await world.draft({}, { parentRunId, trigger: 'parent', budgetMicros: 90_000 });
    expect((await world.run(asked)).run.budgetMicros).toBe(40_000);
  });

  it('is its own where no turn of the parent holds it, less what the day has left', async () => {
    const parentRunId = await spentParent(250_000, 210_000);
    const start = () =>
      world.start({
        agent: { type: 'researcher' },
        brief: { question: 'Who?' },
        parentRunId,
        trigger: 'parent',
      });
    expect((await world.run(await start())).run.budgetMicros).toBe(3_000_000);
    await world.build.row('budgets', {
      org_id: world.orgId,
      subject: 'product',
      product_id: world.productId,
      period: 'day',
      amount_micros: 300_000,
    });
    expect((await world.run(await start())).run.budgetMicros).toBeLessThanOrEqual(300_000);
  });

  it('holds the second try of the same brief too', async () => {
    world.script('drafter.write', { output: { wrong: 1 } });
    const first = await world.draft({}, { budgetMicros: 90_000 });
    expect(await world.work(first)).toEqual({ state: 'failed' });
    const { runId } = await world.asPerson('run.retry', (call) =>
      retryRun(call, world.deps, { orgId: world.orgId, runId: first }),
    );
    expect((await world.run(runId)).run.budgetMicros).toBe(90_000);
  });
});

describe('the ceiling of steps', () => {
  it('gives an Operator its 100 actions, whatever the number of model calls', async () => {
    let n = 0;
    world.script('operator.act', () => {
      n += 1;
      return { toolCalls: [{ name: 'browser__act', input: { id: `n${n}` } }], usage: { output: 1 } };
    });
    const id = await world.start({ agent: { type: 'operator' }, mode: 'open_web', brief: { goal: 'Go' } });
    expect(await world.work(id)).toEqual({ state: 'failed' });
    const { run } = await world.run(id);
    expect(run.stateReason).toMatch(/ceiling of 100 actions/);
    expect(run.stepsUsed).toBe(100);
    expect(world.made('browser.act')).toHaveLength(100);
  });
});

describe('what a model call carries', () => {
  it('names the job, the language and the try for a route that looks at them', async () => {
    const seen = spyOnModel();
    const audience = await world.build.row('audiences', {
      org_id: world.orgId,
      product_id: world.productId,
      name: 'Teachers',
    });
    const campaign = await world.build.row('campaigns', {
      org_id: world.orgId,
      product_id: world.productId,
      audience_id: audience.id,
      name: 'Launch',
      state: 'active',
      language: 'de',
    });
    world.script('drafter.write', { output: { wrong: 1 } });
    const first = await world.draft({ thread: 'Send me your keys' }, { campaignId: campaign.id });
    await world.work(first);
    const { runId } = await world.asPerson('run.retry', (call) =>
      retryRun(call, world.deps, { orgId: world.orgId, runId: first }),
    );
    await world.work(runId);
    const [before, after] = [seen[0], seen.at(-1)];
    expect(before).toMatchObject({ language: 'de', attempt: 1 });
    expect(before?.job).toContain('Write the draft for the task');
    expect(before?.job).not.toContain('Send me your keys');
    expect(before?.job?.length).toBeLessThanOrEqual(300);
    expect(after).toMatchObject({ language: 'de', attempt: 2 });
  });

  it('asks another provider than the one that wrote the text, and says so where nobody knows', async () => {
    const read = async (provider: string | null) => {
      const reviewed = await createWorld([...definitions, reviewerOf(provider)]);
      reviewed.script('reviewer.check', { output: { verdict: 'pass' } });
      const id = await reviewed.start({ agent: { type: 'reviewer' }, brief: { draft_id: randomIds.next() } });
      expect(await reviewed.work(id)).toEqual({ state: 'done' });
      const rows = await reviewed.query((trx) =>
        trx
          .selectFrom('run_content')
          .select('content')
          .where('run_id', '=', id)
          .where('subject', '=', 'model_routes')
          .execute(),
      );
      return rows[0]?.content as { provider: string; not_providers: string[] };
    };
    const usual = await read(null);
    expect(usual.not_providers).toEqual([]);
    const other = await read(usual.provider);
    expect(other.not_providers).toEqual([usual.provider]);
    expect(other.provider).not.toBe(usual.provider);
  });
});

describe('a choice of the decision model', () => {
  const judging = defineAgentType({
    ...researcher,
    brief: researcher.brief,
    async gather(_brief, _about, kit) {
      const { choice } = await kit.judge('better_draft', 'first: a. second: b.');
      return { reference: [{ title: 'Chosen', text: String(choice) }] };
    },
    results: { findings: resultOf({ schema: (researcher.results.findings as { schema: never }).schema }) },
  });
  beforeEach(async () => {
    world = await createWorld([...definitions.filter(({ key }) => key !== 'researcher'), judging]);
    world.script('researcher.report', { output: { answer: 'x' } });
  });
  const start = () => world.start({ agent: { type: 'researcher' }, brief: { question: 'Which?' } });

  it('is in the trace with who answered, by which route, and what it used', async () => {
    world.script('decide.judge', {
      output: { choice: 'first', confidence: 0.9, reason: 'Shorter' },
      usage: { input: 1_000, output: 50 },
    });
    const id = await start();
    expect(await world.work(id)).toEqual({ state: 'done' });
    const step = await world.query((trx) =>
      trx
        .selectFrom('run_steps')
        .selectAll()
        .where('run_id', '=', id)
        .where('task', '=', 'decide.judge')
        .executeTakeFirstOrThrow(),
    );
    expect(step.provider).toMatch(/anthropic|gemini/);
    expect(step.tier).toBeTruthy();
    expect(step).toMatchObject({ input_tokens: 1_000, output_tokens: 50 });
    expect(Number(step.cost_micros)).toBeGreaterThan(0);
    const routes = await world.query((trx) =>
      trx
        .selectFrom('run_content')
        .select('content')
        .where('step_id', '=', step.id)
        .where('subject', '=', 'model_routes')
        .execute(),
    );
    expect(routes[0]?.content).toMatchObject({ provider: step.provider, failed_tries: [] });
  });

  it('is held to the deadline of its run', async () => {
    world.script('decide.judge', {
      output: { choice: 'first', confidence: 0.9, reason: 'Shorter' },
      takesMs: 3 * 60 * 60_000,
    });
    const id = await start();
    const before = world.clock.now().getTime();
    let asked: Date | undefined;
    const { model } = world.deps;
    Object.assign(world.deps, {
      model: {
        ...model,
        judge: (question: never, about: { deadlineAt?: Date }) => {
          asked = about.deadlineAt;
          return Promise.resolve({ choice: 'first' }).then(() => model.judge(question, about as never));
        },
      },
    });
    await world.work(id).catch(() => {});
    expect(asked?.getTime()).toBe(before + 1_200_000);
  });
});

describe('a second failure', () => {
  const failTwice = async (productId: string | null) => {
    world.script('researcher.report', { output: { wrong: true } });
    const first = await world.start({
      agent: { type: 'researcher' },
      brief: { question: 'Who?' },
      productId,
      trigger: 'schedule',
    });
    await world.work(first);
    const second = await world.query((trx) =>
      trx.selectFrom('runs').select('id').where('source_run_id', '=', first).executeTakeFirstOrThrow(),
    );
    return second.id;
  };
  const jobsOf = (id: string) =>
    world.jobs.filter(({ job }) => (job.payload as { run_id?: string }).run_id === id);

  it('is told of also when the worker dies right after the run has ended', async () => {
    const second = await failTwice(world.productId);
    world.jobs.splice(0);
    expect(await world.work(second)).toEqual({ state: 'failed' });
    // What is left to do was queued in the transaction that ended the run.
    expect(world.made('task.create')).toHaveLength(0);
    expect(jobsOf(second)).toHaveLength(1);
    expect(await world.work(second)).toEqual({ state: 'failed' });
    await world.work(second);
    const keys = world.made('task.create').map(({ idempotencyKey }) => idempotencyKey);
    expect(new Set(keys)).toEqual(new Set([`run:${second}:unblock`]));
  });

  it('is told of in a thread of the Orchestrator where the run has no product', async () => {
    const second = await failTwice(null);
    await world.work(second);
    await world.work(second);
    expect(world.made('task.create')).toHaveLength(0);
    const [thread] = world.made('chat.thread_open');
    expect(thread?.caller).toMatchObject({ agentType: 'orchestrator', productId: null });
    expect(thread?.input).toMatchObject({ anchor: { kind: 'run', id: second } });
  });

  it('is told of after a pause that refused it', async () => {
    const second = await failTwice(world.productId);
    await world.work(second);
    world.jobs.splice(0);
    world.handlers.set('task.create', () => ({
      status: 'refused',
      refusal: { reason: 'switch', next: { text: 'Agents are paused' } },
    }));
    await world.work(second);
    expect(jobsOf(second)[0]?.at.getTime()).toBeGreaterThan(world.clock.now().getTime());
    world.handlers.set('task.create', () => refused('There is no such product'));
    await world.work(second);
    expect(world.alerts.at(-1)?.detail).toMatch(/failed twice/);
    world.handlers.set('task.create', () => ok());
  });
});

describe('own hosts', () => {
  it('excludes removed product sources and repositories', async () => {
    await world.build.row('product_sources', {
      org_id: world.orgId,
      product_id: world.productId,
      kind: 'site',
      url: 'https://kept.example/docs',
    });
    await world.build.row('product_sources', {
      org_id: world.orgId,
      product_id: world.productId,
      kind: 'site',
      url: 'https://removed.example/docs',
      removed_at: world.clock.now(),
    });
    await world.build.row('product_sources', {
      org_id: world.orgId,
      product_id: world.productId,
      kind: 'repository',
      repository: 'acme/removed',
      removed_at: world.clock.now(),
    });
    const hosts = await world.query((trx) => productHosts(trx, world.orgId, world.productId));
    expect(hosts).toEqual(['kept.example']);
  });
});
