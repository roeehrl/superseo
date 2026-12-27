/**
 * The paid alert service that listens to Reddit: its matches by keyword. Chapter 13 sections 4.1 and 4.4,
 * chapter 04 section 4. Reddit itself is never called, and nothing is written.
 *
 * The design names no service. This adapter speaks to F5Bot, whose feed, webhook and API are published. Its
 * matches arrive in three ways, and a connection has any of them:
 *   webhook  always: the connection gets a secret of ours, and the person enters `noticeAddress` at the service
 *   mail     with the address that the service writes from: `readMail`. The only way on its free plan
 *   feed     with the address of the JSON feed: `search_posts`
 * With an API token it also reads the list of keywords.
 *
 * https://f5bot.com/docs-api, https://f5bot.com/docs-power and https://jsonfeed.org/version/1.1
 */
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  type CapabilityState,
  type ConnectorContext,
  type Credential,
  defineConnector,
  read,
} from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { type Item, itemSchema, ofItem } from './matches.ts';

const provider = 'reddit_alert_service';
const site = 'https://f5bot.com';
const mostPages = 3;

const moment = z.iso.datetime({ offset: true });

const alertId = z.string().regex(/^[\w-]{0,40}\d$/, 'This is no alert of the service');

const feedSchema = z.object({
  version: z.string(),
  next_url: z.url().optional(),
  items: z.array(itemSchema),
});

const keywordsSchema = z.object({
  success: z.literal(true),
  data: z.array(
    z.object({
      id: z.int(),
      keyword: z.string(),
      flags: z.string(),
      enabled: z.union([z.boolean(), z.int()]),
      group: z.string(),
    }),
  ),
});

const given = (credential: Credential, name: 'feed_url' | 'api_token' | 'mail_from'): string | null => {
  const value = credential[name];
  return typeof value === 'string' && value !== '' ? value : null;
};

function feedAddress(address: string): string {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url === null || url.protocol !== 'https:' || url.host !== 'f5bot.com') {
    throw new ConnectorError('invalid', 'This is not the address of a feed of F5Bot', { provider });
  }
  // Where a page of it begins is asked for with each read.
  for (const name of ['next_id', 'prev_id']) url.searchParams.delete(name);
  return url.href;
}

/** A page of the feed: the newest, those older than an alert (`next_id`), or newer than one (`prev_id`). */
async function feedPage(
  context: ConnectorContext,
  address: string,
  from: { readonly next_id?: string | null; readonly prev_id?: string } = {},
) {
  const { body } = await context.http.send({ url: address, query: from, answer: feedSchema });
  return body;
}

/** `F5BOT-alert-123`: a later alert has a higher number. */
const numberOf = (id: string) => Number(/\d+$/.exec(id)?.[0] ?? 0);
const newerId = (a: string | null, b: string) => (a === null || numberOf(b) > numberOf(a) ? b : a);

/** What the next page is asked for with. The link itself holds the secret of the feed, and stays here. */
function olderThan({ items, next_url }: z.infer<typeof feedSchema>, from: string | null): string | null {
  if (next_url === undefined) return null;
  const next = new URL(next_url).searchParams.get('next_id') ?? items.at(-1)?.id ?? null;
  return next === from ? null : next;
}

async function keywords(context: ConnectorContext) {
  const { body } = await context.http.send({ url: `${site}/api/get-alerts`, answer: keywordsSchema });
  return body.data.map(({ id, keyword, flags, enabled, group }) => {
    const words = flags.split(/\s+/).filter((flag) => flag !== '');
    const only = words.filter((flag) => flag.startsWith('only-'));
    return {
      id,
      keyword,
      flags,
      group,
      is_enabled: enabled === true || enabled === 1,
      /** By the flags of the service: any `only-` flag limits the keyword to what it names. */
      watches_reddit:
        !words.includes('no-reddit') &&
        (only.length === 0 || only.some((flag) => /^only-(reddit|subreddit=)/.test(flag))),
    };
  });
}

function need(context: ConnectorContext, name: 'feed_url' | 'api_token'): string {
  const value = given(context.credential, name);
  if (value === null) {
    const what = name === 'feed_url' ? 'the address of its JSON feed' : 'its API token';
    // Not `forbidden`: the connection works as it was set up, and must not read as broken.
    throw new ConnectorError('not_connected', `The alert service was connected without ${what}`, {
      provider,
    });
  }
  return value;
}

/** So long without a match on Reddit, in a feed that had one or is full of others, and it is told. */
const quietDays = 14;
const fullPage = 100;

/** Since when the feed has nothing of Reddit, when that is too long. Chapter 13 section 4.4, the last rows. */
function quietSince(context: ConnectorContext, items: readonly Item[]): Date | null {
  const times = (some: readonly Item[]) => some.map(({ date_published }) => Date.parse(date_published));
  const matches = times(items.filter((item) => ofItem(item) !== null));
  if (matches.length === 0 && items.length < fullPage) return null;
  const last = matches.length > 0 ? Math.max(...matches) : Math.min(...times(items));
  return context.clock.now().getTime() - last > quietDays * 86_400_000 ? new Date(last) : null;
}

/** Tries each part that was given. One that was not is left out: it is no fault of the connection. */
async function look(context: ConnectorContext, credential: Credential) {
  const found: Record<string, CapabilityState> = {};
  const feed = given(credential, 'feed_url');
  if (feed !== null) {
    const quiet = quietSince(context, (await feedPage(context, feed)).items);
    found['posts.search'] =
      quiet === null
        ? { state: 'works' }
        : {
            state: 'refused',
            reason: `No match on Reddit since ${quiet.toISOString().slice(0, 10)}. The service may have stopped reading it`,
          };
  }
  if (given(credential, 'api_token') !== null) {
    await keywords(context);
    found['keywords.read'] = { state: 'works' };
  }
  return found;
}

export default defineConnector({
  provider,
  hosts: ['f5bot.com'],
  capabilities: ['posts.search', 'keywords.read'],
  public_fields: ['mail_from'],
  // The service states no limit, and says that it may add one.
  limits: [{ name: 'calls', scope: 'connection', amount: 60, per_ms: 60_000, burst: 10 }],
  connect: {
    kind: 'key',
    fields: [
      { name: 'feed_url', label: 'Address of your JSON feed', secret: true, required: false },
      { name: 'api_token', label: 'API token', secret: true, required: false },
      { name: 'mail_from', label: 'Address its mails come from', secret: false, required: false },
    ],
    async accept(context, { values }) {
      const feed = given(values, 'feed_url');
      const token = given(values, 'api_token');
      const sender = given(values, 'mail_from');
      if (sender !== null && !z.email().safeParse(sender).success) {
        throw new ConnectorError('invalid', 'This is no mail address', { provider });
      }
      const credential = {
        ...(feed === null ? {} : { feed_url: feedAddress(feed) }),
        ...(token === null ? {} : { api_token: token }),
        ...(sender === null ? {} : { mail_from: sender.toLowerCase() }),
        // The service signs no notice, so the address it calls holds this. A reconnect makes a new one.
        notice_secret: randomBytes(32).toString('base64url'),
      };
      await look(context, credential);
      return {
        credential,
        expires_at: null,
        ends_at: null,
        // The service names no account, and an organization has one.
        external_id: 'f5bot',
        external_name: 'F5Bot',
        scopes: [],
        can_write: false,
        resources: [],
      };
    },
  },
  authorize(context, { url, headers }) {
    // The feed's address is its own secret. The token goes to the API only.
    if (!url.pathname.startsWith('/api/')) return;
    headers.set('authorization', `Bearer ${need(context, 'api_token')}`);
  },
  async check(context) {
    return { capabilities: await look(context, context.credential), quota_used: null };
  },
  reads: {
    /**
     * The matches on Reddit in the feed. The first read goes back to `since`, and every later one takes the
     * `newest_id` of the one before as `after`, so that nothing is read twice or missed.
     */
    search_posts: read({
      capability: 'posts.search',
      args: z
        .strictObject({
          /** Of one keyword only. */
          keyword: z.string().trim().min(1).max(50).optional(),
          since: moment.optional(),
          /** Only what came after this alert: `newest_id` of an earlier read. */
          after: alertId.optional(),
          /** What is older: `next_cursor` of an earlier read. */
          cursor: alertId.optional(),
        })
        .refine(({ after, cursor }) => after === undefined || cursor === undefined, {
          message: 'Only one of after and cursor can be given',
        }),
      async run(context, { keyword, since, after, cursor }) {
        const feed = need(context, 'feed_url');
        const start = since === undefined ? 0 : Date.parse(since);
        const isOld = ({ date_published }: Item) => Date.parse(date_published) < start;
        const read = after === undefined ? await back(cursor ?? null) : await forward(after);
        const matches = read.items.map(ofItem).filter((match) => match !== null);
        const wanted = keyword?.toLowerCase();
        return {
          posts: matches.filter(
            (match) =>
              Date.parse(match.posted_at) >= start &&
              (wanted === undefined || match.keyword?.toLowerCase() === wanted),
          ),
          /** Of all matches on Reddit in this read: an old one says that the service stopped reading it. */
          newest_at: matches.reduce<string | null>(
            (newest, { posted_at }) => (newest === null || posted_at > newest ? posted_at : newest),
            null,
          ),
          /** The `after` of the next read. Null for a read of older ones, which says nothing of the newest. */
          newest_id:
            cursor === undefined
              ? read.items.reduce<string | null>((newest, { id }) => newerId(newest, id), after ?? null)
              : null,
          /** Not null: there are older ones that were not read. */
          next_cursor: read.next_cursor,
          /** True: there may be newer ones still, to be read with `newest_id` as `after` at once. */
          has_newer: read.has_newer,
        };

        async function back(from: string | null) {
          const { items, next } = await readPages<Item, string>({
            from,
            most_pages: mostPages,
            async page(next_id) {
              const body = await feedPage(context, feed, { next_id });
              return { items: body.items, next: olderThan(body, next_id) };
            },
            // An empty page is no end: a feed of one group has such, with older ones behind it.
            enough: (page) => page.length > 0 && page.every(isOld),
          });
          return { items, next_cursor: next, has_newer: false };
        }

        /** The closest 100 after an alert each time, until there are none. */
        async function forward(from: string) {
          const items: Item[] = [];
          let prev_id = from;
          for (let count = 0; count < mostPages; count += 1) {
            const page = (await feedPage(context, feed, { prev_id })).items;
            items.push(...page);
            const newest = page.reduce<string>((id, item) => newerId(id, item.id), prev_id);
            if (newest === prev_id) return { items, next_cursor: null, has_newer: false };
            prev_id = newest;
          }
          return { items, next_cursor: null, has_newer: true };
        }
      },
    }),
    keywords: read({
      capability: 'keywords.read',
      args: z.strictObject({}),
      run: (context) => keywords(context),
    }),
  },
  writes: {},
});
