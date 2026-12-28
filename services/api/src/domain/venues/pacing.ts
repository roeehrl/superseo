/**
 * The pace that holds in a place, and what is left of it. It counts as the Pacing check does, which decides
 * (23 section 8): this module only says beforehand what the check will say.
 */
import { postPacing, storeListingRules } from '@superseo/api-contract/manifest/guardrails';
import type { Venue, venuePacingSchema } from '@superseo/api-contract/ops/main/venue';
import { communityCapOf, halved, stricter, type Cap as Window } from '@superseo/guardrails/limits';
import { type Pacing, recentActivityShape } from '@superseo/guardrails/shapes';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { day, type Entry, writtenPacingOf } from './entry.ts';
import type { Held } from './override.ts';

export type Limits = z.infer<typeof venuePacingSchema>;
type PaceLeft = NonNullable<Venue['pace_left']>;
type Cap = NonNullable<PaceLeft['community']>;

const stores = new Set<string>(storeListingRules.map(({ key }) => key));

/** What is paced in a place: posts, mail, the changes of a store's listing, or those of the product's own site. */
export function pacedOf({ network }: Pick<Entry, 'network'>): 'post' | 'mail' | 'store' | 'site' {
  if (network === 'email') return 'mail';
  if (stores.has(network)) return 'store';
  return network === 'own_site' ? 'site' : 'post';
}

const least = (...given: (number | undefined)[]): number =>
  Math.min(...given.filter((value) => value !== undefined));

/** Of a store's listing and of a repository, where the entry states nothing (11 and 12 section 10). */
const listingChange = { changes: 1, days: 28 };
const openPullRequests = 3;

const nothing: Limits = {
  account_per_day: null,
  account_per_week: null,
  minutes_after_last_post: null,
  community: null,
  promotional_share: null,
  brand_share_percent: null,
  listing_change: null,
  open_pull_requests_most: null,
  messages_most: null,
  days_between_messages: null,
  is_stated: false,
};

function postLimits(book: Pacing, own: Pacing, isUnverified: boolean, isCommunity: boolean): Limits {
  // An entry that nobody verified gives no room: the defaults stand, and only a stricter value of it counts.
  const may = (written: number | undefined, standard: number) =>
    written === undefined ? standard : isUnverified ? Math.min(written, standard) : written;
  const entryCommunity = communityCapOf({
    pacing: book,
    is_community: isCommunity,
    is_unverified: isUnverified,
  });
  const ownCommunity =
    own.community === undefined ? null : { ...own.community, links: own.community.links ?? null };
  const community =
    entryCommunity === null || ownCommunity === null
      ? (entryCommunity ?? ownCommunity)
      : stricter(entryCommunity, ownCommunity);
  const gap = book.minutes_after_last_post ?? postPacing.minutes_after_last_post;
  const share = (most: number) => {
    const line = book.share_percent_under ?? book.share_percent_most ?? most;
    return isUnverified ? Math.min(line, most) : line;
  };
  const written = share(postPacing.promotional_share_percent_most);
  const percent = least(written, own.share_percent_most);
  return {
    ...nothing,
    account_per_day: least(
      may(book.account_per_day, postPacing.account_promotional_per_day),
      own.account_per_day,
    ),
    account_per_week: least(
      may(book.account_per_week, postPacing.account_promotional_per_week),
      own.account_per_week,
    ),
    minutes_after_last_post: Math.max(
      isUnverified ? Math.max(gap, postPacing.minutes_after_last_post) : gap,
      own.minutes_after_last_post ?? 0,
    ),
    community,
    promotional_share: {
      percent,
      is_under: book.share_percent_under !== undefined && percent === book.share_percent_under,
      days: book.share_window_days ?? postPacing.share_window_days,
    },
    brand_share_percent: least(share(postPacing.brand_account_share_percent_most), own.share_percent_most),
  };
}

/** `own` is what the organization wrote, and empty for the entry alone. */
export function limitsOf(
  entry: Pick<Entry, 'network' | 'community' | 'pacing' | 'verify_state'>,
  own: Pacing = {},
): Limits {
  const book = writtenPacingOf(entry.pacing);
  const paced = pacedOf(entry);
  const limits =
    paced === 'post'
      ? postLimits(book, own, entry.verify_state === 'unverified', entry.community !== null)
      : nothing;
  const change = book.listing_change ?? listingChange;
  const ownChange = own.listing_change;
  return {
    ...limits,
    listing_change:
      paced !== 'store'
        ? null
        : ownChange !== undefined && ownChange.changes / ownChange.days < change.changes / change.days
          ? ownChange
          : change,
    open_pull_requests_most:
      paced === 'site'
        ? least(book.open_pull_requests_most ?? openPullRequests, own.open_pull_requests_most)
        : null,
    messages_most: paced === 'mail' ? (book.messages_most ?? null) : null,
    days_between_messages: paced === 'mail' ? (book.days_between_messages ?? null) : null,
    is_stated: Object.keys(book).length > 0,
  };
}

/**
 * The pace of "Let the platform post here as me": half of what the entry allows. The organization's own caps
 * stand beside it as they are written, as the Pacing check reads them.
 */
export function autopostPace({
  entry_limits: limits,
  own_pacing: own,
}: Pick<Held, 'entry_limits' | 'own_pacing'>) {
  const week = halved({
    posts: limits.account_per_week ?? postPacing.account_promotional_per_week,
    days: 7,
  });
  const windows: Window[] = [
    ...(limits.community === null ? [] : [halved(limits.community)]),
    ...(own.community === undefined ? [] : [own.community]),
  ];
  const [first, second] = windows;
  const community = first === undefined || second === undefined ? first : stricter(first, second);
  return {
    account_per_day: least(
      limits.account_per_day ?? postPacing.account_promotional_per_day,
      postPacing.posts_as_you.per_account_per_place_per_day_most,
      own.account_per_day,
    ),
    account_per_week:
      own.account_per_week === undefined ? week : stricter(week, { posts: own.account_per_week, days: 7 }),
    community: community === undefined ? null : { posts: community.posts, days: community.days },
  };
}

/* ----------------------------------------------------------------------------------------- what is left */

function capOf(times: readonly Date[], { posts, days }: Window, now: Date): Cap {
  const counted = times
    .filter((at) => at <= now && at.getTime() > now.getTime() - days * day)
    .sort((a, b) => b.getTime() - a.getTime());
  const oldest = counted[posts - 1];
  return {
    most: posts,
    days,
    used: counted.length,
    left: Math.max(0, posts - counted.length),
    free_at: oldest === undefined ? null : new Date(oldest.getTime() + days * day).toISOString(),
  };
}

/** Where several hold side by side, the one that lets the next post out last is the one to know. */
function tightest(caps: readonly Cap[]): Cap {
  const isNever = ({ most }: Cap) => (most === 0 ? 1 : 0);
  const [first] = caps.toSorted(
    (a, b) =>
      isNever(b) - isNever(a) ||
      a.left - b.left ||
      (b.free_at ?? '').localeCompare(a.free_at ?? '') ||
      b.days - a.days,
  );
  if (first === undefined) throw new Error('A pace has a window');
  return first;
}

interface CommunityWindow extends Window {
  /** Where the place counts links apart: "one mention or three links in 60 days". */
  readonly links: number | null;
}

/**
 * What a community has left for a post without a link, and for one with a link. "One mention or three links" is
 * the one or the other: while one kind stands in the window, the other has to wait until it has left.
 */
function communityCaps(placed: readonly Posted[], windows: readonly CommunityWindow[], now: Date) {
  const left = (hasLink: boolean): Cap =>
    tightest(
      windows.map(({ posts, days, links }) => {
        const timesOf = (kind: boolean) =>
          placed.filter((one) => links === null || one.has_link === kind).map(({ posted_at }) => posted_at);
        const cap = capOf(timesOf(hasLink), { posts: links !== null && hasLink ? links : posts, days }, now);
        if (links === null) return cap;
        const other = capOf(timesOf(!hasLink), { posts: 1, days }, now).free_at;
        if (other === null) return cap;
        return { ...cap, left: 0, free_at: other > (cap.free_at ?? '') ? other : cap.free_at };
      }),
    );
  if (windows.length === 0) return { community: null, community_links: null };
  return {
    community: left(false),
    community_links: windows.some(({ links }) => links !== null) ? left(true) : null,
  };
}

export interface PacedAccount {
  readonly id: string;
  readonly handle: string;
  readonly label: string;
  readonly is_brand_account: boolean;
  readonly promotional_share: string | null;
  readonly recent_activity: unknown;
  readonly activity_read_at: Date | null;
}

/** The organization's accounts on the network of a place, whatever communities they are used in. */
export const accountsOn = (ctx: ReadContext, network: string): Promise<PacedAccount[]> =>
  ctx.trx
    .selectFrom('accounts as a')
    .innerJoin('venues as v', 'v.id', 'a.venue_id')
    .select([
      'a.id',
      'a.handle',
      'a.label',
      'a.is_brand_account',
      'a.promotional_share',
      'a.recent_activity',
      'a.activity_read_at',
    ])
    .where('a.org_id', '=', ctx.orgId)
    .where('v.network', '=', network)
    .where('a.removed_at', 'is', null)
    .orderBy('a.created_at')
    .orderBy('a.id')
    .execute();

export const accountRef = ({ id, handle, label }: Pick<PacedAccount, 'id' | 'handle' | 'label'>) => ({
  id,
  handle,
  label,
});

interface Posted {
  readonly account_id: string | null;
  readonly venue_id: string;
  readonly route: string;
  readonly is_promotional: boolean;
  readonly parent_placement_id: string | null;
  readonly has_link: boolean;
  readonly posted_at: Date;
}

const counts = (one: Posted): boolean => one.is_promotional && one.parent_placement_id === null;

function sharePercent(account: PacedAccount, posted: readonly Posted[]): number | null {
  const activity = recentActivityShape.parse(account.recent_activity);
  if (activity.posts === undefined || activity.promotional === undefined) {
    return account.promotional_share === null ? null : Math.round(Number(account.promotional_share) * 100);
  }
  // What was placed since the account was last read is added to what was read.
  const readAt = account.activity_read_at;
  const since = readAt === null ? [] : posted.filter(({ posted_at }) => posted_at > readAt);
  const posts = activity.posts + since.length;
  const promotional = activity.promotional + since.filter((one) => one.is_promotional).length;
  return posts === 0 ? 0 : Math.round((promotional / posts) * 100);
}

/**
 * The most that an account posts, by the entry. One whose other activity cannot be read has no room beyond the
 * defaults, because nobody knows its share (23 section 8).
 */
function accountCaps(
  { entry_limits: limits, own_pacing: own }: Held,
  isPostedAs: boolean,
  isUnread: boolean,
) {
  const may = (written: number | null, standard: number) =>
    written === null ? standard : isUnread ? Math.min(written, standard) : written;
  const perDay = may(limits.account_per_day, postPacing.account_promotional_per_day);
  const week: Window = {
    posts: may(limits.account_per_week, postPacing.account_promotional_per_week),
    days: 7,
  };
  const beside = (posts: number | undefined, days: number): Window[] =>
    posts === undefined ? [] : [{ posts, days }];
  return {
    day: [
      {
        posts: isPostedAs
          ? Math.min(perDay, postPacing.posts_as_you.per_account_per_place_per_day_most)
          : perDay,
        days: 1,
      },
      ...beside(own.account_per_day, 1),
    ],
    week: [isPostedAs ? halved(week) : week, ...beside(own.account_per_week, 7)],
  };
}

/** Whether a text that went out carries a link, as `has_link` of the guardrails has it. */
const hasLink = sql<boolean>`(draft.link_id is not null
  or coalesce(placement.live_text, version.body, '') ~* '(https?://|\\mwww\\.)\\S')`;

/** What is left now, for the organization and for each of its accounts. Null where nobody posts. */
export async function paceLeft(
  ctx: ReadContext,
  held: Held,
  accounts: readonly PacedAccount[],
): Promise<PaceLeft | null> {
  const { entry, limits, entry_limits, own_pacing: own, posts_as } = held;
  const { promotional_share: share } = limits;
  const { community } = entry_limits;
  if (pacedOf(entry) !== 'post' || share === null) return null;
  const beside: CommunityWindow[] =
    own.community === undefined ? [] : [{ ...own.community, links: own.community.links ?? null }];
  const places: CommunityWindow[] = [...(community === null ? [] : [community]), ...beside];
  // Halve links whenever posts are halved; when days are doubled the link rate is already halved.
  const nextCommunity = community === null ? null : halved(community);
  const nextLinks =
    community === null || community.links === null || nextCommunity === null
      ? null
      : nextCommunity.days === community.days
        ? Math.max(
            Math.min(community.links, 1),
            Math.floor(community.links * postPacing.posts_as_you.pace_factor),
          )
        : community.links;
  const placesPostedAs: CommunityWindow[] = [
    ...(nextCommunity === null ? [] : [{ ...nextCommunity, links: nextLinks }]),
    ...beside,
  ];
  const longest = Math.max(14, share.days, ...[...places, ...placesPostedAs].map(({ days }) => days));
  const now = ctx.now;
  const posted: Posted[] = await ctx.trx
    .selectFrom('placements as placement')
    .leftJoin('draft_versions as version', (join) =>
      join
        .onRef('version.org_id', '=', 'placement.org_id')
        .onRef('version.id', '=', 'placement.draft_version_id'),
    )
    .leftJoin('drafts as draft', (join) =>
      join.onRef('draft.org_id', '=', 'version.org_id').onRef('draft.id', '=', 'version.draft_id'),
    )
    .select([
      'placement.account_id',
      'placement.venue_id',
      'placement.route',
      'placement.is_promotional',
      'placement.parent_placement_id',
      'placement.posted_at',
      hasLink.as('has_link'),
    ])
    .where('placement.org_id', '=', ctx.orgId)
    .where('placement.posted_at', '>', new Date(now.getTime() - longest * day))
    .where((eb) =>
      eb.or([
        eb('placement.venue_id', '=', entry.id),
        ...(accounts.length === 0
          ? []
          : [
              eb(
                'placement.account_id',
                'in',
                accounts.map(({ id }) => id),
              ),
            ]),
      ]),
    )
    .execute();
  const here = posted.filter((one) => one.venue_id === entry.id && counts(one));
  const oneADay = { posts: postPacing.posts_as_you.per_account_per_place_per_day_most, days: 1 };
  const most = (times: readonly Date[], windows: readonly Window[]) =>
    tightest(windows.map((window) => capOf(times, window, now)));
  return {
    ...communityCaps(here, places, now),
    accounts: accounts.map((account) => {
      const mine = posted.filter(({ account_id }) => account_id === account.id);
      const isPostedAs = posts_as.has(account.id);
      const promoted = mine.filter(counts).map(({ posted_at }) => posted_at);
      const { last_post_at } = recentActivityShape.parse(account.recent_activity);
      const last = Math.max(
        last_post_at === undefined ? 0 : Date.parse(last_post_at),
        ...mine.filter((one) => one.parent_placement_id === null).map(({ posted_at }) => posted_at.getTime()),
      );
      const gapEnd = last + (limits.minutes_after_last_post ?? 0) * 60_000;
      const share_percent = sharePercent(account, mine);
      const caps = accountCaps(held, isPostedAs, share_percent === null);
      return {
        account: accountRef(account),
        per_day: most(promoted, caps.day),
        per_week: most(promoted, caps.week),
        ...communityCaps(here, isPostedAs ? placesPostedAs : places, now),
        posts_as_you: isPostedAs
          ? capOf(
              mine
                .filter(({ venue_id, route }) => venue_id === entry.id && route === 'browser')
                .map(({ posted_at }) => posted_at),
              oneADay,
              now,
            )
          : null,
        gap_until: gapEnd > now.getTime() ? new Date(gapEnd).toISOString() : null,
        share_percent,
        share_percent_most: account.is_brand_account
          ? (limits.brand_share_percent ?? share.percent)
          : share.percent,
      };
    }),
  };
}

/** Monday at midnight, in the time zone of the organization. */
export async function mondayOf(ctx: ReadContext): Promise<Date> {
  const { rows } = await sql<{ monday: Date }>`
    select date_trunc('week', ${ctx.now}::timestamptz at time zone time_zone) at time zone time_zone as monday
    from organizations where id = ${ctx.orgId}`.execute(ctx.trx);
  const [found] = rows;
  if (found === undefined) throw new Error('The organization of the call is not there');
  return found.monday;
}
