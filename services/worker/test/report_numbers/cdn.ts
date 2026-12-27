/** The logs of a zone at Cloudflare, and the lists of addresses that the engines publish. */
import type { Answers } from './world.ts';

export const zone = '023e105f4ecef8ad9ca31a8372d0c353';
export interface Hit {
  readonly at: string;
  readonly who: 'ChatGPT-User' | 'Googlebot' | 'ClaudeBot';
  readonly ip: string;
  readonly count: number;
  readonly host?: string;
  /** What the site answered. Left out: 200. */
  readonly status?: number;
}
const nets: Readonly<Record<string, string>> = {
  'https://openai.com/gptbot.json': '192.0.2.0/28',
  'https://openai.com/searchbot.json': '192.0.2.16/28',
  'https://openai.com/chatgpt-user.json': '192.0.2.32/28',
  'https://claude.com/crawling/bots.json': '198.51.100.0/24',
  'https://www.perplexity.ai/perplexitybot.json': '192.0.2.64/28',
  'https://www.perplexity.ai/perplexity-user.json': '192.0.2.80/28',
  'https://developers.google.com/static/crawling/ipranges/common-crawlers.json': '192.0.2.96/28',
  'https://www.bing.com/toolbox/bingbot.json': '203.0.113.0/24',
};

/** `page` is the most rows that the zone gives at a time. */
export function cdn(hits: readonly Hit[], page = 10_000): Answers {
  return ({ url, body }) => {
    const net = nets[url.href];
    if (net !== undefined) {
      return { json: { creationTime: '2027-01-05T00:00:00', prefixes: [{ ipv4Prefix: net }] } };
    }
    if (url.href !== 'https://api.cloudflare.com/client/v4/graphql') return undefined;
    const answered = (node: unknown) => ({
      json: { data: { viewer: { zones: [node] } }, errors: null },
    });
    if (String(body.query).includes('query Settings')) {
      return answered({
        settings: {
          httpRequestsAdaptiveGroups: {
            enabled: true,
            maxDuration: 86_400,
            maxPageSize: page,
            notOlderThan: 2_678_400,
          },
        },
      });
    }
    const { filter } = body.variables as { filter: Readonly<Record<string, string>> };
    const { datetime_geq: from = '', datetime_lt: to = '', clientRequestHTTPHost: host } = filter;
    const rows = hits.filter(
      (hit) =>
        Date.parse(hit.at) >= Date.parse(from) &&
        Date.parse(hit.at) < Date.parse(to) &&
        (host === undefined || hit.host === host),
    );
    return answered({
      httpRequestsAdaptiveGroups: rows.slice(0, page).map(({ who, ip, count, status = 200 }) => ({
        count,
        avg: { sampleInterval: 1 },
        dimensions: {
          userAgent: `Mozilla/5.0 (compatible; ${who}/1.0)`,
          clientIp: ip,
          edgeResponseStatus: status,
        },
      })),
    });
  };
}
