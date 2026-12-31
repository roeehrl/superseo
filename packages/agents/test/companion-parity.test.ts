/**
 * Full GUI & MCP parity tests for the system-wide Companion tools.
 * Every operation in `mainOperations` is accounted for, reachable through the Companion by an authorized role,
 * or explicitly refused as human-only (`agents: 'never'`) with its screen link.
 */
import { mainOperations } from '@superseo/api-contract/registry';
import { mainScreenManifest } from '@superseo/api-contract/screens';
import { beforeEach, describe, expect, it } from 'vitest';
import { startChat } from '../src/chat.ts';
import {
  buildCompanionTools,
  companionCatalogSummary,
  problemsOfCompanion,
  runCompanionTool,
} from '../src/companion-tools.ts';
import { createWorld, type World } from './world.ts';

let world: World;
let threadId: string;

beforeEach(async () => {
  world = await createWorld();
  const thread = await world.build.row('chat_threads', {
    org_id: world.orgId,
    owner_identity_id: world.personId,
    agent_id: world.supervisorId,
    agent_type: 'supervisor',
    product_id: world.productId,
  });
  threadId = thread.id;
});

async function ask(body: string, context?: Parameters<typeof startChat>[2]['context']) {
  await world.clock.advance(1_000);
  const message = await world.build.row('chat_messages', {
    org_id: world.orgId,
    thread_id: threadId,
    owner_identity_id: world.personId,
    author: 'person',
    body,
    created_at: world.clock.now(),
  });
  const { runId } = await world.asPerson('chat.send', (call) =>
    startChat(call, world.deps, {
      orgId: world.orgId,
      threadId,
      messageId: message.id,
      ...(context === undefined ? {} : { context }),
    }),
  );
  const worked = await world.work(runId);
  return { runId, worked };
}

describe('Companion GUI & MCP parity', () => {
  it('passes static parity validation for all mainOperations and screens', () => {
    expect(problemsOfCompanion()).toEqual([]);
    const summary = companionCatalogSummary();
    expect(summary.total).toBe(mainOperations.length);
    expect(summary.agentCallable + summary.humanOnly).toBe(mainOperations.length);
    expect(summary.humanOnly).toBe(31);
    expect(summary.screens).toBe(mainScreenManifest.screens.length);
  });

  it('exposes all 5 parity tools to write-capable roles and restricts read_only viewers', () => {
    const base = {
      kind: 'person_agent' as const,
      server: 'main' as const,
      channel: 'connector' as const,
      identityId: world.personId,
      name: 'Owner',
      orgId: world.orgId,
      membershipId: world.memberId,
      scopeOrgIds: null,
      loginId: null,
      tokenId: null,
      clientId: null,
      clientName: 'Companion',
    };
    const ownerTools = buildCompanionTools({ ...base, role: 'owner', level: 'administer' }).map(
      (t) => t.name,
    );
    expect(ownerTools).toEqual([
      'companion__operations',
      'companion__read',
      'companion__write',
      'companion__act',
      'companion__gui',
    ]);
    const viewerTools = buildCompanionTools({ ...base, role: 'viewer', level: 'read_only' }).map(
      (t) => t.name,
    );
    expect(viewerTools).toEqual(['companion__operations', 'companion__read', 'companion__gui']);
    const guiDef = buildCompanionTools({ ...base, role: 'viewer', level: 'read_only' }).find(
      (t) => t.name === 'companion__gui',
    );
    const guiProps = (guiDef?.schema.properties ?? {}) as Record<string, { enum?: string[] }>;
    expect(guiProps.action?.enum).toEqual(['look', 'open_link']);
  });

  it('discovers schemas via companion__operations and executes ops beyond Supervisor list', async () => {
    world.script(
      'chat.reply',
      {
        toolCalls: [
          { name: 'companion__operations', input: { operation: 'settings.update' } },
          { name: 'companion__write', input: { operation: 'plan.item_accept', input: { item_id: 'abc' } } },
        ],
      },
      { text: 'Accepted the plan item.' },
    );
    const { worked } = await ask('Accept that plan item and check settings.update schema');
    expect(worked).toEqual({ state: 'done' });
    const acceptCall = world.calls.find((call) => call.operation === 'plan.item_accept');
    expect(acceptCall?.caller.kind).toBe('person_agent');
    expect(acceptCall?.input).toEqual({ item_id: 'abc' });
  });

  it('enforces confirm flag separation on DANGER operations via companion__act', async () => {
    world.script(
      'chat.reply',
      {
        toolCalls: [
          {
            name: 'companion__act',
            input: { operation: 'product.pause', input: { product_id: world.productId }, confirm: false },
          },
          {
            name: 'companion__act',
            input: { operation: 'product.pause', input: { product_id: world.productId }, confirm: true },
          },
        ],
      },
      { text: 'Paused after preview.' },
    );
    const { worked } = await ask('Pause this product');
    expect(worked).toEqual({ state: 'done' });
    const pauses = world.calls.filter((call) => call.operation === 'product.pause');
    expect(pauses.map((p) => p.confirm)).toEqual([false, true]);
  });

  it('injects live screen context, snapshot, and focused anchor into chat.reply prompt', async () => {
    world.script('chat.reply', { text: 'I see Onboard4Plan and the MacUpdate row.' });
    const { worked } = await ask('Explain this item', {
      screen: 'Onboard4Plan',
      address: '/p/sauber/setup/plan',
      title: 'The first plan',
      product_id: world.productId,
      anchor: { kind: 'plan_item', id: world.productId, name: 'Submit Sauber to MacUpdate' },
      page: {
        headings: ['The first plan: 14 items'],
        tables: [{ label: 'Stores', columns: ['Item'], rows: [['Submit Sauber to MacUpdate']] }],
      },
    });
    expect(worked).toEqual({ state: 'done' });
    const [request] = world.asked('chat.reply');
    const serialized = JSON.stringify([request?.system, request?.messages]);
    expect(serialized).toContain('Onboard4Plan');
    expect(serialized).toContain('/p/sauber/setup/plan');
    expect(serialized).toContain('Submit Sauber to MacUpdate');
    expect(serialized).toContain('Open screen snapshot');
  });

  it('refuses calling an operation through the wrong effect tool', async () => {
    const out = await runCompanionTool(
      { deps: world.deps, session: {} } as never,
      {
        kind: 'person_agent',
        server: 'main',
        channel: 'connector',
        identityId: world.personId,
        name: 'Owner',
        orgId: world.orgId,
        membershipId: world.memberId,
        role: 'owner',
        scopeOrgIds: null,
        level: 'administer',
        loginId: null,
        tokenId: null,
        clientId: null,
        clientName: 'Companion',
      },
      undefined,
      'k1',
      'companion__read',
      { operation: 'product.update', input: {} },
    );
    expect(out?.isError).toBe(true);
    expect(out?.text).toContain('companion__write');
  });

  it('builds exact links for companion__gui open_link without mutating state', async () => {
    const out = await runCompanionTool(
      { deps: world.deps, session: {} } as never,
      {
        kind: 'person_agent',
        server: 'main',
        channel: 'connector',
        identityId: world.personId,
        name: 'Owner',
        orgId: world.orgId,
        membershipId: world.memberId,
        role: 'viewer',
        scopeOrgIds: null,
        level: 'read_only',
        loginId: null,
        tokenId: null,
        clientId: null,
        clientName: 'Companion',
      },
      undefined,
      'k2',
      'companion__gui',
      { action: 'open_link', screen: 'Onboard4Plan', params: { product: 'sauber' } },
    );
    expect(out?.isError).toBe(false);
    expect(out?.text).toContain('/p/sauber/setup/plan');
  });
});
