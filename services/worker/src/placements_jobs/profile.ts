/**
 * An account as its public profile shows it to a stranger. Chapter 13 section 4.3: "The network's API where there is
 * one, otherwise the public profile page". A profile behind a sign-in, or one that its site closes to the platform,
 * says nothing, and the account is `unknown` then (13 section 5.5). LinkedIn is not here: that section names it as
 * one that cannot be read.
 */
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { type ReadPage, readPage } from '../reading/page.ts';
import { isLater } from '../reading/session.ts';
import { isBy, type Post, type PostsRead, plainName } from './networks.ts';
import { elementsWhere, postsOnPage } from './page-posts.ts';

const day = 86_400_000;
const days = 30;
/** A page of Reddit holds 25 of them. */
const pagesMost = 8;

interface Profile {
  readonly address: (name: string) => string | null;
  /** It lists the posts and the comments of the account together, the newest first. A share stands on nothing less. */
  readonly shows_all?: true;
}
const at =
  (before: string, after = '') =>
  (name: string) =>
    `${before}${encodeURIComponent(name)}${after}`;
const profiles: Readonly<Record<string, Profile>> = {
  reddit: { address: at('https://www.reddit.com/user/', '/'), shows_all: true },
  x: { address: at('https://x.com/') },
  threads: { address: at('https://www.threads.com/@') },
  bluesky: { address: at('https://bsky.app/profile/') },
  dev_to: { address: at('https://dev.to/') },
  youtube: { address: at('https://www.youtube.com/@') },
  product_hunt: { address: at('https://www.producthunt.com/@') },
  alternativeto: { address: at('https://alternativeto.net/user/', '/') },
  hacker_news: { address: at('https://news.ycombinator.com/user?id=') },
  lobsters: { address: at('https://lobste.rs/~') },
  indie_hackers: { address: at('https://www.indiehackers.com/') },
  medium: { address: at('https://medium.com/@') },
  substack: { address: at('https://substack.com/@') },
  /** The name of an account says its server: `dana@social.example`. */
  mastodon: {
    address(name) {
      const [user = '', server = ''] = name.split('@');
      return /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(server)
        ? `https://${server}/@${encodeURIComponent(user)}`
        : null;
    },
  },
};
export const showsAll = (network: string): boolean => profiles[network]?.shows_all === true;

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const joined = /\b(?:joined|member since|cake day|registered|created(?: on)?|user since)\b[\s:]*(?:on\s+)?/i;
/**
 * The day that a page names beside "Joined" or "Cake day". Where it names a month alone, the last day of the month:
 * an account is never taken for older than it is.
 */
export function joinedOn(text: string): string | null {
  const found = joined.exec(text);
  if (found === null) return null;
  const said = text.slice(found.index + found[0].length, found.index + found[0].length + 40);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(said);
  if (iso !== null) return Number.isNaN(Date.parse(iso[0])) ? null : iso[0];
  const [, dayFirst, name, dayAfter, year] =
    /^(?:(\d{1,2})\s+)?([a-z]{3})[a-z]*\.?\s*(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?,?\s*(\d{4})\b/i.exec(said) ??
    [];
  const month = months.indexOf((name ?? '').toLowerCase());
  if (month === -1 || year === undefined) return null;
  const onDay = dayFirst ?? dayAfter;
  const date =
    onDay === undefined
      ? new Date(Date.UTC(Number(year), month + 1, 0))
      : new Date(Date.UTC(Number(year), month, Number(onDay)));
  return date.toISOString().slice(0, 10);
}

const whole = (text: string | undefined): number | null =>
  text !== undefined && /^-?\d{1,3}(?:,\d{3})+$|^-?\d+$/.test(text) ? Number(text.replaceAll(',', '')) : null;

/** The day that the account was made, and its score, as the marks of the page say them and else its words. */
function headOf(page: ReadPage): { readonly created_at: string | null; readonly karma: number | null } {
  const { markup } = page;
  const { text } = page.text;
  let created_at: string | null = null;
  let karma: number | null = null;
  if (markup !== null) {
    const [born] = elementsWhere(
      markup,
      ({ attribute }) => attribute('datetime') !== null && attribute('data-testid') === 'cake-day',
    );
    const age = elementsWhere(markup, ({ classes }) => /(?:^|\s)age(?:\s|$)/.test(classes))
      .map(({ words }) => words)
      .find((words) => /redditor for/i.test(words));
    const stamp = born?.attribute('datetime') ?? (age === undefined ? null : ageStamp(markup));
    const time = Date.parse(stamp ?? '');
    if (!Number.isNaN(time)) created_at = new Date(time).toISOString();
    // Its plain page shows the score of the posts and that of the comments, which its API adds up.
    const scores = elementsWhere(
      markup,
      ({ classes, attribute }) =>
        /(?:^|\s)karma(?:\s|$)/.test(classes) || attribute('data-testid') === 'karma-number',
    ).map(({ words }) => whole(words));
    if (scores.length > 0 && scores.every((score) => score !== null)) {
      karma = scores.reduce((sum, score) => sum + score, 0);
    }
  }
  // A score that is written short, as 12k, falls and rises by hundreds at once and is no number to compare.
  karma ??= whole(/(?<![\d.,])(-?\d[\d,]*)\s+(?:total |post |comment )?karma\b/i.exec(text)?.[1]);
  // Hacker News uses `karma: 123` (label before value).
  karma ??= whole(/\bkarma:\s*(-?\d[\d,]*)\b/i.exec(text)?.[1]);
  return { created_at: created_at ?? joinedOn(text), karma };
}
const ageStamp = (markup: string): string | null =>
  /class="age"[^>]*>[^<]*<time[^>]*\bdatetime="([^"]+)"/i.exec(markup)?.[1] ?? null;

const nextOf = (page: ReadPage): string | null => {
  if (page.markup === null) return null;
  const [next] = elementsWhere(page.markup, ({ attribute }) =>
    (attribute('rel') ?? '').split(/\s+/).includes('next'),
  );
  const href = next?.attribute('href') ?? null;
  const url = href === null ? null : URL.parse(href, page.url);
  return url !== null && url.origin === new URL(page.url).origin ? url.href : null;
};

export interface ProfileRead {
  readonly created_at: string | null;
  readonly karma: number | null;
  readonly posts: PostsRead;
}

/** Null: there is no page to read, or it says nothing of the account. */
export async function readProfile(
  ctx: JobContext,
  account: {
    readonly org_id: string;
    readonly account_id: string;
    readonly venue_id: string;
    readonly network: string;
    readonly handle: string;
  },
): Promise<ProfileRead | Later | null> {
  const { org_id, account_id, venue_id, network, handle } = account;
  const profile = profiles[network];
  const address = profile?.address(plainName(handle)) ?? null;
  if (profile === undefined || address === null) return null;
  const today = ctx.now.toISOString().slice(0, 10);
  const from = ctx.now.getTime() - days * day;
  const posts: Post[] = [];
  let head: ReturnType<typeof headOf> | null = null;
  let next: string | null = address;
  let is_whole = false;
  for (let n = 0; n < pagesMost && next !== null; n += 1) {
    const page: Awaited<ReturnType<typeof readPage>> = await readPage(ctx, {
      org_id,
      url: next,
      browser: { product_id: null, venue_id, key: `profile:${account_id}:${today}:${n}` },
    });
    if (isLater(page)) return page;
    if (!page.ok) {
      ctx.log.info({ account_id, because: page.reason }, 'The public profile shows nothing of the account');
      if (head === null) return null;
      break;
    }
    head ??= headOf(page);
    const shown = postsOnPage(page).filter(({ author }) => author === null || isBy(author, handle));
    posts.push(...shown);
    const dated = shown.flatMap(({ posted_at }) => (posted_at === null ? [] : [Date.parse(posted_at)]));
    next = profile.shows_all === true ? nextOf(page) : null;
    // Each has to say its day, or nobody knows how far back the list goes. A pinned post can be older than the rest.
    const isDated = dated.length === shown.length;
    const isPast = dated.length > 0 && (dated.at(-1) ?? from) < from;
    const isEnd =
      next === null &&
      page.markup !== null &&
      !loadsMore.test(page.markup) &&
      (posts.length > 0 || saysEmpty.test(page.text.text));
    if (!isDated) break;
    if (isPast || isEnd) {
      is_whole = profile.shows_all === true;
      break;
    }
  }
  if (head === null) return null;
  if (head.created_at === null && head.karma === null && posts.length === 0) return null;
  return { ...head, posts: { posts, is_whole } };
}
/** A page that fetches the rest of its list by itself names no next page, and that is not the end of the list. */
const loadsMore = /<(?:faceplate-partial|shreddit-)/i;
/** An account that wrote nothing has a page that says so. A page that shows no posts for another reason does not. */
const saysEmpty = /there doesn['’]t seem to be anything here|hasn['’]t (?:posted|commented)|no posts yet/i;
