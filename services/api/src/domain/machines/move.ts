/**
 * One step of a record along its machine, for a change that is the platform's own whoever called: a record that
 * follows another, a token that ends with its login, a sign-in that makes a member of the staff active. It is held to
 * the states of the manifest and not to the caller. A change that the manifest does not have is a fault. Chapter 21
 * section 1.
 *
 * A change that somebody makes of a record goes through `ctx.transition`, which checks the caller and writes its event.
 */
import type { MachineTable } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { machineOf, rowsBetween } from './registry.ts';
import { type Entering, sideFields, type Values } from './side-fields.ts';

export interface Move {
  readonly table: MachineTable;
  readonly id: string;
  /** Left out for a record of the platform or of a person: it is found by its id alone. */
  readonly orgId?: string;
  /** The states it may be in. In any other nothing happens. */
  readonly from: readonly string[];
  readonly to: string;
  readonly set?: Values;
  readonly now: Date;
  readonly operation: string;
  readonly who?: Entering['who'];
}

const nobody = { membershipId: null, identityId: null, loginId: null };

/** Null: the record was in none of the states of `from`. */
export async function moveRow(
  trx: Trx,
  move: Move,
): Promise<{ readonly from: string; readonly row: Values } | null> {
  const { table, id, orgId, to, set = {}, now, operation, who = nobody } = move;
  const machine = machineOf(table);
  const held = await sql<Record<string, unknown>>`
    select * from ${sql.table(table)} where id = ${id} ${orgId === undefined ? sql`` : sql`and org_id = ${orgId}`}
    for update`.execute(trx);
  const row = held.rows[0];
  const from = String(row?.[machine.state_column]);
  if (row === undefined || !move.from.includes(from)) return null;
  if (rowsBetween(machine, from, to).length === 0) {
    throw new Error(`${table} has no change from ${from} to ${to}`);
  }
  const values = {
    ...sideFields(table, { from, to, row, set, now, operation, who }),
    [machine.state_column]: to,
  };
  const sets = Object.entries(values).map(([name, value]) => sql`${sql.ref(name)} = ${value}`);
  const written = await sql<Record<string, unknown>>`
    update ${sql.table(table)} set ${sql.join(sets)} where id = ${id} returning *`.execute(trx);
  const after = written.rows[0];
  if (after === undefined) throw new Error(`${table} ${id} is locked and was not written`);
  return { from, row: after };
}
