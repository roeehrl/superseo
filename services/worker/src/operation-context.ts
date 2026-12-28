/**
 * The context of an operation, made from the call of a job, so that a job uses the functions that the handlers
 * share (`services/api/src/domain`) as they are. The caller is the job, which is nobody's: no person, no login
 * and no product of its own.
 *
 * It calls no operation. A job that needs one calls it through `ctx.routes.asSystem`, in a transaction of its
 * own with its audit row.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { HardSwitches, WholePorts, WriteContext } from './api.ts';

export interface ContextParts {
  readonly ports: WholePorts;
  readonly hard: HardSwitches;
}

const none = (what: string) => (): never => {
  throw new Error(`A job ${what} through ctx.routes, and not inside its own transaction`);
};

/** `ctx` of a job is the second argument as it stands: `contextFor(call, ctx)`. */
export function contextFor(call: PortCall<Trx>, { ports, hard }: ContextParts): WriteContext {
  const { trx, caller, ids, clock, emit } = call;
  return {
    trx,
    caller,
    who: { membership_id: null, identity_id: null, login_id: null, run_id: null },
    server: caller.server,
    operation: call.operation ?? '',
    get orgId() {
      if (call.orgId === null) throw new Error(`${call.operation} works in no organization`);
      return call.orgId;
    },
    clock,
    ids,
    hard,
    now: clock.now(),
    port: call,
    files: ports.files,
    secrets: ports.secrets,
    guardrails: ports.guardrails,
    browser: ports.browser,
    page: ports.page,
    connectors: ports.connectors,
    get model(): never {
      throw new Error('A job calls a model through ctx.ports.model, outside every transaction');
    },
    productId: null,
    scopeOrgIds: null,
    inScope() {},
    needRole() {},
    outside() {
      throw new Error('A job must not drop outside text; handle it explicitly outside contextFor');
    },
    show() {},
    call: none('calls an operation'),
    callAdmin: none('calls an operation'),
    emit,
    record() {},
    unchanged() {},
    audit() {},
    enqueue: (job) => call.enqueue(job),
    transition: (change) => ports.machines.transition(call, change),
    created: (made) => ports.machines.created(call, made),
    trip: async (trip, record) => (await ports.release.trip(call, { trip, record })).paused,
    runApproved: none('runs an approved item'),
  };
}
