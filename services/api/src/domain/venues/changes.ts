/** The queue of the rulebook: an edit is proposed, accepted or refused. Chapter 16 section 12, chapter 21 section 21. */
import { agentType } from '@superseo/api-contract/manifest/agents';
import { refuse } from '@superseo/api-contract/ops';
import type { VenueEdit } from '@superseo/api-contract/ops/admin/venue';
import { type JsonObject, json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { namedBy } from '../../pipeline/who.ts';
import { findChange } from './admin.ts';
import { columnsBefore, columnsOf, comparedWith, newPlaceOf } from './columns.ts';
import { changedFields, type Entry, findEntry, isSame, type Verification, venueDiffShape } from './entry.ts';
import { isSamePlace } from './requests.ts';

/** What a check costs at most: the budget of the Researcher's run (chapter 15 section 3). */
export const checkCostMost = (): number => agentType('researcher').budget.budget_micros;

const placeAt = (ctx: ReadContext, network: string, community: string | null): Promise<Entry | undefined> =>
  ctx.trx
    .selectFrom('venues')
    .selectAll()
    .where('network', '=', network)
    .where('community', community === null ? 'is' : '=', community)
    .executeTakeFirst();

/* ------------------------------------------------------------------------------------------- proposing */

export interface Proposed {
  readonly venue_id?: string | undefined;
  readonly network?: string | undefined;
  readonly community?: string | undefined;
  readonly entry: VenueEdit;
  readonly is_stricter: boolean;
}

/** What the edit changes, in the shape of `venue_verifications.diff`. */
async function diffOf(ctx: ReadContext, asked: Proposed) {
  const given = Object.fromEntries(Object.entries(asked.entry).filter(([, value]) => value !== undefined));
  if (asked.venue_id === undefined) {
    const network = asked.network ?? '';
    const community = asked.community ?? null;
    const known = await placeAt(ctx, network, community);
    if (known !== undefined)
      throw refuse.state(
        'in the rulebook',
        `${known.name} has an entry. Propose the edit with venue_id ${known.id}.`,
        'venue.propose',
      );
    if (community !== null && (await placeAt(ctx, network, null)) === undefined)
      throw refuse.invalid('network', `The rulebook has no entry for ${network} itself. Add that one first.`);
    return {
      entry: null,
      before: {},
      after: { network, community, ...given },
      result: 'new_entry' as const,
    };
  }
  const entry = await findEntry(ctx, asked.venue_id);
  const held = entry as unknown as Record<string, unknown>;
  const fields = Object.keys(given).filter((field) => !isSame(held[field] ?? null, given[field] ?? null));
  if (fields.length === 0) throw refuse.invalid('entry', 'The entry says this already.');
  const pick = (from: Record<string, unknown>) =>
    Object.fromEntries(fields.map((field) => [field, from[field] ?? null]));
  const after = pick(given);
  return {
    entry,
    before: pick(held),
    after,
    result: asked.is_stricter ? ('tightened' as const) : comparedWith(entry, after),
  };
}

/** The proposal, or the one that waits already with the same edit. */
export async function propose(ctx: WriteContext, asked: Proposed): Promise<Verification> {
  const { entry, before, after, result } = await diffOf(ctx, asked);
  const waiting = await ctx.trx
    .selectFrom('venue_verifications')
    .selectAll()
    .where('venue_id', entry === null ? 'is' : '=', entry?.id ?? null)
    .where('diff', 'is not', null)
    .where('decision', 'is', null)
    .orderBy('created_at')
    .execute();
  const same = waiting.find(({ diff }) => isSame(venueDiffShape.parse(diff).after, after));
  if (same !== undefined) {
    // Whoever proposes it again can know what the comparison cannot: that the edit is stricter. Decided as a
    // looser one, it would leave the standing approvals for the place running (16 section 12).
    if (same.result === 'tightened' || result !== 'tightened') {
      ctx.unchanged();
      return same;
    }
    const row = await ctx.trx
      .updateTable('venue_verifications')
      .set({ result })
      .where('id', '=', same.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    ctx.record({ kind: 'venue_verification', id: row.id, name: entry?.name ?? '' });
    ctx.audit({ details: { venue_id: entry?.id ?? null, fields: Object.keys(after), result } });
    return row;
  }
  const row = await ctx.trx
    .insertInto('venue_verifications')
    .values({
      venue_id: entry?.id ?? null,
      trigger: 'admin',
      result,
      diff: json({ before, after } as JsonObject),
      proposed_by: ctx.who.identity_id,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  ctx.record({ kind: 'venue_verification', id: row.id, name: entry?.name ?? asked.entry.name ?? '' });
  ctx.audit({ details: { venue_id: entry?.id ?? null, fields: Object.keys(after), result } });
  return row;
}

/* -------------------------------------------------------------------------------------------- deciding */

interface Waiting {
  readonly row: Verification;
  readonly entry: Entry | null;
  readonly name: string;
  readonly before: Readonly<Record<string, unknown>>;
  readonly after: Readonly<Record<string, unknown>>;
  readonly is_provisional: boolean;
}

/** The change, while it waits for a decision. */
export async function waitingChange(ctx: ReadContext, id: string, lock = false): Promise<Waiting> {
  const row = await findChange(ctx, id, lock);
  if (row.diff === null)
    throw refuse.state(row.result.replaceAll('_', ' '), 'This check proposed no change.', 'venue.get');
  if (row.decision !== null)
    throw refuse.state(row.decision, 'Somebody decided about this change already.', 'venue.get');
  const { before, after } = venueDiffShape.parse(row.diff);
  // A place that was asked for as new may have come in since, as one that nobody verified.
  const { network, community } = after;
  const entry =
    row.venue_id !== null
      ? await findEntry(ctx, row.venue_id)
      : ((await placeAt(
          ctx,
          typeof network === 'string' ? network : '',
          typeof community === 'string' ? community : null,
        )) ?? null);
  return {
    row,
    entry,
    name: entry?.name ?? String(after.name ?? 'A new place'),
    before,
    after,
    is_provisional: row.applied_provisionally,
  };
}

const plain = (field: string): string => field.replaceAll('_', ' ');

/** An edit was made of the entry as it stood. Where that moved on, accepting it would undo what came between. */
export function assertCurrent({ row, entry, before, after, is_provisional }: Waiting): void {
  if (entry === null || row.venue_id === null || is_provisional) return;
  const held = entry as unknown as Record<string, unknown>;
  const moved = Object.keys(after).filter(
    (field) =>
      !isSame(held[field] ?? null, before[field] ?? null) && !isSame(held[field] ?? null, after[field]),
  );
  if (moved.length > 0)
    throw refuse.state(
      'out of date',
      `The entry changed since then: ${moved.map(plain).join(', ')}. Reject this change and propose it again.`,
      'venue.change_reject',
    );
}

const said = (value: unknown): string =>
  value === null || value === undefined
    ? 'nothing'
    : typeof value === 'string'
      ? `"${value}"`
      : JSON.stringify(value);

/** What accepting the change does, for the dialog that asks. */
export function sayApprove(waiting: Waiting): string {
  assertCurrent(waiting);
  const { row, entry, name, is_provisional } = waiting;
  const isStricter = row.result === 'tightened';
  if (entry === null) newPlaceOf(waiting.after);
  else if (row.venue_id !== null) columnsOf(waiting.after);
  if (row.venue_id === null)
    return `${name} joins the rulebook as this change describes it, for every organization.`;
  const fields = changedFields(row.diff).map(
    ({ field, before, after }) => `${plain(field)} from ${said(before)} to ${said(after)}`,
  );
  return [
    `The entry of ${name} changes for every organization: ${fields.join('; ')}.`,
    is_provisional ? 'It holds already as provisional, and stays.' : null,
    'Waiting drafts for that place are checked again.',
    isStricter && !is_provisional
      ? 'It is stricter, so each standing approval for that place pauses until a person there has read it.'
      : null,
  ]
    .filter((part) => part !== null)
    .join(' ');
}

/** An event of an entry is written once for the platform, by the call, and once in each organization with a tie. */
async function tellTied(
  ctx: WriteContext,
  venueId: string,
  event: 'venue.verified' | 'venue.changed',
  was: string,
  became: string,
): Promise<void> {
  await sql`select app.tell_tied_of_venue(${venueId}, ${event}, ${was}, ${became})`.execute(ctx.trx);
}

/** A review closed, so an entry that was due or not verified is verified (chapter 21 section 21). */
async function verify(ctx: WriteContext, entry: Entry): Promise<void> {
  if (entry.verify_state === 'verified') return;
  await ctx.transition({
    table: 'venues',
    id: entry.id,
    to: 'verified',
    event: 'venue.verified',
    set: { due_at: null },
  });
  await tellTied(ctx, entry.id, 'venue.verified', entry.verify_state, 'verified');
}

/**
 * The requests that a decision answers. An edit that nobody read a page for answers no report by itself. Where the
 * person who decides writes an answer, it is for whoever reported the entry, whatever the check came from.
 */
async function askedAbout(
  ctx: ReadContext,
  { row, entry, after }: Waiting,
  isAnswered: boolean,
): Promise<string[]> {
  const isRead = row.trigger === 'report' || (row.pages_read as unknown[]).length > 0;
  if (row.venue_id !== null && !isRead && !isAnswered) return [];
  const { name, url } = after;
  const rows = await ctx.trx
    .selectFrom('venue_requests')
    .select('id')
    .where('state', '=', 'asked')
    .where((eb) =>
      row.venue_id === null
        ? eb.and([
            eb('kind', '=', 'add'),
            isSamePlace({ name: String(name ?? ''), url: typeof url === 'string' ? url : null }),
          ])
        : eb.and([
            eb('kind', '=', 'report'),
            eb('venue_id', '=', entry?.id ?? null),
            // A report that came in after the page was read is not answered by what was read before it. Words that
            // a person writes now are for every report that is open now.
            ...(isAnswered ? [] : [eb('created_at', '<=', row.created_at)]),
          ]),
    )
    .execute();
  return rows.map(({ id }) => id);
}

async function answer(
  ctx: WriteContext,
  ids: readonly string[],
  venueId: string | null,
  words: string,
): Promise<number> {
  if (ids.length === 0) return 0;
  // Each organization that is answered reads in its own access log who did it (24 section 12, D48).
  const { login_id, person_name, client_name } = namedBy(ctx.caller);
  const { rows } = await sql<{ answered: number }>`
    select app.answer_venue_requests_by(${[...ids]}::uuid[], ${venueId}::uuid, ${words}, ${ctx.operation},
      ${login_id}::uuid, ${person_name}, ${client_name}) as answered`.execute(ctx.trx);
  return rows[0]?.answered ?? 0;
}

/** Closes the change, and says since when what still waits holds as provisional. */
async function close(
  ctx: WriteContext,
  { row }: Waiting,
  venueId: string | null,
  decision: 'approved' | 'rejected',
  set: { readonly note: string | null; readonly applied_at?: Date },
): Promise<void> {
  const { note, ...rest } = set;
  await ctx.trx
    .updateTable('venue_verifications')
    .set({
      ...rest,
      venue_id: venueId,
      decision,
      decided_by: ctx.who.identity_id,
      decided_at: ctx.now,
      decision_note: note,
    })
    .where('id', '=', row.id)
    .execute();
  if (venueId !== null)
    await sql`update venues set provisional_since = (select min(v.applied_at) from venue_verifications v
      where v.venue_id = venues.id and v.applied_provisionally and v.decision is null)
      where id = ${venueId}`.execute(ctx.trx);
}

/** What the change means in each organization is a job's work: it goes over all of them. */
const carry = (ctx: WriteContext, changeId: string) =>
  ctx.enqueue({
    kind: 'venue.apply_change',
    payload: { venue_verification_id: changeId, stage: 'decided' },
    key: `venue.apply_change:${changeId}:decided`,
  });

export interface Decided {
  readonly venue_id: string | null;
  readonly requests_answered: number;
  readonly was_undone: boolean;
}

export async function approveChange(
  ctx: WriteContext,
  id: string,
  given: { readonly note?: string | undefined; readonly answer?: string | undefined },
): Promise<Decided> {
  const waiting = await waitingChange(ctx, id, true);
  assertCurrent(waiting);
  const { row, name, is_provisional } = waiting;
  let { entry } = waiting;
  const isKnown = entry !== null;
  const version = sql<number>`version + 1`;
  if (entry === null) {
    const { columns, ...place } = newPlaceOf(waiting.after);
    entry = await ctx.trx
      .insertInto('venues')
      .values({ ...columns, ...place })
      .returningAll()
      .executeTakeFirstOrThrow();
  } else if (!is_provisional) {
    const { network: _network, community: _community, ...after } = waiting.after;
    await ctx.trx
      .updateTable('venues')
      .set({ ...columnsOf(after), version })
      .where('id', '=', entry.id)
      .execute();
  }
  const was = entry.verify_state;
  const changed = {
    name: 'venue.changed',
    record: { kind: 'venue', id: entry.id },
    state_before: was,
    state_after: 'verified',
  } as const;
  await ctx.emit(changed);
  await tellTied(ctx, entry.id, 'venue.changed', was, 'verified');
  await verify(ctx, entry);
  const requests = await askedAbout(ctx, waiting, given.answer !== undefined);
  await close(ctx, waiting, entry.id, 'approved', {
    note: given.note ?? null,
    applied_at: row.applied_at ?? ctx.now,
  });
  const words =
    given.answer ??
    (row.venue_id === null
      ? `${name} is in the rulebook now.`
      : `We read the rules of ${name} again and changed its entry.`);
  const requests_answered = await answer(ctx, requests, entry.id, words);
  if (isKnown) await carry(ctx, row.id);
  ctx.record({ kind: 'venue', id: entry.id, name });
  ctx.audit({
    ...(given.note === undefined ? {} : { reason: given.note }),
    details: { change_id: row.id, fields: Object.keys(waiting.after), requests_answered },
  });
  return { venue_id: entry.id, requests_answered, was_undone: false };
}

export async function rejectChange(
  ctx: WriteContext,
  id: string,
  given: { readonly reason: string; readonly answer?: string | undefined },
): Promise<Decided> {
  const waiting = await waitingChange(ctx, id, true);
  const { row, name, before, after, is_provisional } = waiting;
  const entry = row.venue_id === null ? null : waiting.entry;
  let was_undone = false;
  if (entry !== null && is_provisional) {
    const held = entry as unknown as Record<string, unknown>;
    // What was changed again since then is a later decision, and stays.
    const back = Object.keys(after).filter((field) => isSame(held[field] ?? null, after[field] ?? null));
    if (back.length > 0) {
      const values = columnsBefore(Object.fromEntries(back.map((field) => [field, before[field] ?? null])));
      await ctx.trx
        .updateTable('venues')
        .set({ ...values, version: sql<number>`version + 1` })
        .where('id', '=', entry.id)
        .execute();
      was_undone = true;
    }
  }
  const isRead = row.trigger !== 'admin';
  // Refusing an edit that a person wrote says nothing about the place: nobody read its rules for it.
  if (entry !== null && isRead) await verify(ctx, entry);
  const isAnswered = given.answer !== undefined;
  const requests = row.venue_id === null && !isAnswered ? [] : await askedAbout(ctx, waiting, isAnswered);
  await close(ctx, waiting, entry?.id ?? null, 'rejected', { note: given.reason });
  const requests_answered = await answer(
    ctx,
    requests,
    entry?.id ?? null,
    given.answer ?? `We read the rules of ${name} again, and its entry stands as it was.`,
  );
  if (was_undone) await carry(ctx, row.id);
  ctx.record(
    entry === null ? { kind: 'venue_verification', id: row.id, name } : { kind: 'venue', id: entry.id, name },
  );
  ctx.audit({ reason: given.reason, details: { change_id: row.id, was_undone, requests_answered } });
  return { venue_id: entry?.id ?? null, requests_answered, was_undone };
}
