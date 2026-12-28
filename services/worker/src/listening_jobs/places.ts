/**
 * How one query is read, by the route that holds in its place. Chapter 13 section 4.1: the API or the feed of the
 * network with the connection of the organization. A site without an API is read by its feed (`feed.ts`), and where
 * it has none by a search of the open web.
 * The search of each network is that of `venue.search`, so a person and this job are answered alike.
 */

import { connectionFor, sourceOf, works } from '@superseo/api/domain/venues/sources';
import { type FoundConversation, windowsKept } from '@superseo/api/listening';
import { provider } from '@superseo/api-contract/manifest/providers';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { isLater } from '../reading/index.ts';
import { readFeed } from './feed.ts';
import { searchMastodon } from './mastodon.ts';
import { hour, minute, type PartOfCursor, type Poll } from './polls.ts';

export type Fetched =
  | {
      readonly found: readonly FoundConversation[];
      /** Its texts are extracts of a search: each page is read before it is scored. */
      readonly are_extracts: boolean;
      readonly reads: number;
      readonly cost_micros: number;
      /** There is more than one reading takes: where each call goes on, and since when the batch is asked for. */
      readonly left: {
        readonly since: string;
        readonly calls: NonNullable<PartOfCursor['more']>['left'];
      } | null;
      /** There is more, and nobody asks for it: each read is paid for, or few are allowed. */
      readonly is_cut: boolean;
      /** Of a site without an API: its feed, or that it has none. */
      readonly feed?: PartOfCursor['feed'];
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
/** A feed holds the newest threads alone, and a busy place has new ones by the hour. */
const feedEvery = hour;
/** The rest of a batch would use up the searches that these allow in a day for everybody. */
const isScarce = new Set(['youtube']);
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
  isOpenWeb(poll)
    ? poll.part.feed?.url == null
      ? openWebEvery
      : feedEvery
    : (intervals[poll.query.network] ?? day);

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
/** Where an answer says that it was not the whole. Hacker News goes back by the time of the last post. */
const restShape = z
  .object({ next_cursor: z.string().nullish(), next_until: z.string().nullish() })
  .transform(({ next_cursor, next_until }): Readonly<Record<string, string>> | null =>
    next_cursor != null ? { cursor: next_cursor } : next_until != null ? { until: next_until } : null,
  );
/** Names one call among those of a reading, whatever moment it goes back to. */
const nameOf = (method: string, args: Record<string, unknown>): string =>
  `${method} ${JSON.stringify(
    Object.entries(args)
      .filter(([name]) => !['since', 'start_time', 'created_since'].includes(name))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )}`;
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
export async function readPlace(ctx: JobContext, poll: Poll): Promise<Fetched | Later> {
  const { query, org_id } = poll;
  let cost_micros = 0;
  const ask = async (from: Pick<HostRead, 'provider' | 'connection_id'>, method: string, args: unknown) => {
    const read = await ctx.ports.connectors.host.read(org_id, {
      ...from,
      method,
      args,
      keep_raw: false,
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
    const read = await readFeed(ctx, poll, entry.url ?? `https://${hosts[0]?.replace(/^\*\./, '')}/`);
    if (isLater(read)) return read;
    const { feed } = read;
    const pages = { are_extracts: true, reads: 0, cost_micros: 0, left: null, is_cut: false, feed };
    if (read.found !== null) return { ...pages, found: read.found };
    const sites = hosts
      .slice(0, hostsMost)
      .map((host) => `site:${host}`)
      .join(' OR ');
    const answer = await ask({ provider: 'web_search', connection_id: null }, 'search', {
      query: `${hosts.length === 1 ? sites : `(${sites})`} ${text}`.slice(0, wordsMost),
      limit: pagesMost,
      language,
    });
    const said = fromWebShape.safeParse(answer);
    if (!said.success) throw new UnreadableError('The search of the open web answered in another form');
    return {
      ...pages,
      found: said.data.results.map(({ url, title, extract }) => ({
        url,
        title,
        text: extract,
        author: [],
        posted_at: null,
        language: null,
        is_closed: false,
      })),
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
  const { since, more } = poll.part;
  const oldest = now - windowsKept * query.entry.stale_after_hours * hour;
  // A post that is paid for is not read twice.
  const from = since === null ? oldest : Date.parse(since) - (source.is_paid ? 0 : overlapMs);
  const beside = new Map<string, Beside>();
  let reads = 0;
  let is_cut = false;
  const calls: Record<string, Record<string, string> | null> = {};
  const asked = {
    community: query.entry.community,
    query: query.text,
    since: more === null ? new Date(Math.max(from, oldest)) : new Date(more.since),
    language: query.language,
    limit: source.is_paid ? paidMost : freeMost,
  };
  const search = query.network === 'mastodon' ? searchMastodon(ctx, source) : source.search;
  const searching = search(async (method, args) => {
    const name = nameOf(method, args);
    const goesOn = more?.left[name];
    if (goesOn === null) {
      // An earlier reading of this batch had all of it.
      calls[name] = null;
      return { posts: [], threads: [] };
    }
    const answer = await ask({ provider: source.provider, connection_id }, method, { ...args, ...goesOn });
    const list = listShape.safeParse(answer);
    const rest = restShape.safeParse(answer);
    if (list.success && rest.success) {
      const isLast = rest.data === null || JSON.stringify(rest.data) === JSON.stringify(goesOn);
      const mayGoOn = !source.is_paid && !isScarce.has(query.network);
      is_cut ||= !isLast && !mayGoOn;
      calls[name] = isLast || !mayGoOn ? null : { ...rest.data };
    }
    for (const item of list.success ? [...(list.data.posts ?? []), ...(list.data.threads ?? [])] : []) {
      const one = besideShape.safeParse(item);
      reads += 1;
      if (one.success) beside.set(one.data.url, one.data);
    }
    return answer;
  }, asked);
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
    left: Object.values(calls).some((rest) => rest !== null)
      ? { since: asked.since.toISOString(), calls }
      : null,
    is_cut,
  };
}
