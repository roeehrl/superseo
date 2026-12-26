/** Check 6. Pacing is code, and it is not a choice the approver makes. 23 section 8, 13 section 5.5. */
import { emailPacing, type GuardrailFlagKey, postPacing } from '@superseo/api-contract/manifest/guardrails';
import { type CheckInput, linksIn, type PlacementInput } from '../input.ts';
import { type Flag, finding, flag } from '../result.ts';
import type { Pacing } from '../shapes.ts';
import { isPromotional } from './promotional.ts';
import { daysSince } from './rulebook.ts';

const minute = 60_000;
const day = 86_400_000;

/** A cap over a sliding window. */
interface Cap {
  posts: number;
  days: number;
}

export interface PostLimits {
  account_day: Cap;
  account_week: Cap;
  gap_minutes: number;
  community: Cap;
  /** Where the place counts them apart: "one mention or three links in 60 days". */
  community_links: number | null;
  share: { percent: number; inclusive: boolean; days: number };
  age_days: number;
  /** The pace of "Posts as you": everything of the account in the place, replies too. */
  posts_as_you: Cap | null;
}

const halved = ({ posts, days }: Cap): Cap => {
  const half = Math.floor(posts * postPacing.posts_as_you.pace_factor);
  // One in 14 days becomes one in 28: a pace that cannot be halved in posts is halved in time.
  return half >= 1
    ? { posts: half, days }
    : { posts: Math.min(posts, 1), days: days / postPacing.posts_as_you.pace_factor };
};
const stricter = (a: Cap, b: Cap): Cap => (a.posts / a.days <= b.posts / b.days ? a : b);

/** The limits of the place's entry. What the entry leaves out has the default of the platform. */
export function limitsOfEntry(input: CheckInput): PostLimits {
  const { pacing, account_gates, verify_state } = input.venue;
  const brand = input.account?.is_brand_account === true;
  const isUnverified = verify_state === 'unverified';
  // An entry nobody verified gives no room: the defaults stand, and only a stricter value of it counts.
  const may = (own: number | undefined, standard: number) =>
    own === undefined ? standard : isUnverified || shareIsUnknown(input) ? Math.min(own, standard) : own;
  const written = pacing.community;
  const standard: Cap = postPacing.community_default;
  const community = written === undefined ? standard : isUnverified ? stricter(written, standard) : written;
  const standardShare = brand
    ? postPacing.brand_account_share_percent_most
    : postPacing.promotional_share_percent_most;
  const share = { days: pacing.share_window_days ?? postPacing.share_window_days };
  const under = pacing.share_percent_under;
  const most = pacing.share_percent_most ?? standardShare;
  const limits: PostLimits = {
    account_day: { posts: may(pacing.account_per_day, postPacing.account_promotional_per_day), days: 1 },
    account_week: { posts: may(pacing.account_per_week, postPacing.account_promotional_per_week), days: 7 },
    gap_minutes: isUnverified
      ? Math.max(pacing.minutes_after_last_post ?? 0, postPacing.minutes_after_last_post)
      : (pacing.minutes_after_last_post ?? postPacing.minutes_after_last_post),
    community,
    // The count of links belongs to the entry's own cap. Where the default stands, a link is a post.
    community_links: community === written ? (written.links ?? null) : null,
    share:
      under !== undefined && !(isUnverified && under > standardShare)
        ? { ...share, percent: under, inclusive: false }
        : { ...share, percent: isUnverified ? Math.min(most, standardShare) : most, inclusive: true },
    age_days:
      typeof account_gates.age_days !== 'number'
        ? postPacing.age_days_where_no_gate
        : isUnverified
          ? Math.max(account_gates.age_days, postPacing.age_days_where_no_gate)
          : account_gates.age_days,
    posts_as_you: null,
  };
  if (!input.override.autopost) return limits;
  const { account_day, account_week } = limits;
  return {
    ...limits,
    // Never more than one a day, so the day's cap is not spread over two days as well.
    account_day: {
      posts: Math.min(account_day.posts, postPacing.posts_as_you.per_account_per_place_per_day_most),
      days: 1,
    },
    account_week: halved(account_week),
    community: halved(community),
    posts_as_you: { posts: postPacing.posts_as_you.per_account_per_place_per_day_most, days: 1 },
  };
}

function shareIsUnknown({ account }: CheckInput): boolean {
  return account !== null && account.activity === null && account.promotional_share === null;
}

/** The placements inside a window that ends now, newest first. */
const inWindow = (placements: readonly PlacementInput[], { days }: Cap, now: Date): PlacementInput[] =>
  placements
    .filter(({ posted_at }) => posted_at.getTime() > now.getTime() - days * day && posted_at <= now)
    .sort((a, b) => b.posted_at.getTime() - a.posted_at.getTime());

/** When a full cap has room again: when the oldest of the placements that fill it leaves the window. */
function freeAt(counted: readonly PlacementInput[], cap: Cap, now: Date): Date | null {
  if (cap.posts <= 0) return null;
  if (counted.length < cap.posts) return now;
  const oldest = counted[cap.posts - 1];
  return oldest === undefined ? now : new Date(oldest.posted_at.getTime() + cap.days * day);
}

const slotWords = (at: Date): string => {
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
    at.getUTCDay()
  ];
  return `${weekday} ${at.toISOString().slice(0, 10)} at ${at.toISOString().slice(11, 16)} UTC`;
};
const spanWords = (days: number): string =>
  days === 1 ? 'today' : days === 7 ? 'this week' : `in the last ${days} days`;

interface Slots {
  readonly flags: Flag[];
  readonly evidence: Record<string, unknown>;
  hold(key: GuardrailFlagKey, reason: string, at: Date | null): void;
  /** The moment at which every full limit has room. Null: a person has to act first. */
  next(): Date | null;
}

function createSlots(): Slots {
  const flags: Flag[] = [];
  let next: Date | null = null;
  let isBlocked = false;
  return {
    flags,
    evidence: {},
    hold(key, reason, at) {
      flags.push(flag(key, '', at === null ? reason : `${reason} Next free slot: ${slotWords(at)}.`));
      if (at === null) isBlocked = true;
      else if (next === null || at > next) next = at;
    },
    next: () => (isBlocked ? null : next),
  };
}

function capFlags(
  slots: Slots,
  key: GuardrailFlagKey,
  who: string,
  what: string,
  counted: PlacementInput[],
  cap: Cap,
  now: Date,
): void {
  if (counted.length < cap.posts) return;
  slots.hold(
    key,
    `${who} has used ${counted.length} of ${cap.posts} ${what} ${spanWords(cap.days)}.`,
    freeAt(counted, cap, now),
  );
}

/**
 * The caps of the organization's own, as the parts of `venue.override_set`. Each holds beside the entry's, so
 * a looser one changes nothing and one with another window is never lost: 1 in 7 days beside 4 in 28.
 */
function ownCaps(own: Pacing): { cap: Cap; of: 'account' | 'community'; links?: number }[] {
  const caps: { cap: Cap; of: 'account' | 'community'; links?: number }[] = [];
  if (own.account_per_day !== undefined)
    caps.push({ cap: { posts: own.account_per_day, days: 1 }, of: 'account' });
  if (own.account_per_week !== undefined)
    caps.push({ cap: { posts: own.account_per_week, days: 7 }, of: 'account' });
  if (own.community !== undefined) {
    const { posts, days, links } = own.community;
    caps.push({ cap: { posts, days }, of: 'community', ...(links === undefined ? {} : { links }) });
  }
  return caps;
}

/**
 * The cap of a community. Where it counts links apart, "one mention or three links" is the one or the other: a
 * text with a link is counted among the links and one without among the mentions, and neither goes out while
 * the other kind still stands in the window.
 */
function communityCap(
  slots: Slots,
  key: GuardrailFlagKey,
  given: {
    cap: Cap;
    links: number | null;
    hasLink: boolean;
    placed: PlacementInput[];
    now: Date;
    what: string;
  },
): void {
  const { cap, links, hasLink, now, what } = given;
  const counted = inWindow(given.placed, cap, now);
  if (links === null) {
    capFlags(slots, key, 'Your organization', what, counted, cap, now);
    return;
  }
  const same = counted.filter(({ has_link }) => has_link === hasLink);
  const [newestOther] = counted.filter(({ has_link }) => has_link !== hasLink);
  capFlags(
    slots,
    key,
    'Your organization',
    `${hasLink ? 'links' : 'mentions'} among ${what}`,
    same,
    { posts: hasLink ? links : cap.posts, days: cap.days },
    now,
  );
  if (newestOther !== undefined)
    slots.hold(
      key,
      `Your organization ${hasLink ? 'named the product without a link' : 'posted a link'} here ${spanWords(cap.days)}, and the place allows ${cap.posts} mentions or ${links} links, not both.`,
      new Date(newestOther.posted_at.getTime() + cap.days * day),
    );
}

function sharePercent(input: CheckInput): number | null {
  const { account } = input;
  if (account === null) return null;
  const { activity } = account;
  if (activity === null) return account.promotional_share === null ? null : account.promotional_share * 100;
  // What the platform placed since the Listener last read the account is added to what it read.
  const since = input.placements.filter(
    ({ account_id, network, posted_at }) =>
      account_id === account.id &&
      network === input.venue.network &&
      activity.read_at !== null &&
      posted_at > activity.read_at,
  );
  const posts = activity.posts + since.length;
  const promotional = activity.promotional + since.filter(({ is_promotional }) => is_promotional).length;
  return posts === 0 ? 0 : (promotional / posts) * 100;
}

function postPace(input: CheckInput): Slots {
  const { now, account, venue, placements, override, draft } = input;
  const slots = createSlots();
  const limits = limitsOfEntry(input);
  const promotes = isPromotional(input);
  const mine = placements.filter(
    ({ account_id, network }) => account !== null && account_id === account.id && network === venue.network,
  );
  const here = placements.filter(({ venue_id }) => venue_id === venue.id);
  const who = account === null ? 'This account' : account.handle;
  Object.assign(slots.evidence, { promotional: promotes, limits });

  // Holds for everything the platform posts there through the browser, answers in a thread too.
  if (limits.posts_as_you !== null) {
    const posted = inWindow(
      mine.filter(({ route, venue_id }) => route === 'browser' && venue_id === venue.id),
      limits.posts_as_you,
      now,
    );
    capFlags(slots, 'posts_as_you_pace', who, 'posts as you in this place', posted, limits.posts_as_you, now);
  }
  if (account?.stopped != null)
    slots.hold(
      'stopped_after_removal',
      `${account.stopped.why} Nothing goes out from ${who} until a person decides.`,
      null,
    );

  // An answer under one's own placement belongs to that placement. It counts nowhere and waits for no gap.
  if (draft.in_own_thread) return slots;

  const last = [
    account?.last_post_at ?? null,
    ...mine.filter((one) => !one.is_reply_in_own_thread).map(({ posted_at }) => posted_at),
  ]
    .filter((at) => at !== null && at <= now)
    .sort((a, b) => (b?.getTime() ?? 0) - (a?.getTime() ?? 0))[0];
  const gap = Math.max(limits.gap_minutes, override.pacing?.minutes_after_last_post ?? 0);
  if (last != null && now.getTime() - last.getTime() < gap * minute)
    slots.hold(
      gap > limits.gap_minutes ? 'organization_cap' : 'account_gap',
      `${who} posted ${Math.floor((now.getTime() - last.getTime()) / minute)} minutes ago, and ${gap} minutes stand between two posts.`,
      new Date(last.getTime() + gap * minute),
    );
  if (!promotes) return slots;

  if (account !== null) {
    if (account.standing === 'restricted')
      slots.hold(
        'account_restricted',
        `${venue.network} restricted ${who}. It posts nothing that promotes.`,
        null,
      );
    const age = account.created_on === null ? null : daysSince(account.created_on, now);
    if (age === null) {
      // No age that can be read is no proof of age. A stated gate is held by the Rulebook check as well.
      slots.evidence.age = 'unknown';
      if (account.standing === 'new')
        slots.hold('account_too_young', `${who} is new there, and its age cannot be read.`, null);
    } else if (age < limits.age_days)
      slots.hold(
        'account_too_young',
        `${who} is ${age} days old, and an account promotes nothing before ${limits.age_days} days.`,
        new Date(Date.parse(`${account.created_on}T00:00:00Z`) + limits.age_days * day),
      );
  }

  // Answers in one's own thread are not counted. A removed placement still is (13 section 5.9).
  const counts = (one: PlacementInput) => one.is_promotional && !one.is_reply_in_own_thread;
  const byAccount = mine.filter(counts);
  const byPlace = here.filter(counts);
  if (account !== null)
    for (const [key, cap] of [
      ['account_daily_cap', limits.account_day],
      ['account_weekly_cap', limits.account_week],
    ] as const)
      capFlags(slots, key, who, 'promotional posts', inWindow(byAccount, cap, now), cap, now);
  const place = {
    hasLink: draft.link !== null || linksIn(input).length > 0,
    placed: byPlace,
    now,
  };
  communityCap(slots, 'community_cap', {
    ...place,
    cap: limits.community,
    links: limits.community_links,
    what: `posts in ${venue.name}`,
  });
  const ownWhat = "posts of your own organization's cap";
  for (const { cap, of, links } of ownCaps(override.pacing ?? {})) {
    if (of === 'community')
      communityCap(slots, 'organization_cap', { ...place, cap, links: links ?? null, what: ownWhat });
    else capFlags(slots, 'organization_cap', who, ownWhat, inWindow(byAccount, cap, now), cap, now);
  }

  const share = sharePercent(input);
  const own = override.pacing?.share_percent_most;
  // A looser value of the organization's own changes nothing, also not the "under" of the entry.
  const isOwn = own !== undefined && own < limits.share.percent;
  const most = isOwn ? own : limits.share.percent;
  slots.evidence.share = share === null ? 'unknown' : Number(share.toFixed(1));
  if (account !== null && share === null)
    slots.evidence.note = `The other activity of ${who} cannot be read, so its share is unknown and the default caps hold.`;
  if (share !== null && (limits.share.inclusive || isOwn ? share > most : share >= most))
    slots.hold(
      'promotional_share',
      `${Math.round(share)}% of the last posts of ${who} promote a product, and ${most}% is the most. Plain posts bring it back.`,
      null,
    );
  return slots;
}

/** The pace of a store's listing and of a repository: 11 and 12 section 10. */
function placePace(input: CheckInput): Slots {
  const slots = createSlots();
  const { now, venue, override } = input;
  if (input.surface === 'store' && input.store !== null) {
    const { changes, days } = venue.pacing.listing_change ?? { changes: 1, days: 28 };
    const own = override.pacing?.listing_change;
    const cap =
      own !== undefined
        ? stricter({ posts: own.changes, days: own.days }, { posts: changes, days })
        : { posts: changes, days };
    const recent = input.store.last_change_at
      .filter((at) => at <= now && at.getTime() > now.getTime() - cap.days * day)
      .sort((a, b) => b.getTime() - a.getTime());
    const oldest = recent[cap.posts - 1];
    if (cap.posts === 0 || oldest !== undefined)
      slots.hold(
        'community_cap',
        `This listing was changed ${recent.length} of ${cap.posts} times in the last ${cap.days} days. Put the changes together.`,
        oldest === undefined ? null : new Date(oldest.getTime() + cap.days * day),
      );
  }
  if (input.surface === 'site' && input.site !== null) {
    const most = Math.min(
      venue.pacing.open_pull_requests_most ?? 3,
      override.pacing?.open_pull_requests_most ?? 3,
    );
    if (input.site.open_pull_requests >= most)
      slots.hold(
        'community_cap',
        `${input.site.open_pull_requests} of ${most} pull requests are open on this repository. Merge or close one first.`,
        null,
      );
  }
  return slots;
}

/** Chapter 23 section 17, for the message that this draft is. */
function mailPace(input: CheckInput): Slots {
  const slots = createSlots();
  const { mail, now } = input;
  if (mail === null) return slots;
  // An approved answer to someone who wrote to us is not held back. The cap of the day counts it.
  if (mail.kind === 'answer') return slots;
  const { mailbox, person } = mail;
  if (mailbox !== null) {
    Object.assign(slots.evidence, mailbox);
    if (mailbox.planned_today >= mailbox.cap_today)
      slots.hold(
        'mailbox_cap',
        `This mailbox has used ${mailbox.planned_today} of ${mailbox.cap_today} messages today.`,
        new Date(Date.parse(now.toISOString().slice(0, 10)) + day),
      );
  }
  const people = new Set(mail.others_at_lead.map(({ id }) => id).filter((id) => id !== person?.id));
  if (people.size >= emailPacing.people_per_lead_most)
    slots.hold(
      'lead_people_cap',
      `${people.size} people at ${mail.lead?.name ?? 'this lead'} are written to already, and ${emailPacing.people_per_lead_most} is the most.`,
      null,
    );
  if (person !== null) {
    if (person.other_mailbox !== null)
      slots.hold(
        'other_mailbox_wrote',
        `${person.name || person.email} was written to from ${person.other_mailbox}. One person hears from one mailbox only.`,
        null,
      );
    if (person.active_sequence !== null)
      slots.hold(
        'already_in_sequence',
        `${person.name || person.email} is in "${person.active_sequence}" already.`,
        null,
      );
    // The follow-ups of one sequence are its own steps, days apart.
    if (person.last_written_at !== null && mail.position === 1) {
      const again = new Date(person.last_written_at.getTime() + emailPacing.days_before_writing_again * day);
      if (again > now)
        slots.hold(
          'written_too_recently',
          `${person.name || person.email} was written to on ${person.last_written_at.toISOString().slice(0, 10)}, and ${emailPacing.days_before_writing_again} days stand between.`,
          again,
        );
    }
  }
  return slots;
}

/** The next moment at which every limit has room, or null when there is one that only a person can lift. */
export function checkPacing(input: CheckInput) {
  const slots =
    input.surface === 'mail'
      ? mailPace(input)
      : input.surface === 'post'
        ? postPace(input)
        : placePace(input);
  const waits = slots.flags.length > 0;
  return finding('pacing', slots.flags, {
    ...slots.evidence,
    next_free_slot: waits ? (slots.next()?.toISOString() ?? null) : input.now.toISOString(),
    ...(waits ? { held_because: slots.flags.map(({ text }) => text).join(' ') } : {}),
  });
}
