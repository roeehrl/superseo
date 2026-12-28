import { describe, expect, it } from 'vitest';
import { id, useTypes } from './typed.ts';

const types = useTypes();
const draft_id = id();
const text = (author_provider: string | null) =>
  types.answers({
    'draft.get': {
      id: draft_id,
      title: 'Written by the Drafter for the launch',
      versions: [
        { version: 1, body: 'The old text', author_provider: 'gemini' },
        { version: 2, body: 'It is the best in class.', author_provider, note: 'I left the price out' },
      ],
    },
  });
const sentBack = {
  output: {
    result: 'send_back',
    problems: [{ words: 'the best in class', rule: 'never say', reason: 'It is on the list.' }],
  },
};

describe('the Reviewer', () => {
  it('names the words of each problem, and records nothing itself', async () => {
    text(null);
    types.world.script('reviewer.check', sentBack);
    const { result } = await types.run('reviewer', { draft_id });
    expect(result).toMatchObject({
      value: { result: 'send_back', problems: [{ words: 'the best in class' }] },
    });
    expect(types.world.calls.every(({ operation }) => /(?:get|list)$/.test(operation))).toBe(true);
  });
  it('sees the newest text and nothing of how it was written', async () => {
    text(null);
    types.world.script('reviewer.check', sentBack);
    await types.run('reviewer', { draft_id });
    const shown = types.shown('reviewer.check');
    expect(shown).toContain('It is the best in class.');
    for (const hidden of ['The old text', 'I left the price out', 'Written by the Drafter']) {
      expect(shown).not.toContain(hidden);
    }
  });
  it.each(['anthropic', 'gemini'] as const)('is another provider than the writer, %s', async (writer) => {
    text(writer);
    types.world.script('reviewer.check', sentBack);
    await types.run('reviewer', { draft_id });
    expect(types.world[writer].asked('reviewer.check')).toHaveLength(0);
    expect(types.world.asked('reviewer.check')).toHaveLength(1);
  });
  it('does not take a pass that names a problem', async () => {
    text(null);
    const [problem] = sentBack.output.problems;
    types.world.script(
      'reviewer.check',
      { output: { result: 'pass', problems: [problem] } },
      { output: { result: 'pass', problems: [] } },
    );
    const { result } = await types.run('reviewer', { draft_id });
    expect(types.world.asked('reviewer.check')).toHaveLength(2);
    expect(result).toMatchObject({ value: { result: 'pass', problems: [] } });
  });
});
