/** The machines of the manifest by their table, and which of their rows a caller may use. Chapter 21 section 1. */
import { type AdminRole, type MainRole, mainRoleReaches } from '@superseo/api-contract/manifest/access';
import { type EventName, events } from '@superseo/api-contract/manifest/events';
import { machinesOfWork } from '@superseo/api-contract/manifest/machines/index.a';
import { machinesB } from '@superseo/api-contract/manifest/machines/index.b';
import { recordMachines } from '@superseo/api-contract/manifest/machines/index.c';
import type {
  Machine,
  MachineActor,
  MachineTransition,
} from '@superseo/api-contract/manifest/machines/shape.b';
import type { ApiCaller, MachineTable } from '@superseo/api-contract/ports';

/** A row of a transition table. Some machines name the job behind a row. */
export type Row = MachineTransition & { readonly job?: string };
export type StateMachine = Omit<Machine, 'transitions' | 'table'> & {
  readonly table: MachineTable;
  readonly state_column: string;
  readonly transitions: readonly Row[];
};

const every: readonly Machine[] = [
  ...Object.values(machinesOfWork),
  ...machinesB,
  ...Object.values(recordMachines),
];

/** Every machine that is a state column of a table. The gates of a task are entries of `tasks.gates` instead. */
export const stateMachines: readonly StateMachine[] = every.filter(
  (machine, index): machine is StateMachine =>
    machine.state_column !== null && every.findIndex(({ table }) => table === machine.table) === index,
);

const byTable = new Map(stateMachines.map((machine) => [machine.table, machine]));

export function machineOf(table: MachineTable): StateMachine {
  const machine = byTable.get(table);
  if (machine === undefined) throw new Error(`${table} has no machine`);
  return machine;
}

/** `facts` is `fact`, `opportunities` is `opportunity`: how an event names the table of its record. */
export function kindOf(table: string): string {
  if (table.endsWith('ies')) return `${table.slice(0, -3)}y`;
  return table.endsWith('s') && !table.endsWith('ss') ? table.slice(0, -1) : table;
}

/** The steps that are the platform's own code, also when they run inside somebody's call. */
const platformSteps: ReadonlySet<MachineActor> = new Set([
  'sender',
  'broker',
  'provider',
  'client',
  'release_step',
]);

const mainRoles = ['viewer', 'member', 'admin', 'owner'] as const satisfies readonly MainRole[];

const reached = (role: MainRole | AdminRole | null): MachineActor[] =>
  role === null ? [] : mainRoles.filter((needed) => mainRoleReaches(role as MainRole, needed));

/** The actors of chapter 21 section 1 that a caller is. */
export function actorsOf(caller: ApiCaller): ReadonlySet<MachineActor> {
  switch (caller.kind) {
    case 'person':
      return new Set([
        'person_only',
        ...(caller.server === 'admin' ? (['platform_admin'] as const) : reached(caller.role)),
      ]);
    case 'person_agent':
      return new Set(caller.server === 'admin' ? ['platform_admin'] : reached(caller.role));
    case 'platform_agent':
      return new Set(['supervisor']);
    case 'support':
      return new Set(caller.mayWrite ? ['platform_admin', 'viewer', 'member', 'admin'] : []);
    case 'job':
      return new Set(['job', ...platformSteps]);
  }
}

export interface Asked {
  readonly caller: ApiCaller;
  readonly operation: string;
}

/** The one job that decides in a person's place. Its rows are for no other job. */
export const defaultJob = 'decision.default';
export const isDefaultRow = (row: Row): boolean => row.events.includes('decision.defaulted');

/** Whether this caller, in this operation, is one who may cause what the row says. */
export function mayCause(row: Row, { caller, operation }: Asked): boolean {
  const actors = actorsOf(caller);
  const named = (row.operations as readonly string[]).includes(operation);
  if (caller.kind === 'job') {
    if (isDefaultRow(row) && caller.jobKind !== defaultJob) return false;
    return row.who.some((who) => actors.has(who));
  }
  if (row.operations.length > 0 && !named) return false;
  return row.who.some((who) => actors.has(who) || (named && platformSteps.has(who)));
}

/** The rows between two states, whoever asks. `from` is null for a record that is being made. */
export function rowsBetween(machine: StateMachine, from: string | null, to: string): readonly Row[] {
  return machine.transitions.filter((row) => {
    if (!row.to.includes(to)) return false;
    if (from === null) return row.from.length === 0;
    if (!row.from.includes(from)) return false;
    if (row.lands === 'same') return from === to;
    if (row.lands === 'other') return from !== to;
    return true;
  });
}

/** The rows that this caller may use. A row of the caller's own job goes before one of any job. */
export function rowsFor(rows: readonly Row[], asked: Asked): readonly Row[] {
  const open = rows.filter((row) => mayCause(row, asked));
  const { caller } = asked;
  if (caller.kind !== 'job') return open;
  const own = open.filter((row) =>
    caller.jobKind === defaultJob ? isDefaultRow(row) : row.job === caller.jobKind,
  );
  return own.length > 0 ? own : open;
}

/** The operation that would make the change, or else one that can act on the record as it is. */
export function operationThatFits(
  machine: StateMachine,
  from: string,
  to: string,
  asked: Asked,
): string | undefined {
  const actors = actorsOf(asked.caller);
  const other = (rows: readonly Row[]) =>
    rows
      .filter((row) => row.who.some((who) => actors.has(who)))
      .flatMap((row) => row.operations as readonly string[])
      .find((name) => name !== asked.operation);
  const leaving = machine.transitions.filter((row) => row.from.includes(from));
  return (
    other(rowsBetween(machine, from, to)) ??
    other(leaving) ??
    rowsBetween(machine, from, to)
      .flatMap((row) => row.operations as readonly string[])
      .find((name) => name !== asked.operation)
  );
}

const recordsOf = new Map<string, readonly string[]>(events.map((event) => [event.key, event.records]));

/**
 * The events of a row that are about this machine's own record. A row also names the event of another record
 * that changes with it, such as `approval.approved` beside a draft: that record's own change writes it.
 */
export function ownEvents(machine: StateMachine, row: Row, to: string): readonly EventName[] {
  const own = row.events.filter((name) => recordsOf.get(name)?.includes(machine.table)) as EventName[];
  // One row for two ends names the event of each: `session.finished` and `session.stopped`.
  const ofAnotherEnd = (name: string) =>
    row.to.some((state) => state !== to && name.endsWith(`.${state}`)) && !name.endsWith(`.${to}`);
  return own.filter((name) => !ofAnotherEnd(name));
}
