/**
 * What an account may still post on its network: chapter 23 section 8 and chapter 13 section 5.5. It counts
 * what the Pacing check counts (`packages/guardrails/src/checks/pacing.ts`), and answers it for a screen, before
 * there is a text to check.
 */
import { postPacing } from '@superseo/api-contract/manifest/guardrails';
import type { MainData, Wire } from '@superseo/api-contract/ops';
import type { Accounts } from '@superseo/db';
import { halved } from '@superseo/guardrails/limits';
import { accountGatesShape, autopostShape, type Pacing, pacingShape } from '@superseo/guardrails/shapes';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { firstFree } from '../release/slots.ts';
import { placesOf } from '../venues/override.ts';
import { activityOf, type Stop, stopsOf } from './stopped.ts';

export type AccountRow = Selectable<Accounts>;
type Shown = Wire<MainData<'account.list'>['items'][number]>;
type Place = Shown['place'];
type HeldBy = Shown['pacing']['held_by'][number];

export interface Pace {
  readonly promotional_share: number | null;
  readonly promotional_limit: Shown['promotional_limit'];
  readonly pacing: Shown['pacing'];
  readonly stopped: Stop | null;
  readonly age_days: number | null;
  readonly route: Shown['route'];
  readonly posts_as_you: Place[];
  readonly place: Place;
}

const minute = 60_000;
const day = 86_400_000;

/** What is not of its shape says nothing: the check that needs it says so itself, and the default holds here. */
const read = <Shape extends z.ZodType>(shape: Shape, value: unknown): z.output<Shape> | undefined => {
  const found = shape.safeParse(value ?? undefined);
  return found.success ? found.data : undefined;
};

export interface Entry {
  readonly pacing: Pacing;
  readonly own: Pacing;
  readonly age_gate: number | null;
  readonly isUnverified: boolean;
}
export interface Limits {
  readonly day: number;
  readonly week: number;
  /** A pace of one that is halved is one in twice the time. */
  readonly week_days: number;
  readonly gap_minutes: number;
  readonly percent: number;
  readonly is_under: boolean;
  readonly share_days: number;
  readonly age_days: number;
}

/** The entry's numbers, the platform's where it has none, and the organization's own where they are stricter. */
export function limitsFor(
  { pacing, own, age_gate, isUnverified }: Entry,
  account: { readonly isBrand: boolean; readonly shareIsUnknown: boolean; readonly isHalved: boolean },
): Limits {
  // An entry that nobody verified gives no room, and neither does an account that cannot be read.
  const room = (stated: number | undefined, standard: number): number =>
    stated === undefined
      ? standard
      : isUnverified || account.shareIsUnknown
        ? Math.min(stated, standard)
        : stated;
  const perDay = Math.min(
    room(pacing.account_per_day, postPacing.account_promotional_per_day),
    own.account_per_day ?? Number.POSITIVE_INFINITY,
  );
  // Only the entry's own pace is halved (23 section 14.2). The organization's cap holds beside it as it is.
  const entryWeek = room(pacing.account_per_week, postPacing.account_promotional_per_week);
  const week = account.isHalved ? halved({ posts: entryWeek, days: 7 }) : { posts: entryWeek, days: 7 };
  const mine = own.account_per_week;
  const isOwnWeek = mine !== undefined && mine / 7 < week.posts / week.days;
  const gap = pacing.minutes_after_last_post ?? postPacing.minutes_after_last_post;
  const standardShare = account.isBrand
    ? postPacing.brand_account_share_percent_most
    : postPacing.promotional_share_percent_most;
  const under = pacing.share_percent_under;
  const isUnder = under !== undefined && !(isUnverified && under > standardShare);
  const most = isUnder ? under : (pacing.share_percent_most ?? standardShare);
  const stated = isUnverified ? Math.min(most, standardShare) : most;
  const isOwn = own.share_percent_most !== undefined && own.share_percent_most < stated;
  const age = age_gate ?? postPacing.age_days_where_no_gate;
  return {
    day: account.isHalved
      ? Math.min(perDay, postPacing.posts_as_you.per_account_per_place_per_day_most)
      : perDay,
    week: isOwnWeek ? mine : week.posts,
    week_days: isOwnWeek ? 7 : week.days,
    gap_minutes: Math.max(
      isUnverified ? Math.max(gap, postPacing.minutes_after_last_post) : gap,
      own.minutes_after_last_post ?? 0,
    ),
    percent: isOwn ? (own.share_percent_most ?? stated) : stated,
    is_under: isUnder && !isOwn,
    share_days: pacing.share_window_days ?? postPacing.share_window_days,
    age_days: isUnverified ? Math.max(age, postPacing.age_days_where_no_gate) : age,
  };
}

export interface Posted {
  readonly account_id: string;
  readonly posted_at: Date;
  readonly is_promotional: boolean;
  readonly in_own_thread: boolean;
  /** The platform posted it through the browser, on the page of the network itself. */
  readonly as_you: boolean;
}

/** The share that was read, with what the platform placed since. Null: nobody could read it. */
export function shareOf(
  row: AccountRow,
  posted: readonly Pick<Posted, 'posted_at' | 'is_promotional'>[],
): number | null {
  const { posts, promotional } = activityOf(row);
  if (posts === undefined || promotional === undefined)
    return row.promotional_share === null ? null : Number(row.promotional_share);
  const readAt = row.activity_read_at;
  const since = readAt === null ? [] : posted.filter(({ posted_at }) => posted_at > readAt);
  const all = posts + since.length;
  if (all === 0) return 0;
  return Math.min(1, (promotional + since.filter((one) => one.is_promotional).length) / all);
}

export const isOverShare = (share: number | null, { is_under, percent }: Limits): boolean =>
  share !== null && (is_under ? share * 100 >= percent : share * 100 > percent);

const ageOf = (createdOn: string | null, now: Date): number | null =>
  createdOn === null ? null : Math.max(0, Math.floor((now.getTime() - Date.parse(createdOn)) / day));

function pacingOf(
  { now }: ReadContext,
  row: AccountRow,
  given: {
    readonly limits: Limits;
    readonly posted: readonly Posted[];
    readonly share: number | null;
    readonly isOver: boolean;
    readonly isStopped: boolean;
    readonly isHalved: boolean;
  },
): Shown['pacing'] {
  const { limits, posted, isOver, isStopped, isHalved } = given;
  // Answers under one's own post belong to that post: they are not counted, and no gap follows them.
  const counted = posted.filter(({ in_own_thread }) => !in_own_thread);
  const promoted = counted.filter(({ is_promotional }) => is_promotional);
  const within = (ms: number) =>
    promoted.filter(({ posted_at }) => posted_at.getTime() > now.getTime() - ms).length;
  const cap = (used: number, most: number) => ({ used, most, left: Math.max(0, most - used) });
  const elsewhere = activityOf(row).last_post_at;
  const last = Math.max(
    0,
    ...counted.map(({ posted_at }) => posted_at.getTime()),
    elsewhere === undefined ? 0 : Date.parse(elsewhere),
  );
  const age = ageOf(row.created_on, now);
  // Fail closed when account age cannot be read (23 §8 and §21).
  const isYoung = age === null ? true : age < limits.age_days;
  const held_by: HeldBy[] = [];
  if (row.removed_at !== null) held_by.push('removed');
  if (row.paused_at !== null) held_by.push('paused');
  if (isStopped) held_by.push('stopped');
  if (row.standing === 'restricted') held_by.push('restricted');
  if (isOver) held_by.push('share');
  const oldEnough =
    row.created_on === null ? null : new Date(Date.parse(row.created_on) + limits.age_days * day);
  if (isYoung) held_by.push('too_young');
  const waitsForPerson = held_by.some((why) => why !== 'too_young') || (isYoung && oldEnough === null);
  const hasNoRoom = limits.day === 0 || limits.week === 0;
  const times = promoted.map(({ posted_at }) => posted_at.getTime());
  // The one a day counts everything that the platform posts there as the person, answers in a thread too.
  const asYou = isHalved
    ? posted.filter(({ as_you }) => as_you).map(({ posted_at }) => posted_at.getTime())
    : [];
  const from = isYoung && oldEnough !== null && oldEnough > now ? oldEnough : now;
  return {
    day: cap(Math.max(within(day), asYou.filter((time) => time > now.getTime() - day).length), limits.day),
    week: cap(within(limits.week_days * day), limits.week),
    gap_minutes: limits.gap_minutes,
    last_post_at: last === 0 ? null : new Date(last),
    is_halved: isHalved,
    young_until: isYoung && oldEnough !== null ? oldEnough.toISOString().slice(0, 10) : null,
    next_free_at:
      waitsForPerson || hasNoRoom
        ? null
        : firstFree(from, [
            { times: last === 0 ? [] : [last], most: 1, within: limits.gap_minutes * minute },
            { times, most: limits.day, within: day },
            { times: asYou, most: limits.day, within: day },
            { times, most: limits.week, within: limits.week_days * day },
          ]),
    held_by,
  };
}

/** The entries as they hold for the organization: the rule of what stands before what is that of `domain/venues`. */
export async function entriesOf(
  { trx, orgId }: Pick<ReadContext, 'trx' | 'orgId'>,
  venueIds: readonly string[],
) {
  const rows = await trx.selectFrom('venues').selectAll().where('id', 'in', venueIds).execute();
  const held = await placesOf({ trx, orgId }, rows);
  return new Map(
    held.map(({ entry: row, own_pacing, routes, posts_as }) => {
      const gate = read(accountGatesShape, row.account_gates)?.age_days;
      const entry: Entry = {
        pacing: read(pacingShape, row.pacing) ?? {},
        own: own_pacing,
        age_gate: typeof gate === 'number' ? gate : null,
        isUnverified: row.verify_state === 'unverified',
      };
      return [row.id, { row, entry, routes, posts_as }] as const;
    }),
  );
}

async function switchesOf({ trx, orgId }: ReadContext) {
  const rows = await trx
    .selectFrom('org_venue_overrides as o')
    .innerJoin('venues as v', 'v.id', 'o.venue_id')
    .select(['v.id', 'v.name', 'v.network', 'v.community', 'o.autopost'])
    .where('o.org_id', '=', orgId)
    .where(sql<boolean>`o.autopost <> '{}'`)
    .orderBy('v.name')
    .orderBy('v.id')
    .execute();
  return rows.map(({ autopost, ...place }) => ({
    place,
    accounts: new Set(Object.keys(read(autopostShape, autopost) ?? {})),
  }));
}

/** The pace of each account, by its id. */
export async function pacesOf(ctx: ReadContext, rows: readonly AccountRow[]): Promise<Map<string, Pace>> {
  if (rows.length === 0) return new Map();
  const { trx, orgId, now } = ctx;
  const ids = rows.map(({ id }) => id);
  const entries = await entriesOf(ctx, [...new Set(rows.map(({ venue_id }) => venue_id))]);
  const stops = await stopsOf(trx, orgId, ids);
  const switches = await switchesOf(ctx);
  const { rows: placed } = await sql<Omit<Posted, 'as_you'> & { venue_id: string; is_browser: boolean }>`
    select p.account_id, p.venue_id, p.posted_at, p.is_promotional,
      p.parent_placement_id is not null as in_own_thread,
      p.route = 'browser' as is_browser
    from placements p join accounts a on a.org_id = p.org_id and a.id = p.account_id
    where p.org_id = ${orgId} and p.account_id = any(${ids}::uuid[]) and p.posted_at <= ${now}
      and p.posted_at > least(${new Date(now.getTime() - (7 / postPacing.posts_as_you.pace_factor) * day)}::timestamptz, a.activity_read_at)`.execute(
    trx,
  );
  return new Map(
    rows.map((row) => {
      const found = entries.get(row.venue_id);
      if (found === undefined) throw new Error('An account stands at an entry of the rulebook');
      const { id, name, network, community } = found.row;
      const switchesHere = switches.filter(({ accounts }) => accounts.has(row.id));
      const venueSwitches = new Set(
        switchesHere.filter(({ place }) => place.network === network).map(({ place }) => place.id),
      );
      const posted: Posted[] = placed
        .filter(({ account_id }) => account_id === row.id)
        .map(({ venue_id, is_browser, ...rest }) => ({
          ...rest,
          as_you:
            is_browser &&
            (found.posts_as.has(row.id) || venueSwitches.has(venue_id) || venueSwitches.has(row.venue_id)),
        }));
      const share = shareOf(row, posted);
      const posts_as_you = switchesHere.map(({ place }) => place);
      const isHalved = found.posts_as.has(row.id) || venueSwitches.size > 0;
      const limits = limitsFor(found.entry, {
        isBrand: row.is_brand_account,
        shareIsUnknown: share === null,
        isHalved,
      });
      const isOver = isOverShare(share, limits);
      const stopped = stops.get(row.id) ?? null;
      return [
        row.id,
        {
          place: { id, name, network, community },
          age_days: ageOf(row.created_on, now),
          promotional_share: share === null ? null : Number(share.toFixed(3)),
          promotional_limit: {
            percent: limits.percent,
            is_under: limits.is_under,
            days: limits.share_days,
            is_over: isOver,
          },
          pacing: pacingOf(ctx, row, {
            limits,
            posted,
            share,
            isOver,
            isStopped: stopped !== null,
            isHalved,
          }),
          stopped,
          route: {
            post: found.routes.post_route,
            reply: found.routes.reply_route,
          },
          posts_as_you,
        },
      ] as const;
    }),
  );
}
