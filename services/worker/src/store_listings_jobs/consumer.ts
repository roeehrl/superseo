/**
 * What follows from an event for a listing in a store:
 *
 *   a change of it was sent, or typed in there   it is read an hour later, and every hour until the change is live
 *                                                (chapter 11 section 4.3)
 *   an experiment on it moves on                 its other changes are held, or go on (section 5.3)
 *   another change of it is planned              an experiment that is open holds it at once
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';
import { followLater } from './experiment.ts';
import { lookAgain } from './listing.ts';

const minute = 60_000;
const hour = 60 * minute;
const experimentEvents: ReadonlySet<string> = new Set([
  'experiment.started',
  'experiment.ended',
  'experiment.read',
  'experiment.applied',
  'experiment.stopped',
]);

/** The listing that the placement changed. A reply to a review and an experiment change none. */
async function readUntilLive(call: PortCall<Trx>, placementId: string): Promise<void> {
  const { rows } = await sql<{ id: string }>`
    select distinct s.id from placements p
      join venues n on n.id = p.venue_id
      left join approvals a on a.org_id = p.org_id and a.id = p.approval_id
      left join tasks t on t.org_id = p.org_id and t.id = p.task_id
      left join store_listings l on l.org_id = p.org_id
        and l.id::text = coalesce(a.payload #>> '{record,id}', case t.record_kind when 'store_listing' then t.record_id::text end)
      join product_sources s on s.org_id = p.org_id and s.product_id = p.product_id and s.kind = 'store_listing'
        and s.store = n.network and s.removed_at is null
        and (l.product_source_id is null or l.product_source_id = s.id)
    where p.org_id = ${call.orgId} and p.id = ${placementId} and p.state = 'recorded'
      and (a.payload ->> 'action' = 'listing_change'
        or (a.id is null and t.kind in ('stores.listing_change', 'stores.listing_locale')))`.execute(
    call.trx,
  );
  for (const { id } of rows) await lookAgain(call, id, new Date(call.clock.now().getTime() + hour));
}

/** The experiment itself, one whose start was just sent, or those that are open on the product of a new task. */
async function lookAtExperiments(
  call: PortCall<Trx>,
  of: { readonly experiment?: string; readonly start?: string; readonly task?: string },
): Promise<void> {
  const { rows } = await sql<{ id: string }>`
    select e.id from store_experiments e where e.org_id = ${call.orgId}
      and (e.id = ${of.experiment ?? null}::uuid
        or (e.start_approval_id = ${of.start ?? null}::uuid and e.state = 'in_review')
        or (e.state in ('in_review', 'running') and e.product_id in (
          select t.product_id from tasks t where t.org_id = e.org_id and t.id = ${of.task ?? null}::uuid
            and t.kind in ('stores.listing_change', 'stores.listing_locale')
            and t.state in ('scheduled', 'preparing', 'held'))))
    order by e.id`.execute(call.trx);
  // Apple has only just taken the one that was sent, and says nothing of it yet.
  const wait = of.start === undefined ? 0 : 10 * minute;
  for (const { id } of rows) await followLater(call, id, new Date(call.clock.now().getTime() + wait));
}

export default defineConsumer(
  ({ jobs, clock, ids }): EventConsumer => ({
    name: 'store_listings',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      for (const { name, record_id } of events) {
        if (name === 'placement.recorded') await readUntilLive(call, record_id);
        else if (name === 'approval.used') await lookAtExperiments(call, { start: record_id });
        else if (name === 'task.created') await lookAtExperiments(call, { task: record_id });
        else if (experimentEvents.has(name)) await lookAtExperiments(call, { experiment: record_id });
      }
    },
  }),
);
