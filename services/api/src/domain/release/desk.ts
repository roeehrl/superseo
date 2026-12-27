/**
 * What the release rule works with: the call, the one way to change a state, and the hard form of the
 * switches. A handler makes one with `deskOf(ctx)`, the port from its parts.
 */
import type { EventName } from '@superseo/api-contract/manifest/events';
import type {
  MachinePort,
  MachineTable,
  PortCall,
  Transition,
  Transitioned,
} from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import type { HardSwitches } from '../../pipeline/switches.ts';
import { afterChange } from '../machines/after.ts';
import { moveRow } from '../machines/move.ts';
import { kindOf } from '../machines/registry.ts';

/** The part of a desk that a step of the platform's own needs. A port has it without the rest. */
export interface Act {
  readonly call: PortCall<Trx>;
  readonly trx: Trx;
  readonly orgId: string;
  readonly now: Date;
}

export interface Desk extends Act {
  readonly hard: HardSwitches;
  transition(change: Transition): Promise<Transitioned>;
}

const organizationOf = (call: PortCall<Trx>): string => {
  if (call.orgId === null) throw new Error(`${call.operation} releases for no organization`);
  return call.orgId;
};

export const actOf = (call: PortCall<Trx>): Act => ({
  call,
  trx: call.trx,
  orgId: organizationOf(call),
  now: call.clock.now(),
});

/** For a handler: `await giveApproval(deskOf(ctx), { ... })`. */
export const deskOf = (ctx: WriteContext): Desk => ({
  call: ctx.port,
  trx: ctx.trx,
  orgId: ctx.orgId,
  now: ctx.now,
  hard: ctx.hard,
  transition: ctx.transition,
});

/** For a port and for a job of the worker, which has the ports and no context. */
export const deskFor = (call: PortCall<Trx>, machines: MachinePort<Trx>, hard: HardSwitches): Desk => ({
  ...actOf(call),
  hard,
  transition: (change) => machines.transition(call, change),
});

/** The person or the agent in the columns `<verb>_by` and `<verb>_via_login_id`. */
export function byWhom(desk: Act) {
  const { caller } = desk.call;
  return {
    by: 'membershipId' in caller ? caller.membershipId : null,
    via: caller.kind === 'person_agent' ? caller.loginId : null,
    run: caller.kind === 'platform_agent' ? caller.runId : null,
  };
}

/** One step of a record along its machine. */
export interface Step {
  /** The states it may be in. In any other nothing happens. */
  readonly from: readonly string[];
  readonly to: string;
  readonly set?: Readonly<Record<string, unknown>>;
  /** An event of the record itself. A record that follows another writes none: the event of that one tells both. */
  readonly event?: EventName;
  readonly params?: Readonly<Record<string, unknown>>;
}

/**
 * Moves a record along its machine as a part of an act on another record: the draft and the task follow
 * their approval, and an approval follows its standing approval. It is the platform's own step, whoever
 * called, so only the states are held to the manifest and not the caller. A change that the manifest does not
 * have is a fault. Null: the record was in none of the states of `from`.
 */
export async function follow(
  desk: Act,
  table: MachineTable,
  id: string,
  step: Step,
): Promise<Readonly<Record<string, unknown>> | null> {
  const { by, via } = byWhom(desk);
  const { caller, operation } = desk.call;
  const moved = await moveRow(desk.trx, {
    table,
    id,
    orgId: desk.orgId,
    from: step.from,
    to: step.to,
    ...(step.set === undefined ? {} : { set: step.set }),
    now: desk.now,
    operation,
    who: {
      membershipId: by,
      identityId: 'identityId' in caller ? caller.identityId : null,
      loginId: via,
      sessionId: 'sessionId' in caller ? caller.sessionId : null,
    },
  });
  if (moved === null) return null;
  const { from, row } = moved;
  await afterChange(desk.call, { table, from, to: step.to, row, params: step.params });
  if (step.event !== undefined) {
    await desk.call.emit({
      name: step.event,
      record: { kind: kindOf(table), id },
      product_id: typeof row.product_id === 'string' ? row.product_id : null,
      state_before: from,
      state_after: step.to,
      ...(step.params === undefined ? {} : { params: step.params }),
    });
  }
  return row;
}
