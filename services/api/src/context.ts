/** What a handler works with. CLAUDE.md, "Implementing an operation group", says how it is used. */
import type { AdminAnswer, AdminInput, MainAnswer, MainInput, Server } from '@superseo/api-contract/ops';
import type {
  ApiCaller,
  EventToWrite,
  JobToQueue,
  MachinePort,
  MachineTable,
  PortCall,
  Ports,
  RecordRef,
  StandingTripKey,
  Transition,
  Transitioned,
} from '@superseo/api-contract/ports';
import type { Clock, IdSource, outsideTextSchema } from '@superseo/api-contract/primitives';
import type { AdminOperationName, MainOperationName } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import type { z } from 'zod';
import type { HardSwitches } from './pipeline/switches.ts';
import type { WholePorts } from './ports.ts';

/** Who does it, for the columns `<verb>_by` and `<verb>_via_login_id`, and `proposed_run_id`. */
export interface Who {
  /** The person. Null for a platform agent, for a job and on the admin server. */
  readonly membership_id: string | null;
  readonly identity_id: string | null;
  readonly login_id: string | null;
  readonly run_id: string | null;
}

/** The record a change is about: the audit row names it. */
export interface AboutRecord extends RecordRef {
  /** Its name, as the audit log shows it. Never content. */
  readonly name?: string;
  readonly product_id?: string | null;
}

export interface OutsideText extends Omit<z.infer<typeof outsideTextSchema>, 'read_at'> {
  readonly read_at: Date | string;
}

interface CallOptions {
  /** A DANGER operation needs it here too. */
  readonly confirm?: boolean;
}

export interface ReadContext {
  /** The transaction of the call, with the caller set. A row of another organization is not in it. */
  readonly trx: Trx;
  readonly caller: ApiCaller;
  readonly who: Who;
  readonly server: Server;
  readonly operation: string;
  /** The organization of the call. Reading it throws in a call that has none. */
  readonly orgId: string;
  readonly clock: Clock;
  readonly ids: IdSource;
  /** `MCP`, `OUTBOUND` and `AGENTS` of the configuration, the hard form of three switches. False: off. */
  readonly hard: HardSwitches;
  /** The moment of the call. The same moment is `app.now()` in the database. */
  readonly now: Date;
  /** Valid W3C `traceparent` carried into the call, when present (chapter 03 section 8). */
  readonly traceContext?: string | null;

  /** What a port takes first: `ctx.guardrails.check(ctx.port, ...)`. */
  readonly port: PortCall<Trx>;
  readonly files: Ports<Trx>['files'];
  readonly secrets: Ports<Trx>['secrets'];
  readonly guardrails: WholePorts['guardrails'];
  readonly browser: Ports<Trx>['browser'];
  readonly page: WholePorts['page'];
  readonly connectors: WholePorts['connectors'];
  /** Only a READ calls a model itself: a change queues the job that does. In a change it throws. */
  readonly model: Ports<Trx>['model'];

  /**
   * The one product whose records the call may see: that of a platform agent, or of the agent whose request was
   * approved. Null: any. A `product_id` that such an agent left out is filled in, so a list that takes the field
   * has it. A line that names no product of its own filters by this one.
   */
  readonly productId: string | null;
  /**
   * Refuses a platform agent of another product. Call it with the product of each record that an agent can
   * name by its id. A `product_id` in the input is checked before the handler starts.
   */
  inScope(productId: string | null): void;
  /** For the part of a line that needs more than its lowest role: `ctx.needRole('admin')`. */
  needRole(role: string): void;
  /**
   * The organizations that a scoped platform admin may see. Null: all of them. A list of the admin server
   * that is not about one organization filters by it.
   */
  readonly scopeOrgIds: readonly string[] | null;
  /** Text from outside goes here, never into the data. */
  outside(text: OutsideText): void;
  /** Adds parameters to the screen that `show` names. */
  show(params: Readonly<Record<string, string>>): void;
  /** Another operation, as the same caller and in the same transaction. A refusal undoes only its own work. */
  call<Name extends MainOperationName>(
    name: Name,
    input: MainInput<Name>,
    options?: CallOptions,
  ): Promise<MainAnswer<Name>>;
  /** The same on the admin server. */
  callAdmin<Name extends AdminOperationName>(
    name: Name,
    input: AdminInput<Name>,
    options?: CallOptions,
  ): Promise<AdminAnswer<Name>>;
}

export interface WriteContext extends ReadContext {
  /** Writes an event in the transaction. A transition writes its own. Answers the event's number. */
  emit(event: EventToWrite): Promise<number>;
  /**
   * Names the record of the change. Every change that is answered `ok` names one. The first event names it
   * when this is not called. With no event, one is written that has the name of the operation.
   */
  record(record: AboutRecord): void;
  /** Says that everything was already as asked, so there is no event. */
  unchanged(): void;
  /** The reason a person typed, and what else the audit row holds: ids, names, dates, counts. */
  audit(more: { reason?: string; details?: Readonly<Record<string, unknown>> }): void;
  enqueue(job: JobToQueue): Promise<void>;
  /** Changes a state by its machine, with its event. The only way a state column is written. */
  transition(change: Transition): Promise<Transitioned>;
  /** Writes the event of a record that was just inserted, by its machine. */
  created(made: Parameters<MachinePort<Trx>['created']>[1] & { table: MachineTable }): Promise<number | null>;
  /** Pauses the standing approvals that a trip holds for. Answers their ids. */
  trip(trip: StandingTripKey, record: RecordRef): Promise<string[]>;
  /**
   * For `approval.give` and `approval.approve`: runs what the approved request asked for, in this
   * transaction, and answers its data.
   */
  runApproved(approvalId: string): Promise<{ operation: string; data: unknown }>;
}
