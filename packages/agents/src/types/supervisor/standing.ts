/**
 * What a supervisor does by rule about standing approvals: it proposes one, lays the coming items inside one that was
 * given, and knows what a scope covers. Chapter 22 section 3, chapter 28 sections 2.2 and 2.5.
 *
 * The scope of each kind has the words of `standing.propose`. What an item is about is not in the list of the
 * requests, so it is read from the record that the text is for.
 */
import {
  type StandingKind,
  standingKind,
  standingKindSchema,
  standingLimits,
} from '@superseo/api-contract/manifest/standing-kinds';
import type { Rule, RunAbout, RunKit, TurnEvent } from '../../define.ts';
import { daysFrom, isRow, numberOf, type Row, read, readAll, rowOf, rowsOf, textOf } from '../shared.ts';
import { hands } from './hands.ts';

const listOf = (row: Row | null, name: string): string[] => {
  const value = row?.[name];
  return Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [];
};
const sorted = (values: readonly string[]): string[] => [...new Set(values)].toSorted();
const equal = (a: unknown, b: unknown): boolean => (a ?? null) === (b ?? null);

/** What one item says of the scope that it is in. */
interface Held {
  /** What all items of the scope have in common. */
  readonly same: Row;
  /** What a scope names several of, or a range. */
  readonly within: Row;
  /** What the caps count: items, or new people. */
  readonly units: number;
}

interface KindOfScope {
  /** Null: an item of this kind that no scope covers, such as the answer to a complaint. */
  read(approval: Row, kit: RunKit): Promise<Held | null>;
  /** The scope is about the same thing. It may still not cover the item. */
  isSame(scope: Row, held: Held): boolean;
  covers(scope: Row, held: Held): boolean;
  /** The scope that covers these items and nothing more. Null where a record that it names is gone. */
  scopeOf(items: readonly Held[], kit: RunKit): Promise<Row | null>;
}

const texts: KindOfScope = {
  async read({ text_kind, campaign_id = null }) {
    return typeof text_kind === 'string' ? { same: { campaign_id, text_kind }, within: {}, units: 1 } : null;
  },
  isSame: (scope, { same }) =>
    equal(scope.campaign_id, same.campaign_id) &&
    listOf(scope, 'text_kinds').includes(String(same.text_kind)),
  covers: () => true,
  async scopeOf([first]) {
    return first === undefined
      ? null
      : { text_kinds: [first.same.text_kind], campaign_id: first.same.campaign_id };
  },
};

const idOf = (approval: Row, kind: string): string | null => {
  const record = rowOf(approval, 'record');
  return record?.kind === kind ? textOf(record, 'id') : null;
};
const sameListing = (scope: Row, { same }: Held): boolean => {
  const listing = rowOf(scope, 'listing');
  return equal(listing?.store, same.store) && equal(listing?.product_source_id, same.product_source_id);
};

const reviews: KindOfScope = {
  async read(approval, kit) {
    const id = idOf(approval, 'store_review');
    if (id === null) return null;
    const listed = await readAll(kit, 'store.review_list', { product_id: approval.product_id });
    const review = listed.find((one) => one.id === id) ?? null;
    const stars = numberOf(review, 'stars');
    const kind = textOf(review, 'kind');
    // A fault, a price complaint, a hostile review and one that nobody sorted always wait for a person.
    const isCovered = ['request', 'question', 'praise', 'not_about_product'].includes(kind ?? '');
    if (review === null || stars === null || !isCovered || review.hostile !== false) return null;
    return {
      same: { store: review.store, product_source_id: review.source_id ?? null },
      within: { stars, kind },
      units: 1,
    };
  },
  isSame: sameListing,
  covers(scope, { within }) {
    const range = rowOf(scope, 'star_range');
    const stars = Number(within.stars);
    return (
      stars >= Number(range?.from) &&
      stars <= Number(range?.to) &&
      listOf(scope, 'review_kinds').includes(String(within.kind))
    );
  },
  async scopeOf(items) {
    const [first] = items;
    if (first === undefined) return null;
    const stars = items.map(({ within }) => Number(within.stars));
    return {
      listing: { store: first.same.store, product_source_id: first.same.product_source_id },
      star_range: { from: Math.min(...stars), to: Math.max(...stars) },
      review_kinds: sorted(items.map(({ within }) => String(within.kind))),
    };
  },
};

const firstEmails: KindOfScope = {
  async read(approval, kit) {
    const sequenceId = idOf(approval, 'sequence');
    let campaign_id = textOf(approval, 'campaign_id');
    let lead_kind: string | null = null;
    let units = 1;
    if (sequenceId !== null) {
      const sequence = (await read(kit, 'outreach.sequence_get', { sequence_id: sequenceId }))?.data ?? null;
      campaign_id = textOf(rowOf(sequence, 'campaign'), 'id') ?? campaign_id;
      lead_kind = textOf(sequence, 'lead_kind');
      units = Math.max(1, numberOf(rowOf(sequence, 'people'), 'all') ?? 1);
    } else {
      const draft_id = textOf(approval, 'draft_id');
      const draft = draft_id === null ? null : ((await read(kit, 'draft.get', { draft_id }))?.data ?? null);
      const lead_id = textOf(draft, 'lead_id');
      const lead = lead_id === null ? null : ((await read(kit, 'lead.get', { lead_id }))?.data ?? null);
      lead_kind = textOf(lead, 'kind');
    }
    // Only a buyer's and a partner's mail may leave under one, and a scope names its campaign.
    if (campaign_id === null || (lead_kind !== 'buyer' && lead_kind !== 'partner')) return null;
    return { same: { campaign_id, lead_kind }, within: {}, units };
  },
  isSame: (scope, { same }) =>
    equal(scope.campaign_id, same.campaign_id) && equal(scope.lead_kind, same.lead_kind),
  covers: () => true,
  async scopeOf([first], kit) {
    if (first === undefined) return null;
    const { campaign_id, lead_kind } = first.same;
    const campaign = (await read(kit, 'campaign.get', { campaign_id }))?.data ?? null;
    const audience = rowOf(campaign, 'audience');
    if (textOf(audience, 'id') === null) return null;
    return {
      campaign_id,
      lead_kind,
      audience_rule: {
        audience_id: audience?.id,
        traits: listOf(audience, 'traits'),
        roles: listOf(audience, 'roles'),
        disqualifiers: listOf(audience, 'disqualifiers'),
      },
    };
  },
};

const answers: KindOfScope = {
  async read(approval, kit) {
    const thread_id = idOf(approval, 'mail_thread');
    if (thread_id === null) return null;
    const asked = Date.parse(textOf(rowOf(approval, 'asked'), 'at') ?? '');
    const thread = (await read(kit, 'thread.get', { thread_id }))?.data ?? null;
    // The message that this text answered. A later one of the same thread is about another answer.
    const message =
      rowsOf(thread, 'messages').findLast(
        ({ direction, happened_at }) => direction === 'inbound' && !(Date.parse(String(happened_at)) > asked),
      ) ?? null;
    const detail = textOf(message, 'reply_detail') ?? '';
    const kind = detail === 'asks_question' ? 'interested' : 'not_now';
    const isCovered = ['later', 'declines', 'wrong_person', 'asks_question'].includes(detail);
    if (
      !isCovered ||
      message?.reply_kind !== kind ||
      message.is_complaint === true ||
      message.is_hostile === true
    )
      return null;
    return { same: { campaign_id: approval.campaign_id ?? null }, within: { detail }, units: 1 };
  },
  isSame: (scope, { same }) => equal(scope.campaign_id, same.campaign_id),
  covers: (scope, { within }) => listOf(scope, 'reply_details').includes(String(within.detail)),
  async scopeOf(items) {
    const [first] = items;
    return first === undefined
      ? null
      : {
          campaign_id: first.same.campaign_id,
          reply_details: sorted(items.map(({ within }) => String(within.detail))),
        };
  },
};

/** The store, the source and the language of a reading of a listing. */
async function listingOf(id: string, productId: unknown, kit: RunKit): Promise<Row | null> {
  const sources = await readAll(kit, 'source.list', { product_id: productId });
  for (const { id: source_id, kind, store } of sources) {
    if (kind !== 'store_listing' || typeof store !== 'string') continue;
    const readings = await readAll(kit, 'store.listing_history', { product_id: productId, store, source_id });
    const reading = readings.find((one) => one.id === id);
    if (reading !== undefined)
      return { store, product_source_id: reading.source_id ?? null, locale: reading.locale };
  }
  return null;
}

const listings: KindOfScope = {
  async read(approval, kit) {
    const whole = (await read(kit, 'approval.get', { approval_id: approval.id }))?.data ?? null;
    const payload = rowOf(whole, 'payload');
    const fields = Object.keys(rowOf(payload, 'fields') ?? {});
    const storeListing = idOf(approval, 'store_listing');
    const listing =
      storeListing !== null
        ? await listingOf(storeListing, approval.product_id, kit)
        : idOf(approval, 'venue_listing') !== null
          ? // The place names a directory's listing.
            { store: null, product_source_id: null, locale: textOf(payload, 'language') }
          : null;
    if (listing === null || textOf(listing, 'locale') === null || fields.length === 0) return null;
    return { same: listing, within: { fields }, units: 1 };
  },
  isSame: (scope, held) => sameListing(scope, held) && equal(scope.locale, held.same.locale),
  covers: (scope, { within }) => {
    const allowed = listOf(scope, 'fields');
    return listOf(within, 'fields').every((field) => allowed.includes(field));
  },
  async scopeOf(items) {
    const [first] = items;
    if (first === undefined) return null;
    const { store, product_source_id, locale } = first.same;
    return {
      listing: { store, product_source_id },
      locale,
      fields: sorted(items.flatMap(({ within }) => listOf(within, 'fields'))),
    };
  },
};

const directories: KindOfScope = {
  async read(approval, kit) {
    const listing_text = textOf(approval, 'draft_version_id');
    const venue_id = textOf(approval, 'venue_id');
    if (listing_text === null || venue_id === null) return null;
    const venue = (await read(kit, 'venue.get', { venue_id }))?.data ?? null;
    const directory_kind = textOf(venue, 'directory_kind');
    return directory_kind === null ? null : { same: { directory_kind }, within: { listing_text }, units: 1 };
  },
  isSame: (scope, { same }) => equal(scope.directory_kind, same.directory_kind),
  covers: (scope, { within }) => equal(scope.listing_text, within.listing_text),
  // The first is the one that was approved now. It covers that one text, and an older one is not sent again.
  async scopeOf([first]) {
    return first === undefined
      ? null
      : { directory_kind: first.same.directory_kind, listing_text: first.within.listing_text };
  },
};

const kinds: Readonly<Record<StandingKind, KindOfScope>> = {
  post_api: texts,
  reply_api: texts,
  review_reply: reviews,
  email_first: firstEmails,
  email_answer: answers,
  listing_change: listings,
  directory_form: directories,
  browser_post: texts,
};

/** The place, the account or the mailbox, and the route. A kind that names no place goes to many. */
const samePlace = (kind: StandingKind, a: Row, b: Row): boolean =>
  ['account_id', 'mailbox_id', 'route', ...(standingKind(kind).names_venue ? ['venue_id'] : [])].every(
    (name) => equal(a[name], b[name]),
  );

/** Two sequences of one kind are what five other items are (03 section 3.1). */
const enoughSequences = 2;

/**
 * Enough of one scope were approved as they were written in 28 days, and none was sent back or edited: ask for a
 * standing yes. A scope that was declined in the last 28 days is left alone.
 */
export async function proposeStanding(approval: Row, event: TurnEvent, about: RunAbout, kit: RunKit) {
  // Empty where the text is on none of the eight kinds.
  const known = standingKindSchema.safeParse(approval.standing_kind);
  if (!known.success || approval.kind !== 'item') return;
  if ((approval.author_kind ?? 'platform_agent') !== 'platform_agent') return;
  const kind = known.data;
  const { propose_window_days, propose_after_approvals, declined_scope_quiet_days, default_days } =
    standingLimits;
  const { read: held, isSame, covers, scopeOf } = kinds[kind];
  const of = { product_id: about.productId };
  const listed = await readAll(kit, 'approval.list', {
    ...of,
    kinds: ['item'],
    decided_after: daysFrom(event.at, -propose_window_days),
  });
  const near = listed.filter((one) => one.standing_kind === kind && samePlace(kind, one, approval));
  const least = near.some((one) => idOf(one, 'sequence') !== null)
    ? enoughSequences
    : propose_after_approvals;
  if (near.length < least) return;

  const own = await held({ ...of, ...approval }, kit);
  if (own === null) return;
  const quietSince = Date.parse(daysFrom(event.at, -declined_scope_quiet_days));
  const standing = (await readAll(kit, 'standing.list', { ...of, kinds: [kind] })).filter((one) =>
    samePlace(kind, one, approval),
  );
  const isHeld = (one: Row): boolean => {
    const scope = rowOf(one, 'scope') ?? {};
    if (!isSame(scope, own)) return false;
    if (one.state === 'proposed') return true;
    if (one.state === 'declined') return Date.parse(String(one.declined_at)) > quietSince;
    // A wider scope is a new proposal, and one that covers the item already is none.
    return ['active', 'paused'].includes(String(one.state)) && covers(scope, own);
  };
  if (standing.some(isHeld)) return;

  const asWritten: Held[] = [own];
  let sequences = idOf(approval, 'sequence') === null ? 0 : 1;
  for (const one of near) {
    if (one.id === approval.id) continue;
    const other = await held({ ...of, ...one }, kit);
    if (other === null || !Object.entries(own.same).every(([name, value]) => equal(other.same[name], value)))
      continue;
    // One that was edited was approved in the words of a person, or of their coding agent.
    const isOurs = (one.author_kind ?? 'platform_agent') === 'platform_agent';
    if (one.state === 'sent_back' || !isOurs) return;
    if (!['approved', 'used'].includes(String(one.state))) continue;
    asWritten.push(other);
    if (idOf(one, 'sequence') !== null) sequences += 1;
  }
  if (asWritten.length < propose_after_approvals && sequences < enoughSequences) return;

  const scope = await scopeOf(asWritten, kit);
  if (scope === null) return;
  const asked = {
    ...of,
    kind,
    ...(standingKind(kind).names_venue ? { venue_id: approval.venue_id ?? null } : {}),
    account_id: approval.account_id ?? null,
    mailbox_id: approval.mailbox_id ?? null,
    route: approval.route ?? null,
    scope,
  };
  const preview = (await read(kit, 'standing.preview', asked))?.data ?? null;
  if (preview === null || rowOf(preview, 'same_scope') !== null) return;
  // The pace that the person has said yes to, and never above that of the place.
  const units = asWritten.reduce((sum, one) => sum + one.units, 0);
  const ceiling = rowOf(preview, 'cap_ceiling');
  const inside = (count: number, name: string) =>
    Math.max(1, Math.min(count, numberOf(ceiling, name) ?? count));
  const perWeek = Math.ceil(units / (propose_window_days / 7));
  // A scope that is refused after all stays with a yes for each item. That is no matter for a model.
  await kit.call('standing.propose', {
    ...asked,
    caps: { per_day: inside(Math.ceil(perWeek / 5), 'per_day'), per_week: inside(perWeek, 'per_week') },
    budget_cents: numberOf(preview, 'budget_cents') ?? 0,
    ends_at: daysFrom(event.at, default_days),
    // Its examples are the newest drafts that pass, and those that are missing are written once it is proposed.
    reason: `You approved ${asWritten.length} of these as written in the last ${propose_window_days} days, and changed or sent back none.`,
  });
}

/** Lays the coming items of the scope on days, so that none waits behind a full cap or comes after the end. */
export const planInsideCaps: Rule = async (event, about, kit) => {
  const standing = (await read(kit, 'standing.get', { standing_approval_id: event.record.id }))?.data ?? null;
  const known = standingKindSchema.safeParse(standing?.kind);
  const caps = rowOf(standing, 'caps');
  const endsAt = textOf(standing, 'ends_at');
  if (standing === null || endsAt === null || !known.success) return 'model';
  const { task_kinds, from, names_venue } = standingKind(known.data);
  const perDay = numberOf(caps, 'per_day') ?? numberOf(caps, 'per_week') ?? 1;
  const perWeek = numberOf(caps, 'per_week') ?? perDay * 7;
  const scope = rowOf(standing, 'scope') ?? {};
  // A task has no mailbox, and one for an email no account.
  const fixed = [...(names_venue ? ['venue_id'] : []), ...(from === 'account' ? ['account_id'] : [])];
  const tasks = (await readAll(kit, 'task.list', { product_id: about.productId, states: ['scheduled'] }))
    .filter(
      (task) =>
        (task_kinds as readonly string[]).includes(String(task.kind)) &&
        fixed.every((name) => equal(task[name], standing[name])) &&
        (task.route == null || task.route === standing.route) &&
        (!('campaign_id' in scope) || equal(task.campaign_id, scope.campaign_id)),
    )
    .toSorted((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
  const hand = hands(kit);
  const taken: string[] = [];
  const dayAfter = (day: string) => daysFrom(`${day}T00:00:00.000Z`, 1).slice(0, 10);
  const lastDay = endsAt.slice(0, 10);
  const today = event.at.slice(0, 10);
  for (const task of tasks) {
    const due = textOf(task, 'due_date')?.slice(0, 10) ?? today;
    let day = [today, due].toSorted().at(-1) ?? today;
    const isFull = (at: string) => {
      const weekBefore = daysFrom(`${at}T00:00:00.000Z`, -7).slice(0, 10);
      return (
        taken.filter((one) => one === at).length >= perDay ||
        taken.filter((one) => one > weekBefore && one <= at).length >= perWeek
      );
    };
    while (isFull(day) && day <= lastDay) day = dayAfter(day);
    // What finds no day before the end keeps its date, and then waits for a yes of its own.
    if (day > lastDay) continue;
    taken.push(day);
    if (day !== due)
      await hand.call('task.update', {
        task_id: task.id,
        due_date: day,
        reason: 'It fits the caps of the standing approval.',
      });
  }
  return hand.verdict;
};

const starterReasonPrefix = 'Starter standing approval';

/**
 * Proposes starter standing approvals when a product's first plan completes, without requiring prior approvals
 * (08 section 2). Each proposal covers one eligible place and account or mailbox and never switches itself on.
 */
export async function proposeStarterStandings(event: TurnEvent, about: RunAbout, kit: RunKit): Promise<void> {
  const of = { product_id: about.productId };
  const planData = (await read(kit, 'plan.get', of))?.data ?? null;
  const version = numberOf(rowOf(planData, 'plan'), 'version');
  if (version === null || version > 1) return;
  const existing = await readAll(kit, 'standing.list', of);
  const quietSince = Date.parse(daysFrom(event.at, -standingLimits.declined_scope_quiet_days));
  const accounts = await readAll(kit, 'account.list', of);
  let mailboxes: readonly Row[] | null = null;
  let sources: readonly Row[] | null = null;
  let campaigns: readonly Row[] | null = null;
  let audiences: readonly Row[] | null = null;
  let approvedListingText: string | null | undefined;
  const getMailboxes = async () => {
    mailboxes ??= await readAll(kit, 'outreach.mailbox_list', of);
    return mailboxes;
  };
  const getSources = async () => {
    sources ??= await readAll(kit, 'source.list', of);
    return sources;
  };
  const getCampaigns = async () => {
    campaigns ??= await readAll(kit, 'campaign.list', of);
    return campaigns;
  };
  const getAudiences = async () => {
    audiences ??= await readAll(kit, 'audience.list', of);
    return audiences;
  };
  const getApprovedListingText = async (): Promise<string | null> => {
    if (approvedListingText !== undefined) return approvedListingText;
    const approved = await readAll(kit, 'approval.list', { ...of, kinds: ['item'] });
    const match = approved.find(
      (one) =>
        ['approved', 'used'].includes(String(one.state)) &&
        one.standing_kind === 'directory_form' &&
        textOf(one, 'draft_version_id') !== null,
    );
    approvedListingText = textOf(match, 'draft_version_id');
    return approvedListingText;
  };
  const seen = new Set<string>();
  for (const item of rowsOf(planData, 'items')) {
    if (item.state !== 'proposed') continue;
    const runs = rowOf(item, 'runs');
    const parsedKind = standingKindSchema.safeParse(runs?.standing_kind);
    if (!parsedKind.success) continue;
    const kind = parsedKind.data;
    const route = textOf(item, 'route');
    if (route !== 'api' && route !== 'browser') continue;
    const venue = rowOf(item, 'venue');
    const venueId = textOf(venue, 'id') ?? textOf(item, 'venue_id');
    const meta = standingKind(kind);
    if (meta.names_venue && venueId === null) continue;
    const account =
      meta.from === 'account'
        ? (accounts.find(
            (one) => equal(one.venue_id, venueId) && one.standing !== 'restricted' && one.removed == null,
          ) ?? null)
        : null;
    if (meta.from === 'account' && account === null) continue;
    const mailbox =
      meta.from === 'mailbox'
        ? ((await getMailboxes()).find(
            (one) => ['ramping', 'sending'].includes(String(one.state)) && one.removed == null,
          ) ?? null)
        : null;
    if (meta.from === 'mailbox' && mailbox === null) continue;
    const accountId = textOf(account, 'id');
    const mailboxId = textOf(mailbox, 'id');
    const dedupeKey = `${kind}:${venueId ?? ''}:${accountId ?? ''}:${mailboxId ?? ''}:${route}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const alreadyHeld = existing.some((one) => {
      if (one.kind !== kind || !equal(one.route, route)) return false;
      if (meta.names_venue && !equal(one.venue_id, venueId)) return false;
      if (meta.from === 'account' && !equal(one.account_id, accountId)) return false;
      if (meta.from === 'mailbox' && !equal(one.mailbox_id, mailboxId)) return false;
      if (one.state === 'declined') return Date.parse(String(one.declined_at)) > quietSince;
      return ['proposed', 'active', 'paused'].includes(String(one.state));
    });
    if (alreadyHeld) continue;
    let scope: Row | null = null;
    const itemCampaignId = textOf(rowOf(item, 'campaign'), 'id') ?? textOf(item, 'campaign_id');
    const itemAudienceId = textOf(rowOf(item, 'audience'), 'id') ?? textOf(item, 'audience_id');
    const title = textOf(item, 'title') ?? '';
    if (kind === 'post_api' || kind === 'reply_api' || kind === 'browser_post') {
      const textKind =
        kind === 'reply_api' || (kind === 'browser_post' && /\brepl(?:y|ies)\b/i.test(title))
          ? 'reply'
          : 'post';
      scope = { text_kinds: [textKind], campaign_id: itemCampaignId };
    } else if (kind === 'review_reply') {
      const store = textOf(venue, 'network') ?? textOf(venue, 'name');
      if (store === null) continue;
      const storeSource = (await getSources()).find(
        (one) => one.kind === 'store_listing' && equal(one.store, store),
      );
      scope = {
        listing: { store, product_source_id: textOf(storeSource, 'id') },
        star_range: { from: 4, to: 5 },
        review_kinds: ['praise', 'question'],
      };
    } else if (kind === 'listing_change') {
      const store = textOf(venue, 'network') ?? textOf(venue, 'name');
      const venueData =
        venueId === null ? null : ((await read(kit, 'venue.get', { venue_id: venueId }))?.data ?? null);
      const isDirectory = textOf(venueData, 'directory_kind') !== null;
      if (isDirectory) {
        scope = {
          listing: { store: null, product_source_id: null },
          locale: textOf(venueData, 'language') ?? 'en-US',
          fields: ['description'],
        };
      } else {
        if (store === null) continue;
        const storeSource = (await getSources()).find(
          (one) => one.kind === 'store_listing' && equal(one.store, store),
        );
        const sourceId = textOf(storeSource, 'id');
        const history =
          sourceId === null
            ? []
            : await readAll(kit, 'store.listing_history', { ...of, store, source_id: sourceId });
        const latest = history[0] ?? null;
        const locale = textOf(latest, 'locale') ?? 'en-US';
        const defaultFields =
          store === 'google_play' ? ['short_description', 'full_description'] : ['subtitle', 'description'];
        scope = {
          listing: { store, product_source_id: sourceId },
          locale,
          fields: defaultFields,
        };
      }
    } else if (kind === 'directory_form') {
      if (venueId === null) continue;
      const venueData = (await read(kit, 'venue.get', { venue_id: venueId }))?.data ?? null;
      const directoryKind = textOf(venueData, 'directory_kind');
      const listingText = await getApprovedListingText();
      if (directoryKind === null || listingText === null) continue;
      scope = { directory_kind: directoryKind, listing_text: listingText };
    } else if (kind === 'email_first') {
      const campaignId =
        itemCampaignId ??
        textOf(
          (await getCampaigns()).find(
            (one) =>
              !['finished', 'discarded'].includes(String(one.state)) &&
              (itemAudienceId === null ||
                equal(textOf(rowOf(one, 'audience'), 'id') ?? one.audience_id, itemAudienceId)),
          ),
          'id',
        );
      if (campaignId === null) continue;
      const campaign = (await read(kit, 'campaign.get', { campaign_id: campaignId }))?.data ?? null;
      const audience =
        rowOf(campaign, 'audience') ??
        (await getAudiences()).find((one) => equal(one.id, itemAudienceId)) ??
        null;
      const audienceId = textOf(audience, 'id');
      if (audienceId === null) continue;
      const leadKind = /\bpartner/i.test(title) ? 'partner' : 'buyer';
      scope = {
        campaign_id: campaignId,
        lead_kind: leadKind,
        audience_rule: {
          audience_id: audienceId,
          traits: listOf(audience, 'traits'),
          roles: listOf(audience, 'roles'),
          disqualifiers: listOf(audience, 'disqualifiers'),
        },
      };
    } else if (kind === 'email_answer') {
      scope = {
        campaign_id: itemCampaignId,
        reply_details: ['asks_question', 'declines', 'later', 'wrong_person'],
      };
    } else {
      continue;
    }
    const asked = {
      ...of,
      kind,
      ...(meta.names_venue ? { venue_id: venueId } : {}),
      account_id: accountId,
      mailbox_id: mailboxId,
      route,
      scope,
    };
    const preview = (await read(kit, 'standing.preview', asked))?.data ?? null;
    if (preview === null || rowOf(preview, 'same_scope') !== null) continue;
    const ceiling = rowOf(preview, 'cap_ceiling');
    const inside = (count: number, name: string) =>
      Math.max(1, Math.min(count, numberOf(ceiling, name) ?? count));
    await kit.call(
      'standing.propose',
      {
        ...asked,
        caps: { per_day: inside(1, 'per_day'), per_week: inside(3, 'per_week') },
        budget_cents: numberOf(preview, 'budget_cents') ?? 0,
        ends_at: daysFrom(event.at, standingLimits.default_days),
        reason: `${starterReasonPrefix} proposed alongside the first plan so onboarding can choose what may run alone.`,
      },
      { mayRefuse: true },
    );
  }
}

/**
 * Re-proposes starter standing approvals once planned tasks exist so `standing.propose` drafts up to the
 * required 3 example drafts before a person decides.
 */
export async function ensureStarterExamples(about: RunAbout, kit: RunKit): Promise<void> {
  const of = { product_id: about.productId };
  const proposed = (await readAll(kit, 'standing.list', { ...of, states: ['proposed'] })).filter(
    (one) =>
      one.state === 'proposed' &&
      (textOf(rowOf(one, 'proposed'), 'reason') ?? '').startsWith(starterReasonPrefix),
  );
  for (const standing of proposed) {
    const id = textOf(standing, 'id');
    const kind = standingKindSchema.safeParse(standing.kind);
    const scope = rowOf(standing, 'scope');
    if (id === null || !kind.success || scope === null) continue;
    const preview = (await read(kit, 'standing.preview', { standing_approval_id: id }))?.data ?? null;
    const missing = numberOf(preview, 'examples_missing') ?? 0;
    const plannedItems = rowsOf(rowOf(preview, 'next'), 'items');
    if (missing <= 0 || plannedItems.length === 0) continue;
    const caps = rowOf(standing, 'caps');
    const endsAt = textOf(standing, 'ends_at');
    const meta = standingKind(kind.data);
    await kit.call(
      'standing.propose',
      {
        ...of,
        kind: kind.data,
        ...(meta.names_venue ? { venue_id: standing.venue_id ?? null } : {}),
        account_id: standing.account_id ?? null,
        mailbox_id: standing.mailbox_id ?? null,
        route: standing.route ?? null,
        scope,
        caps: {
          ...(numberOf(caps, 'per_day') === null ? {} : { per_day: numberOf(caps, 'per_day') }),
          ...(numberOf(caps, 'per_week') === null ? {} : { per_week: numberOf(caps, 'per_week') }),
        },
        budget_cents: numberOf(standing, 'budget_cents') ?? 0,
        ...(endsAt === null ? {} : { ends_at: endsAt }),
        reason:
          textOf(rowOf(standing, 'proposed'), 'reason') ??
          `${starterReasonPrefix} updated with example drafts.`,
      },
      { mayRefuse: true },
    );
  }
}

/** Whether a standing approval that works names this detail of a reply. */
export async function answersByItself(detail: string | null, about: RunAbout, kit: RunKit): Promise<boolean> {
  if (detail === null) return false;
  const standing = await readAll(kit, 'standing.list', {
    product_id: about.productId,
    kinds: ['email_answer'],
    states: ['active'],
  });
  return standing.some(
    ({ kind, scope }) =>
      kind === 'email_answer' && isRow(scope) && listOf(scope, 'reply_details').includes(detail),
  );
}
