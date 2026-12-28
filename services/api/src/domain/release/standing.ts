/**
 * Standing approvals: a scope that a person approves once. For the handlers of `standing`. Chapter 28
 * section 2, chapter 21 section 8.1.
 */

import { emailPacing, postPacing } from '@superseo/api-contract/manifest/guardrails';
import { standingKind, standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import { refuse } from '@superseo/api-contract/ops';
import { type JsonObject, json } from '@superseo/db';
import { ChangedApprovalError } from '../../pipeline/release.ts';
import { checkApprover, signedIn } from './approvers.ts';
import { allPass, readChecks } from './checks.ts';
import { type Act, byWhom, type Desk } from './desk.ts';
import { readVersion } from './facts.ts';
import { sendingStates } from './fit.ts';
import { type Place, readPlace, tierOn } from './place.ts';
import { showsHash } from './requests.ts';
import {
  type KindAndScope,
  readScope,
  type ScopeFields,
  sameWords,
  scopeFingerprint,
  scopeSentence,
} from './scope.ts';
import type { Caps } from './slots.ts';
import {
  budgetSpent,
  endItself,
  hasUnreadRuleChange,
  lockStanding,
  type StandingRow,
  stopPastEnd,
  stopUnsent,
  tripIt,
} from './standing-stop.ts';

const day = 86_400_000;
const addDays = (from: Date, days: number): Date => new Date(from.getTime() + days * day);

export interface ScopeInput {
  readonly product_id: string;
  readonly kind: string;
  readonly venue_id?: string | null;
  readonly account_id?: string | null;
  readonly mailbox_id?: string | null;
  /** Needed only for a kind with two routes. */
  readonly route?: string;
  readonly scope: unknown;
}

export interface Terms {
  readonly caps: Caps;
  readonly budget_cents: number;
  /** 28 days ahead when it is left out, 90 at most. */
  readonly ends_at?: Date;
  readonly hold_minutes?: number;
}

export interface Proposal extends ScopeInput, Terms {
  /** The words of the one who asks. A page shows them apart from the scope. */
  readonly reason: string;
  /** Up to three draft versions made under the scope. The rest is set with `setExamples`. */
  readonly examples?: readonly string[];
}

interface Known {
  readonly fields: ScopeFields;
  readonly read: KindAndScope;
  readonly place: Place | null;
  readonly names: { product: string; place: string | null; from: string | null };
  readonly fingerprint: string;
  readonly sentence: string;
  readonly mailbox_ceiling: number | null;
}

/** Refuses a scope that no standing approval may have. The same for a preview, a proposal, a yes and a resume. */
async function checkScope(desk: Act, input: ScopeInput): Promise<Known> {
  const read = readScope(input.kind, input.scope);
  const entry = standingKind(read.kind);
  const route = input.route ?? (entry.routes.length === 1 ? entry.routes[0] : undefined);
  if (route === undefined || !entry.routes.some((known) => known === route)) {
    throw refuse.invalid('route', `One of ${entry.routes.join(', ')}.`);
  }
  const venueId = input.venue_id ?? null;
  const accountId = input.account_id ?? null;
  const mailboxId = input.mailbox_id ?? null;
  const product = await desk.trx
    .selectFrom('products')
    .select('name')
    .where('org_id', '=', desk.orgId)
    .where('id', '=', input.product_id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');

  if (entry.names_venue && venueId === null) throw refuse.invalid('venue_id', 'It names one place.');
  if (!entry.names_venue && venueId !== null) {
    throw refuse.invalid('venue_id', 'This kind names a kind of directory and no single place.');
  }
  const place = venueId === null ? null : await readPlace(desk.trx, desk.orgId, venueId);
  if (venueId !== null && place === null) throw refuse.notFound('place');
  // A scope from the organization's own channel covers that channel. What is elsewhere waits for a person: `isInside`.
  const tier = place === null ? null : tierOn(place, accountId, 'own_channel');
  if (place !== null && entry.place_tier !== null && tier !== entry.place_tier) {
    throw refuse.guardrail(
      'text_tier',
      `Text for ${place.name} always needs a person, so no standing approval can cover it.`,
      { operation: 'approval.request' },
    );
  }

  let from: string | null = null;
  let ceiling: number | null = null;
  if (entry.from === 'mailbox') {
    if (accountId !== null) throw refuse.invalid('account_id', 'An email leaves from a mailbox.');
    if (mailboxId === null) throw refuse.invalid('mailbox_id', 'It names one mailbox.');
    const mailbox = await desk.trx
      .selectFrom('mailboxes')
      .select(['address', 'cap_ceiling'])
      .where('org_id', '=', desk.orgId)
      .where('id', '=', mailboxId)
      .executeTakeFirst();
    if (mailbox === undefined) throw refuse.notFound('mailbox');
    from = mailbox.address;
    ceiling = mailbox.cap_ceiling;
  } else {
    if (mailboxId !== null) throw refuse.invalid('mailbox_id', 'Only an email leaves from a mailbox.');
    if (accountId === null) throw refuse.invalid('account_id', 'It names one connected account.');
    const account = await desk.trx
      .selectFrom('accounts')
      .select(['handle', 'removed_at'])
      .where('org_id', '=', desk.orgId)
      .where('id', '=', accountId)
      .executeTakeFirst();
    if (account === undefined || account.removed_at !== null) throw refuse.notFound('account');
    from = account.handle;
    if (read.kind === 'browser_post' && place !== null && !place.posts_as.has(accountId)) {
      throw refuse.state(
        'off',
        `"Let the platform post here as me" is off for this account in ${place.name}.`,
        'venue.autopost_set',
      );
    }
  }
  await checkNamed(desk, read, input.product_id);
  const fields: ScopeFields = {
    product_id: input.product_id,
    kind: read.kind,
    venue_id: venueId,
    account_id: accountId,
    mailbox_id: mailboxId,
    route,
    scope: read.scope,
  };
  const names = { product: product.name, place: place?.name ?? null, from };
  return {
    fields,
    read,
    place,
    names,
    fingerprint: scopeFingerprint(fields),
    sentence: scopeSentence(read, names),
    mailbox_ceiling: ceiling,
  };
}

/** The records that a scope names are the organization's own, and the audience says what the scope says. */
async function checkNamed(desk: Act, read: KindAndScope, productId: string): Promise<void> {
  const campaign = 'campaign' in read.scope ? read.scope.campaign : null;
  if (campaign !== null) {
    const row = await desk.trx
      .selectFrom('campaigns')
      .select('id')
      .where('org_id', '=', desk.orgId)
      .where('product_id', '=', productId)
      .where('id', '=', campaign)
      .executeTakeFirst();
    if (row === undefined) throw refuse.notFound('campaign');
  }
  if (read.kind === 'email_first') {
    const { audience_id, traits, roles, disqualifiers } = read.scope.audience_rule;
    const audience = await desk.trx
      .selectFrom('audiences')
      .select(['traits', 'roles', 'disqualifiers'])
      .where('org_id', '=', desk.orgId)
      .where('product_id', '=', productId)
      .where('id', '=', audience_id)
      .executeTakeFirst();
    if (audience === undefined) throw refuse.notFound('audience');
    if (
      !sameWords(audience.traits, traits) ||
      !sameWords(audience.roles, roles) ||
      !sameWords(audience.disqualifiers, disqualifiers)
    ) {
      throw refuse.invalid('scope.audience_rule', 'It is not what the audience says today. Read it again.');
    }
  }
  if (read.kind === 'directory_form') {
    const text = await readVersion(desk.trx, desk.orgId, read.scope.listing_text);
    if (text === null || text.product_id !== productId) throw refuse.notFound('draft version');
  }
}

/** What a cap may never be above. Null: only the standing approval's own caps hold. */
export function capCeiling(
  kind: string,
  place: Pick<Place, 'network' | 'pacing'> | null,
  mailboxCeiling: number | null,
): { per_day: number; per_week: number } | null {
  if (kind === 'email_first') {
    const most = Math.min(mailboxCeiling ?? emailPacing.ceiling_default, emailPacing.ceiling_most);
    return { per_day: most, per_week: most * emailPacing.sending_days.length };
  }
  if (place === null || kind === 'email_answer') return null;
  if (kind === 'review_reply') {
    // Store review reply limits are separate from post pacing (11 §150, §445, §618).
    return place.network === 'google_play' ? { per_day: 2_000, per_week: 14_000 } : null;
  }
  if (kind === 'listing_change') {
    const change = place.pacing.listing_change;
    if (change === null) return null;
    return {
      per_day: change.changes,
      per_week: Math.max(change.changes, Math.ceil((change.changes * 7) / change.days)),
    };
  }
  const { account_per_day, account_per_week } = place.pacing;
  if (kind === 'browser_post') {
    const half = Math.floor(account_per_week * postPacing.posts_as_you.pace_factor);
    return {
      per_day: Math.min(account_per_day, postPacing.posts_as_you.per_account_per_place_per_day_most),
      // `halved()` in slots.ts extends 1/week to 1 in 14 days; keep per_week >= 1 so checkTerms allows setting it.
      per_week: Math.max(1, half),
    };
  }
  return { per_day: account_per_day, per_week: account_per_week };
}

function checkTerms(desk: Desk, known: Known, terms: Terms): Required<Terms> {
  const { caps, budget_cents, ends_at, hold_minutes = standingLimits.default_hold_minutes } = terms;
  if (caps.per_day === undefined && caps.per_week === undefined) {
    throw refuse.invalid('caps', 'At most how many a day or a week. One of the two at least.');
  }
  const ceiling = capCeiling(known.read.kind, known.place, known.mailbox_ceiling);
  for (const key of ['per_day', 'per_week'] as const) {
    const cap = caps[key];
    if (cap === undefined) continue;
    if (!Number.isInteger(cap) || cap < 1) throw refuse.invalid(`caps.${key}`, 'A whole number from 1.');
    if (ceiling !== null && cap > ceiling[key]) {
      throw refuse.guardrail(
        'pacing',
        `caps.${key} is at most ${ceiling[key]} here: ${standingKind(known.read.kind).cap_ceiling}.`,
      );
    }
  }
  if (!Number.isSafeInteger(budget_cents) || budget_cents < 0) {
    throw refuse.invalid('budget_cents', 'Whole cents, from 0.');
  }
  if (!Number.isInteger(hold_minutes) || hold_minutes < 0) {
    throw refuse.invalid('hold_minutes', 'Whole minutes, from 0.');
  }
  const ends = ends_at ?? addDays(desk.now, standingLimits.default_days);
  checkEnd(desk, ends);
  return { caps, budget_cents, ends_at: ends, hold_minutes };
}

function checkEnd(desk: Desk, ends: Date): void {
  if (Number.isNaN(ends.getTime()) || ends <= desk.now) {
    throw refuse.invalid('ends_at', 'A date ahead. It always ends.');
  }
  if (ends > addDays(desk.now, standingLimits.max_days)) {
    throw refuse.invalid('ends_at', `At most ${standingLimits.max_days} days ahead.`);
  }
}

const capsOf = (caps: Caps): JsonObject => ({
  ...(caps.per_day === undefined ? {} : { per_day: caps.per_day }),
  ...(caps.per_week === undefined ? {} : { per_week: caps.per_week }),
});

/** What a page shows of a scope before anyone gives it: the sentence, the fingerprint and its limits. */
export async function describeScope(desk: Desk, input: ScopeInput) {
  const known = await checkScope(desk, input);
  const entry = standingKind(known.read.kind);
  return {
    sentence: known.sentence,
    fingerprint: known.fingerprint,
    route: known.fields.route,
    scope: known.read.scope,
    cap_ceiling: capCeiling(known.read.kind, known.place, known.mailbox_ceiling),
    caps_count: entry.caps_count,
    never_covers: entry.never_covers,
  };
}

/** The same for a stored row: its sentence is read from its own columns, never from the proposer's words. */
export const describeStanding = (desk: Desk, row: StandingRow) => describeScope(desk, scopeInputOf(row));

/** The same of a stored one, for the second reader, who is told what the person approved in advance. */
export const readStanding = async (desk: Desk, id: string) =>
  describeStanding(desk, await lockStanding(desk, id));

const scopeInputOf = (row: StandingRow): ScopeInput => ({
  product_id: row.product_id ?? '',
  kind: row.kind,
  venue_id: row.venue_id,
  account_id: row.account_id,
  mailbox_id: row.mailbox_id,
  route: row.route,
  scope: row.scope,
});

/** One example as the person sees it: the whole text and how its checks stand. */
async function exampleOf(desk: Act, known: Known, versionId: string): Promise<JsonObject> {
  const version = await readVersion(desk.trx, desk.orgId, versionId);
  if (version === null) throw refuse.notFound('draft version');
  const kinds: readonly string[] | null =
    'text_kinds' in known.read.scope ? known.read.scope.text_kinds : null;
  if (
    version.product_id !== known.fields.product_id ||
    (known.fields.venue_id !== null && version.venue_id !== known.fields.venue_id) ||
    (kinds !== null && (version.text_kind === null || !kinds.includes(version.text_kind)))
  ) {
    throw refuse.invalid('examples', 'An example is a draft made under this scope.');
  }
  const checks = await readChecks(desk.trx, desk.orgId, versionId);
  return {
    draft_id: version.draft_id,
    draft_version_id: version.id,
    version: version.version,
    body: version.body,
    fields: version.fields as JsonObject | null,
    language: version.language,
    checks: checks.map(({ check, stands }) => ({ check, stands })),
  };
}

async function examplesOf(desk: Act, known: Known, ids: readonly string[]): Promise<JsonObject[]> {
  const unique = [...new Set(ids)];
  if (unique.length > standingLimits.examples) {
    throw refuse.invalid('examples', `At most ${standingLimits.examples}.`);
  }
  const examples: JsonObject[] = [];
  for (const id of unique) examples.push(await exampleOf(desk, known, id));
  return examples;
}

/**
 * Somebody proposes a scope. Nothing leaves under it before a person gave it. The same scope proposed twice
 * is one proposal: `is_new` is false then.
 */
export async function proposeStanding(
  desk: Desk,
  proposal: Proposal,
): Promise<{ row: StandingRow; is_new: boolean }> {
  const known = await checkScope(desk, proposal);
  const terms = checkTerms(desk, known, proposal);
  const { fields, fingerprint } = known;
  const earlier = await desk.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('fingerprint', '=', fingerprint)
    .where('state', 'in', ['proposed', 'declined'])
    .orderBy('created_at', 'desc')
    .execute();
  const open = earlier.find((row) => row.state === 'proposed');
  if (open !== undefined) return { row: open, is_new: false };
  const { caller } = desk.call;
  if (caller.kind === 'platform_agent' || caller.kind === 'job') {
    const quiet = addDays(desk.now, -standingLimits.declined_scope_quiet_days);
    const declined = earlier.find((row) => row.declined_at !== null && row.declined_at > quiet);
    if (declined?.declined_at != null) {
      throw refuse.limit(
        'A person declined this scope. It is not proposed again for 28 days.',
        addDays(declined.declined_at, standingLimits.declined_scope_quiet_days),
      );
    }
  }
  if (caller.kind === 'support') {
    throw refuse.never({ text: 'Nothing is proposed in the name of a customer while viewing as one.' });
  }
  const { by, via, run } = byWhom(desk);
  const row = await desk.trx
    .insertInto('standing_approvals')
    .values({
      org_id: desk.orgId,
      ...fields,
      scope: json(fields.scope as JsonObject),
      fingerprint,
      caps: json(capsOf(terms.caps)),
      budget_cents: terms.budget_cents,
      ends_at: terms.ends_at,
      hold_minutes: terms.hold_minutes,
      examples: json(await examplesOf(desk, known, proposal.examples ?? [])),
      proposed_by_kind: caller.kind,
      proposed_by: by,
      proposed_via_login_id: via,
      proposed_run_id: run,
      proposed_reason: proposal.reason.trim(),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await desk.call.emit({
    name: 'standing.proposed',
    record: { kind: 'standing_approval', id: row.id },
    product_id: row.product_id,
    state_after: 'proposed',
    params: { kind: row.kind },
  });
  return { row, is_new: true };
}

/** The three real drafts that a person reads when giving it. They can be set until then. */
export async function setExamples(
  desk: Act,
  id: string,
  versionIds: readonly string[],
): Promise<StandingRow> {
  const row = await lockStanding(desk, id);
  if (row.state !== 'proposed') {
    throw refuse.state(row.state, 'Its examples are what the person saw when giving it.', 'standing.propose');
  }
  const known = await checkScope(desk, scopeInputOf(row));
  return desk.trx
    .updateTable('standing_approvals')
    .set({ examples: json(await examplesOf(desk, known, versionIds)) })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow();
}

/** Nothing can leave from it now: a person would give a yes for something that is stopped. */
async function checkFrom(desk: Desk, row: StandingRow): Promise<void> {
  if (row.account_id !== null) {
    const account = await desk.trx
      .selectFrom('accounts')
      .select(['standing', 'paused_at'])
      .where('org_id', '=', desk.orgId)
      .where('id', '=', row.account_id)
      .executeTakeFirst();
    if (account === undefined) throw refuse.notFound('account');
    if (account.paused_at !== null) {
      throw refuse.state('paused', 'The account is paused.', 'account.resume');
    }
    if (account.standing === 'limited' || account.standing === 'restricted') {
      throw refuse.state(account.standing, 'The account still has its warning.', 'account.standing_report');
    }
  }
  if (row.mailbox_id !== null) {
    const mailbox = await desk.trx
      .selectFrom('mailboxes')
      .select('state')
      .where('org_id', '=', desk.orgId)
      .where('id', '=', row.mailbox_id)
      .executeTakeFirst();
    if (mailbox === undefined) throw refuse.notFound('mailbox');
    if (!sendingStates.includes(mailbox.state)) {
      throw refuse.state(
        mailbox.state.replaceAll('_', ' '),
        'The mailbox is not sending.',
        'outreach.mailbox_resume',
      );
    }
  }
}

const wrongState = (row: StandingRow, text: string, operation: string) =>
  refuse.state(row.state, text, operation);

const recheck = (desk: Desk, id: string) =>
  desk.call.enqueue({
    kind: 'release.recheck',
    payload: { standing_approval_id: id },
    key: `release.recheck:${id}`,
  });

/**
 * A person gives it, under their own session, with the fingerprint that the page showed. From then on the
 * items inside its scope leave by themselves, and the requests that wait inside it are looked at again.
 */
export async function giveStanding(
  desk: Desk,
  yes: { readonly id: string; readonly fingerprint: string; readonly ends_at?: Date },
): Promise<StandingRow> {
  const person = signedIn(desk, 'StandingApprovalDetail');
  const row = await lockStanding(desk, yes.id);
  if (row.state !== 'proposed') {
    throw wrongState(row, 'Only a proposed one can be given. Propose the scope again.', 'standing.propose');
  }
  if (!showsHash(yes.fingerprint, row.fingerprint)) {
    throw new ChangedApprovalError(
      row.id,
      'The page showed another fingerprint. Open it again.',
      'standing.get',
    );
  }
  const known = await checkScope(desk, scopeInputOf(row));
  if (known.fingerprint !== row.fingerprint) {
    throw new ChangedApprovalError(
      row.id,
      'What is stored is not the scope that was proposed.',
      'standing.propose',
    );
  }
  await checkApprover(desk, person, row);
  const endsAt = yes.ends_at ?? row.ends_at;
  checkTerms(desk, known, {
    caps: row.caps as Caps,
    budget_cents: Number(row.budget_cents),
    ends_at: endsAt,
    hold_minutes: row.hold_minutes,
  });
  await checkFrom(desk, row);
  const examples = await examplesNow(desk, row);
  // A newer yes for the same scope takes the place of the earlier one.
  const live = await desk.trx
    .selectFrom('standing_approvals')
    .select('id')
    .where('org_id', '=', desk.orgId)
    .where('fingerprint', '=', row.fingerprint)
    .where('state', 'in', ['active', 'paused'])
    .execute();
  for (const { id } of live) {
    await endItself(desk, id, { reason: 'A newer one took its scope', replaced_by_id: row.id });
  }
  const { row: given } = await desk.transition({
    table: 'standing_approvals',
    id: row.id,
    from: ['proposed'],
    to: 'active',
    set: {
      given_by: person.id,
      given_at: desk.now,
      given_session_id: person.sessionId,
      starts_at: desk.now,
      ends_at: endsAt,
      examples: json(examples),
    },
  });
  await recheck(desk, row.id);
  return given as unknown as StandingRow;
}

/** The three examples with their checks as they stand at the yes. Each has to pass now. */
async function examplesNow(desk: Desk, row: StandingRow): Promise<JsonObject[]> {
  const held = row.examples as { draft_version_id?: string }[];
  if (held.length !== standingLimits.examples) {
    throw refuse.state(
      'proposed',
      `It has ${held.length} of its ${standingLimits.examples} example drafts. It can be given once all are made.`,
      'standing.get',
    );
  }
  const examples: JsonObject[] = [];
  for (const example of held as JsonObject[]) {
    const versionId = String(example.draft_version_id);
    const checks = await readChecks(desk.trx, desk.orgId, versionId);
    const flagged = checks.find(({ stands }) => stands !== 'pass');
    if (!allPass(checks) && flagged !== undefined) {
      throw refuse.guardrail(
        flagged.check,
        'One of its example drafts no longer passes its checks. Give it once a new example is made.',
        { operation: 'standing.get', screen: 'StandingApprovalDetail' },
      );
    }
    examples.push({ ...example, checks: checks.map(({ check, stands }) => ({ check, stands })) });
  }
  return examples;
}

export async function declineStanding(
  desk: Desk,
  no: { readonly id: string; readonly reason: string },
): Promise<StandingRow> {
  const person = signedIn(desk, 'StandingApprovalDetail');
  const reason = no.reason.trim();
  if (reason === '') throw refuse.invalid('reason', 'Say why.');
  const row = await lockStanding(desk, no.id);
  if (row.state !== 'proposed') {
    throw wrongState(row, 'Only a proposed one can be declined.', 'standing.end');
  }
  await checkApprover(desk, person, row);
  const { row: declined } = await desk.transition({
    table: 'standing_approvals',
    id: row.id,
    from: ['proposed'],
    to: 'declined',
    set: { decline_reason: reason, declined_at: desk.now, declined_by: person.id },
  });
  return declined as unknown as StandingRow;
}

export interface Tighter {
  readonly caps?: Caps;
  readonly budget_cents?: number;
  readonly ends_at?: Date;
  readonly hold_minutes?: number;
}

export interface TermsHeld {
  readonly caps: Caps;
  readonly budget_cents: number;
  readonly ends_at: Date;
  readonly hold_minutes: number;
}

/**
 * The terms after a change that can only make them stricter: each value is the stricter of the two, so the
 * result can never let out more than the terms before. `looser` names the values that asked for more.
 */
export function tightened(held: TermsHeld, change: Tighter): { terms: TermsHeld; looser: string[] } {
  const looser: string[] = [];
  const lower = (name: string, now: number | undefined, asked: number | undefined): number | undefined => {
    if (asked === undefined) return now;
    if (now !== undefined && asked > now) looser.push(name);
    return now === undefined ? asked : Math.min(now, asked);
  };
  const perDay = lower('caps.per_day', held.caps.per_day, change.caps?.per_day);
  const perWeek = lower('caps.per_week', held.caps.per_week, change.caps?.per_week);
  const budget = lower('budget_cents', held.budget_cents, change.budget_cents) ?? held.budget_cents;
  const ends = lower('ends_at', held.ends_at.getTime(), change.ends_at?.getTime()) ?? held.ends_at.getTime();
  const hold = change.hold_minutes ?? held.hold_minutes;
  if (hold < held.hold_minutes) looser.push('hold_minutes');
  return {
    terms: {
      caps: {
        ...(perDay === undefined ? {} : { per_day: perDay }),
        ...(perWeek === undefined ? {} : { per_week: perWeek }),
      },
      budget_cents: budget,
      ends_at: new Date(ends),
      hold_minutes: Math.max(hold, held.hold_minutes),
    },
    looser,
  };
}

/** Makes it stricter: lower caps, a lower budget, an earlier end, a longer hold. An agent may do it too. */
export async function tightenStanding(
  desk: Desk,
  change: Tighter & { readonly id: string },
): Promise<StandingRow> {
  const row = await lockStanding(desk, change.id);
  if (row.state === 'ended' || row.state === 'declined') {
    throw wrongState(row, 'It is over. Propose the scope again.', 'standing.propose');
  }
  const held: TermsHeld = {
    caps: row.caps as Caps,
    budget_cents: Number(row.budget_cents),
    ends_at: row.ends_at,
    hold_minutes: row.hold_minutes,
  };
  for (const [field, value] of [
    ['caps.per_day', change.caps?.per_day],
    ['caps.per_week', change.caps?.per_week],
  ] as const) {
    if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
      throw refuse.invalid(field, 'A whole number from 1. To stop it, pause it.');
    }
  }
  if (
    change.budget_cents !== undefined &&
    (!Number.isSafeInteger(change.budget_cents) || change.budget_cents < 0)
  ) {
    throw refuse.invalid('budget_cents', 'Whole cents, from 0.');
  }
  if (change.hold_minutes !== undefined && !Number.isInteger(change.hold_minutes)) {
    throw refuse.invalid('hold_minutes', 'Whole minutes.');
  }
  const { terms, looser } = tightened(held, change);
  const [first] = looser;
  if (first !== undefined) {
    throw refuse.invalid(
      first,
      'It can only become stricter. For more than this, propose it anew, and a person gives it.',
    );
  }
  if (terms.ends_at <= desk.now) {
    throw refuse.invalid('ends_at', 'A date ahead. To stop it now, end it.');
  }
  const { row: strict } = await desk.transition({
    table: 'standing_approvals',
    id: row.id,
    from: [row.state],
    to: row.state,
    set: {
      caps: json(capsOf(terms.caps)),
      budget_cents: terms.budget_cents,
      ends_at: terms.ends_at,
      hold_minutes: terms.hold_minutes,
      tightened_at: desk.now,
      tightened_by: byWhom(desk).by,
      tightened_via_login_id: byWhom(desk).via,
    },
  });
  const now = strict as unknown as StandingRow;
  if (terms.ends_at < held.ends_at) await stopPastEnd(desk, now.id, terms.ends_at);
  if (now.state === 'active' && budgetSpent(now)) {
    await tripIt(desk, now.id, 'budget', { kind: 'standing_approval', id: now.id });
    return lockStanding(desk, now.id);
  }
  return now;
}

/** A member or an agent pauses it. Its items that have not left are cancelled. */
export async function pauseStanding(
  desk: Desk,
  stop: { readonly id: string; readonly reason?: string },
): Promise<StandingRow> {
  const row = await lockStanding(desk, stop.id);
  if (row.state !== 'active') {
    throw wrongState(
      row,
      'Only an active one can be paused.',
      row.state === 'paused' ? 'standing.end' : 'standing.get',
    );
  }
  const reason = stop.reason?.trim() || 'Paused by hand';
  const { by, via } = byWhom(desk);
  const { row: paused } = await desk.transition({
    table: 'standing_approvals',
    id: row.id,
    from: ['active'],
    to: 'paused',
    set: { paused_at: desk.now, paused_by: by, paused_via_login_id: via, pause_reason: reason, trip: null },
    params: { trip: null, reason },
  });
  await stopUnsent(desk, row.id, `Its standing approval was paused: ${reason}`);
  return paused as unknown as StandingRow;
}

export async function endStanding(
  desk: Desk,
  stop: { readonly id: string; readonly reason?: string },
): Promise<StandingRow> {
  const row = await lockStanding(desk, stop.id);
  if (row.state !== 'active' && row.state !== 'paused') {
    throw wrongState(row, 'Only an active or a paused one can be ended.', 'standing.get');
  }
  const reason = stop.reason?.trim() || 'Ended by hand';
  const { by, via } = byWhom(desk);
  const { row: ended } = await desk.transition({
    table: 'standing_approvals',
    id: row.id,
    from: ['active', 'paused'],
    to: 'ended',
    set: { end_reason: reason, ended_at: desk.now, ended_by: by, ended_via_login_id: via },
    params: { reason },
  });
  await stopUnsent(desk, row.id, `Its standing approval ended: ${reason}`);
  return ended as unknown as StandingRow;
}

/** A person resumes it, once the cause of its trip is gone. */
export async function resumeStanding(desk: Desk, id: string): Promise<StandingRow> {
  const person = signedIn(desk, 'StandingApprovalDetail');
  const row = await lockStanding(desk, id);
  if (row.state !== 'paused') throw wrongState(row, 'Only a paused one can be resumed.', 'standing.get');
  await checkApprover(desk, person, row);
  if (row.ends_at <= desk.now) throw refuse.expired('Its end has passed. Propose the scope again.');
  if (budgetSpent(row)) {
    throw refuse.budget('Its budget is spent. Renew it, or propose it with another budget.', {
      operation: 'standing.renew',
      screen: 'StandingApprovalDetail',
    });
  }
  if (hasUnreadRuleChange(row)) {
    throw refuse.state('paused', 'The rule of its place changed. Read the change first.', 'venue.get');
  }
  await checkFrom(desk, row);
  const known = await checkScope(desk, scopeInputOf(row));
  checkTerms(desk, known, {
    caps: row.caps as Caps,
    budget_cents: Number(row.budget_cents),
    ends_at: row.ends_at,
    hold_minutes: row.hold_minutes,
  });
  const { row: active } = await desk.transition({
    table: 'standing_approvals',
    id: row.id,
    from: ['paused'],
    to: 'active',
    set: {
      paused_at: null,
      paused_by: null,
      paused_via_login_id: null,
      pause_reason: null,
      trip: null,
      trip_record_kind: null,
      trip_record_id: null,
      resumed_at: desk.now,
      resumed_by: person.id,
      miss_streak: 0,
    },
  });
  await recheck(desk, row.id);
  return active as unknown as StandingRow;
}

/**
 * A person renews it: the same scope, a new end, and a new period for its budget. A paused one stays paused.
 */
export async function renewStanding(
  desk: Desk,
  renewal: { readonly id: string; readonly ends_at?: Date },
): Promise<StandingRow> {
  const person = signedIn(desk, 'StandingApprovalDetail');
  const row = await lockStanding(desk, renewal.id);
  if (row.state !== 'active' && row.state !== 'paused') {
    throw wrongState(row, 'It is over. Propose the scope again.', 'standing.propose');
  }
  if (row.ends_at <= desk.now) {
    throw refuse.expired('Its end has passed. Propose the scope again.');
  }
  await checkApprover(desk, person, row);
  await checkFrom(desk, row);
  const known = await checkScope(desk, scopeInputOf(row));
  const endsAt = renewal.ends_at ?? addDays(desk.now, standingLimits.default_days);
  checkTerms(desk, known, {
    caps: row.caps as Caps,
    budget_cents: Number(row.budget_cents),
    ends_at: endsAt,
    hold_minutes: row.hold_minutes,
  });
  const { row: renewed } = await desk.transition({
    table: 'standing_approvals',
    id: row.id,
    from: [row.state],
    to: row.state,
    set: {
      ends_at: endsAt,
      renewed_at: desk.now,
      renewed_by: person.id,
      ending_soon_at: null,
      spent_cents: 0,
      spent_part_micros: 0,
    },
  });
  if (endsAt < row.ends_at) await stopPastEnd(desk, row.id, endsAt);
  return renewed as unknown as StandingRow;
}

/** A person read the changed rule of its place for this standing approval. Until then an unread rule change blocks resume. */
export async function markRuleRead(desk: Desk, standingId: string): Promise<string[]> {
  const person = signedIn(desk, 'StandingApprovalDetail');
  const row = await desk.trx
    .selectFrom('standing_approvals')
    .select(['id', 'state', 'trip', 'pause_reason', 'rule_read_at'])
    .where('org_id', '=', desk.orgId)
    .where('id', '=', standingId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined || !hasUnreadRuleChange(row)) return [];
  const rows = await desk.trx
    .updateTable('standing_approvals')
    .set({ rule_read_at: desk.now, rule_read_by: person.id })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', standingId)
    .where('state', '=', 'paused')
    .returning('id')
    .execute();
  return rows.map(({ id }) => id);
}
