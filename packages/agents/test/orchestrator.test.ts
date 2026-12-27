import { describe, expect, it } from 'vitest';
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

  it('looks at a lost connection only where more than one product rests on it', async () => {
    await lost([id()]);
    expect(types.world.asked('orchestrator.turn')).toHaveLength(0);
    await lost([id(), id()]);
    expect(types.world.asked('orchestrator.turn')).toHaveLength(1);
  });
});
