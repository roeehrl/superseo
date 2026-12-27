/** Which limits a post that is out already went over. Chapter 23 section 8, the row "By hand". */
import { postPacing } from '@superseo/api-contract/manifest/guardrails';
import type { MainData } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { findAccount } from './accounts.ts';
import { type Entry, entriesOf, halved, isOverShare, limitsFor, type Posted, shareOf } from './pace.ts';

export type OverPace = MainData<'placement.record'>['over_pace'][number];

/** Why the other tasks of the account in that place wait. Whoever lets them go looks for these words. */
export const heldOverPace = 'Its account went over the pace of this place with a post by hand.';

const minute = 60_000;
const day = 86_400_000;
const windowWords = (days: number) => (days === 1 ? '24 hours' : `${days} days`);

/** A cap of the place for the whole organization. `links`: how many of them, where it counts those apart. */
interface PlaceCap {
  readonly posts: number;
  readonly days: number;
  readonly links: number | null;
}

/**
 * The caps of a place as the Pacing check has them (`communityCap` in `packages/guardrails/src/checks/pacing.ts`):
 * that of the entry, and the organization's own beside it. A whole network has none that nobody wrote.
 */
function placeCaps(
  { pacing, own, isUnverified }: Entry,
  isCommunity: boolean,
  isHalved: boolean,
): PlaceCap[] {
  const standard = postPacing.community_default;
  const written = pacing.community;
  const caps: PlaceCap[] = [];
  const isStandard =
    written === undefined ||
    // An entry that nobody verified gives no more room than the platform does.
    (isUnverified && written.posts / written.days > standard.posts / standard.days);
  if (written !== undefined || isCommunity) {
    const { posts, days } = isStandard ? standard : written;
    caps.push({
      ...(isHalved ? halved(posts, days) : { posts, days }),
      links: isStandard ? null : (written.links ?? null),
    });
  }
  if (own.community !== undefined) caps.push({ ...own.community, links: own.community.links ?? null });
  return caps;
}

interface Placed extends Pick<Posted, 'posted_at' | 'is_promotional' | 'in_own_thread'> {
  readonly account_id: string | null;
  readonly venue_id: string;
  readonly has_link: boolean;
}

export async function overPace(
  ctx: WriteContext,
  post: {
    readonly id: string;
    readonly account_id: string | null;
    readonly venue_id: string;
    readonly posted_at: Date;
    readonly is_promotional: boolean;
  },
): Promise<OverPace[]> {
  const place = (await entriesOf(ctx, [post.venue_id])).get(post.venue_id);
  if (place === undefined) return [];
  const account = post.account_id === null ? null : await findAccount(ctx, post.account_id);
  const isHalved = account !== null && place.posts_as.has(account.id);
  const caps = placeCaps(place.entry, place.row.community !== null, isHalved);
  const at = post.posted_at.getTime();
  const longest = Math.max(7 / postPacing.posts_as_you.pace_factor, ...caps.map(({ days }) => days)) * day;
  const { rows } = await sql<Placed & { id: string }>`
    select p.id, p.account_id, p.venue_id, p.posted_at, p.is_promotional,
      p.parent_placement_id is not null as in_own_thread,
      exists (select from links l where l.org_id = p.org_id and l.placement_id = p.id)
        or coalesce(p.live_text, v.body, '') ~* 'https?://' as has_link
    from placements p left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
    where p.org_id = ${ctx.orgId} and (p.account_id = ${post.account_id}::uuid or p.venue_id = ${post.venue_id})
      and p.posted_at <= ${ctx.now}
      and p.posted_at > least(${new Date(at - longest)}::timestamptz, ${account?.activity_read_at ?? null}::timestamptz)`.execute(
    ctx.trx,
  );
  const hasLink = rows.find(({ id }) => id === post.id)?.has_link ?? false;
  // An answer under one's own post belongs to that post and is not counted.
  const before = rows.filter(
    ({ id, in_own_thread, posted_at }) => id !== post.id && !in_own_thread && posted_at <= post.posted_at,
  );
  const within = (row: Placed, days: number) => at - row.posted_at.getTime() < days * day;
  const over: OverPace[] = [];
  const cap = (limit: OverPace['limit'], used: number, most: number, days: number, what: string) => {
    if (used > most)
      over.push({ limit, says: `${used} ${what} in ${windowWords(days)}, and ${most} is the most.` });
  };

  if (account !== null) {
    const mine = before.filter(({ account_id }) => account_id === account.id);
    const ofAccount = rows.filter(({ account_id }) => account_id === account.id);
    const share = shareOf(account, ofAccount);
    const limits = limitsFor(place.entry, {
      isBrand: account.is_brand_account,
      shareIsUnknown: share === null,
      isHalved,
    });
    const last = Math.max(0, ...mine.map(({ posted_at }) => posted_at.getTime()));
    if (last > 0 && at - last < limits.gap_minutes * minute)
      over.push({
        limit: 'account_gap',
        says: `${Math.floor((at - last) / minute)} minutes after the post before it, and ${limits.gap_minutes} stand between two.`,
      });
    if (post.is_promotional) {
      const promoted = mine.filter(({ is_promotional }) => is_promotional);
      const used = (days: number) => 1 + promoted.filter((row) => within(row, days)).length;
      cap('account_day', used(1), limits.day, 1, 'posts that promote');
      cap('account_week', used(limits.week_days), limits.week, limits.week_days, 'posts that promote');
      if (share !== null && isOverShare(share, limits))
        over.push({
          limit: 'share',
          says: `${Math.round(share * 100)}% of its posts promote, and ${limits.is_under ? 'the place asks for less than ' : ''}${limits.percent}%${limits.is_under ? '' : ' is the most'}.`,
        });
    }
  }
  if (!post.is_promotional) return over;

  // The cap of the place is the organization's, whoever posted and from whichever account.
  const here = before.filter(({ venue_id, is_promotional }) => venue_id === post.venue_id && is_promotional);
  for (const { posts, days, links } of caps) {
    if (over.some(({ limit }) => limit === 'community')) break;
    const counted = here.filter((row) => within(row, days));
    if (links === null) {
      cap('community', 1 + counted.length, posts, days, 'posts that promote');
      continue;
    }
    // "One mention or three links" is the one or the other.
    const same = counted.filter((row) => row.has_link === hasLink).length;
    if (same < counted.length)
      over.push({
        limit: 'community',
        says: `A mention and a link in ${windowWords(days)}, and the place allows ${posts} mentions or ${links} links, not both.`,
      });
    else cap('community', 1 + same, hasLink ? links : posts, days, hasLink ? 'links' : 'mentions');
  }
  return over;
}
