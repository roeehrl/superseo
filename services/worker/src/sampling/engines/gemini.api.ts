/** The stand-in for Gemini by its API, grounded with Google Search. Chapter 10 section 4.1. */
import { z } from 'zod';
import { sourcesOf } from '../../sampling_round_jobs/page-lines.ts';
import { apiEngine } from '../engine.ts';

const cameShape = z.object({
  modelVersion: z.string(),
  candidates: z
    .array(
      z.object({
        content: z.object({
          parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })),
        }),
        groundingMetadata: z
          .object({
            webSearchQueries: z.array(z.string()).optional(),
            groundingChunks: z
              .array(
                z.object({
                  web: z.object({ uri: z.string().optional(), title: z.string().optional() }).optional(),
                }),
              )
              .optional(),
            groundingSupports: z
              .array(z.object({ groundingChunkIndices: z.array(z.number()).optional() }))
              .optional(),
          })
          .optional(),
      }),
    )
    .min(1),
});

export default apiEngine({
  key: 'gemini',
  version: 'gemini-api-1',
  request: ({ prompt, country, language }) => ({ method: 'ask', args: { prompt, country, language } }),
  read(answer) {
    const came = cameShape.safeParse(answer);
    const first = came.data?.candidates[0];
    if (!came.success || first === undefined) return null;
    const {
      webSearchQueries = [],
      groundingChunks = [],
      groundingSupports = [],
    } = first.groundingMetadata ?? {};
    const pointed = new Set(
      groundingSupports.flatMap(({ groundingChunkIndices = [] }) => groundingChunkIndices),
    );
    return {
      text: first.content.parts
        .filter(({ thought }) => thought !== true)
        .map(({ text = '' }) => text)
        .join(''),
      model_name: came.data.modelVersion,
      searched: webSearchQueries.length > 0 || groundingChunks.length > 0 ? 'yes' : 'no',
      fanout_queries: webSearchQueries,
      sources: sourcesOf(
        groundingChunks.flatMap(({ web }, at) =>
          web?.uri === undefined ? [] : [{ url: web.uri, title: web.title ?? '', cited: pointed.has(at) }],
        ),
      ),
    };
  },
});
