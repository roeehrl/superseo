/** What a port is given of the call it works for. */
import type { EventName } from '../manifest/events.ts';
import type { JobKind } from '../manifest/jobs.ts';
import type { Clock } from '../primitives/clock.ts';
import type { IdSource } from '../primitives/id-source.ts';
import type { ApiCaller } from './caller.ts';

/** `kind` is the table of the record in the singular: `fact`, `standing_approval`. */
export interface RecordRef {
  readonly kind: string;
  readonly id: string;
}

export interface EventToWrite {
  readonly name: EventName;
  readonly record: RecordRef;
  readonly product_id?: string | null;
  readonly state_before?: string | null;
  readonly state_after?: string | null;
  /** Ids, names, dates and counts. Never content and never a secret. */
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface JobToQueue {
  readonly kind: JobKind;
  /** Ids and keys only. The organization of the call is added as `org_id`. */
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly run_at?: Date;
  /** A job with the same key that has not started is replaced, so the same work is queued once. */
  readonly key?: string;
  /** Jobs with one queue name run one at a time: `mailbox:<id>`, `account:<id>`, `supervisor:<product id>`. */
  readonly queue?: string;
}

/**
 * The call a port works for. `trx` is the open transaction of the call, which has the caller's settings: a
 * port reads and writes through it alone, so that its work and the call's stand or fall together.
 */
export interface PortCall<Trx = unknown> {
  readonly trx: Trx;
  readonly caller: ApiCaller;
  /** The name of the operation that is running. */
  readonly operation: string;
  /** The organization of the call. Null for a platform operation that names none. */
  readonly orgId: string | null;
  readonly clock: Clock;
  readonly ids: IdSource;
  /** Writes an event in this transaction and answers its number. */
  emit(event: EventToWrite): Promise<number>;
  /** Queues a job in this transaction. */
  enqueue(job: JobToQueue): Promise<void>;
}
