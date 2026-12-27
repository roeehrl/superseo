/**
 * The thread under a post of ours as its public page shows it, where no API gives it. Chapter 13 sections 4.3 and
 * 5.10. Every word of it is text from outside. A page never says that it shows the whole thread, so nothing that is
 * missing on it counts as taken away.
 */
import { createHash } from 'node:crypto';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { readPage } from '../reading/page.ts';
import { isLater } from '../reading/session.ts';
import { isBy, type Post, type ThreadRead } from './networks.ts';
import { postsOnPage } from './page-posts.ts';
import { plainText } from './text.ts';

/** "Comments on the member's own posts cannot be read by the platform" (13 section 5.10). */
const closed: ReadonlySet<string> = new Set(['linkedin']);

export interface UnderPage {
  readonly id: string;
  readonly product_id: string;
  readonly venue_id: string;
  readonly network: string;
  readonly url: string;
  readonly handle: string | null;
  readonly posted_at: Date;
  readonly replies_checked_at: Date | null;
  readonly is_shared_url: boolean;
  readonly pr_state: string | null;
  readonly live_text: string | null;
  readonly approved: string | null;
}

/** Our own post among those of the page: the one with our words, and else the first by the account. */
function oursAmong(posts: readonly Post[], under: UnderPage): Post | null {
  const said = [under.live_text, under.approved].flatMap((text) => {
    const plain = plainText(text ?? '');
    return plain === '' ? [] : [plain];
  });
  const is = (post: Post) => said.some((text) => plainText(`${post.title}\n${post.text}`).includes(text));
  const { handle } = under;
  return (
    posts.find(is) ?? (handle === null ? undefined : posts.find((post) => isBy(post.author, handle))) ?? null
  );
}

/**
 * What was written to us. A page of one level is a talk, and what comes after our post is in answer to it or beside
 * it. Where answers stand under what they answer, only those under ours are ours. Where our post is not among the
 * posts, the page is about it, and all that is newer than it is an answer.
 */
export function answersOn(posts: readonly Post[], under: UnderPage): Post[] {
  const own = oursAmong(posts, under);
  if (own === null) {
    const from = under.posted_at.getTime();
    return posts.filter(({ posted_at }) => posted_at === null || Date.parse(posted_at) >= from);
  }
  const [first] = posts;
  const hasLevels = posts.some(({ in_reply_to }) => in_reply_to !== null);
  const isTalk = posts.every((post) => post === first || post.in_reply_to === first?.ref);
  if (own !== first && (!hasLevels || isTalk)) return posts.slice(posts.indexOf(own) + 1);
  if (!hasLevels) return posts.slice(1);
  const above = new Map(posts.map(({ ref, in_reply_to }) => [ref, in_reply_to]));
  return posts.filter(({ ref }) => {
    const seen = new Set([ref]);
    for (let at = above.get(ref) ?? null; at !== null && !seen.has(at); at = above.get(at) ?? null) {
      if (at === own.ref) return true;
      seen.add(at);
    }
    return false;
  });
}

/** `post_2` is a name on every page of a forum, so the name of a reply begins with that of its page. */
function named(posts: readonly Post[], url: string): Post[] {
  const { host, pathname, search } = new URL(url);
  const page = createHash('sha256').update(`${host}${pathname}${search}`).digest('hex').slice(0, 12);
  return posts.map((post) => ({
    ...post,
    ref: `${page}:${post.ref}`,
    in_reply_to: post.in_reply_to === null ? null : `${page}:${post.in_reply_to}`,
  }));
}

/** Null: no page shows it to a stranger. */
export async function readThreadPage(
  ctx: JobContext,
  org_id: string,
  under: UnderPage,
): Promise<ThreadRead | Later | null> {
  // The address of a profile or of a pull request is that of no thread.
  if (closed.has(under.network) || under.is_shared_url || under.pr_state !== null) return null;
  const { id, url, product_id, venue_id, replies_checked_at } = under;
  const page = await readPage(ctx, {
    org_id,
    url,
    browser: { product_id, venue_id, key: `replies:${id}:${replies_checked_at?.getTime() ?? 0}` },
  });
  if (isLater(page)) return page;
  if (!page.ok) {
    ctx.log.info({ placement_id: id, because: page.reason }, 'The page shows no thread');
    return null;
  }
  return { replies: named(answersOn(postsOnPage(page), under), url), is_whole: false };
}
