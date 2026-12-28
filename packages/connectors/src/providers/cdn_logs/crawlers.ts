/**
 * The crawlers and user fetchers of the answer engines and of the search engines, and the addresses each
 * engine publishes for them. A user agent can be faked, so a hit counts as the engine's only when it came
 * from one of these addresses. Chapter 10 section 4.4.
 */
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { provider } from './cloudflare.ts';

/** The three kinds of visit of chapter 15 section 7.2. */
export type VisitKind = 'training' | 'search_index' | 'user_fetch';

const openai = (file: string) => `https://openai.com/${file}.json`;
/** One list for all of Anthropic's. */
const anthropic = 'https://claude.com/crawling/bots.json';
const perplexity = (file: string) => `https://www.perplexity.ai/${file}.json`;
const google = 'https://developers.google.com/static/crawling/ipranges/common-crawlers.json';
const bing = 'https://www.bing.com/toolbox/bingbot.json';

/** `agent` is the word of the user agent, as the engine writes it. */
export const agents = [
  { agent: 'GPTBot', engine: 'openai', kind: 'training', addresses: openai('gptbot') },
  { agent: 'OAI-SearchBot', engine: 'openai', kind: 'search_index', addresses: openai('searchbot') },
  { agent: 'ChatGPT-User', engine: 'openai', kind: 'user_fetch', addresses: openai('chatgpt-user') },
  { agent: 'ClaudeBot', engine: 'anthropic', kind: 'training', addresses: anthropic },
  { agent: 'Claude-SearchBot', engine: 'anthropic', kind: 'search_index', addresses: anthropic },
  { agent: 'Claude-User', engine: 'anthropic', kind: 'user_fetch', addresses: anthropic },
  {
    agent: 'PerplexityBot',
    engine: 'perplexity',
    kind: 'search_index',
    addresses: perplexity('perplexitybot'),
  },
  {
    agent: 'Perplexity-User',
    engine: 'perplexity',
    kind: 'user_fetch',
    addresses: perplexity('perplexity-user'),
  },
  { agent: 'Googlebot', engine: 'google', kind: 'search_index', addresses: google },
  { agent: 'bingbot', engine: 'bing', kind: 'search_index', addresses: bing },
] as const satisfies readonly { agent: string; engine: string; kind: VisitKind; addresses: string }[];

export type Agent = (typeof agents)[number];

export const addressHosts = [...new Set(agents.map(({ addresses }) => new URL(addresses).host))];

export const agentOf = (userAgent: string): Agent | null => {
  const lower = userAgent.toLowerCase();
  return agents.find(({ agent }) => lower.includes(agent.toLowerCase())) ?? null;
};

const listSchema = z.object({
  creationTime: z.string(),
  prefixes: z
    .array(
      z.union([
        z.object({ ipv4Prefix: z.string().regex(/^[\d.]+\/\d{1,2}$/) }),
        z.object({ ipv6Prefix: z.string().regex(/^[\da-fA-F:]+\/\d{1,3}$/) }),
      ]),
    )
    .min(1),
});

export interface AddressList {
  readonly url: string;
  /** When the engine made it, in its own words. */
  readonly published: string;
  has(address: string): boolean;
}

/**
 * One list, as its engine publishes it. A failure here says nothing about the connection: the same kind from
 * Cloudflare would mark the token or its right as refused, or the connection as slow. So it has the one kind
 * that no health is read from, and names the host.
 */
async function readList(context: ConnectorContext, url: string) {
  try {
    const { body } = await context.http.send({ url, answer: listSchema, authorize: false });
    return body;
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.kind === 'cancelled') throw error;
    const { status, kind } = error;
    // Without a status our own pace ran out, and nobody was asked.
    if (kind === 'rate_limited' && status === null) throw error;
    const why = status === null || status < 300 ? kind.replaceAll('_', ' ') : `it answered ${status}`;
    throw new ConnectorError(
      'unexpected_answer',
      `The list of crawler addresses at ${new URL(url).host} cannot be read: ${why}`,
      { provider, ...(status === null ? {} : { status }) },
    );
  }
}

/**
 * Every list, read anew. One that cannot be read ends the call: hits that nobody could check must not be
 * stored as faked, nor as real.
 */
export async function readAddressLists(context: ConnectorContext): Promise<Map<string, AddressList>> {
  const lists = new Map<string, AddressList>();
  for (const url of new Set(agents.map(({ addresses }) => addresses))) {
    const body = await readList(context, url);
    const block = new BlockList();
    for (const entry of body.prefixes) {
      const [net = '', bits] = ('ipv4Prefix' in entry ? entry.ipv4Prefix : entry.ipv6Prefix).split('/');
      block.addSubnet(net, Number(bits), 'ipv4Prefix' in entry ? 'ipv4' : 'ipv6');
    }
    lists.set(url, {
      url,
      published: body.creationTime,
      has(address) {
        const family = isIP(address);
        return family !== 0 && block.check(address, family === 4 ? 'ipv4' : 'ipv6');
      },
    });
  }
  return lists;
}
