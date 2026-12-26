import { describe, expect, it } from 'vitest';
import { id, quote, useTypes } from './typed.ts';

const types = useTypes();
const source = id();
const profile = {
  proposed_type: 'open_source',
  type_reasons: 'It is a repository with a licence.',
  other_type: null,
  one_line: 'A swap for the terminal',
  description: 'It swaps panes.',
  audiences: [],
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
  it('saves the profile with a place for each claim, and opens one thread with its questions', async () => {
    types.answers({ 'source.list': { items: [{ id: source, kind: 'repository' }] } });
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
});
