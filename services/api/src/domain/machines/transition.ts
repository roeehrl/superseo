/** The one function by which every handler and every job changes the state of a record. Chapter 21 section 1. */
import type { EventName } from '@superseo/api-contract/manifest/events';
import { refuse } from '@superseo/api-contract/ops';
import type {
  MachinePort,
  MachineTable,
  PortCall,
  Transition,
  Transitioned,
} from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { addPlacementMechanismChecks, addTaskMechanismChecks } from '../metrics/mechanism-checks.ts';
import { actOf } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { fillOpenProposals } from '../releases/examples.ts';
import { countGivenUp } from '../releases/misses.ts';
import { offerByHand } from '../tasks_drafts/offer-by-hand.ts';
import { afterChange } from './after.ts';
import { auditDecision } from './call.ts';
import { decisionName, waitHoursOf } from './decision-records.ts';
import { guard, type HardAgents } from './guards.ts';
import {
  isDefaultRow,
  kindOf,
  machineOf,
  operationThatFits,
  ownEvents,
  type Row,
  rowsBetween,
  rowsFor,
  type StateMachine,
} from './registry.ts';
import { type Entering, firstFields, reasonOf, sideFields, type Values } from './side-fields.ts';

const words = (state: string): string => state.replaceAll('_', ' ');
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function whoOf(call: PortCall<Trx>): Entering['who'] {
  const { caller } = call;
  return {
    membershipId: 'membershipId' in caller ? (caller.membershipId ?? null) : null,
    identityId: 'identityId' in caller ? caller.identityId : null,
    loginId: caller.kind === 'person_agent' ? caller.loginId : null,
    sessionId: caller.kind === 'person' ? caller.sessionId : null,
  };
}

async function lock(trx: Trx, table: MachineTable, id: string): Promise<Values | undefined> {
  const { rows } = await sql<Record<string, unknown>>`
    select * from ${sql.table(table)} where id = ${id} for update`.execute(trx);
  return rows[0];
}

async function write(trx: Trx, table: MachineTable, id: string, values: Values): Promise<Values> {
  const sets = Object.entries(values).map(([column, value]) => sql`${sql.ref(column)} = ${value}`);
  const { rows } = await sql<Record<string, unknown>>`
    update ${sql.table(table)} set ${sql.join(sets)} where id = ${id} returning *`.execute(trx);
  const row = rows[0];
  if (row === undefined) throw new Error(`${table} ${id} is locked and was not written`);
  return row;
}

/** The names to write. One that the caller names goes alone, beside the mark of a default. */
function eventsOf(
  machine: StateMachine,
  rows: readonly Row[],
  to: string,
  named: EventName | undefined,
): readonly EventName[] {
  const taken = rows.some(isDefaultRow) ? (['decision.defaulted'] as const) : [];
  if (named !== undefined) return [...new Set([named, ...taken])];
  const own = [...new Set(rows.flatMap((row) => ownEvents(machine, row, to)))].filter(
    (name) => name !== 'decision.defaulted',
  );
  if (own.length > 1) {
    throw new Error(`Say which event the change of ${machine.table} to ${to} writes: ${own.join(', ')}`);
  }
  return [...own, ...taken];
}

interface Told {
  readonly id: string;
  readonly productId: string | null;
  readonly from: string | null;
  readonly to: string;
  readonly params: Values | undefined;
}

/** Writes the events in their order. The number of the first is the change's own. */
async function tell(
  call: PortCall<Trx>,
  machine: StateMachine,
  names: readonly EventName[],
  { id, productId, from, to, params }: Told,
): Promise<number | null> {
  let first: number | null = null;
  for (const name of names) {
    const number = await call.emit({
      name,
      record: { kind: kindOf(machine.table), id },
      product_id: productId,
      state_before: from,
      state_after: to,
      ...(params === undefined ? {} : { params }),
    });
    first ??= number;
  }
  return first;
}

/** A mailbox goes back to the state it had. The other rows of the manifest say themselves where they land. */
const landsBefore = (row: Row, held: Values, to: string): boolean =>
  row.lands !== 'before' || held.state_before === null || held.state_before === to;

/** A change that comes with a reason in words is refused without one. */
function needReason(table: MachineTable, to: string, values: Values): void {
  const column = reasonOf[table]?.[to];
  if (column === undefined) return;
  const reason = values[column];
  if (typeof reason !== 'string' || reason.trim() === '') throw refuse.invalid(column, 'Give the reason.');
}

/**
 * The audience is confirmed with its campaign. One whose own default was undone, or that a person has to look
 * at, is not decided here either, and then its campaign waits with it (21 section 26).
 */
async function confirmAudience(call: PortCall<Trx>, id: string, from: string): Promise<void> {
  const now = call.clock.now();
  const updated = await call.trx
    .updateTable('audiences')
    .set({ state: 'confirmed', confirmed_at: now, defaulted_at: now })
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .where('state', '=', 'proposed')
    .where('default_action', '<>', 'wait')
    .returning(['id', 'product_id', 'default_action', 'answer_by'])
    .executeTakeFirst();
  if (updated !== undefined) {
    const productId = text(updated.product_id);
    const record = { kind: 'audience', id: updated.id } as const;
    await call.emit({
      name: 'decision.defaulted',
      record,
      product_id: productId,
      state_before: 'proposed',
      state_after: 'confirmed',
      params: { default_action: updated.default_action, answer_by: updated.answer_by },
    });
    return;
  }
  const audience = await call.trx
    .selectFrom('audiences')
    .select('state')
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (audience?.state !== 'confirmed') {
    throw refuse.state(from, 'Its audience waits for a person.', 'audience.confirm');
  }
}

async function transition(hard: HardAgents, call: PortCall<Trx>, change: Transition): Promise<Transitioned> {
  const { table, id, to } = change;
  const machine = machineOf(table);
  const held = await lock(call.trx, table, id);
  if (held === undefined) throw refuse.notFound(machine.record.toLowerCase());
  const from = String(held[machine.state_column]);
  const asked = { caller: call.caller, operation: change.as ?? call.operation };

  const between = rowsBetween(machine, from, to).filter((row) => landsBefore(row, held, to));
  const rows = rowsFor(between, asked);
  if (rows.length === 0 || (change.from !== undefined && !change.from.includes(from))) {
    const why =
      between.length === 0 || rows.length > 0
        ? `It cannot become ${words(to)} from there.`
        : 'This change is made in another way.';
    throw refuse.state(words(from), why, operationThatFits(machine, from, to, asked));
  }

  const byDefault = rows.some(isDefaultRow);
  const operation = byDefault ? 'decision.default' : asked.operation;
  const set = change.set ?? {};
  await guard({ call, hard, from, to, row: held, set, operation, byDefault }, table);

  const now = call.clock.now();
  const entering: Entering = { from, to, row: held, set, now, operation, who: whoOf(call) };
  const values = {
    ...sideFields(table, entering),
    [machine.state_column]: to,
    ...(byDefault ? { defaulted_at: now } : {}),
  };
  if (from !== to) needReason(table, to, { ...held, ...values });
  const row = await write(call.trx, table, id, values);
  if (byDefault && table === 'campaigns') await confirmAudience(call, String(held.audience_id), from);

  const productId = table === 'products' ? id : text(row.product_id);
  const event = await tell(call, machine, eventsOf(machine, rows, to, change.event), {
    id,
    productId,
    from,
    to,
    params: byDefault
      ? { ...change.params, default_action: held.default_action, answer_by: held.answer_by }
      : change.params,
  });
  if (table === 'drafts' && to === 'stale') {
    // Nothing leaves on a check that no longer holds, whichever yes let it out (21 section 6). The draft keeps
    // its new state, and what waited with it goes back to the work.
    const reason = text(row.stale_reason);
    await cancelAbout(
      actOf(call),
      { draft_id: id },
      { reason: reason === null ? 'Its draft is stale' : `Its draft is stale: ${reason}` },
    );
  }
  await afterChange(call, { table, from, to, row, params: change.params });
  // By hand the person is asked once the text or the brief is there (19 section 7, step 7).
  if (table === 'drafts' && (to === 'ready' || to === 'flagged')) await offerByHand(actOf(call), id);
  // A scope that was proposed before its drafts were there takes them up as they pass their checks.
  if (table === 'drafts' && to === 'ready') await fillOpenProposals(actOf(call), id);
  // Its item never comes to the release step, so a scope that would have let it go hears of it here.
  if (table === 'drafts' && to === 'flagged') await countGivenUp(actOf(call), id);
  if (byDefault) {
    await auditDecision(call, {
      record: { kind: kindOf(table), id },
      name: decisionName(table, held),
      productId,
      details: {
        by_default: true,
        default_action: held.default_action,
        answer_by: held.answer_by,
        default_wait_hours: await waitHoursOf(call, table, kindOf(table), held),
      },
    });
  }
  return { from, to, row, event };
}

/** For a record that was just inserted: the times that its timers need, and the event that it was made. */
async function created(
  call: PortCall<Trx>,
  made: { table: MachineTable; id: string; state: string; product_id?: string | null; event?: EventName },
): Promise<number | null> {
  const { table, id, state } = made;
  const machine = machineOf(table);
  const rows = rowsFor(rowsBetween(machine, null, state), { caller: call.caller, operation: call.operation });
  if (rows.length === 0) throw new Error(`${call.operation} makes no row of ${table} in ${state}`);
  const row = await lock(call.trx, table, id);
  if (row === undefined) throw new Error(`${table} ${id} was not inserted before its event`);
  const values = firstFields(table, {
    to: state,
    row,
    now: call.clock.now(),
    operation: call.operation,
    who: whoOf(call),
  });
  if (Object.keys(values).length > 0) await write(call.trx, table, id, values);
  if (table === 'tasks') await addTaskMechanismChecks(call, row);
  if (table === 'placements') await addPlacementMechanismChecks(call, row);
  return tell(call, machine, eventsOf(machine, rows, state, made.event), {
    id,
    productId: table === 'products' ? id : (made.product_id ?? text(row.product_id)),
    from: null,
    to: state,
    params: undefined,
  });
}

export const createMachines = ({ hard }: { readonly hard: HardAgents }): MachinePort<Trx> => ({
  transition: (call, change) => transition(hard, call, change),
  created,
});
