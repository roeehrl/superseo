/** The machines of chapter 21 sections 10 to 17, in the order of the chapter. */
import { z } from 'zod';
import { agentLoginMachine, apiTokenMachine } from './agent_login.ts';
import { browserProfileMachine, browserSessionMachine, handoffMachine } from './browser_session.ts';
import { connectionMachine } from './connection.ts';
import { leadMachine } from './lead.ts';
import { mailThreadMachine } from './mail_thread.ts';
import { mailboxMachine } from './mailbox.ts';
import { runMachine, runStepMachine } from './run.ts';
import { sequenceEnrollmentMachine, sequenceMachine, sequenceMessageMachine } from './sequence.ts';
import type { Machine } from './shape.b.ts';

export * from './agent_login.ts';
export * from './browser_session.ts';
export * from './connection.ts';
export * from './lead.ts';
export * from './mail_thread.ts';
export * from './mailbox.ts';
export * from './run.ts';
export * from './sequence.ts';
export * from './shape.b.ts';

export const machinesB = [
  leadMachine,
  mailThreadMachine,
  sequenceMachine,
  sequenceEnrollmentMachine,
  sequenceMessageMachine,
  mailboxMachine,
  browserSessionMachine,
  handoffMachine,
  browserProfileMachine,
  runMachine,
  runStepMachine,
  connectionMachine,
  agentLoginMachine,
  apiTokenMachine,
] as const satisfies readonly Machine[];

/** The table is the key of a machine: no table has two. */
export const machineBTableSchema = z.enum(machinesB.map((machine) => machine.table));
export type MachineBTable = z.infer<typeof machineBTableSchema>;

const byTable = new Map<string, Machine>(machinesB.map((machine) => [machine.table, machine]));

export function machineB(table: MachineBTable): Machine {
  const machine = byTable.get(table);
  if (machine === undefined) throw new Error(`Not in the manifest: ${table}`);
  return machine;
}

export type MachineBEvent = (typeof machinesB)[number]['events'][number];
