/** When "Runs alone until" is worked out again. Chapter 21 section 28: after each change that can move a date. */
import type { EventName } from '@superseo/api-contract/manifest/events';
import type { JobPort, JobToQueue } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { EventConsumer } from '../../hub/dispatcher.ts';

/** The events after which a date can be another one. `runway.low` is not one of them: the job writes it. */
export const runwayMovers = [
  'product.planned',
  'product.archived',
  'product.restored',
  'plan_item.proposed',
  'plan_item.accepted',
  'plan_item.disputed',
  'plan_item.revised',
  'plan_item.withdrawn',
  'task.created',
  'task.preparing',
  'task.held',
  'task.released',
  'task.needs_person',
  'task.returned',
  'task.done',
  'task.send_refused',
  'task.skipped',
  'task.not_posted',
  'task.retried',
  'task.reopened',
  'task.cancelled',
  'campaign.proposed',
  'campaign.confirmed',
  'campaign.paused',
  'campaign.resumed',
  'campaign.finished',
  'campaign.discarded',
  'campaign.revised',
  'draft.version_saved',
  'draft.discarded',
  'approval.requested',
  'approval.approved',
  'approval.sent_back',
  'approval.cancelled',
  'approval.expired',
  'approval.used',
  'approval.void',
  'standing.proposed',
  'standing.given',
  'standing.declined',
  'standing.tightened',
  'standing.released',
  'standing.paused',
  'standing.resumed',
  'standing.renewed',
  'standing.ended',
  'lead.replied',
  'lead.closed',
  'lead.suppressed',
  'thread.reply_sorted',
  'thread.answered_by_hand',
  'sequence.created',
  'sequence.started',
  'sequence.returned',
  'sequence.paused',
  'sequence.resumed',
  'sequence.paused_itself',
  'sequence.finished',
  'sequence.stopped',
  'mailbox.connected',
  'mailbox.checks_passed',
  'mailbox.check_failed',
  'mailbox.paused_itself',
  'mailbox.paused',
  'mailbox.resumed',
  'mailbox.access_lost',
  'mailbox.reconnected',
  'mailbox.removed',
  'session.finished',
  'session.stopped',
  'session.failed',
  'handoff.returned',
  'handoff.lapsed',
  'run.stopped_budget',
  'budget.spent',
  'connection.healthy',
  'connection.degraded',
  'connection.lost',
  'connection.paused',
  'connection.removed',
  'round.closed',
  'round.stopped',
  'experiment.read',
  'experiment.stopped',
  'venue.verified',
  'venue.provisional',
  'venue.changed',
  'venue.unverified',
  'pause.started',
  'pause.ended',
  'decision.defaulted',
  'decision.undone',
] as const satisfies readonly EventName[];

const movers: ReadonlySet<string> = new Set(runwayMovers);

/**
 * The job, for `ctx.enqueue` of an operation that can move a date and raises none of these events, such as
 * `budget.set`. One waits at a time for an organization, so many changes are worked out once.
 */
export const runwayJob = (orgId: string): JobToQueue => ({
  kind: 'runway.compute',
  payload: {},
  key: `runway.compute:${orgId}`,
});

export function createRunwayConsumer(jobs: JobPort<Trx>): EventConsumer {
  return {
    name: 'runway',
    async take(trx, orgId, events) {
      if (orgId === null || !events.some(({ name }) => movers.has(name))) return;
      const { kind, key } = runwayJob(orgId);
      await jobs.add(trx, { kind, payload: { org_id: orgId }, run_at: null, key: key ?? null, queue: null });
    },
  };
}
