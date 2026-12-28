/**
 * What an account did in public in the last 30 days, and how its network sees it. Chapter 13 section 5.5, chapter 23
 * section 8. The share, the days and the standing are read, never typed. What cannot be read is `unknown`, and then
 * the limits that count our own placements still hold.
 */
import { runwayJob } from '@superseo/api/domain/runway/index';
import { activityOf, findAccount } from '@superseo/api/placements';
import { isConnectorError } from '@superseo/connectors';
import { json } from '@superseo/db';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { asksOf } from '../github_jobs/reading.ts';
import { contextFor } from '../operation-context.ts';
import { isLater } from '../reading/session.ts';
import { type AccountRead, type PostsRead, readerFor, type Warning } from './networks.ts';
import { isPromotional, oursOf } from './ours.ts';
import { readProfile, showsAll } from './profile.ts';
import { type Held, warnAccount } from './standing.ts';

export interface AccountOf {
  readonly org_id: string;
  readonly account_id: string;
}
type Account = Awaited<ReturnType<typeof findAccount>>;

const day = 86_400_000;
/** The share counts "the last 30 days", and an account under 30 days is new (13 section 5.5). */
const days = 30;

interface Reading {
  readonly account: AccountRead | null;
  readonly posts: PostsRead | null;
  readonly warnings: readonly Warning[];
}
const nothing: Reading = { account: null, posts: null, warnings: [] };

/** It is read in pieces, and one that the network does not give leaves the others. */
const refuses: ReadonlySet<string> = new Set(['forbidden', 'not_found', 'invalid', 'not_selected']);
async function orNull<Answer>(ctx: JobContext, what: string, read: Promise<Answer> | undefined) {
  try {
    return (await read) ?? null;
  } catch (error) {
    if (!isConnectorError(error) || !refuses.has(error.kind)) throw error;
    ctx.log.info({ what, because: error.kind }, 'The network does not give this of the account');
    return null;
  }
}

const latest = (...moments: readonly (string | null | undefined)[]): string | undefined => {
  const all = moments.flatMap((one) => (one == null ? [] : [new Date(one).toISOString()]));
  return all.toSorted().at(-1);
};

/** What it is after this reading, and why. */
function standingOf(
  account: Account,
  { account: read, posts }: Reading,
  created: string | null,
  now: Date,
): { readonly standing: string; readonly reason: string } {
  if (read === null && posts === null) {
    // A hold that a person saw stays, although the network says nothing.
    return account.standing === 'limited' || account.standing === 'restricted'
      ? { standing: account.standing, reason: account.standing_reason ?? '' }
      : { standing: 'unknown', reason: 'The network does not let the account be read' };
  }
  // Only a person says that it is over where a person saw it (`account.standing_report`).
  if (account.standing === 'limited' || account.standing === 'restricted') {
    return { standing: account.standing, reason: account.standing_reason ?? '' };
  }
  if (created !== null && now.getTime() - Date.parse(created) < days * day) {
    return { standing: 'new', reason: `It is under ${days} days old` };
  }
  return created === null
    ? { standing: 'unknown', reason: 'Its age cannot be read' }
    : { standing: 'good', reason: 'The network shows nothing that holds it back' };
}

async function write(ctx: WriteContext, id: string, reading: Reading): Promise<void> {
  const account = await findAccount(ctx, id, true);
  if (account.removed_at !== null) return;
  const { now } = ctx;
  const { posts } = reading;
  const before = activityOf(account);
  const created =
    reading.account?.created_at?.slice(0, 10) ??
    (account.created_on === null ? null : new Date(account.created_on).toISOString().slice(0, 10));
  const from = now.getTime() - days * day;
  const recent =
    posts?.posts.filter(({ posted_at }) => posted_at !== null && Date.parse(posted_at) >= from) ?? [];
  const ours = await oursOf(ctx);
  const promotional = recent.filter((post) => isPromotional(post, ours)).length;
  // A part of the posts is no share: the place would let more through than its rule allows.
  const isKnown = posts?.is_whole === true;
  const last_post_at = latest(before.last_post_at, ...recent.map(({ posted_at }) => posted_at));
  const { warned_at, cleared_at, community_karma } = before;
  const recent_activity = {
    ...(posts === null ? {} : { days }),
    ...(isKnown ? { posts: recent.length, promotional } : {}),
    ...(last_post_at === undefined ? {} : { last_post_at }),
    ...(community_karma === undefined ? {} : { community_karma }),
    ...(warned_at === undefined ? {} : { warned_at }),
    ...(cleared_at === undefined ? {} : { cleared_at }),
  };
  const { standing, reason } = standingOf(account, reading, created, now);
  const karma = reading.account?.karma ?? null;
  const set = {
    created_on: created,
    ...(karma === null ? {} : { karma: Math.round(karma) }),
    promotional_share: isKnown ? (recent.length === 0 ? 0 : promotional / recent.length).toFixed(3) : null,
    recent_activity: json(recent_activity),
    activity_read_at: now,
    ...(standing === account.standing ? {} : { standing_reason: reason, standing_at: now }),
  };
  if (standing === account.standing) {
    await ctx.trx
      .updateTable('accounts')
      .set(set)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .execute();
  } else {
    await ctx.transition({ table: 'accounts', id, from: [account.standing], to: standing, set });
    await ctx.enqueue(runwayJob(ctx.orgId));
  }
  await judge(ctx, id, reading, { karma, before: account.karma, cleared_at });
}

/** The signals on which the standing drops: a notice of the network, a hold that it shows, karma that falls. */
async function judge(
  ctx: WriteContext,
  id: string,
  { account: read, warnings }: Reading,
  score: {
    readonly karma: number | null;
    readonly before: number | null;
    readonly cleared_at: string | undefined;
  },
): Promise<void> {
  const from = score.cleared_at === undefined ? 0 : Date.parse(score.cleared_at);
  const news = warnings
    .filter(({ warned_at }) => Date.parse(warned_at) > from)
    .toSorted((a, b) => Date.parse(b.warned_at) - Date.parse(a.warned_at));
  const [newest] = news;
  if (newest !== undefined) {
    const held = news.map((one) => one.held);
    await warnAccount(ctx, await findAccount(ctx, id, true), {
      at: new Date(newest.warned_at),
      held: held.includes('restricted') ? 'restricted' : 'limited',
      why: 'The network sent the account a warning.',
    });
  }
  const account = await findAccount(ctx, id, true);
  const { held } = read ?? { held: null };
  const isNews: boolean =
    held !== null && account.standing !== 'restricted' && account.standing !== (held as Held);
  if (held !== null && isNews) {
    await warnAccount(ctx, account, {
      at: ctx.now,
      held,
      why: held === 'restricted' ? 'The network suspended the account.' : 'The network limits the account.',
    });
    return;
  }
  const { karma, before } = score;
  // One vote is no signal. A tenth of the score, and at least five points, is somebody's judgment.
  if (karma === null || before === null || before - karma < Math.max(5, before / 10)) return;
  await warnAccount(ctx, await findAccount(ctx, id, true), {
    at: ctx.now,
    held: 'limited',
    why: `The score of the account fell from ${before} to ${Math.round(karma)}.`,
  });
}

export async function readActivity(
  ctx: JobContext,
  { org_id, account_id }: AccountOf,
): Promise<Later | undefined> {
  const found = await ctx.inOrg(org_id, async (call) => {
    const row = await call.trx
      .selectFrom('accounts')
      .innerJoin('venues', 'venues.id', 'accounts.venue_id')
      .select(['accounts.handle', 'accounts.github_login', 'accounts.venue_id', 'venues.network'])
      .where('accounts.org_id', '=', org_id)
      .where('accounts.id', '=', account_id)
      .where('accounts.removed_at', 'is', null)
      .executeTakeFirst();
    if (row === undefined) return null;
    return { row, reader: await readerFor(call.trx, org_id, row.network, account_id) };
  });
  if (found === null) return undefined;
  const { row, reader } = found;
  let reading = nothing;
  if (reader !== null) {
    const { network, is_own } = reader;
    const at = {
      ...asksOf(ctx, org_id, reader),
      url: '',
      provider_ref: null,
      handle: row.network === 'github' ? (row.github_login ?? row.handle) : row.handle,
      is_own,
    };
    const since = new Date(ctx.now.getTime() - days * day);
    reading = {
      account: await orNull(ctx, 'account', network.account?.(at)),
      posts: await orNull(ctx, 'posts', network.posts?.(at, since)),
      warnings: is_own ? ((await orNull(ctx, 'warnings', network.warnings?.(at, since))) ?? []) : [],
    };
  }
  const isAgeKnown = reading.account?.created_at != null;
  const isListWhole = reading.posts?.is_whole === true || !showsAll(row.network);
  if (!isAgeKnown || !isListWhole) {
    const profile = await readProfile(ctx, { org_id, account_id, ...row });
    if (isLater(profile)) return profile;
    if (profile !== null) {
      const { account, posts } = reading;
      reading = {
        ...reading,
        account: {
          created_at: account?.created_at ?? profile.created_at,
          karma: account?.karma ?? profile.karma,
          held: account?.held ?? null,
        },
        // What the page shows of the posts is worth more only where it shows all of them.
        posts: posts === null || (profile.posts.is_whole && !posts.is_whole) ? profile.posts : posts,
      };
    }
  }
  await ctx.inOrg(org_id, (call) => write(contextFor(call, ctx), account_id, reading));
  return undefined;
}

/** After the last try the share is unknown, as for a network that shows nothing. */
export async function activityGaveUp(ctx: JobContext, { org_id, account_id }: AccountOf): Promise<void> {
  await ctx.inOrg(org_id, (call) => write(contextFor(call, ctx), account_id, nothing));
}
