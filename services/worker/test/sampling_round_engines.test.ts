/** The adapters of the answer engines. Chapter 10 sections 4.1 to 4.3. */
import { answerEngines } from '@superseo/api-contract/manifest/metrics';
import { createContext, createMintCache, loadConnectors } from '@superseo/connectors';
import { drive } from '@superseo/connectors/suite';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { Question } from '../src/sampling/index.ts';
import { loadEngines } from '../src/sampling/index.ts';
import { linesOf, sourceAddress, sourcesOf, textOfAnswer } from '../src/sampling_round_jobs/page-lines.ts';
import { askOverPages, describeEngine } from './helpers/sampling-suite.ts';
import { chatgpt, claude, gemini, perplexity, results } from './sampling_round/pages.ts';

const engines = await loadEngines();
const connectors = await loadConnectors();
async function askThroughConnector(
  provider: 'chatgpt' | 'claude' | 'gemini' | 'perplexity',
  url: string,
  responseBody: unknown,
): Promise<unknown> {
  const connector = connectors.find((one) => one.provider === provider);
  const ask = connector?.reads.ask;
  if (connector === undefined || ask === undefined) throw new Error(`${provider} has no ask connector`);
  const seen: string[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    seen.push(`${request.method} ${request.url}`);
    expect(request.method).toBe('POST');
    expect(request.url).toBe(url);
    return Response.json(responseBody);
  }) as typeof globalThis.fetch;
  const clock = createTestClock('2026-12-27T12:00:00Z');
  const made = createContext(
    {
      fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', credential: { api_key: 'sk-fixture-key' } },
  );
  const got = await drive(
    clock,
    ask.run(made.context, { prompt: question.prompt, country: 'US', language: 'en' }),
  );
  expect(seen).toEqual([`POST ${url}`]);
  return got;
}
const engineOf = (key: Parameters<typeof engines.get>[0], access: 'browser' | 'api') => {
  const engine = engines.get(key, access);
  if (engine === null) throw new Error(`${key} has no adapter by the ${access}`);
  return engine;
};
const question: Question = {
  prompt: 'best software to check architectural drawings before submission',
  language: 'en',
  country: 'US',
  model_name: null,
  key: 'run-1',
};
const text = ['Two tools are named most.', 'Sheetwise checks the numbers of a plan set.'];
const cited = [
  { url: 'https://site.example/guide?utm_source=chatgpt.com', title: 'How to check a plan set' },
  { url: 'https://other.example/list', title: 'The best checkers' },
];
const sources = [
  { url: 'https://site.example/guide', title: 'How to check a plan set', position: 1, cited: true },
  { url: 'https://other.example/list', title: 'The best checkers', position: 2, cited: true },
];
const answer = { text: text.join('\n'), searched: 'yes' as const, sources };

test('every engine of the manifest has an adapter, and the four assistants one by an API too', () => {
  for (const { key, in_pooled_figure } of answerEngines) {
    expect(engines.get(key, 'browser'), key).not.toBeNull();
    expect(engines.get(key, 'api') !== null, key).toBe(in_pooled_figure);
  }
});

describeEngine(engineOf('chatgpt', 'browser'), {
  by: 'browser',
  question,
  new_conversation: chatgpt.fresh(),
  answering: chatgpt.answering(),
  finished: chatgpt.finished({ text, cited }),
  sources_open: chatgpt.open({ text, cited }),
  limited: chatgpt.limited(),
  answer: {
    ...answer,
    model_name: 'Model A',
    sources: [
      ...sources,
      { url: 'https://beside.example/page', title: 'Read beside it', position: 3, cited: false },
    ],
  },
});
describeEngine(engineOf('perplexity', 'browser'), {
  by: 'browser',
  question,
  new_conversation: perplexity.fresh(),
  answering: perplexity.answering(),
  finished: perplexity.finished({ text, cited }),
  limited: perplexity.limited(),
  answer: { ...answer, text: expect.stringContaining(text.join('\n')) as never, model_name: null },
});
describeEngine(engineOf('gemini', 'browser'), {
  by: 'browser',
  question,
  new_conversation: gemini.fresh(),
  answering: gemini.answering(),
  finished: gemini.finished({ text, cited }),
  limited: gemini.limited(),
  answer: { ...answer, model_name: 'Fast' },
});
describeEngine(engineOf('claude', 'browser'), {
  by: 'browser',
  question,
  new_conversation: claude.fresh(),
  answering: claude.answering(),
  finished: claude.finished({ text, cited }),
  limited: claude.limited(),
  answer: { ...answer, text: expect.stringContaining(text.join('\n')) as never, model_name: 'Model C' },
});

describe('ai_overviews', () => {
  const engine = engineOf('ai_overviews', 'browser');
  test('asks by the address of a results page, types nothing, and reads the overview', async () => {
    const asked = await askOverPages(engine, question, [results({ text, cited })]);
    expect(asked.typed).toEqual([]);
    const address = new URL((asked.steps[0] as { address: string }).address);
    expect(address.hostname).toBe('www.google.com');
    expect(address.searchParams.get('q')).toBe(question.prompt);
    expect(asked.answer).toMatchObject({ searched: 'yes', model_name: null, sources });
    expect((asked.answer as { text: string }).text).toContain(text.join('\n'));
  });
  test('a page with no overview is an answer that names nobody', async () => {
    const asked = await askOverPages(engine, question, [results(null)]);
    expect(asked.answer).toMatchObject({ text: '', searched: 'unknown', sources: [] });
  });
  test('an overview that is still being written is waited for', async () => {
    const asked = await askOverPages(engine, question, [
      results({ text: ['Generating...'] }),
      results({ text }),
    ]);
    expect(asked.answer).toMatchObject({ text: text.join('\n') });
  });
  test('another page is a failed run, and so is a wall', async () => {
    const other = await askOverPages(engine, question, ['document "Another design"']);
    expect(other.answer).toMatchObject({ failed: 'interface_changed' });
    const wall = await askOverPages(engine, question, [{ text: 'document ""', wall: 'captcha' }]);
    expect(wall.answer).toMatchObject({ failed: 'challenged' });
  });
});

test('an assistant that asks for a sign-in is signed out, and one that names no source did not search', async () => {
  const engine = engineOf('claude', 'browser');
  const out = await askOverPages(engine, question, [{ text: 'document "Sign in"', wall: 'sign_in' }]);
  expect(out).toMatchObject({ answer: { failed: 'signed_out' }, typed: [] });
  const known = await askOverPages(engine, question, [claude.fresh(), claude.finished({ text })]);
  expect(known.answer).toMatchObject({ searched: 'no', sources: [] });
  const silent = await askOverPages(engineOf('gemini', 'browser'), question, [
    gemini.fresh(),
    gemini.finished({ text }),
  ]);
  expect(silent.answer).toMatchObject({ searched: 'unknown' });
});

test('an answer that speaks of a limit is no limit', async () => {
  const said = ["You've reached our limit of messages per hour is what some tools say."];
  const asked = await askOverPages(engineOf('chatgpt', 'browser'), question, [
    chatgpt.fresh(),
    chatgpt.finished({ text: said }),
  ]);
  expect(asked.answer).toMatchObject({ text: said[0] });
});

const request = { method: 'ask', args: { prompt: question.prompt, country: 'US', language: 'en' } };
describeEngine(engineOf('chatgpt', 'api'), {
  by: 'api',
  question,
  request,
  came: await askThroughConnector('chatgpt', 'https://api.openai.com/v1/responses', {
    id: 'resp_1',
    model: 'model-a',
    output: [
      { type: 'reasoning', summary: [] },
      {
        type: 'web_search_call',
        id: 'ws_1',
        status: 'completed',
        action: { type: 'search', query: 'plan set checker' },
      },
      {
        type: 'message',
        role: 'assistant',
        content: [
          {
            type: 'output_text',
            text: text.join('\n'),
            annotations: [
              { type: 'url_citation', start_index: 0, end_index: 5, ...cited[0] },
              { type: 'url_citation', start_index: 5, end_index: 9, ...cited[1] },
            ],
          },
        ],
      },
    ],
  }),
  answer: { ...answer, model_name: 'model-a', fanout_queries: ['plan set checker'] },
});
describeEngine(engineOf('perplexity', 'api'), {
  by: 'api',
  question,
  request,
  came: await askThroughConnector('perplexity', 'https://api.perplexity.ai/chat/completions', {
    model: 'sonar',
    choices: [{ index: 0, message: { role: 'assistant', content: 'Sheetwise [1] and Draftline.' } }],
    search_results: cited.map((one) => ({ ...one, date: null })),
  }),
  answer: {
    text: 'Sheetwise [1] and Draftline.',
    model_name: 'sonar',
    searched: 'yes',
    sources: sources.map((one, at) => ({ ...one, cited: at === 0 })),
  },
});
describeEngine(engineOf('gemini', 'api'), {
  by: 'api',
  question,
  request,
  came: await askThroughConnector(
    'gemini',
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    {
      modelVersion: 'model-g',
      candidates: [
        {
          content: {
            role: 'model',
            parts: [{ text: 'a thought', thought: true }, { text: text.join('\n') }],
          },
          groundingMetadata: {
            webSearchQueries: ['plan set checker'],
            groundingChunks: cited.map(({ url, title }) => ({ web: { uri: url, title } })),
            groundingSupports: [{ segment: { endIndex: 5 }, groundingChunkIndices: [0, 1] }],
          },
        },
      ],
    },
  ),
  answer: { ...answer, model_name: 'model-g', fanout_queries: ['plan set checker'] },
});
describeEngine(engineOf('claude', 'api'), {
  by: 'api',
  question,
  request,
  came: await askThroughConnector('claude', 'https://api.anthropic.com/v1/messages', {
    model: 'model-c',
    content: [
      { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'plan set checker' } },
      {
        type: 'web_search_tool_result',
        tool_use_id: 's1',
        content: [
          { type: 'web_search_result', ...cited[0] },
          { type: 'web_search_result', ...cited[1] },
        ],
      },
      {
        type: 'text',
        text: text.join('\n'),
        citations: cited.map((one) => ({ type: 'web_search_result_location', cited_text: 'x', ...one })),
      },
    ],
  }),
  answer: { ...answer, model_name: 'model-c', fanout_queries: ['plan set checker'] },
});

describe('the lines of a page', () => {
  test('marks of sources are no words of the answer, and a link inside a sentence is', () => {
    const lines = linesOf(
      [
        '  paragraph words come first.',
        '  link e1 "Reuters +2" -> https://www.reuters.com/a',
        '  list',
        '    listitem',
        '      Try',
        '      link e2 "Sheetwise" -> https://sheetwise.example/',
        '      for its checks.',
        '    listitem',
        '      Or none.',
        '      link e3 "[3]" -> https://other.example/b',
      ].join('\n'),
    );
    expect(textOfAnswer(lines)).toBe(
      'paragraph words come first.\n- Try Sheetwise for its checks.\n- Or none.',
    );
  });
  test('a source is known by its address without the mark of the sender, and counted once', () => {
    expect(sourceAddress('https://a.example/x?utm_source=openai&id=2#part')?.href).toBe(
      'https://a.example/x?id=2',
    );
    expect(sourceAddress('javascript:alert(1)')).toBeNull();
    expect(
      sourcesOf([
        { url: 'https://a.example/x?utm_source=openai', title: '1', cited: false },
        { url: 'https://a.example/x', title: 'The page', cited: true },
      ]),
    ).toEqual([{ url: 'https://a.example/x', title: 'The page', position: 1, cited: true }]);
  });
});
