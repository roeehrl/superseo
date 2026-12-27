/**
 * Writing an event, in the transaction of the change it tells of. Chapter 01 section 8, chapter 21 section 1.
 *
 * The number comes from the trigger of the table: it locks the organization's counter until the writer
 * commits. So the numbers of one organization have no gap, and they become visible in their order.
 */
import type { Server } from '@superseo/api-contract/ops';
import type { ApiCaller, EventToWrite, JobPort, JobToQueue, PortCall } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { causedBy } from '../pipeline/who.ts';

/** `name` is text here: a change with no event of its own is named after its operation. */
export type WrittenEvent = Omit<EventToWrite, 'name'> & { readonly name: string };

export interface EventWriter {
  readonly trx: Trx;
  readonly caller: ApiCaller;
  /** Null for a job, which `job_kind` names. */
  readonly operation: string | null;
  /** Null for an event of the platform itself. */
  readonly orgId: string | null;
  readonly jobs: JobPort<Trx>;
}

async function insertEvent(
  writer: EventWriter,
  event: WrittenEvent,
  withNumber: boolean,
): Promise<number | null> {
  const { trx, caller, operation, orgId, jobs } = writer;
  const insert = trx.insertInto('events').values({
    org_id: orgId,
    name: event.name,
    record_kind: event.record.kind,
    record_id: event.record.id,
    product_id: event.product_id ?? null,
    state_before: event.state_before ?? null,
    state_after: event.state_after ?? null,
    operation,
    params: json((event.params ?? {}) as JsonObject),
    ...causedBy(caller),
  });
  const number = withNumber ? (await insert.returning('number').executeTakeFirstOrThrow()).number : null;
  if (!withNumber) await insert.execute();
  await queueDispatch(trx, jobs, orgId);
  return number;
}

/**
 * Writes the row and queues the dispatcher in the same transaction, returning the event's number when the
 * caller may read it back. A platform event (`orgId === null`) written by the main server (`superseo_api`)
 * is hidden by row-level security, so it is inserted without `returning('number')` and returns `null`.
 */
export function writeEventOptionalNumber(writer: EventWriter, event: WrittenEvent): Promise<number | null> {
  const canRead = writer.orgId !== null || writer.caller.server === 'admin';
  return insertEvent(writer, event, canRead);
}

/** Writes the row, queues the dispatcher in the same transaction, and answers the event's number. */
export async function writeEvent(writer: EventWriter, event: WrittenEvent): Promise<number> {
  const number = await insertEvent(writer, event, true);
  if (number === null) throw new Error('Event number was not returned');
  return number;
}

/**
 * One job for each organization that has something to hand on. Its writers wait for each other at the
 * counter in any case, so the shared key makes nobody wait longer.
 */
export function queueDispatch(trx: Trx, jobs: JobPort<Trx>, orgId: string | null): Promise<void> {
  return jobs.add(trx, {
    kind: 'event.dispatch',
    payload: orgId === null ? {} : { org_id: orgId },
    run_at: null,
    key: `event.dispatch:${orgId ?? 'platform'}`,
    queue: null,
  });
}

export interface JobCallParts {
  readonly trx: Trx;
  readonly jobKind: Extract<JobToQueue['kind'], string>;
  readonly orgId: string | null;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly jobs: JobPort<Trx>;
  /** The admin server's for work of the platform itself. Left out: the main one. */
  readonly server?: Server;
}

/** What a port takes from a worker job: the machines, the secrets and the release step need a call. */
export function jobCall(parts: JobCallParts): PortCall<Trx> {
  const { trx, jobKind, orgId, clock, ids, jobs, server = 'main' } = parts;
  const caller: ApiCaller = { kind: 'job', server, channel: null, orgId, jobKind };
  return {
    trx,
    caller,
    operation: jobKind,
    orgId,
    clock,
    ids,
    emit: (event) => writeEvent({ trx, caller, operation: null, orgId, jobs }, event),
    enqueue: (job) =>
      jobs.add(trx, {
        kind: job.kind,
        payload: { ...job.payload, ...(orgId === null ? {} : { org_id: orgId }) },
        run_at: job.run_at ?? null,
        key: job.key ?? null,
        queue: job.queue ?? null,
        ...(jobKind === 'sweep.timers' ? { keep_later: true } : {}),
      }),
  };
}
