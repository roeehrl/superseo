/**
 * The daily round of `research.verify`. The sweep queues a check once, on the day a record comes due, and this finds
 * what stays open after it:
 *
 *   an item that is still due       its check could not read anything, so nobody else would look at it again
 *   an entry that is unverified     what falls back there "lifts when the entry is verified" (16 section 12)
 *   a launch that comes near        "The entry must have been verified within 14 days of the launch date. A run reads
 *                                   it again ahead of the date" (13 section 8)
 */
import { actOf } from '@superseo/api/domain/release/desk';
import { holdUnreadLaunches, launchAheadDays } from '@superseo/api/domain/tasks_drafts/let-go';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { eachOrganization } from '../agent_runs/index.ts';
import type { JobContext } from '../context.ts';

/** How long after a check without an answer the next one comes. */
const againDays = 14;
/** The oldest first, so that a rulebook that nobody has read yet is read over some days, and not in one night. */
const entriesOfADay = 25;
/** A check of the place of a launch that found nothing is tried again on the way. */
const launchLateDays = 14;
const launchFreshDays = 14;
const launchAgainDays = 3;

const queue = (
  call: PortCall<Trx>,
  id: string,
  payload: { knowledge_item_id: string } | { venue_id: string; trigger: 'schedule' | 'launch' },
) => call.enqueue({ kind: 'research.verify', payload, key: `research.verify:${id}` });

/**
 * What waits for a decision needs no second reading: the decision ends the state. A dated change is watched until its
 * day, and after it nobody else would look at it again.
 */
async function openItems(call: PortCall<Trx>): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    with due as (
      select k.id, floor(extract(epoch from
        app.now() - coalesce(k.verify_due_at, k.last_verified_at, k.created_at)) / 86400)::int as days
      from knowledge_items k where k.state = 'due'
        and (k.kind <> 'dated_change' or k.effective_on < (app.now() at time zone 'UTC')::date)
        and not exists (select from learning_proposals p where p.org_id is null and p.knowledge_item_id = k.id
          and p.state in ('proposed', 'comparing', 'compared'))
    ) select id from due where days > 0 and days % ${againDays}::int = 0 order by id`.execute(call.trx);
  for (const { id } of rows) await queue(call, id, { knowledge_item_id: id });
  return rows.length;
}

async function openEntries(call: PortCall<Trx>): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select v.id from venues v
      left join lateral (select max(c.finished_at) as at from venue_verifications c where c.venue_id = v.id) last on true
    where v.verify_state = 'unverified'
      and (last.at is null or last.at <= app.now() - make_interval(days => ${againDays}::int))
      and not exists (select from venue_verifications c where c.venue_id = v.id and c.decision is null
        and c.diff is not null)
    order by last.at nulls first, v.created_at, v.id limit ${entriesOfADay}`.execute(call.trx);
  for (const { id } of rows) await queue(call, id, { venue_id: id, trigger: 'schedule' });
  return rows.length;
}

/** An entry was read and stands, so the launches that waited for it go on. */
export const launchesGoOn = (call: PortCall<Trx>, id: string) =>
  call.enqueue({
    kind: 'venue.apply_change',
    payload: { venue_id: id, stage: 'verified' },
    key: `venue.apply_change:${id}:verified`,
  });

/** The entries of an organization's launches that the date asks to have read again. The launch waits for it. */
async function beforeLaunches(call: PortCall<Trx>): Promise<void> {
  await holdUnreadLaunches(actOf(call));
  const { rows } = await sql<{ id: string }>`
    select distinct v.id from tasks t join venues v on v.id = t.venue_id
    where t.org_id = ${call.orgId}::uuid and t.kind = 'communities.launch_post'
      and t.state in ('scheduled', 'preparing', 'needs_person', 'held')
      -- One whose day passed while it waited goes on all the same once its place was read.
      and t.due_date between (app.now() at time zone 'UTC')::date - ${launchLateDays}::int
        and (app.now() at time zone 'UTC')::date + ${launchAheadDays}::int
      and (v.verify_state <> 'verified' or v.last_verified_at is null
        or (v.last_verified_at at time zone 'UTC')::date < t.due_date - ${launchFreshDays}::int)
      and not exists (select from venue_verifications c where c.venue_id = v.id
        and c.finished_at > app.now() - make_interval(days => ${launchAgainDays}::int))
    order by v.id`.execute(call.trx);
  // Two organizations that launch in one place have it read once: the key is the entry's.
  for (const { id } of rows) await queue(call, id, { venue_id: id, trigger: 'launch' });
}

export async function goRound(ctx: JobContext): Promise<undefined> {
  const queued = await ctx.asPlatform(async (call) => ({
    items: await openItems(call),
    entries: await openEntries(call),
  }));
  ctx.log.info(queued, 'What stayed open is read again');
  // Last, so that an entry that is queued for both reasons is checked for the launch.
  await eachOrganization(ctx, beforeLaunches);
  return undefined;
}
