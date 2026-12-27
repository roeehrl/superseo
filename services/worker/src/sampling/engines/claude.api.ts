/** The stand-in for Claude by the Messages API with its web search tool. Chapter 10 section 4.1. */
import { z } from 'zod';
import { sourcesOf } from '../../sampling_round_jobs/page-lines.ts';
import { apiEngine } from '../engine.ts';

const found = z.object({ type: z.string(), url: z.string().optional(), title: z.string().nullish() });
const cameShape = z.object({
  model: z.string(),
  content: z.array(
    z.union([
      z.object({ type: z.literal('text'), text: z.string(), citations: z.array(found).nullish() }),
      z.object({
        type: z.literal('server_tool_use'),
        name: z.string(),
        input: z.object({ query: z.string().optional() }),
      }),
      z.object({
        type: z.literal('web_search_tool_result'),
        content: z.union([z.array(found), z.object({})]),
      }),
      z.object({ type: z.string() }),
    ]),
  ),
});

export default apiEngine({
  key: 'claude',
  version: 'claude-api-1',
  request: ({ prompt, country, language }) => ({ method: 'ask', args: { prompt, country, language } }),
  read(answer) {
    const came = cameShape.safeParse(answer);
    if (!came.success) return null;
    const { model, content } = came.data;
    const texts = content.flatMap((block) => ('text' in block ? [block] : []));
    if (texts.length === 0) return null;
    const searches = content.flatMap((block) =>
      'input' in block && block.name === 'web_search' ? [block.input.query] : [],
    );
    const cited = texts.flatMap(({ citations }) => citations ?? []);
    const seen = content.flatMap((block) =>
      block.type === 'web_search_tool_result' && 'content' in block && Array.isArray(block.content)
        ? block.content
        : [],
    );
    const linked = (some: readonly z.infer<typeof found>[], isCited: boolean) =>
      some.flatMap(({ url, title }) =>
        url === undefined ? [] : [{ url, title: title ?? '', cited: isCited }],
      );
    return {
      text: texts.map(({ text }) => text).join(''),
      model_name: model,
      searched: searches.length > 0 ? 'yes' : 'no',
      fanout_queries: searches.filter((query) => query !== undefined),
      sources: sourcesOf([...linked(cited, true), ...linked(seen, false)]),
    };
  },
});
