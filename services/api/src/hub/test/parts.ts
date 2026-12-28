/** What the tests of the hub share. */
import { codonic, type TestApp } from '@superseo/api/testing';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Database } from '@superseo/db';
import { sessionOf, tokenOf } from '@superseo/testing/world';
import { createHub, type Hub } from '../hub.ts';
import { type WrittenEvent, writeEvent } from '../write.ts';

export const someId = (): string => globalThis.crypto.randomUUID();

/** Lets everything that is on its way arrive, until it is so. */
export async function until(isSo: () => boolean): Promise<void> {
  const began = performance.now();
  while (!isSo()) {
    if (performance.now() - began > 4000) throw new Error(`It never came to this: ${isSo}`);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

export function hubFor(app: TestApp, server: 'main' | 'admin' = 'main'): Hub {
  const { database, redis, clock, ids, config } = app[server].api;
  return createHub({ database, redis, clock, ids, hard: config.hard });
}

export const byToken = (app: TestApp, identityId: string, level: 'read_only' | 'operate' | 'administer') =>
  app.main.api.identify({ kind: 'token', value: tokenOf(identityId, level) });
export const bySession = (app: TestApp, identityId: string, server: 'main' | 'admin' = 'main') =>
  app[server].api.identify({ kind: 'session', value: sessionOf(identityId) });

export const jobIn = (orgId: string | null): ApiCaller => ({
  kind: 'job',
  server: 'main',
  channel: null,
  orgId,
  jobKind: 'sweep.timers',
});

export interface Told extends Partial<WrittenEvent> {
  readonly orgId?: string | null;
  readonly caller?: ApiCaller;
  readonly operation?: string | null;
  readonly database?: Database;
}

/** Writes one event in a transaction of its own, as the program does, and answers its number. */
export function tell(app: TestApp, told: Told = {}): Promise<number> {
  const { orgId = codonic.id, operation = null, database = app.database.api, ...event } = told;
  const caller = told.caller ?? jobIn(orgId);
  const forWhom = {
    kind: 'job',
    app: caller.server === 'admin' || orgId === null ? 'admin' : 'app',
    orgId: orgId ?? undefined,
  } as const;
  return database.transaction(forWhom, (trx) =>
    writeEvent(
      { trx, caller, operation, orgId, jobs: app.fakes.ports.jobs },
      { name: 'task.created', record: { kind: 'task', id: someId() }, ...event },
    ),
  );
}
