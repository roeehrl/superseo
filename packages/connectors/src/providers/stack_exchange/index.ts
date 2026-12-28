/**
 * Stack Overflow and its sister sites: questions by tag and by words, one question, answer or comment, and
 * what was written under it, over the read API 2.3 with the platform's key. Chapter 13 section 4.1. An
 * answer is written by hand, and nothing is written by API.
 *
 * https://api.stackexchange.com/docs : authentication, wrapper, throttle, error-handling, paging
 */

import { z } from 'zod';
import {
  type AppQuota,
  type ConnectorContext,
  type Credential,
  defineConnector,
  oneKey,
  type PlatformApp,
  read,
} from '../../core/adapter.ts';
import { decodeWords } from '../../core/entities.ts';
import { ConnectorError } from '../../core/errors.ts';
import { moment, nextPageCursor, pageCursor } from '../../core/fields.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';
import { readPages } from '../../core/pages.ts';
import { nextUtcMidnight } from '../../core/use.ts';
import {
  type Conversation,
  gone,
  isoOfSeconds,
  linksIn,
  oldestFirst,
  plainText,
  type Seen,
  secondsOf,
} from '../hacker_news/conversation.ts';
import { originOf, type Place, placeOf, refOf, siteName } from './refs.ts';

const provider = 'stack_exchange';
const api = 'https://api.stackexchange.com/2.3';
const perPage = 100;
/** Of a search, in one read. */
const mostPages = 3;
/** Of one list of a thread. Hardly any question has 1,000 answers. */
const mostListPages = 10;
/** A longer pause is the caller's. */
const longestWaitMs = 30_000;
const capabilities = ['posts.search', 'posts.read'] as const;

/** `provider_apps` holds `{"api_key": ...}`, or the key alone. */
const keyOf = (app: Credential): string =>
  z
    .string()
    .min(1)
    .parse(app.api_key ?? app.secret);
const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

const failures: Readonly<Record<number, ReadError['kind']>> = {
  401: 'app_refused',
  402: 'app_refused',
  403: 'forbidden',
  404: 'invalid',
  405: 'app_refused',
  406: 'app_refused',
  500: 'unavailable',
  502: 'rate_limited',
  503: 'unavailable',
};

/** Every failure comes as status 400, and says what it is in `error_id`. */
function failureOf({ headers, body }: FailedAnswer): ReadError | null {
  const parsed = z
    .object({ error_id: z.number(), error_name: z.string(), error_message: z.string().optional() })
    .safeParse(body);
  if (!parsed.success) return null;
  const { error_id, error_name, error_message = error_name } = parsed.data;
  const isKey = error_id === 400 && /`?key`?\b.*(match|valid)/i.test(error_message);
  const kind = isKey ? 'app_refused' : failures[error_id];
  // "too many requests from this IP, more requests available in 80 seconds"
  const seconds = /available in (\d+) seconds/.exec(error_message)?.[1];
  // Counted from the provider's own clock, which the answer carries.
  const sent = Date.parse(headers.get('date') ?? '');
  return {
    code: error_name,
    message: error_message,
    ...(kind === undefined ? {} : { kind }),
    ...(seconds === undefined || Number.isNaN(sent)
      ? {}
      : { retry_at: new Date(sent + Number(seconds) * 1000) }),
  };
}

const wrapper = <Item extends z.ZodType>(item: Item) =>
  z.object({
    items: z.array(item),
    has_more: z.boolean(),
    quota_max: z.number(),
    quota_remaining: z.number(),
    /** Seconds to wait before the same method is called again. */
    backoff: z.number().optional(),
  });

type Query = Record<string, string | number | null | undefined>;

/**
 * The calls of one read. Every answer may ask for a pause (`backoff`) before the same method is called again.
 * Within the read it is kept here, and what is left of it at the end goes to the caller, who keeps it before
 * the next read: an adapter remembers nothing.
 */
function openSession(context: ConnectorContext) {
  const { clock, http, signal } = context;
  const free = new Map<string, number>();
  const now = () => clock.now().getTime();
  return {
    /** `method` is the path as the documentation names it: the pause is for all ids together. */
    async ask<Item extends z.ZodType>(method: string, ids: string, query: Query, item: Item) {
      const until = free.get(method) ?? 0;
      if (until - now() > longestWaitMs) {
        throw new ConnectorError('rate_limited', 'Stack Exchange asks for a pause', {
          provider,
          retry_at: new Date(until),
        });
      }
      if (until > now()) {
        try {
          await clock.wait(until - now(), signal);
        } catch {
          throw new ConnectorError('cancelled', 'The call to Stack Exchange was cancelled', { provider });
        }
      }
      const url = `${api}${method.replace('{ids}', ids)}`;
      const { body } = await http.send({ url, query, answer: wrapper(item) });
      if (body.backoff !== undefined) free.set(method, now() + body.backoff * 1000);
      return body;
    },
    /** Null: a next read may come at once. */
    backoffSeconds(): number | null {
      const left = Math.max(0, ...free.values()) - now();
      return left > 0 ? Math.ceil(left / 1000) : null;
    },
  };
}
type Session = ReturnType<typeof openSession>;

const owner = z
  .object({
    display_name: z.string().optional(),
    link: z.string().optional(),
    user_id: z.number().optional(),
  })
  .optional();
const questionSchema = z.object({
  question_id: z.number(),
  title: z.string(),
  body: z.string(),
  link: z.string(),
  creation_date: z.number(),
  score: z.number(),
  answer_count: z.number(),
  is_answered: z.boolean(),
  closed_date: z.number().optional(),
  tags: z.array(z.string()),
  owner,
});
const answerSchema = z.object({
  answer_id: z.number(),
  question_id: z.number(),
  body: z.string(),
  creation_date: z.number(),
  score: z.number(),
  owner,
});
const commentSchema = z.object({
  comment_id: z.number(),
  /** The question or the answer it stands under. The API does not say which of the two. */
  post_id: z.number(),
  body: z.string(),
  creation_date: z.number(),
  score: z.number(),
  owner,
});

/** A user who is gone has a name and nothing else, and is nobody to answer. */
function authorOf(given: z.infer<typeof owner>) {
  if (given?.user_id === undefined) return null;
  return {
    handle: String(given.user_id),
    name: given.display_name === undefined ? null : decodeWords(given.display_name),
    url: given.link ?? null,
  };
}

export type Question = Conversation & { readonly is_answered: boolean; readonly is_closed: boolean };

function ofQuestion(site: string, question: z.infer<typeof questionSchema>): Question {
  const ref = refOf({ site, kind: 'question', id: String(question.question_id) });
  return {
    ref,
    url: question.link,
    kind: 'post',
    conversation_ref: ref,
    in_reply_to: null,
    title: decodeWords(question.title),
    text: plainText(question.body),
    author: authorOf(question.owner),
    posted_at: isoOfSeconds(question.creation_date),
    replies: question.answer_count,
    score: question.score,
    tags: question.tags,
    links: linksIn(question.body),
    is_answered: question.is_answered,
    is_closed: question.closed_date !== undefined,
  };
}

interface Under {
  readonly ref: string;
  readonly url: string;
  readonly in_reply_to: string | null;
  readonly conversation_ref: string | null;
  /** Null when it was not read. */
  readonly question: Question | null;
}

function ofReply(
  { question, ...place }: Under,
  reply: { body: string; creation_date: number; score: number; owner?: z.infer<typeof owner> },
): Conversation {
  return {
    ...place,
    kind: 'comment',
    title: question?.title ?? null,
    text: plainText(reply.body),
    author: authorOf(reply.owner),
    posted_at: isoOfSeconds(reply.creation_date),
    replies: null,
    score: reply.score,
    tags: question?.tags ?? [],
    links: linksIn(reply.body),
  };
}

function ofAnswer(site: string, answer: z.infer<typeof answerSchema>, question: Question | null) {
  const on = refOf({ site, kind: 'question', id: String(answer.question_id) });
  return ofReply(
    {
      ref: refOf({ site, kind: 'answer', id: String(answer.answer_id) }),
      url: `${originOf(site)}/a/${answer.answer_id}`,
      in_reply_to: on,
      conversation_ref: on,
      question,
    },
    answer,
  );
}

/** `under` is the question or answer it stands under, where that is known. */
function ofComment(
  site: string,
  comment: z.infer<typeof commentSchema>,
  under: { readonly ref: string; readonly conversation_ref: string | null } | null,
  question: Question | null,
) {
  const { comment_id, post_id } = comment;
  const page =
    question === null || under?.ref === question.ref ? question?.url : `${question.url}/${post_id}`;
  return ofReply(
    {
      ref: refOf({ site, kind: 'comment', id: String(comment_id) }),
      url:
        page === undefined
          ? `${originOf(site)}/posts/comments/${comment_id}`
          : `${page}#comment${comment_id}_${post_id}`,
      in_reply_to: under?.ref ?? null,
      conversation_ref: under?.conversation_ref ?? null,
      question,
    },
    comment,
  );
}

/** One post by its place, or null when it was deleted: the API leaves such a one out without a word. */
async function readOne(session: Session, { site, kind, id }: Place) {
  const query = { site, filter: 'withbody' };
  if (kind === 'question') {
    const [one] = (await session.ask('/questions/{ids}', id, query, questionSchema)).items;
    return one === undefined ? null : { post: ofQuestion(site, one), post_id: id };
  }
  if (kind === 'answer') {
    const [one] = (await session.ask('/answers/{ids}', id, query, answerSchema)).items;
    return one === undefined ? null : { post: ofAnswer(site, one, null), post_id: id };
  }
  const [one] = (await session.ask('/comments/{ids}', id, query, commentSchema)).items;
  return one === undefined ? null : { post: ofComment(site, one, null, null), post_id: String(one.post_id) };
}

/** A whole list, newest first, so that what is missing of a very long one is its oldest part. */
async function readList<Item extends z.ZodType>(
  session: Session,
  method: string,
  ids: string,
  given: { readonly site: string; readonly fromdate?: number | null },
  item: Item,
) {
  const query = { ...given, filter: 'withbody', sort: 'creation', order: 'desc', pagesize: perPage };
  const { items, next } = await readPages<z.infer<Item>, number>({
    provider: 'stack_exchange',
    most_pages: mostListPages,
    async page(from) {
      const page = from ?? 1;
      const found = await session.ask(method, ids, { ...query, page }, item);
      return { items: found.items, next: found.has_more ? page + 1 : null };
    },
  });
  return { items, is_cut: next !== null };
}

const search_posts = read({
  capability: 'posts.search',
  args: z
    .strictObject({
      site: siteName.default('stackoverflow'),
      query: z.string().trim().min(1).max(240).optional(),
      /** A question with any of them. */
      tags: z
        .array(z.string().regex(/^[^;\s]{1,35}$/))
        .max(5)
        .default([]),
      since: moment.optional(),
      until: moment.optional(),
      cursor: pageCursor,
    })
    .refine(({ query, tags }) => query !== undefined || tags.length > 0, 'Words or a tag are needed'),
  async run(context, args) {
    const session = openSession(context);
    let quota_left = 0;
    const { items, next } = await readPages<Question, number>({
      provider,
      from: args.cursor,
      most_pages: mostPages,
      async page(from) {
        const page = from ?? 1;
        const found = await session.ask(
          '/search/advanced',
          '',
          {
            site: args.site,
            q: args.query,
            tagged: args.tags.length === 0 ? null : args.tags.join(';'),
            fromdate: args.since === undefined ? null : secondsOf(args.since),
            todate: args.until === undefined ? null : secondsOf(args.until),
            sort: 'creation',
            order: 'desc',
            page,
            pagesize: perPage,
            filter: 'withbody',
          },
          questionSchema,
        );
        quota_left = found.quota_remaining;
        return {
          items: found.items.map((one) => ofQuestion(args.site, one)),
          next: found.has_more ? page + 1 : null,
          // The API asks for a pause, or takes no more today.
          pause: session.backoffSeconds() !== null || quota_left === 0,
        };
      },
    });
    return {
      posts: items,
      next_cursor: nextPageCursor(next),
      backoff_seconds: session.backoffSeconds(),
      quota_left,
    };
  },
});

/** `ref` is one that was handed out here, a number with `site`, or the address of the page. */
const placed = { site: siteName.optional(), ref: z.string() };

const post = read({
  capability: 'posts.read',
  args: z.strictObject(placed).transform(placeOf),
  async run(context, place): Promise<Seen & { backoff_seconds: number | null }> {
    const session = openSession(context);
    const found = await readOne(session, place);
    const seen = found === null ? gone : { found: true, seen_by_others: true, post: found.post };
    return { ...seen, backoff_seconds: session.backoffSeconds() };
  },
});

const thread = read({
  capability: 'posts.read',
  args: z
    .strictObject({ ...placed, since: moment.optional() })
    .transform(({ since, ...given }, check) => ({ place: placeOf(given, check), since })),
  /**
   * Under a question: its answers, its comments, and the comments of its answers. Under an answer: its
   * comments. A comment has nothing under it, so for one it is what was said after it at the same place.
   */
  async run(context, { place, since }) {
    const session = openSession(context);
    const { site, kind } = place;
    const found = await readOne(session, place);
    if (found === null)
      throw new ConnectorError('not_found', `The ${kind} is not there any more`, { provider });
    const { post: top, post_id } = found;
    const from = kind === 'comment' ? later(since, top.posted_at) : since;
    const recent = { site, fromdate: from === undefined ? null : secondsOf(from) };
    const replies: Conversation[] = [];
    let truncated = false;

    if (kind === 'question') {
      const question = top as Question;
      // All of them, whatever `since` says: a new comment may stand under an old answer.
      const answers = await readList(session, '/questions/{ids}/answers', post_id, { site }, answerSchema);
      const comments = await readList(session, '/questions/{ids}/comments', post_id, recent, commentSchema);
      truncated = answers.is_cut || comments.is_cut;
      replies.push(
        ...answers.items.map((one) => ofAnswer(site, one, question)),
        ...comments.items.map((one) => ofComment(site, one, question, question)),
      );
      for (let start = 0; start < answers.items.length; start += perPage) {
        const ids = answers.items.slice(start, start + perPage).map(({ answer_id }) => answer_id);
        const under = await readList(
          session,
          '/answers/{ids}/comments',
          ids.join(';'),
          recent,
          commentSchema,
        );
        truncated ||= under.is_cut;
        replies.push(
          ...under.items.map((one) => {
            const ref = refOf({ site, kind: 'answer', id: String(one.post_id) });
            return ofComment(site, one, { ref, conversation_ref: question.ref }, question);
          }),
        );
      }
    } else {
      const method = kind === 'answer' ? '/answers/{ids}/comments' : '/posts/{ids}/comments';
      const comments = await readList(session, method, post_id, recent, commentSchema);
      truncated = comments.is_cut;
      const under = kind === 'answer' ? top : null;
      replies.push(...comments.items.map((one) => ofComment(site, one, under, null)));
    }
    const start = from === undefined ? 0 : Date.parse(from);
    return {
      post: top,
      replies: replies
        .filter(({ ref, posted_at }) => ref !== top.ref && Date.parse(posted_at) >= start)
        .sort(oldestFirst),
      /** True: a list had more than 1,000 entries, and its oldest are missing. */
      truncated,
      backoff_seconds: session.backoffSeconds(),
    };
  },
});

const later = (since: string | undefined, posted: string) =>
  since !== undefined && Date.parse(since) > Date.parse(posted) ? since : posted;

const infoSchema = z.object({ total_questions: z.number() });
const info = { site: 'stackoverflow' };

const authorize = (context: ConnectorContext, { headers }: OutgoingRequest) =>
  headers.set('authorization', bearer(keyOf(context.app)).authorization);

const calls: AppQuota = {
  name: 'Stack Exchange',
  unit: 'calls today',
  of: 'app',
  limit: 10_000,
  ends: nextUtcMidnight,
};
const stackExchangeApp: PlatformApp = {
  key: provider,
  hosts: ['api.stackexchange.com'],
  credential: { text: oneKey, parts: [{ name: 'api_key', required: true }] },
  authorize,
  readError: failureOf,
  async check(context) {
    const { quota_max, quota_remaining } = await openSession(context).ask('/info', '', info, infoSchema);
    if (quota_max <= 0) return { quotas: [] };
    const { name, unit } = calls;
    const used = Math.max(0, quota_max - quota_remaining);
    // The answer does not say when the day of the quota ends.
    return { quotas: [{ name, unit, used, limit: quota_max, resets_at: null }] };
  },
};

export default defineConnector({
  provider,
  app: provider,
  platform_app: stackExchangeApp,
  app_quotas: [calls],
  hosts: ['api.stackexchange.com'],
  capabilities,
  // 10,000 calls a day with a key, for the address that calls, and never 30 in a second.
  limits: [
    { name: 'day', scope: 'app', amount: 10_000, per_ms: 86_400_000, burst: 100 },
    { name: 'second', scope: 'app', amount: 20, per_ms: 1_000 },
  ],
  credential_place: 'provider_apps',
  connect: {
    kind: 'key',
    fields: [{ name: 'api_key', label: 'API key', secret: true, required: true }],
    /** Tries a key. It is kept as the platform's own (`connector.key_set`), and in no connection. */
    async accept(context, { values }) {
      try {
        await context.http.send({
          url: `${api}/info`,
          query: info,
          headers: bearer(String(values.api_key)),
          authorize: false,
          answer: wrapper(infoSchema),
        });
      } catch (error) {
        if (error instanceof ConnectorError && error.kind === 'app_refused') {
          throw new ConnectorError('credential_refused', error.message, { provider });
        }
        throw error;
      }
      return {
        credential: null,
        expires_at: null,
        ends_at: null,
        external_id: provider,
        external_name: 'Stack Exchange',
        scopes: [],
        can_write: false,
        resources: [],
      };
    },
  },
  authorize,
  readError: failureOf,
  async check(context) {
    const { quota_max, quota_remaining } = await openSession(context).ask('/info', '', info, infoSchema);
    return {
      capabilities: { 'posts.search': { state: 'works' }, 'posts.read': { state: 'works' } },
      quota_used: quota_max > 0 ? Math.min(1, Math.max(0, 1 - quota_remaining / quota_max)) : null,
    };
  },
  reads: { search_posts, post, thread },
  writes: {},
});
