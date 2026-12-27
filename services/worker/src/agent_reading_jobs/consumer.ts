/**
 * What follows from an event for the readings, the audits and the numbers on a screen:
 *
 *   an Auditor's run ends          its findings are recorded, also those that code made where the model failed
 *   an Analyst's run ends          the job of its reading goes on
 *   a product comes in or back     the row of its block is made
 *   a change of a listing is live  the listing is audited again (chapter 22 section 6)
 *   a task of search goes on       it is held while Search Console shows a manual action (chapter 09 section 9)
 *   an experiment may be read      the screens of its store are read (chapter 11 section 4.3)
 *
 * The audit after a release is queued where the release is seen (../github_jobs).
 */
import { recordAuditRun } from '@superseo/api/sources';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';
import { openBlocks } from './blocks.ts';
import { holdDuringAction, taskGoesOn } from './manual-action.ts';

type EventRow = Parameters<EventConsumer['take']>[2][number];

const runEnds: ReadonlySet<string> = new Set(['run.done', 'run.failed', 'run.stopped', 'run.stopped_budget']);
const productBegins: ReadonlySet<string> = new Set([
  'product.registered',
  'product.profile_confirmed',
  'product.planned',
  'product.restored',
]);
/** Tasks whose post is a change of the listing itself. A reply to a review and an experiment are none. */
const listingTasks = [
  'stores.listing_change',
  'stores.listing_locale',
  'stores.custom_page',
  'stores.store_event',
];

async function goOnReading(call: PortCall<Trx>, runId: string): Promise<void> {
  const reading = await call.trx
    .selectFrom('readings')
    .select(['id', 'product_id'])
    .where('org_id', '=', call.orgId)
    .where((eb) => eb.or([eb('run_id', '=', runId), eb('read_again_run_id', '=', runId)]))
    .executeTakeFirst();
  if (reading === undefined) return;
  await call.enqueue({
    kind: 'run.analyst_reading',
    payload: { product_id: reading.product_id, reading_id: reading.id },
    key: `run.analyst_reading:${reading.id}`,
  });
}

/** The job made the row of the audit with its run, and nothing was written into it. ../jobs/run.audit.ts tries again. */
const leftOpen = async ({ trx, orgId }: PortCall<Trx>, runId: string): Promise<boolean> =>
  (await trx
    .selectFrom('audits')
    .select('id')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('finished_at', 'is', null)
    .executeTakeFirst()) !== undefined;

async function auditListing(call: PortCall<Trx>, event: EventRow): Promise<void> {
  const { rows } = await sql<{ product_id: string }>`
    select p.product_id from placements p
      left join tasks t on t.org_id = p.org_id and t.id = p.task_id
      left join approvals a on a.org_id = p.org_id and a.id = p.approval_id
    where p.org_id = ${call.orgId} and p.id = ${event.record_id}
      and (t.kind = any(${listingTasks}::text[]) or a.payload ->> 'action' = 'listing_change')
      -- The event may come twice. An audit that began after it has seen the change.
      and not exists (select from audits x where x.org_id = p.org_id and x.product_id = p.product_id
        and x.engine = 'stores' and x.started_at >= ${event.at})`.execute(call.trx);
  for (const { product_id } of rows) {
    await call.enqueue({
      kind: 'run.audit',
      payload: { product_id, engine: 'stores' },
      key: `run.audit:${product_id}:stores`,
    });
  }
}

async function readScreens(call: PortCall<Trx>, event: EventRow): Promise<void> {
  const { rows } = await sql<{ id: string; account_id: string }>`
    select s.id, s.settings ->> 'account_id' as account_id from tasks t
      join metric_sources s on s.org_id = t.org_id and s.product_id = t.product_id
    where t.org_id = ${call.orgId} and t.id = ${event.record_id} and t.kind = 'stores.experiment_read'
      and t.state in ('scheduled', 'preparing', 'needs_person', 'held')
      and s.source = 'console_screen' and s.is_on and s.settings ->> 'account_id' is not null
    order by s.id`.execute(call.trx);
  for (const { id, account_id } of rows) {
    await call.enqueue({
      kind: 'collect.console_screen',
      payload: { metric_source_id: id, account_id },
      key: `collect.console_screen:${id}`,
      queue: `account:${account_id}`,
    });
  }
}

export default defineConsumer(
  ({ ports, jobs, clock, ids, log }): EventConsumer => ({
    name: 'readings',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      for (const event of events) {
        if (runEnds.has(event.name)) {
          if ((await recordAuditRun(call, ports.machines, event.record_id)) === null) {
            const left = await leftOpen(call, event.record_id);
            if (left) log.error({ org_id: orgId, run_id: event.record_id }, 'An audit could not be recorded');
          }
          await goOnReading(call, event.record_id);
        } else if (productBegins.has(event.name)) {
          await openBlocks(call, ports.machines, event.record_id);
        } else if (event.name === 'placement.live') await auditListing(call, event);
        else if (event.name === 'task.created') await readScreens(call, event);
        if (taskGoesOn.has(event.name)) await holdDuringAction(call, event.record_id);
      }
    },
  }),
);
