/**
 * Condition 4 of the release step: when the next item may leave under the caps of a standing approval, the
 * hold and the pace of the place. A full cap makes an item wait for a later day, and never for a person.
 */
import { postPacing } from '@superseo/api-contract/manifest/guardrails';
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { type Cap, halved } from '@superseo/guardrails/limits';
import type { ItemFacts } from './facts.ts';
import { type Load, loadOf } from './payload.ts';
import type { Pacing } from './place.ts';
import { addDays, localTime, momentOf, weekdayOf, weekOf } from './zone.ts';

const minute = 60_000;
const day = 86_400_000;

export interface Caps {
  readonly per_day?: number;
  readonly per_week?: number;
}

/** How many leave on which day. A sequence starts its people over several sending days. */
function spread(load: Load, from: string): Map<string, number> {
  const days = new Map<string, number>();
  let left = load.units;
  let date = from;
  while (left > 0) {
    // Mail to new people goes out from Monday to Friday. One single item goes out on its day.
    if (load.units === 1 || weekdayOf(date) <= 5) {
      const today = Math.min(left, load.per_day);
      days.set(date, today);
      left -= today;
    }
    date = addDays(date, 1);
  }
  return days;
}

function byWeek(days: ReadonlyMap<string, number>): Map<string, number> {
  const weeks = new Map<string, number>();
  for (const [date, count] of days) weeks.set(weekOf(date), (weeks.get(weekOf(date)) ?? 0) + count);
  return weeks;
}

function fits(caps: Caps, used: ReadonlyMap<string, number>, more: ReadonlyMap<string, number>): boolean {
  const both = new Map(used);
  for (const [date, count] of more) both.set(date, (both.get(date) ?? 0) + count);
  const weeks = byWeek(both);
  for (const date of more.keys()) {
    if (caps.per_day !== undefined && (both.get(date) ?? 0) > caps.per_day) return false;
    if (caps.per_week !== undefined && (weeks.get(weekOf(date)) ?? 0) > caps.per_week) return false;
  }
  return true;
}

export interface Released {
  readonly leaves_at: Date;
  readonly load: Load;
}

/**
 * The first moment from `from` on at which the caps have room, before `until`. A later day keeps the time of
 * day. Null: there is none, because the item is more than the caps ever let out, or because it ends before.
 */
export function capSlot(options: {
  caps: Caps;
  released: readonly Released[];
  load: Load;
  from: Date;
  until: Date;
  zone: string;
}): Date | null {
  const { caps, released, load, from, until, zone } = options;
  const used = new Map<string, number>();
  for (const item of released) {
    for (const [date, count] of spread(item.load, localTime(item.leaves_at, zone).date)) {
      used.set(date, (used.get(date) ?? 0) + count);
    }
  }
  const start = localTime(from, zone);
  let date = start.date;
  let at = from;
  while (at < until) {
    if (fits(caps, used, spread(load, date))) return at;
    date = addDays(date, 1);
    at = momentOf({ date, minutes: start.minutes }, zone);
  }
  return null;
}

export interface ReleasedRow extends Released {
  /** It left, or began to, or is leaving at this moment. `leaves_at` is then when it did. */
  readonly left: boolean;
}

/** What a standing approval let out, so far as it was not stopped before it left. */
export async function releasedUnder(
  trx: Trx,
  orgId: string,
  standingId: string,
  except: string | null = null,
): Promise<ReleasedRow[]> {
  const rows = await trx
    .selectFrom('approvals')
    .select(['leaves_at', 'payload', 'state', 'sends_done', 'sending_since'])
    .where('org_id', '=', orgId)
    .where('standing_approval_id', '=', standingId)
    .where('state', 'in', ['approved', 'used'])
    .where('leaves_at', 'is not', null)
    .$if(except !== null, (query) => query.where('id', '!=', except))
    .execute();
  return rows.flatMap(({ leaves_at, payload, state, sends_done, sending_since }) => {
    if (leaves_at === null) return [];
    const at = sends_done === 0 && sending_since !== null ? sending_since : leaves_at;
    const left = state === 'used' || sends_done > 0 || sending_since !== null;
    return [{ leaves_at: at, load: loadOf(payload as ReleasePayload), left }];
  });
}

export async function zoneOf(trx: Trx, orgId: string): Promise<string> {
  const row = await trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', orgId)
    .executeTakeFirstOrThrow();
  return row.time_zone;
}

/** At most `most` in any stretch of `within` milliseconds, counting `times`. */
interface Window {
  readonly times: readonly number[];
  readonly most: number;
  readonly within: number;
}

/** The first moment from `from` on that no window forbids. */
export function firstFree(from: Date, windows: readonly Window[]): Date {
  let at = from.getTime();
  for (let moved = true; moved; ) {
    moved = false;
    for (const { times, most, within } of windows) {
      const near = times.filter((time) => time > at - within && time < at + within).sort((a, b) => b - a);
      const blocking = near[most - 1];
      if (blocking !== undefined) {
        at = blocking + within;
        moved = true;
      }
    }
  }
  return new Date(at);
}

const posts: readonly StandingKind[] = ['post_api', 'reply_api', 'browser_post'];

interface Gone {
  readonly at: number;
  readonly account: boolean;
  readonly place: boolean;
  readonly browser: boolean;
  readonly promotes: boolean;
}

async function whatWent(
  trx: Trx,
  orgId: string,
  where: { account_id: string; venue_id: string; since: Date; except: string | null },
): Promise<Gone[]> {
  const placed = await trx
    .selectFrom('placements')
    .select(['posted_at', 'account_id', 'venue_id', 'route', 'is_promotional', 'parent_placement_id'])
    .where('org_id', '=', orgId)
    .where('posted_at', '>', where.since)
    .where((eb) => eb.or([eb('account_id', '=', where.account_id), eb('venue_id', '=', where.venue_id)]))
    .execute();
  const leaving = await trx
    .selectFrom('approvals')
    .select(['leaves_at', 'decided_at', 'account_id', 'venue_id', 'route'])
    .where('org_id', '=', orgId)
    .where('state', '=', 'approved')
    .where('standing_kind', 'in', posts)
    .where((eb) => eb.or([eb('account_id', '=', where.account_id), eb('venue_id', '=', where.venue_id)]))
    .$if(where.except !== null, (query) => query.where('id', '!=', where.except))
    .execute();
  return [
    ...placed.map((row) => ({
      at: row.posted_at.getTime(),
      account: row.account_id === where.account_id,
      place: row.venue_id === where.venue_id,
      browser: row.route === 'browser',
      promotes: row.is_promotional && row.parent_placement_id === null,
    })),
    ...leaving.flatMap((row) => {
      const at = row.leaves_at ?? row.decided_at;
      return at === null
        ? []
        : [
            {
              at: at.getTime(),
              account: row.account_id === where.account_id,
              place: row.venue_id === where.venue_id,
              browser: row.route === 'browser',
              promotes: true,
            },
          ];
    }),
  ];
}

export interface PostToPace {
  readonly standing_kind: string | null;
  readonly account_id: string | null;
  readonly venue_id: string | null;
  readonly route: string | null;
  /** Its own row, which does not count against it. */
  readonly approval_id: string | null;
}

/** Whether the text names the product or carries its link: what the Pacing check calls promotional. */
export async function promotes(trx: Trx, orgId: string, facts: ItemFacts): Promise<boolean> {
  const { version } = facts;
  if (version === null || version.link_id !== null) return true;
  const product = await trx
    .selectFrom('products')
    .select('name')
    .where('org_id', '=', orgId)
    .where('id', '=', version.product_id)
    .executeTakeFirst();
  const text = [version.body ?? '', JSON.stringify(version.fields ?? {})].join('\n').toLowerCase();
  return product === undefined || text.includes(product.name.toLowerCase());
}

/** The answer in the thread under one's own placement: it is not counted, and the gap does not apply. */
async function underOwnPost(trx: Trx, orgId: string, facts: ItemFacts): Promise<boolean> {
  const url = facts.version?.answers_url ?? null;
  if (url === null) return false;
  const own = await trx
    .selectFrom('placements')
    .select('id')
    .where('org_id', '=', orgId)
    .where('url', '=', url)
    .executeTakeFirst();
  return own !== undefined;
}

/** A cap of nothing lets no time be found: the Pacing check holds it, and not this. */
const windowOf = (times: readonly number[], { posts: most, days }: Cap): Window => ({
  times,
  most: Math.max(1, most),
  within: days * day,
});

function windowsFor(
  went: readonly Gone[],
  pacing: Pacing,
  what: { promotes: boolean; ownThread: boolean; byBrowser: boolean },
): Window[] {
  const timesOf = (keep: (gone: Gone) => boolean) => went.filter(keep).map(({ at }) => at);
  const windows: Window[] = [];
  if (!what.ownThread) {
    windows.push({
      times: timesOf((gone) => gone.account),
      most: 1,
      within: pacing.minutes_after_last_post * minute,
    });
  }
  // One in 14 days cannot be halved: it becomes one in 28.
  const paced = (cap: Cap): Cap => (what.byBrowser ? halved(cap) : cap);
  if (what.promotes && !what.ownThread) {
    const ofAccount = timesOf((gone) => gone.account && gone.promotes);
    windows.push(
      {
        times: ofAccount,
        most: what.byBrowser
          ? postPacing.posts_as_you.per_account_per_place_per_day_most
          : pacing.account_per_day,
        within: day,
      },
      windowOf(ofAccount, paced({ posts: pacing.account_per_week, days: 7 })),
    );
    if (pacing.community !== null) {
      windows.push(
        windowOf(
          timesOf((gone) => gone.place && gone.promotes),
          paced(pacing.community),
        ),
      );
    }
  }
  if (what.byBrowser) {
    windows.push({
      times: timesOf((gone) => gone.account && gone.place && gone.browser),
      most: postPacing.posts_as_you.per_account_per_place_per_day_most,
      within: day,
    });
  }
  return windows;
}

/** When the pace of the place and of the account lets a post out, from `from` on. For no post: at once. */
export async function paceSlot(
  trx: Trx,
  orgId: string,
  post: PostToPace,
  facts: ItemFacts,
  from: Date,
): Promise<Date> {
  const { account_id, venue_id } = post;
  if (
    facts.place === null ||
    account_id === null ||
    venue_id === null ||
    !posts.some((kind) => kind === post.standing_kind)
  ) {
    return from;
  }
  const { pacing } = facts.place;
  const longest = Math.max(7, 2 * (pacing.community?.days ?? 0)) * day;
  const went = await whatWent(trx, orgId, {
    account_id,
    venue_id,
    since: new Date(from.getTime() - longest),
    except: post.approval_id,
  });
  const windows = windowsFor(went, pacing, {
    promotes: await promotes(trx, orgId, facts),
    ownThread: await underOwnPost(trx, orgId, facts),
    byBrowser: post.route === 'browser',
  });
  return firstFree(from, windows);
}
