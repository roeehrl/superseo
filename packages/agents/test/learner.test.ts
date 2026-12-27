import { beforeEach, describe, expect, it } from 'vitest';
import { id, quote, useTypes } from './typed.ts';

const types = useTypes();
const source = id();
const profile = {
  proposed_type: 'open_source',
  type_reasons: 'It is a repository with a licence.',
  other_type: null,
  one_line: 'A swap for the terminal',
  one_line_from: [{ source_id: source, place: 'README.md:1' }],
  description: 'It swaps panes.',
  description_from: [],
  audiences: [
    { name: 'Terminal users', description: '', written_from: [{ source_id: source, place: 'README.md:3' }] },
  ],
  pricing: '',
  surfaces: ['oss'],
  claims: [
    {
      claim: 'It runs offline',
      source_id: source,
      place: 'README.md:12',
      evidence: quote('README.md:12', 'Runs offline', 'file'),
    },
  ],
  gaps: ['The price'],
  questions: [{ question: 'What does it cost?', claim: 'the price', choices: [] }],
  confidence: 0.8,
  sources_read: [source],
  not_read: [],
};

describe('the Learner', () => {
  beforeEach(() => types.answers({ 'source.list': { items: [{ id: source, kind: 'repository' }] } }));

  it('says where each part was read, and takes the note of the person as their word', async () => {
    types.answers({ 'product.profile_get': { note_for_learner: 'It is for vans, not cars.' } });
    types.world.script('learner.read', { text: 'Read.' });
    const strange = [{ source_id: id(), place: 'the note' }];
    types.world.script(
      'learner.profile',
      { output: { ...profile, description_from: strange } },
      { output: { ...profile, description_from: strange } },
    );
    await types.run('learner', {});
    const shown = types.shown('learner.profile');
    expect(shown).toContain('It is for vans, not cars.');
    expect(shown).toContain('Their word, and no source');
    // It was sent back once, and then the place that no source has is left out.
    expect(shown).toContain('is no source of the product');
    const { one_line_from, audiences } = profile;
    expect(types.inputs('product.profile_save')).toMatchObject([
      { one_line_from, description_from: [], audiences },
    ]);
  });

  it('saves the profile with a place for each claim, and opens one thread with its questions', async () => {
    types.world.script('learner.read', { text: 'The README says that it runs offline.' });
    types.world.script('learner.profile', { output: profile });
    const run = await types.run('learner', {});
    expect(run.run.state).toBe('done');
    expect(types.inputs('product.profile_save')).toMatchObject([
      { product_id: types.world.productId, claims: [{ place: 'README.md:12' }], pricing: '' },
    ]);
    const [thread] = types.inputs('chat.thread_open');
    expect(thread?.body).toContain('What does it cost?');
  });

  it('reads one part for each source it is told of', async () => {
    const other = id();
    types.world.script('learner.read', { text: 'Read.' });
    types.world.script('learner.profile', { output: { ...profile, questions: [] } });
    await types.run('learner', { source_ids: [source, other] });
    expect(types.world.asked('learner.read')).toHaveLength(2);
    expect(types.inputs('chat.thread_open')).toHaveLength(0);
  });

  it('sends a profile with an eighth question back', async () => {
    const [question] = profile.questions;
    types.world.script('learner.read', { text: 'Read.' });
    types.world.script(
      'learner.profile',
      { output: { ...profile, questions: Array.from({ length: 8 }, () => question) } },
      { output: profile },
    );
    await types.run('learner', {});
    expect(types.world.asked('learner.profile')).toHaveLength(2);
    expect(types.inputs('product.profile_save')).toHaveLength(1);
  });

  it('reports and filters unknown source ids from sources_read when a known source remains', async () => {
    const unknown = id();
    types.world.script('learner.read', { text: 'Read.' });
    types.world.script('learner.profile', { output: { ...profile, sources_read: [source, unknown] } });
    await types.run('learner', {});
    expect(types.world.asked('learner.profile')).toHaveLength(2);
    expect(types.shown('learner.profile')).toContain(`${unknown} is no source of the product.`);
    expect(types.inputs('product.profile_save')).toMatchObject([{ sources_read: [source] }]);
  });
});
