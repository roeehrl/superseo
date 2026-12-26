import { describe, expect, it } from 'vitest';
import { outside, quote, readAt, useTypes } from './typed.ts';
import { ok } from './world.ts';

const types = useTypes();
const page = 'https://docs.example/rules';
const finding = (words: string) => ({
  finding: 'Posts by makers are allowed on Saturdays',
  sources: [{ url: page, read_at: readAt, quote: quote(page, words) }],
  evidence: 'documented',
});
const report = (...findings: unknown[]) => ({ output: { findings, not_found: [], unread: [] } });

describe('the Researcher', () => {
  it('answers with the page it opened, and stands in the run', async () => {
    types.answers({
      'browser.fetch': () =>
        ok({ status: 200 }, { outside: [outside(page, 'Makers may post on Saturdays only.')] }),
    });
    types.world.script(
      'researcher.search',
      { toolCalls: [{ name: 'browser__fetch', input: { url: page } }] },
      { text: 'The page says Saturdays.' },
    );
    types.world.script('researcher.report', report(finding('Makers may post on Saturdays only.')));
    const { run, result } = await types.run('researcher', {
      question: 'When may makers post?',
      kind: 'fact',
    });
    expect(run.state).toBe('done');
    expect(result).toMatchObject({ value: { findings: [{ evidence: 'documented' }] } });
    expect(types.shown('researcher.search')).toContain('Make 3 to 10 calls');
  });

  it('drops a finding whose words stand on no page that it read, and says so', async () => {
    types.answers({
      'browser.fetch': () =>
        ok({ status: 200 }, { outside: [outside(page, 'Makers may post on Saturdays only.')] }),
    });
    types.world.script(
      'researcher.search',
      { toolCalls: [{ name: 'browser__fetch', input: { url: page } }] },
      { text: 'Read.' },
    );
    types.world.script('researcher.report', report(finding('Makers may post every day.')));
    const { result } = await types.run('researcher', { question: 'When may makers post?' });
    expect(types.world.asked('researcher.report')).toHaveLength(2);
    expect(result).toMatchObject({
      value: { findings: [], not_found: [{ question: 'Posts by makers are allowed on Saturdays' }] },
    });
  });
});
