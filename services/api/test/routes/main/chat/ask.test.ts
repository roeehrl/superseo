/** A coding agent asks an agent of the platform. Chapter 05 section 5: `superseo_ask` sends a message. */
import { codonic, people } from '@superseo/api/testing';
import { buildAgent } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createMcpTest, type McpTest } from '../../../../src/mcp/test/app.ts';

const org_id = codonic.id;
let mcp: McpTest;
beforeAll(async () => {
  mcp = await createMcpTest();
  await buildAgent(mcp.app.build, { org_id, kind: 'orchestrator' });
});
afterAll(() => mcp.close());

test('the tool opens a thread of the person, and a run of the agent answers in it', async () => {
  const dana = mcp.agent();
  const { answer } = await dana.use('ask', { message: 'What is next?', seconds: 0 });
  expect(answer).toMatchObject({ status: 'ok', data: { settled: false, run_id: expect.any(String) } });
  const run = await mcp.app.find('runs', answer.data.run_id);
  expect(run).toMatchObject({ agent_type: 'orchestrator', product_id: null, trigger: 'person' });
  const answeredIn = (run?.trigger_detail as { thread_id?: string } | undefined)?.thread_id ?? '';
  expect(await mcp.app.find('chat_threads', answeredIn)).toMatchObject({
    owner_identity_id: people.dana.identityId,
    is_shared: false,
    title: 'What is next?',
  });
});

test('about a record, the supervisor of its product is asked', async () => {
  const product = await buildProduct(mcp.app.build, { org_id });
  const supervisor = await buildAgent(mcp.app.build, { org_id, product_id: product.id });
  const { answer } = await mcp.agent().use('ask', {
    message: 'Is it ready?',
    product_id: product.id,
    seconds: 0,
  });
  expect(answer).toMatchObject({ status: 'ok' });
  expect(await mcp.app.find('runs', answer.data.run_id)).toMatchObject({ agent_id: supervisor.id });
});

test('forwards traceContext from chat.send into the started chat run', async () => {
  const traceContext = '00-9af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
  const opened = await mcp.app.as.member.ok('chat.thread_open', {});
  const answer = await mcp.app.main.api.pipeline.call({
    caller: {
      kind: 'person',
      server: 'main',
      name: 'Lin Wei',
      channel: 'app',
      orgId: org_id,
      identityId: people.lin.identityId,
      membershipId: people.lin.membershipId,
      role: 'member',
      sessionId: null,
      scopeOrgIds: null,
      signedInAt: mcp.app.clock.now(),
    },
    operation: 'chat.send',
    input: { thread_id: opened.thread_id, body: 'Trace check?' },
    idempotencyKey: 'trace-chat-send-001',
    traceContext,
  });
  expect(answer.status).toBe('ok');
  if (answer.status !== 'ok') throw new Error('expected ok');
  const data = answer.data as { run_id: string };
  expect(await mcp.app.find('runs', data.run_id)).toMatchObject({
    trace_context: traceContext,
  });
});
