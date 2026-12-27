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
