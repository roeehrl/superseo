/**
 * What a change of the rulebook means in one organization. Chapter 16 section 12, chapter 19 section 21, chapter 21
 * section 8.1. The job `venue.apply_change` calls it for each of them, in a transaction of its own.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { raiseTask } from '../machines/raise-task.ts';
import type { Desk } from '../release/desk.ts';
import { tripStanding } from '../release/trips.ts';
import { runwayJob } from '../runway/consumer.ts';

export interface Carried {
  /** The standing approvals that wait now until a person has read the stricter rule. */
  readonly standing_paused: readonly string[];
  readonly drafts_checked_again: number;
  readonly reviews_asked: number;
}

/** The part of the guardrails that a change of the sheet needs. */
interface Rechecks {
  sheetChanged(
    call: PortCall<Trx>,
    change: { record: { kind: 'venue'; id: string }; product_id: null },
  ): Promise<{ drafts: number }>;
}

/** An override that says something, of the entry or of a community on the network that it is about. */
async function askForReview(desk: Desk, venueId: string, name: string, since: Date): Promise<number> {
  const { rows } = await sql<{ id: string; product_id: string | null }>`
    update org_venue_overrides own set review_asked_at = ${desk.now}
      from venues place, venues changed
     where own.org_id = ${desk.orgId} and place.id = own.venue_id and changed.id = ${venueId}
       and (place.id = changed.id or (changed.is_network and place.network = changed.network))
       and (own.listen_route is not null or own.post_route is not null or own.reply_route is not null
         or own.text_tier is not null or own.pacing is not null or own.paused_at is not null
         or own.autopost <> '{}' or own.autopost_off <> '{}')
       and (own.review_asked_at is null or own.review_asked_at < ${since})
       -- An admin who set it after the change had the new entry in front of them.
       and greatest(own.route_set_at, own.tightened_at, own.paused_at, own.created_at,
         (select max((v.value->>'at')::timestamptz) from jsonb_each(own.autopost || own.autopost_off) v
           where jsonb_typeof(v.value) = 'object' and v.value ? 'at')) <= ${since}
    returning own.id, coalesce(
      (select tie.product_id from product_venues tie join products p on p.id = tie.product_id
        where tie.org_id = own.org_id and tie.venue_id = own.venue_id and p.state <> 'archived'
        order by tie.created_at limit 1),
      (select p.id from products p where p.org_id = own.org_id and p.state <> 'archived'
        order by p.created_at limit 1)) as product_id`.execute(desk.trx);
  for (const { id, product_id } of rows) {
    if (product_id === null) continue;
    await raiseTask(desk.call, {
      product_id,
      kind: 'knowledge.override_review',
      title: `Look at your own rule for ${name}`,
      reason: 'The rulebook’s entry changed, and your organization has a rule of its own on top of it.',
      record: { kind: 'org_venue_override', id },
      minutes: 3,
    });
  }
  return rows.length;
}

/**
 * `applied`: the change began to hold as provisional. `decided`: a person accepted or refused it. A change that
 * held as provisional reached the organizations then, so with the decision only the checks of the drafts run again.
 * Null: the change is not there, or does not hold.
 */
export async function carryChange(
  desk: Desk,
  guardrails: Rechecks,
  change: { readonly venue_verification_id: string; readonly stage: 'applied' | 'decided' },
): Promise<Carried | null> {
  const row = await desk.trx
    .selectFrom('venue_verifications as change')
    .innerJoin('venues as venue', 'venue.id', 'change.venue_id')
    .select([
      'change.result',
      'change.decision',
      'change.applied_at',
      'change.applied_provisionally',
      'venue.id',
      'venue.name',
    ])
    .where('change.id', '=', change.venue_verification_id)
    .executeTakeFirst();
  if (row === undefined || row.applied_at === null) return null;
  const record = { kind: 'venue', id: row.id } as const;
  const isNew = row.decision !== 'rejected' && (change.stage === 'applied') === row.applied_provisionally;
  const paused =
    isNew && row.result === 'tightened' ? (await tripStanding(desk, 'rule_changed', record)).paused : [];
  const { drafts } = await guardrails.sheetChanged(desk.call, { record, product_id: null });
  const reviews_asked = isNew ? await askForReview(desk, row.id, row.name, row.applied_at) : 0;
  await desk.call.enqueue(runwayJob(desk.orgId));
  return { standing_paused: paused, drafts_checked_again: drafts, reviews_asked };
}
