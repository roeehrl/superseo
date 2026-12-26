/** Changes of a state, held to the machines of chapter 21. */
import type { EventName } from '../manifest/events.ts';
import type { machinesOfWork } from '../manifest/machines/index.a.ts';
import type { machinesB } from '../manifest/machines/index.b.ts';
import type { recordMachines } from '../manifest/machines/index.c.ts';
import type { AdminOperationName, MainOperationName } from '../registry/index.ts';
import type { PortCall } from './call.ts';

type MachineOf =
  | (typeof machinesOfWork)[keyof typeof machinesOfWork]
  | (typeof machinesB)[number]
  | (typeof recordMachines)[keyof typeof recordMachines];

/** The tables whose rows have a machine. */
export type MachineTable = MachineOf['table'];

export interface Transition {
  readonly table: MachineTable;
  readonly id: string;
  readonly to: string;
  /** Only from these states, where the operation is narrower than the machine. */
  readonly from?: readonly string[];
  /**
   * The operation whose row of the machine allows the change, when the operation that runs makes it as a
   * part of its own work: confirming a fact retires the fact it replaces, as `fact.retire` would.
   */
  readonly as?: MainOperationName | AdminOperationName;
  /** Other columns to write in the same statement: who, when, why. */
  readonly set?: Readonly<Record<string, unknown>>;
  /** Which event to write, where the row of the machine names more than one. */
  readonly event?: EventName;
  /** What the event carries besides. */
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface Transitioned {
  readonly from: string;
  readonly to: string;
  /** The row after the change. */
  readonly row: Readonly<Record<string, unknown>>;
  /** The number of the event, or null where the machine names no event for this change. */
  readonly event: number | null;
}

export interface MachinePort<Trx = unknown> {
  /**
   * Locks the row, checks that a row of the machine allows the change for this caller and this operation,
   * writes the new state with `set`, and writes the event. Throws `refuse.notFound` for a row that is not
   * there, and `refuse.state` with the state it is in, and the operation that fits, for a change that no row
   * of the machine allows. Two calls at once: the second waits for the lock and is refused.
   */
  transition(call: PortCall<Trx>, change: Transition): Promise<Transitioned>;
  /** Writes the event of a record that was just made, by the row of its machine that starts from nothing. */
  created(
    call: PortCall<Trx>,
    made: { table: MachineTable; id: string; state: string; product_id?: string | null; event?: EventName },
  ): Promise<number | null>;
}
