/**
 * How one query is read, by the route that holds in its place. Chapter 13 section 4.1: the API or the feed of the
 * network with the connection of the organization, and on the open web a site that the platform reads in a browser.
 * The search of each network is that of `venue.search`, so a person and this job are answered alike.
 */

import { connectionFor, sourceOf, works } from '@superseo/api/domain/venues/sources';
import { type FoundConversation, windowsKept } from '@superseo/api/listening';
import { provider } from '@superseo/api-contract/manifest/providers';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';
import { hour, minute, type Poll } from './polls.ts';

export type Fetched =
  | {
      readonly found: readonly FoundConversation[];
      /** Its texts are extracts of a search: each page is read before it is scored. */
      readonly are_extracts: boolean;
      readonly reads: number;
      readonly cost_micros: number;
    }
  /** Nobody can read it before somebody acts. The sentence is the health of the query. */
  | { readonly missing: string };

const day = 24 * hour;
/**
 * How often each network is read. Hacker News is the one that the design gives, as Assumed. The others follow from
 * what each allows: YouTube has 100 searches a day for all of the platform, Product Hunt a few reads in 15 minutes,
 * and each read of X is paid for.
 */
const intervals: Readonly<Record<string, number>> = {
  hacker_news: 10 * minute,
  bluesky: 15 * minute,
  mastodon: 30 * minute,
  reddit: 30 * minute,
  github: hour,
  dev_to: hour,
  lobsters: hour,
  stack_exchange: hour,
  threads: hour,
  x: hour,
  product_hunt: 6 * hour,
  youtube: day,
};
const openWebEvery = day;
/** The search of a network shows a post some minutes after it was written. */
const overlapMs = 10 * minute;
/** The most posts of one reading that is paid for. */
const paidMost = 50;
const freeMost = 100;
/** Pages of the open web, which has one answer for all days. */
const pagesMost = 20;
const hostsMost = 5;
const wordsMost = 380;

/** A site that its search cannot be asked for, though the platform may read it in a browser. */
const isOpenWeb = ({ query, route }: Poll): boolean => route === 'browser' && query.network !== 'reddit';
export const intervalOf = (poll: Poll): number =>
  isOpenWeb(poll) ? openWebEvery : (intervals[poll.query.network] ?? day);

const words = z.string().nullish();
/** What a network says of a post beside what `venue.search` shows. */
const besideShape = z.looseObject({
  url: z.string(),
  author: z
    .union([z.string(), z.object({ handle: words, username: words, name: words, url: words, ref: words })])
    .nullish(),
  language: words,
  languages: z.array(z.string()).nullish(),
  is_locked: z.boolean().nullish(),
  is_closed: z.boolean().nullish(),
  is_hidden: z.boolean().nullish(),
  state: words,
});
type Beside = z.output<typeof besideShape>;
const listShape = z.object({
  posts: z.array(z.unknown()).optional(),
  threads: z.array(z.unknown()).optional(),
});

/** The name that is shown comes first. The last part of the address of an account is its handle too. */
function namesOf(author: Beside['author'], shown: string | null): string[] {
  const all =
    author == null || typeof author === 'string'
      ? [shown, author]
      : [
          shown,
          author.handle,
          author.username,
          author.name,
          author.ref,
          author.url?.replace(/\/+$/, '').split('/').at(-1),
        ];
  return [...new Set(all.flatMap((name) => (name == null || name === '' ? [] : [name])))];
}
const isOver = (one: Beside | undefined): boolean =>
  one !== undefined &&
  (one.is_locked === true ||
    one.is_closed === true ||
    one.is_hidden === true ||
    one.state === 'closed' ||
    one.state === 'merged');

const fromWebShape = z.object({
  results: z.array(z.object({ url: z.string(), title: z.string(), extract: z.string() })),
});

type HostRead = Parameters<JobContext['ports']['connectors']['host']['read']>[1];

/** Asks the place, outside every transaction. The error of a provider goes to the caller as it is. */
export async function readPlace(ctx: JobContext, poll: Poll): Promise<Fetched> {
  const { query, org_id } = poll;
  let cost_micros = 0;
  const ask = async (from: Pick<HostRead, 'provider' | 'connection_id'>, method: string, args: unknown) => {
    const read = await ctx.ports.connectors.host.read(org_id, {
      ...from,
      method,
      args,
      keep_raw: true,
      onRaw: ({ key }) => ctx.log.debug({ method, raw_file_key: key }, 'A raw answer is kept'),
      signal: ctx.signal,
    });
    cost_micros += read.cost_micros;
    return read.answer;
  };

  if (isOpenWeb(poll)) {
    const { entry, language, text } = query;
    const hosts = entry.hosts.length > 0 || entry.url === null ? entry.hosts : [new URL(entry.url).hostname];
    if (hosts.length === 0) return { missing: `The rulebook names no address of ${entry.name}.` };
    const sites = hosts
      .slice(0, hostsMost)
      .map((host) => `site:${host}`)
      .join(' OR ');
    const answer = await ask({ provider: 'web_search', connection_id: null }, 'search', {
      query: `${hosts.length === 1 ? sites : `(${sites})`} ${text}`.slice(0, wordsMost),
      limit: pagesMost,
      language,
    });
    const read = fromWebShape.safeParse(answer);
    if (!read.success) throw new UnreadableError('The search of the open web answered in another form');
    return {
      found: read.data.results.map(({ url, title, extract }) => ({
        url,
        title,
        text: extract,
        author: [],
        posted_at: null,
        language: null,
        is_closed: false,
      })),
      are_extracts: true,
      reads: 0,
      cost_micros: 0,
    };
  }

  const source = sourceOf(query);
  if (source === undefined) return { missing: `The platform has no search of ${query.entry.name}.` };
  const { name } = provider(source.provider);
  let connection_id: string | null = null;
  if (source.needs_connection) {
    const connection = await ctx.inOrg(org_id, (call) => connectionFor(contextFor(call, ctx), source));
    if (connection === undefined) return { missing: `${name} is not connected.` };
    if (!works(connection.state)) {
      return {
        missing:
          connection.state === 'paused'
            ? `Somebody paused the connection to ${name}.`
            : (connection.state_reason ?? `The connection to ${name} has to be made again.`),
      };
    }
    connection_id = connection.id;
  }
  const now = ctx.clock.now().getTime();
  const { since } = poll.part;
  const oldest = now - windowsKept * query.entry.stale_after_hours * hour;
  // A post that is paid for is not read twice.
  const from = since === null ? oldest : Date.parse(since) - (source.is_paid ? 0 : overlapMs);
  const beside = new Map<string, Beside>();
  let reads = 0;
  const searching = source.search(
    async (method, args) => {
      const answer = await ask({ provider: source.provider, connection_id }, method, args);
      const list = listShape.safeParse(answer);
      for (const item of list.success ? [...(list.data.posts ?? []), ...(list.data.threads ?? [])] : []) {
        const one = besideShape.safeParse(item);
        reads += 1;
        if (one.success) beside.set(one.data.url, one.data);
      }
      return answer;
    },
    {
      community: query.entry.community,
      query: query.text,
      since: new Date(Math.max(from, oldest)),
      language: query.language,
      limit: source.is_paid ? paidMost : freeMost,
    },
  );
  if (searching === null) {
    return { missing: `The search of ${name} covers all of it, and not ${query.entry.name} alone.` };
  }
  let conversations: Awaited<typeof searching>;
  try {
    conversations = await searching;
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    const where = error.issues[0]?.path.join('.') ?? '';
    throw new UnreadableError(`${name} answered in another form than expected${where && `, at ${where}`}`);
  }
  return {
    found: conversations.map(({ url, title, text, author, posted_at }) => {
      const more = beside.get(url);
      return {
        url,
        title,
        text,
        author: namesOf(more?.author, author),
        posted_at: posted_at === null ? null : new Date(posted_at),
        language: more?.language ?? more?.languages?.[0] ?? null,
        is_closed: isOver(more),
      };
    }),
    are_extracts: false,
    reads: source.is_paid ? reads : 0,
    cost_micros: source.is_paid ? cost_micros : 0,
  };
}
