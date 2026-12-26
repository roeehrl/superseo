import { agentType } from '@superseo/api-contract/manifest/agents';
import { describe, expect, it } from 'vitest';
import { id, useTypes } from './typed.ts';

const types = useTypes();
const session_id = id();
const met = {
  output: {
    outcome: 'goal_met',
    value: null,
    url: 'https://n.example/post/1',
    evidence: { passage: null, screenshot_file_id: null },
    why: '',
    handoff_reason: null,
  },
};

describe('the Operator', () => {
  it('is given the approved payload as it stands, in a signed-in session', async () => {
    const approval_id = id();
    types.world.script('operator.act', met);
    const { run, result } = await types.run(
      'operator',
      {
        session_id,
        goal: 'The post stands at an address',
        approval_id,
        payload: { body: 'It runs offline.' },
      },
      'signed_in',
    );
    expect(run.state).toBe('done');
    expect(result).toMatchObject({ value: { outcome: 'goal_met', url: 'https://n.example/post/1' } });
    const shown = types.shown('operator.act');
    expect(shown).toContain(approval_id);
    expect(shown).toContain('It runs offline.');
  });

  it('waits while a person has the session, and goes on when it comes back', async () => {
    const handoff = id();
    types.answers({ 'browser.handoff_open': { id: handoff } });
    types.world.script(
      'operator.act',
      { toolCalls: [{ name: 'browser__handoff_open', input: { session_id, reason: 'captcha' } }] },
      met,
    );
    const runId = await types.world.start({
      agent: { type: 'operator' },
      brief: { session_id, goal: 'The value of the page' },
      mode: 'open_web',
    });
    await types.world.work(runId);
    expect((await types.world.run(runId)).run.state).toBe('waiting');
    await types.world.emit({
      name: 'handoff.returned',
      record: { kind: 'handoff', id: handoff },
      product_id: types.world.productId,
      state_after: 'returned',
    });
    await types.world.drain();
    expect((await types.world.run(runId)).run.state).toBe('done');
  });

  it('has the ceiling without progress that the manifest names', () => {
    expect(types.world.deps.catalog.get('operator').noProgressSeconds).toBe(180);
    expect(agentType('operator').model_tasks).toEqual(['operator.act']);
  });
});
