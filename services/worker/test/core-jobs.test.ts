/** The jobs that hand their work to a package: that each reaches the real part, with what the worker gives it. */
import { closingOf, openingOf, type PromptBlock, startRun, systemOf } from '@superseo/agents';
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { startShadowRun } from '@superseo/llm';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unembeddedKnowledge } from '../src/schedule/targets.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

let app: TestApp;
let worker: TestWorker;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
const done = (ends: Awaited<ReturnType<TestWorker['work']>>, kind: string) =>
  ends.filter((end) => end.kind === kind).map(({ outcome }) => outcome);

describe('draft.run_checks', () => {
  it('asks the models of the layer and makes the draft ready', async () => {
    const { anthropic, gemini } = app.fakes.providers;
    for (const provider of [anthropic, gemini]) {
      provider.script('guard.claims', { output: { claims: [] } });
      provider.script('reviewer.check', { output: { result: 'pass', problems: [] } });
    }
    const product = await buildProduct(app.build, { org_id, name: 'Pad' });
    const venue = await buildVenue(app.build, {
      network: 'a-forum',
      name: 'A forum',
      text_tier: 'draft_ok',
      verify_state: 'verified',
    });
    const draft = await app.build.row('drafts', {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      route: 'by_hand',
      text_kind: 'post',
      title: 'Notes beside a PDF',
      language: 'en',
    });
    const version = await app.build.row('draft_versions', {
      org_id,
      draft_id: draft.id,
      version: 1,
      author_kind: 'platform_agent',
      author_agent_type: 'drafter',
      author_provider: 'anthropic',
      body: 'I make Pad, and I would like to know how you read long papers on a tablet.',
      language: 'en',
      facts_used: json([]) as never,
      has_disclosure: true,
    });
    const { ports, clock, ids, app: database, jobs } = worker.worker.services;
    const { jobCall } = await import('../src/api.ts');
    await database.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      ports.guardrails.check(jobCall({ trx, jobKind: 'run.step', orgId: org_id, clock, ids, jobs }), {
        draft_version_id: version.id,
      }),
    );
    expect(done(await worker.work(), 'draft.run_checks')).toEqual(['done']);
    expect((await app.find('drafts', draft.id))?.state).toBe('ready');
    // The Reviewer is never the provider that wrote the text.
    expect(gemini.asked('reviewer.check')).toHaveLength(1);
    expect(anthropic.asked('reviewer.check')).toEqual([]);
  });

  it('retries when guardrails checking fails', async () => {
    const { guardrails } = worker.worker.services.ports;
    const original = guardrails.runChecks;
    guardrails.runChecks = async () => {
      throw new Error('guardrails unavailable');
    };
    try {
      await worker.add('draft.run_checks', { org_id, draft_version_id: app.main.api.ids.next() });
      expect(done(await worker.work(), 'draft.run_checks')).toEqual(['tried_again']);
    } finally {
      guardrails.runChecks = original;
    }
  });
});

describe('the agents', () => {
  it('handle run.trigger, run.step, and run.orchestrator_turn side effects and errors', async () => {
    const product = await buildProduct(app.build, { org_id, name: 'AgentsTest' });
    const [event] = await app.events();
    if (event === undefined) throw new Error('No event');
    await worker.add('run.trigger', { org_id, event_number: Number(event.number) });
    expect(done(await worker.work(), 'run.trigger')).toEqual(['done']);

    const { agents, engine } = worker.worker.services;
    const { runId } = await agents.asJob({ orgId: org_id, jobKind: 'run.trigger' }, (call) =>
      startRun(call, agents, {
        orgId: org_id,
        productId: product.id,
        agent: { type: 'researcher' },
        trigger: 'event',
        brief: { question: 'What changed?' },
      }),
    );
    expect(await app.find('runs', runId)).toMatchObject({ state: 'queued' });
    await worker.work();
    expect(await app.find('runs', runId)).not.toMatchObject({ state: 'queued' });

    await worker.add('run.orchestrator_turn', { org_id });
    expect(done(await worker.work(), 'run.orchestrator_turn')).toEqual(['done']);

    const origWork = engine.work;
    const origAsJob = agents.asJob;
    engine.work = async () => {
      throw new Error('engine down');
    };
    agents.asJob = (async () => {
      throw new Error('agent db down');
    }) as typeof agents.asJob;
    try {
      await worker.add('run.trigger', { org_id, event_number: Number(event.number) });
      await worker.add('run.step', { org_id, run_id: app.main.api.ids.next() });
      await worker.add('run.orchestrator_turn', { org_id });
      const ends = await worker.work();
      expect(done(ends, 'run.trigger')).toEqual(['tried_again']);
      expect(done(ends, 'run.step')).toEqual(['tried_again']);
      expect(done(ends, 'run.orchestrator_turn')).toEqual(['tried_again']);
    } finally {
      engine.work = origWork;
      agents.asJob = origAsJob;
    }
  });
});

describe('eval.shadow', () => {
  let shadowed: TestWorker;
  beforeAll(async () => {
    // The run asks one route, `knowledge.search`, and finds nothing.
    const call = async () => ({ status: 'ok', data: { items: [] } }) as never;
    const { pipeline } = worker.worker.services;
    shadowed = await createTestWorker(app, {
      parts: { pipeline: { call, runApproved: pipeline.runApproved } },
    });
  });
  afterAll(() => shadowed.close());

  /** A layer of the platform with a version that is live, and what makes a draft of it. */
  async function layerOf(values: { layer: string; product_type?: string }, items: string[]) {
    const { id: instruction_id } = await app.build.row('instructions', { org_id: null, ...values });
    let version = 0;
    const draft = async (texts: string[]) => {
      version += 1;
      const { id } = await app.build.row('instruction_versions', {
        org_id: null,
        instruction_id,
        version,
        author_kind: 'platform_admin',
        items: JSON.stringify(texts.map((text, at) => ({ id: `i${at}`, version: 1, text }))),
      });
      return id;
    };
    const current_version_id = await draft(items);
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.updateTable('instructions').set({ current_version_id }).where('id', '=', instruction_id).execute(),
    );
    return draft;
  }

  it('asks a candidate instruction and a candidate playbook what the live version answered', async () => {
    const { anthropic, gemini } = app.fakes.providers;
    const providers = [anthropic, gemini];
    const asked = (task: string) => providers.flatMap((provider) => provider.asked(task));
    const task = 'researcher.report';
    const forEveryAgent = await layerOf({ layer: 'platform' }, ['The live base']);
    const ofPlaybook = await layerOf({ layer: 'playbook', product_type: 'open_source' }, [
      'The live playbook',
    ]);
    const instructionVersionId = await forEveryAgent(['The new base']);
    const { id: playbookVersionId } = await app.build.row('playbook_versions', {
      product_type: 'open_source',
      version: 2,
      instruction_version_id: await ofPlaybook(['The new playbook']),
    });

    // A run of the engine, whose prompt is stored as every run's is.
    const { services } = shadowed.worker;
    const product = await buildProduct(app.build, { org_id, name: 'Swap', type: 'open_source' });
    for (const provider of providers) {
      provider.script('researcher.search', { text: 'There is no page' });
      provider.script(task, { output: { findings: [], not_found: [], unread: [] } });
    }
    const { runId } = await services.agents.asJob({ orgId: org_id, jobKind: 'run.trigger' }, (call) =>
      startRun(call, services.agents, {
        orgId: org_id,
        productId: product.id,
        agent: { type: 'researcher' },
        trigger: 'event',
        brief: { question: 'Who asks for offline tools?' },
      }),
    );
    expect(done(await shadowed.work(), 'run.step')).toEqual(['done']);
    const stored = await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.selectFrom('run_content').select('content').where('run_id', '=', runId).execute(),
    );
    const whole = stored.map(({ content }) => content as { once?: string; value?: unknown });
    const blocks = whole.find(({ once }) => once === 'prompt')?.value as PromptBlock[];
    expect(closingOf(blocks)).not.toBe('');

    for (const [candidate, before, after] of [
      [{ instructionVersionId }, 'The live base', 'The new base'],
      [{ playbookVersionId }, 'The live playbook', 'The new playbook'],
    ] as const) {
      const startsAt = app.clock.now();
      const { id } = await services.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        startShadowRun(trx, {
          task,
          ...candidate,
          liveShare: 1,
          costCeilingMicros: 1_000_000,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 86_400_000),
          startedBy: null,
        }),
      );
      for (const provider of providers) {
        provider.reset();
        provider.script(task, { text: 'An answer' });
        provider.script('eval.grade', { output: { grade: 'same', reason: 'Alike' } });
      }
      await services.ports.model.call({
        task,
        orgId: org_id,
        runId,
        system: systemOf(blocks),
        messages: [openingOf(blocks, 'Begin.')],
        mayShadow: true,
      });
      expect(done(await shadowed.work(), 'eval.shadow')).toEqual(['done']);
      const [live, other] = asked(task).map(({ system }) => system.map(({ text }) => text));
      expect(live?.some((text) => text.includes(before))).toBe(true);
      expect(other).toEqual(live?.map((text) => text.replace(before, after)));
      const calls = await services.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        trx.selectFrom('shadow_calls').select('grade').where('shadow_run_id', '=', id).execute(),
      );
      expect(calls).toEqual([{ grade: 'same' }]);
      await services.shadows.end(id, 'by_hand', null);
    }
  });
});

describe('a switch of the platform', () => {
  it('that is lifted moves the dates of every organization', async () => {
    const { jobCall } = await import('../src/api.ts');
    const { clock, ids, admin, jobs } = worker.worker.services;
    await admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      jobCall({ trx, jobKind: 'event.dispatch', orgId: null, clock, ids, jobs, server: 'admin' }).emit({
        name: 'pause.ended',
        record: { kind: 'feature_switch', id: ids.next() },
        params: { paused: 'platform', product_id: null, kind_of_work: 'agents' },
      }),
    );
    const computed = (await worker.work()).filter(({ kind }) => kind === 'runway.compute');
    const orgs = computed.map((end) => end.org_id);
    expect(orgs).toEqual(expect.arrayContaining([codonic.id, tidewater.id]));
  });
});

describe('knowledge.embed', () => {
  it('gives an item its vector, as the platform', async () => {
    const { id } = await app.build.row('knowledge_items', {
      kind: 'tactic',
      title: 'Answer first',
      statement: 'An answer that opens with the answer is read to its end.',
      surface: 'oss',
      evidence_strength: 'documented',
      confidence: 'high',
    });
    await worker.add('knowledge.embed', { knowledge_item_id: id });
    expect(done(await worker.work(), 'knowledge.embed')).toEqual(['done']);
    expect((await app.find('knowledge_items', id))?.embedding_model).toBeTruthy();
  });

  it('retries when the embedding model fails', async () => {
    const { id } = await app.build.row('knowledge_items', {
      kind: 'tactic',
      title: 'Fails',
      statement: 'Embedding throws.',
      surface: 'oss',
      evidence_strength: 'documented',
      confidence: 'high',
    });
    const { model } = worker.worker.services.ports;
    const original = model.embed;
    model.embed = async () => {
      throw new Error('embedding outage');
    };
    try {
      await worker.add('knowledge.embed', { knowledge_item_id: id });
      expect(done(await worker.work(), 'knowledge.embed')).toEqual(['tried_again']);
    } finally {
      model.embed = original;
    }
  });

  it('is queued by the schedule target only when a non-retired item lacks a current vector', async () => {
    const check = () =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        unembeddedKnowledge(trx, app.clock.now()),
      );
    // Mark all existing non-retired items embedded with the current model first.
    const current = await app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
      const { loadRoute } = await import('@superseo/llm');
      return (await loadRoute(trx, 'embed.text', null))?.pairs[0]?.model ?? null;
    });
    expect(current).toBeTruthy();
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('knowledge_items')
        .set({ embedding: `[${Array(1536).fill(0).join(',')}]`, embedding_model: current })
        .where('state', '!=', 'retired')
        .execute(),
    );
    expect(await check()).toEqual([]);

    // A retired item without a vector does not trigger a run.
    await app.build.row('knowledge_items', {
      kind: 'tactic',
      title: 'Retired without vector',
      statement: 'Ignored by the schedule.',
      surface: 'oss',
      evidence_strength: 'documented',
      confidence: 'high',
      state: 'retired',
      retired_at: app.clock.now(),
    });
    expect(await check()).toEqual([]);

    // A live item without a vector triggers a single `knowledge.embed:all` run with `{}`.
    const live = await app.build.row('knowledge_items', {
      kind: 'tactic',
      title: 'Missing vector',
      statement: 'Triggers the schedule.',
      surface: 'oss',
      evidence_strength: 'documented',
      confidence: 'high',
    });
    expect(await check()).toEqual([{ id: 'all', payload: {} }]);
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('knowledge_items')
        .set({ embedding: `[${Array(1536).fill(0).join(',')}]`, embedding_model: 'old-embedding-model' })
        .where('id', '=', live.id)
        .execute(),
    );
    expect(await check()).toEqual([{ id: 'all', payload: {} }]);
  });
});
