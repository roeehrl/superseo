import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { createTestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildAgent,
  buildAgentDirective,
  buildAgentNote,
  buildAgentType,
  buildBudget,
  buildChatMessage,
  buildChatThread,
  buildEvalRun,
  buildEvaluation,
  buildInstruction,
  buildInstructionCase,
  buildInstructionVersion,
  buildKnowledgeItem,
  buildKnowledgeSource,
  buildKnowledgeSupport,
  buildKnowledgeVersion,
  buildLearningProposal,
  buildModelCall,
  buildOrgKnowledgePref,
  buildOrgLesson,
  buildPlaybookVersion,
  buildRun,
  buildRunContent,
  buildRunStep,
} from '../../src/builders/knowledge_agents.ts';
import { buildProduct } from '../../src/builders/product.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, people, seedWorld, tidewater, type World } from '../../src/world/index.ts';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
const clock = createTestClock();
const owners: { org_id: string; product_id: string; identity_id: string }[] = [];

beforeAll(async () => {
  database = await createTestDatabase();
  world = await seedWorld(database.owner, clock);
  for (const [{ id }, person] of [
    [codonic, people.dana],
    [tidewater, people.ravi],
  ] as const) {
    const product = await buildProduct(world.build, { org_id: id });
    owners.push({ org_id: id, product_id: product.id, identity_id: person.identityId });
  }
});

afterAll(() => database?.drop());

const first = () => owners[0] as (typeof owners)[number];

describe('builders of migration 0130', () => {
  it('makes a row of each table of the platform, twice', async () => {
    const { build } = world;
    const evaluation = await buildEvaluation(build);
    expect((await buildEvaluation(build)).id).not.toBe(evaluation.id);
    for (let n = 0; n < 2; n += 1) {
      expect(await buildEvalRun(build, { evaluation_id: evaluation.id })).toMatchObject({
        evaluation_id: evaluation.id,
        passed: null,
      });
    }
    const item = await buildKnowledgeItem(build);
    expect(item.state).toBe('live');
    expect((await buildKnowledgeItem(build)).id).not.toBe(item.id);
    for (const make of [buildKnowledgeSource, buildKnowledgeVersion, buildKnowledgeSupport]) {
      for (let n = 0; n < 2; n += 1) {
        expect(await make(build, { item_id: item.id })).toMatchObject({ item_id: item.id });
      }
    }
    const types = [await buildAgentType(build), await buildAgentType(build)];
    expect(types.map((type) => type.key)).toEqual(agentTypeKeys.slice(0, 2));
    expect((await buildPlaybookVersion(build)).state).toBe('draft');
    expect((await buildPlaybookVersion(build)).state).toBe('draft');
    expect(await buildLearningProposal(build)).toMatchObject({
      org_id: null,
      scope: 'platform',
      state: 'proposed',
    });
    const layer = await buildInstruction(build);
    expect(layer).toMatchObject({ org_id: null, layer: 'platform' });
    expect(await buildInstructionVersion(build, { org_id: null, instruction_id: layer.id })).toMatchObject({
      state: 'draft',
      author_kind: 'platform_admin',
    });
    expect((await buildInstruction(build, { product_type: 'appliance' })).layer).toBe('playbook');
    expect((await buildModelCall(build, { org_id: null })).org_id).toBeNull();
  });

  it('makes a row of each table of an organization, for both of them', async () => {
    const { build } = world;
    const item = await buildKnowledgeItem(build);
    for (const { org_id, product_id, identity_id } of owners) {
      const expected = { org_id };
      const of = { org_id, product_id };

      expect(await buildLearningProposal(build, { org_id })).toMatchObject({ scope: 'organization' });
      expect(await buildLearningProposal(build, of)).toMatchObject({ ...of, scope: 'product' });
      expect(await buildOrgKnowledgePref(build, { org_id, item_id: item.id })).toMatchObject(expected);
      expect(await buildOrgKnowledgePref(build, { ...of, item_id: item.id, kind: 'veto' })).toMatchObject(of);

      const own = await buildAgent(build, { org_id });
      expect(own).toMatchObject({ kind: 'custom', paused: false });
      expect((await buildAgent(build, { org_id })).id).not.toBe(own.id);
      expect(await buildAgent(build, of)).toMatchObject({ ...of, kind: 'supervisor' });
      expect((await buildAgent(build, { org_id, kind: 'orchestrator' })).agent_type).toBe('orchestrator');

      const layer = await buildInstruction(build, { org_id });
      expect(layer).toMatchObject({ org_id, layer: 'organization' });
      expect((await buildInstruction(build, of)).layer).toBe('product');
      expect((await buildInstruction(build, { org_id, agent_id: own.id })).layer).toBe('role');
      expect((await buildInstruction(build, { org_id, layer: 'role' })).agent_type).toBe('drafter');
      for (let n = 0; n < 2; n += 1) {
        expect(await buildInstructionVersion(build, { org_id, instruction_id: layer.id })).toMatchObject({
          org_id,
          state: 'draft',
        });
        expect(await buildInstructionCase(build, { org_id })).toMatchObject(expected);
        expect((await buildOrgLesson(build, { org_id })).state).toBe('proposed');
      }
      expect(await buildOrgLesson(build, of)).toMatchObject({ ...of, scope: 'product' });

      const run = await buildRun(build, { org_id });
      expect(run).toMatchObject({ org_id, state: 'queued', agent_type: 'orchestrator' });
      expect(await buildRun(build, of)).toMatchObject({ ...of, agent_type: 'supervisor' });
      expect(await buildAgentDirective(build, of)).toMatchObject(of);
      expect(await buildAgentDirective(build, of)).toMatchObject(of);

      const thread = await buildChatThread(build, { org_id, owner_identity_id: identity_id });
      expect(thread).toMatchObject({ org_id, is_shared: false });
      expect(
        await buildChatMessage(build, { org_id, thread_id: thread.id, owner_identity_id: identity_id }),
      ).toMatchObject({ org_id, thread_id: thread.id });
      expect(await buildAgentNote(build, { org_id, agent_id: own.id })).toMatchObject({
        org_id,
        version: 1,
      });
      expect(await buildAgentNote(build, { org_id, agent_id: own.id })).toMatchObject(expected);

      const step = await buildRunStep(build, { org_id, run_id: run.id });
      expect(step).toMatchObject({ org_id, state: 'running', created_at: clock.now() });
      expect((await buildRunStep(build, { org_id, run_id: run.id })).seq).not.toBe(step.seq);
      expect(await buildRunContent(build, { org_id, run_id: run.id })).toMatchObject(expected);
      expect(await buildRunContent(build, { org_id, run_id: run.id, is_shadow: true })).toMatchObject({
        is_shadow: true,
      });
      expect(await buildModelCall(build, { ...of, run_id: run.id })).toMatchObject(of);

      expect(await buildBudget(build, { org_id })).toMatchObject({ subject: 'organization' });
      expect(await buildBudget(build, of)).toMatchObject({ ...of, subject: 'product', period: 'day' });
      expect(await buildBudget(build, { org_id, agent_id: own.id })).toMatchObject({ subject: 'agent' });
    }
  });

  it('gives a later state what its table asks of it', async () => {
    const { build } = world;
    const { org_id, identity_id } = first();

    expect((await buildKnowledgeItem(build, { state: 'due' })).state).toBe('due');
    expect((await buildKnowledgeItem(build, { state: 'retired' })).retired_at).not.toBeNull();
    for (const state of ['comparing', 'compared', 'approved', 'rejected', 'rolled_back', 'expired']) {
      expect((await buildLearningProposal(build, { state })).state).toBe(state);
    }
    for (const state of ['in_evaluation', 'in_shadow', 'live', 'retired']) {
      expect((await buildPlaybookVersion(build, { state })).state).toBe(state);
    }
    const other = await buildProduct(build, { org_id });
    const layer = await buildInstruction(build, { org_id, product_id: other.id });
    for (const state of ['current', 'superseded']) {
      const version = await buildInstructionVersion(build, { org_id, instruction_id: layer.id, state });
      expect(version.made_current_at).not.toBeNull();
    }
    for (const state of ['applied', 'waiting_review', 'rejected', 'rolled_back', 'expired']) {
      expect((await buildOrgLesson(build, { org_id, state })).state).toBe(state);
    }
    for (const state of ['running', 'waiting', 'done', 'failed', 'stopped_budget', 'stopped']) {
      expect((await buildRun(build, { org_id, state })).state).toBe(state);
    }
    const run = await buildRun(build, { org_id });
    for (const state of ['done', 'failed', 'waiting']) {
      expect((await buildRunStep(build, { org_id, run_id: run.id, state })).state).toBe(state);
    }
    expect((await buildAgent(build, { org_id, paused: true })).paused_at).not.toBeNull();
    const asked = await buildChatThread(build, {
      org_id,
      owner_identity_id: identity_id,
      subject: 'connect the mailbox',
      is_shared: true,
    });
    expect(asked.opened_by_agent).toBe(true);
    const message = await buildChatMessage(build, {
      org_id,
      thread_id: asked.id,
      owner_identity_id: identity_id,
      is_shared: true,
    });
    expect(message.is_shared).toBe(true);
  });
});
