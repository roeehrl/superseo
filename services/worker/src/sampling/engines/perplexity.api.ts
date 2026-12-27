/** The stand-in for Perplexity by its Sonar API, which always searches. Chapter 10 section 4.1. */
import { z } from 'zod';
import { sourcesOf } from '../../sampling_round_jobs/page-lines.ts';
import { apiEngine } from '../engine.ts';

const cameShape = z.object({
  model: z.string(),
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
  citations: z.array(z.string()).nullish(),
  search_results: z.array(z.object({ url: z.string(), title: z.string().nullish() })).nullish(),
});

export default apiEngine({
  key: 'perplexity',
  version: 'perplexity-api-1',
  request: ({ prompt, country, language }) => ({ method: 'ask', args: { prompt, country, language } }),
  read(answer) {
    const came = cameShape.safeParse(answer);
    if (!came.success) return null;
    const { model, choices, citations, search_results } = came.data;
    const text = choices[0]?.message.content ?? '';
    // `[3]` in the text points to the third of the list.
    const pointed = new Set([...text.matchAll(/\[(\d{1,3})\]/g)].map(([, n]) => Number(n)));
    const listed = search_results ?? (citations ?? []).map((url) => ({ url, title: '' }));
    return {
      text,
      model_name: model,
      searched: listed.length > 0 ? 'yes' : 'unknown',
      fanout_queries: [],
      sources: sourcesOf(
        listed.map(({ url, title }, at) => ({ url, title: title ?? '', cited: pointed.has(at + 1) })),
      ),
    };
  },
});
