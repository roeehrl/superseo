/**
 * How each network takes a post and an answer through its API, and how its own list of what the account posted is
 * read. Chapter 13 sections 3, 5.8 and 5.9. A network that is not here takes nothing from an application, and a
 * person posts there by hand.
 */

import { createHash } from 'node:crypto';
import type { FileStore } from '@superseo/api-contract/ports';
import { z } from 'zod';
import type { Placed } from '../sending/index.ts';
import { bytesOf, cannot, networkName, openFile, type Picture, type TextPayload } from './shared.ts';

export interface Outgoing {
  readonly payload: TextPayload;
  readonly pictures: readonly Picture[];
  readonly files: FileStore;
  /** Whether an agent wrote any version of the draft. dev.to asks for it. */
  readonly is_assisted: boolean;
  /** The words of the post that is answered, as they were read. Threads finds it by them. */
  readonly answered: string | null;
  /** The account's name on the network. */
  readonly handle: string;
  read(method: string, args: unknown): Promise<unknown>;
  /** The one write of the item. */
  write(method: string, args: unknown): Promise<unknown>;
}

/** A post of the account, as the network lists it. */
export interface Shown extends Placed {
  readonly words: string;
  /** Null where the network does not say it. */
  readonly posted_at: Date | null;
}

export interface Network {
  readonly takes_pictures?: boolean;
  post?(out: Outgoing): Promise<Placed>;
  reply?(out: Outgoing): Promise<Placed>;
  /**
   * What the account posted or answered since a moment. Null: the network does not show it, so nobody can be asked
   * whether an item went out.
   */
  shown?(out: Outgoing, since: Date): Promise<readonly Shown[] | null>;
}

const textOf = ({ payload }: Outgoing): string => payload.text ?? '';
const field = <Schema extends z.ZodType>(
  { payload }: Outgoing,
  name: string,
  schema: Schema,
): z.output<Schema> | undefined => {
  const given = payload.fields?.[name];
  if (given == null || given === '') return undefined;
  const read = schema.safeParse(given);
  if (read.success) return read.data;
  throw cannot(
    payload.venue.network,
    `The field ${name} of the text is not one that ${networkName(payload.venue.network)} takes`,
  );
};
const optional = <Key extends string, Value>(key: Key, value: Value | undefined | null) =>
  (value == null ? {} : { [key]: value }) as Partial<Record<Key, Value>>;
/** Two letters, or `en-US`. */
const languageOf = ({ payload }: Outgoing) => payload.language?.slice(0, 2).toLowerCase() || undefined;
const answersOf = ({ payload }: Outgoing): string => {
  if (payload.answers_url === null) throw cannot(payload.venue.network, 'It does not say what it answers');
  return payload.answers_url;
};
const tagsOf = (out: Outgoing) => {
  const tags = field(out, 'tags', z.union([z.array(z.string()), z.string()]));
  if (tags === undefined) return undefined;
  const all = Array.isArray(tags) ? tags : tags.split(',');
  return all.map((tag) => tag.trim().replace(/^#/, '')).filter((tag) => tag !== '');
};

const byRef = z.object({ ref: z.string(), url: z.string() });
const byId = z.object({ id: z.string(), url: z.string().nullable() });
const placedByRef = (answer: unknown): Placed => {
  const { ref, url } = byRef.parse(answer);
  return { url, provider_ref: ref };
};

/** Reads the pages of a list. Null when there are more than it reads, since a post may be on the next one. */
const mostPages = 10;
async function pages<Item>(
  read: (from: string | null) => Promise<{ readonly items: readonly Item[]; readonly next: string | null }>,
): Promise<Item[] | null> {
  const all: Item[] = [];
  let from: string | null = null;
  for (let page = 0; page < mostPages; page += 1) {
    const { items, next } = await read(from);
    all.push(...items);
    if (next === null) return all;
    from = next;
  }
  return null;
}
/** A time that a network does not say, or that is none, is unknown. It never keeps a post from being found. */
const when = z
  .union([z.string(), z.date()])
  .nullish()
  .transform((at) => {
    const read = at == null ? null : new Date(at);
    return read === null || Number.isNaN(read.getTime()) ? null : read;
  });
const byTime = z.object({
  posts: z.array(byId.extend({ text: z.string(), created_at: when })),
  next_cursor: z.string().nullable(),
});
const listed = z.object({
  posts: z.array(
    z.object({
      ref: z.string(),
      url: z.string(),
      text: z.string().optional(),
      title: z.string().optional(),
      posted_at: when,
    }),
  ),
  next_cursor: z.string().nullable().optional(),
});
const byCursor =
  (words: 'text' | 'title') =>
  (out: Outgoing, since: Date): Promise<Shown[] | null> =>
    pages(async (cursor) => {
      const { posts, next_cursor = null } = listed.parse(
        await out.read('account_posts', { since: since.toISOString(), ...optional('cursor', cursor) }),
      );
      const items = posts.map(({ ref, url, posted_at, ...post }) => ({
        url,
        provider_ref: ref,
        posted_at,
        words: post[words] ?? '',
      }));
      return { items, next: next_cursor };
    });

const bluesky: Network = {
  takes_pictures: true,
  async post(out) {
    return placedByRef(await out.write('send_post', await blueskyArgs(out)));
  },
  async reply(out) {
    return placedByRef(await out.write('send_reply', { to: answersOf(out), ...(await blueskyArgs(out)) }));
  },
  shown: byCursor('text'),
};
async function blueskyArgs(out: Outgoing) {
  const { pictures, files } = out;
  const language = languageOf(out);
  const images = [];
  for (const picture of pictures) {
    images.push({
      type: picture.file?.content_type,
      content: (await bytesOf(files, picture, 'bluesky')).toString('base64'),
      alt: picture.name,
    });
  }
  return {
    text: textOf(out),
    ...optional('languages', language === undefined ? undefined : [language]),
    ...(images.length === 0 ? {} : { images }),
  };
}

const mastodonArgs = (out: Outgoing) => ({
  text: textOf(out),
  ...optional('content_note', field(out, 'content_note', z.string())),
  ...optional('language', languageOf(out)),
});
const mastodon: Network = {
  post: async (out) => placedByRef(await out.write('send_post', mastodonArgs(out))),
  reply: async (out) =>
    placedByRef(await out.write('send_reply', { to: answersOf(out), ...mastodonArgs(out) })),
  shown: byCursor('text'),
};

/** Threads may give no address at once. Then it is asked for, and at last the profile stands for the post. */
async function onThreads(out: Outgoing, answer: unknown): Promise<Placed> {
  const { id, url } = byId.parse(answer);
  if (url !== null) return { url, provider_ref: id };
  const found = byId.nullable().parse(await out.read('post', { post_id: id }));
  if (found?.url != null) return { url: found.url, provider_ref: id };
  return {
    url: `https://www.threads.com/@${out.handle.replace(/^@/, '')}`,
    provider_ref: id,
    is_shared_url: true,
  };
}
const threads: Network = {
  async post(out) {
    const { link } = out.payload;
    return onThreads(
      out,
      await out.write('send_post', { text: textOf(out), ...optional('link', link?.url) }),
    );
  },
  /** Threads has no way from an address to an id but its search, which also opens the post to an answer. */
  async reply(out) {
    const { answered } = out;
    if (answered === null || !/[\p{L}\p{N}]/u.test(answered)) {
      throw cannot(
        'threads',
        'Threads finds a post by its words, and none were read of the one that is answered. Answer it by hand',
      );
    }
    const { id: post_id } = byId.parse(await out.read('find_post', { url: answersOf(out), text: answered }));
    return onThreads(out, await out.write('send_reply', { post_id, text: textOf(out) }));
  },
  async shown(out, since) {
    // It lists the posts of an account and not what the account answered.
    if (out.payload.answers_url !== null) return null;
    return pages(async (cursor) => {
      const { posts, next_cursor: more } = byTime.parse(
        await out.read('account_posts', { since: since.toISOString(), ...optional('cursor', cursor) }),
      );
      const profile = `https://www.threads.com/@${out.handle.replace(/^@/, '')}`;
      return {
        items: posts.map(({ id, url, text, created_at }) => ({
          url: url ?? profile,
          is_shared_url: url === null,
          provider_ref: id,
          words: text,
          posted_at: created_at,
        })),
        next: more,
      };
    });
  },
};

const placedById = (answer: unknown, network: string): Placed => {
  const { id, url } = byId.parse(answer);
  if (url === null) throw new Error(`${networkName(network)} named no address`);
  return { url, provider_ref: id };
};
const x: Network = {
  // How long a post may be is a matter of what the account pays for, and X says it.
  post: async (out) => placedById(await out.write('send_post', { text: textOf(out), long: true }), 'x'),
  async reply(out) {
    const address = answersOf(out);
    const [, post_id] = /\/status(?:es)?\/(\d+)/.exec(address) ?? [];
    if (post_id === undefined) throw cannot('x', 'What it answers is no post on X');
    return placedById(await out.write('send_reply', { post_id, text: textOf(out), long: true }), 'x');
  },
  shown: (out, since) =>
    pages(async (cursor) => {
      const { posts, next_cursor: more } = byTime.parse(
        await out.read('account_posts', {
          start_time: since.toISOString(),
          most: 100,
          ...optional('cursor', cursor),
        }),
      );
      return {
        items: posts.flatMap(({ id, url, text, created_at }) =>
          url === null ? [] : [{ url, provider_ref: id, words: text, posted_at: created_at }],
        ),
        next: more,
      };
    }),
};

const linkedin: Network = {
  async post(out) {
    const { link, title } = out.payload;
    const article = link === null || title.trim() === '' ? null : { url: link.url, title };
    return placedById(
      await out.write('send_post', { text: textOf(out), ...optional('article', article) }),
      'linkedin',
    );
  },
  reply: async (out) =>
    placedById(await out.write('send_reply', { post_url: answersOf(out), text: textOf(out) }), 'linkedin'),
};

const dev_to: Network = {
  async post(out) {
    return placedByRef(
      await out.write('send_article', {
        title: out.payload.title,
        body_markdown: textOf(out),
        // Help from an AI is disclosed whenever an agent wrote a version of the text (13 section 3).
        ai_disclosure: out.is_assisted ? 'some_ai' : 'no_ai',
        ...optional('tags', tagsOf(out)),
        ...optional('description', field(out, 'description', z.string())),
        ...optional('canonical_url', field(out, 'canonical_url', z.string())),
        ...optional('series', field(out, 'series', z.string())),
        ...optional('cover_image', field(out, 'cover_image', z.string())),
      }),
    );
  },
  async shown(out, since) {
    return out.payload.answers_url === null ? byCursor('text')(out, since) : null;
  },
};

const isVideo = ({ file }: Picture) => file?.content_type.startsWith('video/') === true;
const youtube: Network = {
  takes_pictures: true,
  async post(out) {
    const { pictures, payload, files } = out;
    const [video, another] = pictures;
    if (video === undefined || another !== undefined || !isVideo(video)) {
      throw cannot('youtube', 'A post on YouTube is one video, and the text names none or more than one');
    }
    const { content_type, size_bytes, body, key } = await openFile(files, video, 'youtube');
    const hash = createHash('sha256');
    for await (const piece of body) hash.update(piece);
    async function* open() {
      const again = await files.get(key);
      if (again === null) throw cannot('youtube', 'The file of the video is not there any more');
      yield* again.body;
    }
    return placedByRef(
      await out.write('send_video', {
        title: payload.title,
        description: textOf(out),
        ...optional('tags', tagsOf(out)),
        ...optional('category', field(out, 'category', z.string())),
        ...optional('language', payload.language),
        ...optional('visibility', field(out, 'visibility', z.string())),
        ...optional('made_for_kids', field(out, 'made_for_kids', z.boolean())),
        ...(video.is_ai_made ? { synthetic_media: true } : {}),
        file: { content_type, size_bytes, sha256: hash.digest('hex'), open },
      }),
    );
  },
  async reply(out) {
    if (out.pictures.length > 0) throw cannot('youtube', 'A comment on YouTube takes no picture');
    const to = answersOf(out);
    const isComment = URL.parse(to)?.searchParams.has('lc') === true;
    return placedByRef(await out.write(isComment ? 'send_reply' : 'send_comment', { to, text: textOf(out) }));
  },
  async shown(out, since) {
    return out.payload.answers_url === null ? byCursor('title')(out, since) : null;
  },
};

const threadOf = (address: string) => {
  const url = URL.parse(address);
  const [, repository, kind, number] =
    /^\/([\w.-]+\/[\w.-]+)\/(issues|pull|discussions)\/(\d+)/.exec(url?.pathname ?? '') ?? [];
  if (url === null || repository === undefined || number === undefined) {
    throw cannot('github', 'What it answers is no issue, pull request or discussion on GitHub');
  }
  return { repository, isDiscussion: kind === 'discussions', number: Number(number) };
};
const repositoryOf = ({ payload }: Outgoing): string => {
  const { community } = payload.venue;
  if (community === null || !/^[\w.-]+\/[\w.-]+$/.test(community)) {
    throw cannot('github', 'The place names no repository');
  }
  return community;
};
const opened = z.object({ number: z.int(), url: z.string() });
const placedByNumber = (answer: unknown): Placed => {
  const { number, url } = opened.parse(answer);
  return { url, provider_ref: String(number) };
};
const githubPost = z.object({
  is_whole: z.boolean(),
  replies: z.array(z.object({ url: z.string(), author: z.unknown(), body: z.string(), created_at: when })),
});
const isBy = (author: unknown, handle: string): boolean => {
  const login = typeof author === 'string' ? author : (author as { login?: unknown } | null)?.login;
  return typeof login === 'string' && login.toLowerCase() === handle.replace(/^@/, '').toLowerCase();
};
const github: Network = {
  async post(out) {
    const repository = repositoryOf(out);
    const { title } = out.payload;
    const body = textOf(out);
    const category = field(out, 'category', z.string());
    return placedByNumber(
      category === undefined
        ? await out.write('open_issue', { repository, title, body })
        : await out.write('open_discussion', { repository, category, title, body }),
    );
  },
  async reply(out) {
    const { repository, isDiscussion, number } = threadOf(answersOf(out));
    const method = isDiscussion ? 'reply_to_discussion' : 'reply_to_issue';
    return placedById(await out.write(method, { repository, number, body: textOf(out) }), 'github');
  },
  async shown(out, since) {
    const { answers_url, title } = out.payload;
    if (answers_url === null) {
      const query = `repo:${repositoryOf(out)} author:${out.handle.replace(/^@/, '')} in:title "${title.replaceAll('"', ' ')}"`;
      const created_since = since.toISOString();
      const asked =
        field(out, 'category', z.string()) === undefined
          ? out.read('search_issues', { query, kind: 'issue', created_since })
          : out.read('search_discussions', { query, created_since });
      const { threads: found } = z
        .object({ threads: z.array(opened.extend({ title: z.string(), created_at: when })) })
        .parse(await asked);
      return found.map((one) => ({
        ...placedByNumber(one),
        words: one.title,
        posted_at: one.created_at,
      }));
    }
    const { is_whole, replies } = githubPost.parse(
      await out.read('post', { url: answers_url.split('#')[0], since: since.toISOString() }),
    );
    const own = replies.filter(({ author }) => isBy(author, out.handle));
    if (own.length === 0 && !is_whole) return null;
    return own.map(({ url, body, created_at }) => ({
      url,
      provider_ref: url.split('#')[1] ?? null,
      words: body,
      posted_at: created_at,
    }));
  },
};

export const networks: Readonly<Record<string, Network>> = {
  bluesky,
  mastodon,
  threads,
  x,
  linkedin,
  dev_to,
  youtube,
  github,
};

/** What a network lists a post by: its title or its words. */
export const wordsOf = ({ venue, answers_url, title, text }: TextPayload): string => {
  const byTitle = venue.network === 'youtube' || venue.network === 'github';
  return byTitle && answers_url === null ? title : (text ?? '');
};

/** A network shortens an address and sets its own spaces, so a text is known again by its other words. */
export const folded = (text: string): string =>
  text
    .normalize('NFKC')
    .replaceAll(/\bhttps?:\/\/\S+/gu, '')
    .replaceAll(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase();
