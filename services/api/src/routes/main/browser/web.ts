/** The open web without a session: finding addresses, and fetching one. Chapter 22 section 17. */
import contracts from '@superseo/api-contract/ops/main/browser';
import { neverOpened } from '@superseo/guardrails/browser';
import { z } from 'zod';
import { mainPart } from '../../../declare.ts';
import { doorOf } from '../../../domain/browser/door.ts';
import { isMarkup, textOfPage } from '../../../domain/browser/page-text.ts';

/** What the adapter `web_search` answers to its method `search`. */
const foundSchema = z.object({
  results: z.array(z.object({ url: z.string(), title: z.string(), extract: z.string() })),
});

export const web = mainPart(contracts, {
  'browser.search': {
    async run(ctx, input) {
      const { query, limit, language, country } = input;
      const { platform_hosts } = doorOf(ctx);
      const answer = await ctx.connectors.call(ctx.port, {
        provider: 'web_search',
        connection_id: null,
        method: 'search',
        args: { query, limit, language: language ?? null, country: country ?? null },
      });
      // An address that nothing may open is no use to anybody.
      const found = foundSchema
        .parse(answer)
        .results.filter(({ url }) => neverOpened(url, platform_hosts).ok)
        .slice(0, limit);
      for (const { url, title, extract } of found) {
        ctx.outside({
          from: 'web search',
          source: url,
          read_at: ctx.now,
          text: [title, extract].filter((text) => text.trim() !== '').join('\n'),
        });
      }
      return { query, results: found.map(({ url }, index) => ({ position: index + 1, url })) };
    },
  },

  'browser.fetch': {
    async run(ctx, input) {
      const page = await doorOf(ctx).fetch({ org_id: ctx.orgId, url: input.url });
      const text = input.raw || !isMarkup(page.content_type) ? page.text : textOfPage(page.text);
      if (text !== '') {
        ctx.outside({ from: new URL(page.url).hostname, source: page.url, read_at: ctx.now, text });
      }
      const { url, status, content_type, bytes, redirects } = page;
      return { url, asked_url: input.url, status, content_type, bytes, redirects };
    },
  },
});
