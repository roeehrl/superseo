/**
 * What the learning of the platform makes of an event:
 *
 *   an Analyst's run ends    a lesson that passed its check at this reading is offered to the platform, where the
 *                            organization shares lessons (chapter 16 section 9.1, chapter 21 section 20 row 7)
 *   a Learner's run ends     a product that nobody could learn anything about is registered again, and says why
 *                            (chapter 21 section 2 row 4)
 *   a proposal expires       the organization whose shared lesson was behind it has the lesson applied again
 *                            (./expired.ts)
 *   an entry is unverified   the admins of the overrides on it are asked to look again (./override-review.ts)
 *   an entry is verified     a launch there that waited for the reading goes on (../jobs/venue.apply_change.ts)
 *
 * The last three are the platform's own events, and their jobs go over the organizations.
 */
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { asSupervisor } from '../agent_reading_jobs/supervisor.ts';
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';
import { launchesGoOn } from './round.ts';

const runEnds: ReadonlySet<string> = new Set(['run.done', 'run.failed', 'run.stopped', 'run.stopped_budget']);

interface Run {
  readonly id: string;
  readonly agent_type: string;
  readonly product_id: string | null;
  readonly created_at: Date;
}

/** Only one whose check is of this run or later: a lesson that stayed once is not judged again at every reading. */
async function offerLessons(call: PortCall<Trx>, run: Run): Promise<void> {
  const { rows } = await sql<{ id: string }>`
    select l.id from org_lessons l join org_settings s on s.org_id = l.org_id and s.share_lessons
    where l.org_id = ${call.orgId}::uuid and l.state = 'applied' and l.scope in ('product', 'organization')
      and l.prediction_held and l.shared_at is null and l.prediction_checked_at >= ${run.created_at}
      and (l.product_id is null or ${run.product_id}::uuid is null or l.product_id = ${run.product_id}::uuid)
    order by l.id`.execute(call.trx);
  for (const { id } of rows) {
    await call.enqueue({
      kind: 'lesson.share',
      payload: { org_lesson_id: id },
      key: `lesson.share:${id}`,
    });
  }
}

/** A Learner that returned has moved the product on already. One that is learning still has nobody at work. */
async function learningFailed(call: PortCall<Trx>, machines: MachinePort<Trx>, run: Run): Promise<void> {
  if (run.product_id === null) return;
  const { rows } = await sql<{ id: string }>`
    select p.id from products p where p.org_id = ${call.orgId}::uuid and p.id = ${run.product_id}::uuid
      and p.state = 'learning'
      and not exists (select from runs r where r.org_id = p.org_id and r.product_id = p.id
        and r.agent_type = 'learner' and r.id <> ${run.id}::uuid
        and (r.finished_at is null or r.created_at > ${run.created_at}))
    for update of p`.execute(call.trx);
  if (rows[0] === undefined) return;
  await machines.transition(
    asSupervisor(call, 'event.dispatch', { product_id: run.product_id, run_id: run.id }),
    {
      table: 'products',
      id: run.product_id,
      from: ['learning'],
      to: 'registered',
      set: {
        state_reason:
          'No source of the product could be read. Check the addresses and the connections, and let it learn again.',
      },
    },
  );
}

async function takePlatform(
  call: PortCall<Trx>,
  events: Parameters<EventConsumer['take']>[2],
): Promise<void> {
  for (const { name, record_id: id, at } of events) {
    if (name === 'proposal.expired') {
      await call.enqueue({
        kind: 'knowledge.apply_change',
        payload: { learning_proposal_id: id },
        key: `knowledge.apply_change:${id}`,
      });
    } else if (name === 'venue.unverified') {
      await call.enqueue({
        kind: 'venue.apply_change',
        payload: { venue_id: id, stage: 'unverified', since: at.toISOString() },
        key: `venue.apply_change:${id}:unverified`,
      });
    } else if (name === 'venue.verified') {
      await launchesGoOn(call, id);
    }
  }
}

export default defineConsumer(
  ({ ports, jobs, clock, ids }): EventConsumer => ({
    name: 'learning',
    async take(trx, orgId, events) {
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      if (orgId === null) return takePlatform(call, events);
      for (const event of events) {
        if (!runEnds.has(event.name)) continue;
        const run = await trx
          .selectFrom('runs')
          .select(['id', 'agent_type', 'product_id', 'created_at'])
          .where('org_id', '=', orgId)
          .where('id', '=', event.record_id)
          .executeTakeFirst();
        if (run?.agent_type === 'analyst') await offerLessons(call, run);
        else if (run?.agent_type === 'learner') await learningFailed(call, ports.machines, run);
      }
    },
  }),
);
