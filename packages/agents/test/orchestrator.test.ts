import { describe, expect, it } from 'vitest';
import { loadMainContracts, toolsFor } from '../src/tools.ts';
import { scheduledTurn } from '../src/turns.ts';
import { id, useTypes } from './typed.ts';

const types = useTypes();
const daily = async () => {
  types.world.script('orchestrator.turn', { text: 'The shares stay as they are' });
  const run = await scheduledTurn(types.world.deps, { orgId: types.world.orgId, productId: null });
  expect(await types.world.work(run?.runId ?? '')).toEqual({ state: 'done' });
};
const lost = async (product_ids: string[]) => {
  types.answers({ 'connection.get': { product_ids } });
  await types.on('connection.lost', { kind: 'connection', id: id() });
};

describe('the Orchestrator', () => {
  it('reads what every product stands at, and changes nothing where nothing changed', async () => {
    types.answers({
      'queue.runway_get': { first_stop: { name: 'The posts of Swap stop in two days' } },
      'agent.list': { items: [] },
    });
    await daily();
    expect(types.shown('orchestrator.turn')).toContain('The posts of Swap stop in two days');
    expect(types.world.made('agent.directive_set')).toHaveLength(0);
    expect(types.world.made('budget.set')).toHaveLength(0);
  });

  it('asks the person about an escalation that needs them, and decides the others itself', async () => {
    const escalation = { id: id(), subject: 'price', question: 'May we name the price?' };
    types.answers({ 'agent.list': { items: [{ product_id: id(), escalations: [escalation] }] } });
    types.world.script('decide.judge', {
      output: { choice: 'ask', confidence: 0.9, reason: 'Only they know' },
    });
    await daily();
    expect(types.inputs('chat.thread_open')).toMatchObject([
      { subject: 'price', title: 'May we name the price?' },
    ]);
    types.world.script('decide.judge', {
      output: { choice: 'wait', confidence: 0.9, reason: 'It can wait' },
    });
    await daily();
    expect(types.world.made('chat.thread_open')).toHaveLength(1);
  });

  it('brings the first blocked product to the person first even in reverse display order', async () => {
    const later = id(),
      soon = id();
    types.answers({
      'agent.list': {
        items: [later, soon].map((product_id) => ({
          product_id,
          escalations: [{ id: id(), question: 'Reconnect my account?', subject: `connect.${product_id}` }],
        })),
      },
      'queue.runway_get': {
        products: [
          { product_id: later, first_stop_at: '2027-01-12T02:00:00Z' },
          { product_id: soon, first_stop_at: '2027-01-10T02:00:00Z' },
        ],
      },
    });
    const decision = {
      output: { choice: 'ask', confidence: 0.97, reason: 'Only the owner can grant access' },
    };
    types.world.script('decide.judge', decision, decision);
    await daily();
    expect(types.inputs('chat.thread_open')).toMatchObject([
      { anchor: { kind: 'product', id: soon } },
      { anchor: { kind: 'product', id: later } },
    ]);
  });
  it('explains how to resolve an escalation or join the owner thread on the real tool schemas', async () => {
    const tools = toolsFor(['agent.directive_set', 'chat.thread_open'], await loadMainContracts());
    expect(JSON.stringify(tools?.find((t) => t.name === 'agent__directive_set'))).toContain(
      'open escalation',
    );
    expect(JSON.stringify(tools?.find((t) => t.name === 'chat__thread_open'))).toContain(
      'joins the open thread',
    );
  });

  it('looks at a lost connection only where more than one product rests on it', async () => {
    await lost([id()]);
    expect(types.world.asked('orchestrator.turn')).toHaveLength(0);
    await lost([id(), id()]);
    expect(types.world.asked('orchestrator.turn')).toHaveLength(1);
  });
});
