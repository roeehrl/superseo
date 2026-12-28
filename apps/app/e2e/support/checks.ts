/**
 * The four checks that every flow ends with: the audit rows exist, the events arrived in order, the cost ledger
 * has its rows, and no planted secret is in any log. Chapter 26 section 11.
 */
import { expect } from '@playwright/test';
import { codonic } from '../../../../packages/testing/src/world/index.ts';
import type { Platform } from './platform.ts';

export interface FlowEnd {
  /** The operations that the flow called and that change something. */
  readonly operations: readonly string[];
  /** The names of the events, in the order in which they had to come. Others may stand between them. */
  readonly events: readonly string[];
  /** The model tasks that the flow paid for. */
  readonly tasks: readonly string[];
  /** Values that were put into a store of secrets, or that a person typed into one. */
  readonly secrets: readonly string[];
  /** The organization of the flow. Left out: Codonic. Null: the platform itself. */
  readonly orgId?: string | null;
}

/** A call that did its work, or whose work a person lets go. */
const went = new Set(['ok', 'released', 'pending_approval']);

export async function endsWell(platform: Platform, flow: FlowEnd): Promise<void> {
  const { app } = platform;
  const orgId = flow.orgId === undefined ? codonic.id : flow.orgId;
  await platform.settle();

  for (const operation of flow.operations) {
    const rows = (await app.audit(operation)).filter((row) => went.has(row.outcome) && row.org_id === orgId);
    expect(rows.length, `audit rows of ${operation}`).toBeGreaterThan(0);
  }

  const events = await app.events(orgId);
  let from = 0;
  for (const name of flow.events) {
    const at = events.findIndex((event, index) => index >= from && event.name === name);
    expect(at, `${name} after ${events[from - 1]?.name ?? 'the start'}`).toBeGreaterThanOrEqual(0);
    from = at + 1;
  }
  for (const [index, event] of events.entries()) {
    const before = events[index - 1];
    if (before !== undefined)
      expect(event.at.getTime(), `${event.name} in its order`).toBeGreaterThanOrEqual(before.at.getTime());
  }

  const calls = await app.owner.transaction(
    { kind: 'job', app: 'app' },
    (trx) =>
      trx
        .selectFrom('model_calls')
        .selectAll()
        .where('org_id', orgId === null ? 'is' : '=', orgId)
        .execute(),
    { readOnly: true },
  );
  for (const task of flow.tasks) {
    expect(calls.filter((call) => call.task === task).length, `the ledger's rows of ${task}`).toBeGreaterThan(
      0,
    );
  }

  const said = [
    ...platform.log,
    ...calls.map((call) => JSON.stringify(call)),
    ...events.map((event) => JSON.stringify(event)),
    ...Object.values(platform.fakes.model).flatMap((provider) =>
      provider.requests.map((one) => JSON.stringify(one)),
    ),
  ];
  for (const secret of flow.secrets) {
    expect(said.filter((line) => line.includes(secret)).length, 'lines that hold a planted secret').toBe(0);
  }
  expect(
    platform.jobs.filter(({ outcome }) => outcome === 'failed'),
    'jobs that gave up',
  ).toEqual([]);
}
