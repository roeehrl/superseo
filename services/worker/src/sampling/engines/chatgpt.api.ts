/**
 * The stand-in for ChatGPT by the Responses API with its web search. Chapter 10 section 4.1: only by a person's choice,
 * and a series of its own. Its connector has one read, `ask`, and answers what the API said, as it came.
 */
import { z } from 'zod';
import { sourcesOf } from '../../sampling_round_jobs/page-lines.ts';
import { apiEngine } from '../engine.ts';

const cameShape = z.object({
  model: z.string(),
  output: z.array(
    z.union([
      z.object({
        type: z.literal('web_search_call'),
        action: z.object({ query: z.string().optional(), queries: z.array(z.string()).optional() }).nullish(),
      }),
      z.object({
        type: z.literal('message'),
        content: z.array(
          z.union([
            z.object({
              type: z.literal('output_text'),
              text: z.string(),
              annotations: z
                .array(
                  z.object({ type: z.string(), url: z.string().optional(), title: z.string().nullish() }),
                )
                .default([]),
            }),
            z.object({ type: z.literal('refusal'), refusal: z.string() }),
          ]),
        ),
      }),
      z.object({ type: z.string() }),
    ]),
  ),
});

export default apiEngine({
  key: 'chatgpt',
  version: 'chatgpt-api-1',
  request: ({ prompt, country, language }) => ({ method: 'ask', args: { prompt, country, language } }),
  read(answer) {
    const came = cameShape.safeParse(answer);
    if (!came.success) return null;
    const parts = came.data.output.flatMap((item) => ('content' in item ? item.content : []));
    if (parts.length === 0) return null;
    const searches = came.data.output.filter(({ type }) => type === 'web_search_call');
    const queries = searches.flatMap((item) =>
      'action' in item ? (item.action?.queries ?? item.action?.query ?? []) : [],
    );
    return {
      text: parts.map((part) => ('text' in part ? part.text : part.refusal)).join('\n'),
      model_name: came.data.model,
      searched: searches.length > 0 ? 'yes' : 'no',
      fanout_queries: [...new Set(queries)],
      sources: sourcesOf(
        parts
          .flatMap((part) => ('annotations' in part ? part.annotations : []))
          .flatMap(({ type, url, title }) =>
            type === 'url_citation' && url !== undefined ? [{ url, title: title ?? '', cited: true }] : [],
          ),
      ),
    };
  },
});
