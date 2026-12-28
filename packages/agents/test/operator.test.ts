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

  it('passes venue tags and disclosure rules into the prompt and instructs setting them', async () => {
    const venue_id = id();
    types.answers({
      'venue.get': {
        id: venue_id,
        browser_rule: {
          hosts: ['reddit.com'],
          search_fields: [],
          may_write: true,
          reads_per_hour_most: 10,
          code_sender: null,
        },
        tags: ['Brand Affiliate'],
        disclosure_maker: { required: true, how: 'Set the Brand Affiliate tag.' },
        disclosure_ai: { required: true, how: 'Disclose AI assistance.' },
      },
    });
    types.world.script('operator.act', met);
    await types.run(
      'operator',
      {
        session_id,
        venue_id,
        goal: 'The post stands at an address with Brand Affiliate set',
        approval_id: id(),
        payload: { body: 'It runs offline.' },
      },
      'signed_in',
    );
    const shown = types.shown('operator.act');
    expect(shown).toContain('Brand Affiliate');
    expect(shown).toContain('Set the Brand Affiliate tag.');
    expect(shown).toContain('Disclose AI assistance.');
    expect(shown).toContain('affiliation tags or marks');
  });

  it.each([
    ['it comes back', 'handoff.returned', 'returned'],
    ['the person stops the session', 'session.closing', 'closing'],
    ['the session is stopped', 'session.stopped', 'stopped'],
  ] as const)(
    'waits while a person has the session, and goes on when %s',
    async (_what, name, state_after) => {
      const session_id = id();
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
      // What happens to another session wakes nobody.
      const record = name.startsWith('handoff')
        ? { kind: 'handoff', id: handoff }
        : { kind: 'browser_session', id: session_id };
      const product_id = types.world.productId;
      await types.world.emit({ name, record: { ...record, id: id() }, product_id, state_after });
      await types.world.drain();
      expect((await types.world.run(runId)).run.state).toBe('waiting');
      await types.world.emit({ name, record, product_id, state_after });
      await types.world.drain();
      expect((await types.world.run(runId)).run.state).toBe('done');
    },
  );

  it('has the ceiling without progress that the manifest names', () => {
    expect(types.world.deps.catalog.get('operator').noProgressSeconds).toBe(180);
    expect(agentType('operator').model_tasks).toEqual(['operator.act']);
  });
});
