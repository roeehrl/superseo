import { describe, expect, it } from 'vitest';
import { fact, id, outside, useTypes } from './typed.ts';
import { ok } from './world.ts';

const types = useTypes();
const task_id = id();
const venue = {
  id: id(),
  name: 'The network',
  text_tier: 'draft_ok',
  disclosure_maker: { required: true },
  links_max: 1,
};
const draft = (more = {}) => ({
  output: {
    kind: 'draft',
    title: null,
    body: 'I make Swap. It runs offline.',
    fields: {},
    language: 'en',
    claims: [{ claim: 'It runs offline', fact_id: fact.id }],
    claims_left_out: [],
    has_disclosure: true,
    link_after: null,
    notes: '',
    ...more,
  },
});
const brief = {
  kind: 'brief',
  fact_ids: [fact.id],
  structure: ['Answer first'],
  timing: 'Today',
  do_not: ['Link'],
  gates: [],
  why: null,
};
const place = (more = {}) =>
  types.answers({
    'task.get': () =>
      ok(
        { id: task_id, venue_id: venue.id },
        { outside: [outside('https://n.example/1', 'Which tool runs offline?', 'thread')] },
      ),
    'venue.get': { ...venue, ...more },
  });

describe('the Drafter', () => {
  it('saves the text with the fact of each claim, and reads the thread as data', async () => {
    place();
    types.world.script('drafter.write', draft());
    await types.run('drafter', { task_id, leave_out: ['the price'] });
    expect(types.inputs('draft.save')).toMatchObject([
      { task_id, draft_id: null, kind: 'text', has_disclosure: true, facts_used: [{ fact_id: fact.id }] },
    ]);
    const [request] = types.world.asked('drafter.write');
    const system = request?.system.map(({ text }) => text).join('\n');
    expect(system).toContain('the price');
    expect(system).toContain('best in class');
    expect(system).not.toContain('Which tool runs offline?');
    expect(JSON.stringify(request?.messages)).toContain('Which tool runs offline?');
  });

  it('writes no prose where the place is brief_only', async () => {
    place({ text_tier: 'brief_only' });
    types.world.script('drafter.brief', { output: brief });
    await types.run('drafter', { task_id });
    expect(types.world.asked('drafter.write')).toHaveLength(0);
    const [saved] = types.inputs('draft.save');
    expect(saved).toMatchObject({ kind: 'brief', facts_used: [fact.id], brief: { timing: 'Today' } });
    expect(saved).not.toHaveProperty('body');
    expect(saved?.brief).not.toHaveProperty('why');
  });

  it('sends a brief back whose point is prose, before it is saved', async () => {
    place({ text_tier: 'brief_only' });
    const prose = { ...brief, structure: ['First this.\nThen that.'] };
    types.world.script('drafter.brief', { output: prose }, { output: brief });
    await types.run('drafter', { task_id });
    expect(types.world.asked('drafter.brief')).toHaveLength(2);
    expect(types.inputs('draft.save')).toMatchObject([{ brief: { structure: ['Answer first'] } }]);
  });

  it('writes the whole text for an account that the platform posts as, and for no other', async () => {
    const [mine, other] = [id(), id()];
    const posts_as = [{ account: { id: mine } }];
    const task = (account_id: string) => ({ id: task_id, venue_id: venue.id, account_id });
    place({ text_tier: 'brief_only', posts_as });
    types.answers({ 'task.get': task(mine) });
    types.world.script('drafter.write', draft());
    await types.run('drafter', { task_id });
    expect(types.shown('drafter.write')).toContain('write the whole text');
    expect(types.inputs('draft.save')).toMatchObject([{ kind: 'text' }]);
    types.answers({ 'task.get': task(other) });
    types.world.script('drafter.brief', { output: brief });
    await types.run('drafter', { task_id });
    expect(types.world.asked('drafter.brief')).toHaveLength(1);
  });

  it.each([
    ['a claim with no fact', { claims: [{ claim: 'It is fast', fact_id: id() }] }, 'It is fast'],
    ['no disclosure', { has_disclosure: false }, 'asks the maker to say so'],
  ])('is sent back for %s', async (_name, wrong, said) => {
    place();
    types.world.script('drafter.write', draft(wrong), draft());
    await types.run('drafter', { task_id });
    expect(types.shown('drafter.write')).toContain(said);
    expect(types.inputs('draft.save')).toMatchObject([
      { has_disclosure: true, facts_used: [{ fact_id: fact.id }] },
    ]);
  });

  it('writes a new version of a draft that was sent back, with the note', async () => {
    const draft_id = id();
    place();
    types.world.script('drafter.write', draft());
    await types.run('drafter', { task_id, draft_id, note: 'Shorter, please' });
    expect(types.shown('drafter.write')).toContain('Shorter, please');
    expect(types.inputs('draft.save')).toMatchObject([{ draft_id }]);
  });
});
