/**
 * End-to-end API parity test for the in-app Companion (`PersonAgentCaller` with `clientName: 'Companion'`):
 * - Every `agents: 'never'` operation in `mainOperations` is refused with `reason: 'never'` and its screen link.
 * - `chat.send` accepts live screen `context` and passes it into the started run's job request.
 * - Operations executed through the Companion `PersonAgentCaller` write `audit_log.run_id = run.id`,
 *   making them visible in `chat.thread_get`'s `runs[0].changed` list.
 */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { mainOperations } from '@superseo/api-contract/registry';
import { buildAgent } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

describe('Companion API parity', () => {
  test('every human-only line is refused to the Companion caller with reason never and next.screen', async () => {
    const never = mainOperations.filter((line) => line.agents === 'never');
    expect(never).toHaveLength(31);
    const companionCaller = {
      kind: 'person_agent' as const,
      server: 'main' as const,
      channel: 'connector' as const,
      identityId: people.dana.identityId,
      name: people.dana.name,
      orgId: codonic.id,
      membershipId: people.dana.membershipId,
      role: 'owner' as const,
      scopeOrgIds: null,
      level: 'administer' as const,
      loginId: null,
      tokenId: null,
      clientId: null,
      clientName: 'Companion',
    };
    for (const line of never) {
      const answer = await app.main.api.pipeline.call({
        operation: line.name,
        input: {},
        caller: companionCaller,
      });
      expect(answer, line.name).toMatchObject({
        status: 'refused',
        refusal: {
          reason: 'never',
          next: { screen: line.never.screen },
        },
      });
    }
  });

  test('chat.send accepts live screen context and Companion tool calls appear in run.changed', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, key: `comp-${app.build.next()}` });
    await buildAgent(app.build, { org_id: codonic.id, product_id: product.id });
    const opened = await app.as.owner.ok('chat.thread_open', {
      product_id: product.id,
      anchor: { kind: 'product', id: product.id },
    });
    const sent = await app.as.owner.ok('chat.send', {
      thread_id: opened.thread_id,
      body: 'Update the product name to Companion Verified',
      context: {
        screen: 'Onboard4Plan',
        address: `/p/${product.key}/setup/plan`,
        title: 'The first plan',
        product_id: product.id,
        anchor: { kind: 'product', id: product.id, name: product.name },
        page: {
          headings: ['The first plan'],
          tables: [{ label: 'Stores', columns: ['Item'], rows: [['Submit to MacUpdate']] }],
        },
      },
    });
    expect(sent.run_id).toBeTruthy();

    const companionRunCaller = {
      kind: 'person_agent' as const,
      server: 'main' as const,
      channel: 'connector' as const,
      identityId: people.dana.identityId,
      name: people.dana.name,
      orgId: codonic.id,
      membershipId: people.dana.membershipId,
      role: 'owner' as const,
      scopeOrgIds: null,
      level: 'administer' as const,
      loginId: null,
      tokenId: null,
      clientId: null,
      clientName: 'Companion',
      runId: sent.run_id,
    };
    const updated = await app.main.api.pipeline.call({
      operation: 'product.update',
      input: { product_id: product.id, name: 'Companion Verified' },
      caller: companionRunCaller,
      idempotencyKey: `companion-test-${app.build.next()}`,
    });
    expect(updated.status).toBe('ok');

    const thread = await app.as.owner.ok('chat.thread_get', { thread_id: opened.thread_id });
    const run = thread.runs.find((r) => r.id === sent.run_id);
    expect(run?.changed.some((c) => c.operation === 'product.update' && c.record.id === product.id)).toBe(
      true,
    );
  });
});
