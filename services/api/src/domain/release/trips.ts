/** The eight trips: which standing approvals each one pauses. Chapter 28 section 2.4. */
import type { RecordRef, ReleaseItem, StandingTripKey } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import { type ApproverRule, giverGone } from './approvers.ts';
import type { Act, Desk } from './desk.ts';
import { readFacts } from './facts.ts';
import { isInside, neverInside } from './inside.ts';
import { storedItem } from './rows.ts';
import { countOneMiss, noteRuleChange, pauseItself, tripIt } from './standing-stop.ts';

const ids = (rows: readonly { id: string | null }[]): string[] => [
  ...new Set(rows.flatMap(({ id }) => (id === null ? [] : [id]))),
];

/** The standing approvals that released what a record belongs to. */
async function releasedBy(desk: Desk, trip: StandingTripKey, { kind, id }: RecordRef): Promise<string[]> {
  const { trx, orgId } = desk;
  const approvals: Readonly<Record<string, () => Promise<{ id: string | null }[]>>> = {
    approval: async () => [{ id }],
    placement: () =>
      trx
        .selectFrom('placements')
        .select('approval_id as id')
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute(),
    // A reply under a placement is an opportunity of the origin `reply` (13 section 5.10).
    opportunity: () =>
      trx
        .selectFrom('opportunities as reply')
        .innerJoin('placements as placed', (join) =>
          join.onRef('placed.id', '=', 'reply.placement_id').onRef('placed.org_id', '=', 'reply.org_id'),
        )
        .select('placed.approval_id as id')
        .where('reply.org_id', '=', orgId)
        .where('reply.id', '=', id)
        .execute(),
    store_review: () =>
      trx
        .selectFrom('store_reviews as review')
        .innerJoin('placements as placed', (join) =>
          join.onRef('placed.id', '=', 'review.placement_id').onRef('placed.org_id', '=', 'review.org_id'),
        )
        .select('placed.approval_id as id')
        .where('review.org_id', '=', orgId)
        .where('review.id', '=', id)
        .execute(),
    mail_message: async () => {
      const message = await trx
        .selectFrom('mail_messages')
        .select('thread_id')
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirst();
      return message === undefined ? [] : ofThread(desk, message.thread_id);
    },
    mail_thread: () => ofThread(desk, id),
    sequence: () =>
      trx
        .selectFrom('sequences')
        .select('approval_id as id')
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute(),
  };
  const read = approvals[kind];
  if (read === undefined) throw new Error(`The trip ${trip} knows no record of the kind ${kind}`);
  const found = ids(await read());
  if (found.length === 0) return [];
  const rows = await trx
    .selectFrom('approvals')
    .select('standing_approval_id as id')
    .where('org_id', '=', orgId)
    .where('id', 'in', found)
    .execute();
  return ids(rows);
}

/** The yes of the sequence that a thread began with, and of every answer that went into it. */
async function ofThread(desk: Desk, threadId: string): Promise<{ id: string | null }[]> {
  const { trx, orgId } = desk;
  const begun = await trx
    .selectFrom('mail_threads as thread')
    .leftJoin('sequences as sequence', (join) =>
      join.onRef('sequence.id', '=', 'thread.sequence_id').onRef('sequence.org_id', '=', 'thread.org_id'),
    )
    .select(['thread.approval_id', 'sequence.approval_id as of_sequence'])
    .where('thread.org_id', '=', orgId)
    .where('thread.id', '=', threadId)
    .execute();
  const answers = await trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', orgId)
    .where('record_kind', '=', 'mail_thread')
    .where('record_id', '=', threadId)
    .where('state', 'in', ['approved', 'used'])
    .execute();
  return [...begun.flatMap((row) => [{ id: row.approval_id }, { id: row.of_sequence }]), ...answers];
}

export interface StandingOnFact {
  readonly fact_id: string;
  readonly id: string;
  readonly state: 'active' | 'paused';
}

/** Those whose released, held or example drafts rest on one of these facts, the active and the paused ones. */
export async function standingOnFacts(desk: Desk, factIds: readonly string[]): Promise<StandingOnFact[]> {
  if (factIds.length === 0) return [];
  const { rows } = await sql<StandingOnFact>`
    select f.id as fact_id, s.id, s.state
    from unnest(${[...factIds]}::uuid[]) as f(id)
    cross join lateral (select jsonb_build_array(jsonb_build_object('fact_id', f.id)) as cited) holds
    join standing_approvals s on s.org_id = ${desk.orgId} and s.state in ('active', 'paused')
    where exists (select from approvals a
        join draft_versions v on v.org_id = a.org_id and v.id = a.draft_version_id
        where a.org_id = s.org_id and (a.standing_approval_id = s.id or a.held_under_id = s.id)
          and (v.facts_used @> holds.cited or v.author_kind <> 'platform_agent'))
      or exists (select from jsonb_array_elements(s.examples) e
        join draft_versions v on v.org_id = s.org_id and v.id = (e->>'draft_version_id')::uuid
        where v.facts_used @> holds.cited or v.author_kind <> 'platform_agent')
    order by s.created_at, s.id`.execute(desk.trx);
  return rows;
}

async function restingOn(desk: Desk, factId: string): Promise<string[]> {
  const found = await standingOnFacts(desk, [factId]);
  return ids(found.filter(({ state }) => state === 'active'));
}

/** Those of a place, also the paused ones: they may not be resumed before the change was read. An entry of a whole network is also the rule of its communities. */
async function ruledBy(desk: Desk, venueId: string): Promise<string[]> {
  const { rows } = await sql<{ id: string }>`
    select s.id from standing_approvals s
    join venues changed on changed.id = ${venueId}
    left join venues place on place.id = s.venue_id
    where s.org_id = ${desk.orgId} and s.state in ('active', 'paused') and (
      s.venue_id = changed.id
      or (changed.is_network and place.network = changed.network)
      or (s.kind = 'directory_form' and changed.directory_kind is not null
        and s.scope->>'directory_kind' = changed.directory_kind))`.execute(desk.trx);
  return ids(rows);
}

const from = async (desk: Desk, column: 'account_id' | 'mailbox_id', id: string): Promise<string[]> =>
  ids(
    await desk.trx
      .selectFrom('standing_approvals')
      .select('id')
      .where('org_id', '=', desk.orgId)
      .where('state', '=', 'active')
      .where(column, '=', id)
      .execute(),
  );

const needs = (record: RecordRef, kind: string, trip: StandingTripKey): string => {
  if (record.kind !== kind) throw new Error(`The trip ${trip} is about a ${kind} and not a ${record.kind}`);
  return record.id;
};

function heldBy(desk: Desk, trip: StandingTripKey, record: RecordRef): Promise<string[]> {
  switch (trip) {
    case 'removed':
      needs(record, 'placement', trip);
      return releasedBy(desk, trip, record);
    case 'complaint':
      return releasedBy(desk, trip, record);
    case 'account_warning':
      return from(desk, 'account_id', needs(record, 'account', trip));
    case 'mail_health':
      return from(desk, 'mailbox_id', needs(record, 'mailbox', trip));
    case 'fact_changed':
      return restingOn(desk, needs(record, 'fact', trip));
    case 'rule_changed':
      return ruledBy(desk, needs(record, 'venue', trip));
    case 'sent_back':
    case 'budget':
      return Promise.resolve([needs(record, 'standing_approval', trip)]);
  }
}

/** Pauses each active standing approval that the trip holds for. Answers the ids of those it paused. */
export async function tripStanding(
  desk: Desk,
  trip: StandingTripKey,
  record: RecordRef,
): Promise<{ paused: string[] }> {
  const paused: string[] = [];
  for (const id of await heldBy(desk, trip, record)) {
    if (await tripIt(desk, id, trip, record)) paused.push(id);
    else if (trip === 'rule_changed') await noteRuleChange(desk, id, record);
  }
  return { paused };
}

/**
 * For `draft.flagged`: a miss for each active standing approval that the item is inside. The release step refuses an
 * item whose check failed without a trace, so `releases/misses.ts` finds the item of the draft and calls this.
 */
export async function countMiss(desk: Act, item: ReleaseItem): Promise<string[]> {
  const about = storedItem(item);
  const facts = await readFacts(desk.trx, desk.orgId, about);
  if (about.standing_kind === null || neverInside(about, facts) !== null) return [];
  const rows = await desk.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('state', '=', 'active')
    .where('kind', '=', about.standing_kind)
    .execute();
  const counted: string[] = [];
  for (const row of rows) {
    if (!(await isInside(desk.trx, desk.orgId, row, about, facts, desk.now))) continue;
    await countOneMiss(desk, row.id, { kind: 'draft_version', id: about.draft_version_id ?? row.id });
    counted.push(row.id);
  }
  return counted;
}

/** How many active standing approvals would pause if this were the approver rule. */
export async function wouldPauseUnder(
  { trx, orgId }: Pick<Desk, 'trx' | 'orgId'>,
  rule: ApproverRule,
): Promise<number> {
  const rows = await trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('state', '=', 'active')
    .execute();
  let pauses = 0;
  for (const row of rows) if ((await giverGone(trx, orgId, row, rule)) !== null) pauses += 1;
  return pauses;
}

/**
 * For the handlers that remove a member, change a role, the approver rule or the owner of an account or a
 * mailbox: pauses each standing approval whose giver may no longer approve. It is no trip, so `trip` stays
 * empty and the notice says why.
 */
export async function pauseWhereGiverGone(desk: Desk): Promise<string[]> {
  const rows = await desk.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('state', '=', 'active')
    .execute();
  const paused: string[] = [];
  for (const row of rows) {
    const gone = await giverGone(desk.trx, desk.orgId, row);
    if (gone !== null && (await pauseItself(desk, row.id, { trip: null, record: null, reason: gone }))) {
      paused.push(row.id);
    }
  }
  return paused;
}

/**
 * For `venue.autopost_set` when it switches off: what was released to post as this account in this place, and
 * has not left, does not leave.
 */
export async function pauseAutopost(desk: Desk, venueId: string, accountId: string): Promise<string[]> {
  const rows = await desk.trx
    .selectFrom('standing_approvals')
    .select('id')
    .where('org_id', '=', desk.orgId)
    .where('kind', '=', 'browser_post')
    .where('venue_id', '=', venueId)
    .where('account_id', '=', accountId)
    .where('state', '=', 'active')
    .execute();
  const reason = '"Let the platform post here as me" was switched off';
  for (const { id } of rows) await pauseItself(desk, id, { trip: null, record: null, reason });
  return rows.map(({ id }) => id);
}
