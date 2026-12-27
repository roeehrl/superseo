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

  it('rejects a finding backed only by a browser.search extract', async () => {
    types.answers({
      'browser.search': () =>
        ok(
          { query: 'makers Saturday', results: [{ position: 1, url: page }] },
          { outside: [outside(page, 'Makers may post on Saturdays only.')] },
        ),
    });
    types.world.script(
      'researcher.search',
      { toolCalls: [{ name: 'browser__search', input: { query: 'makers Saturday' } }] },
      { text: 'Found a snippet.' },
    );
    types.world.script('researcher.report', report(finding('Makers may post on Saturdays only.')));
    const { result } = await types.run('researcher', { question: 'When may makers post?' });
    expect(types.world.asked('researcher.report')).toHaveLength(2);
    expect(result).toMatchObject({
      value: { findings: [], not_found: [{ question: 'Posts by makers are allowed on Saturdays' }] },
    });
  });

  it('rejects citing page A with a quote that only appeared on fetched page B', async () => {
    const other = 'https://other.example/notes';
    types.answers({
      'browser.fetch': ({ input }: { input: unknown }) => {
        const { url } = input as { url: string };
        return ok(
          { status: 200, url },
          {
            outside: [
              outside(url, url === page ? 'Unrelated page text.' : 'Makers may post on Saturdays only.'),
            ],
          },
        );
      },
    });
    types.world.script(
      'researcher.search',
      {
        toolCalls: [
          { name: 'browser__fetch', input: { url: page } },
          { name: 'browser__fetch', input: { url: other } },
        ],
      },
      { text: 'Read both.' },
    );
    types.world.script('researcher.report', report(finding('Makers may post on Saturdays only.')));
    const { result } = await types.run('researcher', { question: 'When may makers post?' });
    expect(types.world.asked('researcher.report')).toHaveLength(2);
    expect(result).toMatchObject({
      value: { findings: [], not_found: [{ question: 'Posts by makers are allowed on Saturdays' }] },
    });
  });

  it('accepts a finding citing the final redirect url returned by browser.fetch', async () => {
    const finalUrl = 'https://docs.example/community-rules';
    types.answers({
      'browser.fetch': () =>
        ok(
          { status: 200, url: finalUrl },
          { outside: [outside(finalUrl, 'Makers may post on Saturdays only.')] },
        ),
    });
    types.world.script(
      'researcher.search',
      { toolCalls: [{ name: 'browser__fetch', input: { url: page } }] },
      { text: 'Followed redirect.' },
    );
    types.world.script(
      'researcher.report',
      report({
        finding: 'Posts by makers are allowed on Saturdays',
        sources: [
          { url: finalUrl, read_at: readAt, quote: quote(finalUrl, 'Makers may post on Saturdays only.') },
        ],
        evidence: 'documented',
      }),
    );
    const { result } = await types.run('researcher', { question: 'When may makers post?' });
    expect(types.world.asked('researcher.report')).toHaveLength(1);
    expect(result).toMatchObject({
      value: { findings: [{ sources: [{ url: finalUrl }] }] },
    });
  });
});
