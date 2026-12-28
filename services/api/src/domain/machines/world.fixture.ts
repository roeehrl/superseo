/** What the tests of this folder share: one organization, callers of every kind, and rows made with no parents. */
import { createHash } from 'node:crypto';
import type { ApiCaller, EventToWrite, JobToQueue, PortCall } from '@superseo/api-contract/ports';
import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import { loadTenancyMap } from '@superseo/db/tenancy-map';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds } from '@superseo/testing';
import { createBuild } from '@superseo/testing/builders/build';
import { buildIdentity, buildMembership, buildOrganization } from '@superseo/testing/builders/tenancy';
import { CompiledQuery, sql } from 'kysely';
import { databaseCaller } from '../../pipeline/who.ts';
import { createMachines } from './transition.ts';

export function idOf(words: string): string {
  const hex = createHash('sha256').update(words).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const orgId = idOf('organization');
const identityId = idOf('identity');
const membershipId = idOf('membership');
const productId = idOf('product');

const person = {
  server: 'main',
  channel: 'page',
  orgId,
  identityId,
  membershipId,
  name: 'Dana Reyes',
  sessionId: idOf('session'),
} as const;

export const callers = {
  owner: { ...person, kind: 'person', role: 'owner' },
  member: { ...person, kind: 'person', role: 'member' },
  viewer: { ...person, kind: 'person', role: 'viewer' },
  agentOfOwner: {
    ...person,
    channel: 'mcp',
    kind: 'person_agent',
    role: 'owner',
    level: 'administer',
    loginId: null,
    tokenId: idOf('token'),
    clientName: 'A coding agent',
  },
  supervisor: {
    kind: 'platform_agent',
    server: 'main',
    channel: 'agent',
    orgId,
    agentType: 'supervisor',
    runId: idOf('run'),
    productId: null,
    operations: [],
  },
  admin: { ...person, kind: 'person', server: 'admin', role: 'owner', membershipId: null },
  support: { ...person, kind: 'support', role: null, supportSessionId: idOf('support'), mayWrite: true },
} as unknown as Readonly<
  Record<'owner' | 'member' | 'viewer' | 'agentOfOwner' | 'supervisor' | 'admin' | 'support', ApiCaller>
>;

export const jobCaller = (jobKind: string, server: 'main' | 'admin' = 'main'): ApiCaller =>
  ({ kind: 'job', server, channel: null, orgId, jobKind }) as ApiCaller;

const map = await loadTenancyMap();
export const shapeOf = (table: string) => {
  const shape = map.tables[table];
  if (shape === undefined) throw new Error(`${table} is not in the tenancy map`);
  return shape;
};
/** The tables that only the admin server writes. */
export const isPlatform = (table: string): boolean => {
  const shape = shapeOf(table);
  return 'apiWrite' in shape && !shape.apiWrite;
};

export interface World {
  readonly db: TestDatabase;
  readonly clock: ReturnType<typeof createTestClock>;
  readonly ids: ReturnType<typeof createTestIds>;
  readonly machines: ReturnType<typeof createMachines>;
  readonly productId: string;
  readonly membershipId: string;
  /** What the calls of `as` queued, in their order. */
  readonly queued: JobToQueue[];
  /** One row from the sample of the tenancy map, with these values. Nothing it points at has to exist. */
  insert(table: string, values?: Record<string, unknown>): Promise<string>;
  /** Removes the rows of every table that a test filled, and what was queued. */
  reset(): Promise<void>;
  /** Removes every row of a table, so that nothing of an earlier step stands in the way. */
  clear(table: string): Promise<void>;
  row(table: string, id: string): Promise<Record<string, unknown>>;
  events(id: string): Promise<{ name: string; state_before: string | null; state_after: string | null }[]>;
  query<Row>(text: string, values?: unknown[]): Promise<Row[]>;
  as<Result>(
    caller: ApiCaller,
    operation: string,
    work: (call: PortCall<Trx>) => Promise<Result>,
  ): Promise<Result>;
  /** A time relative to the clock. */
  at(ms: number): Date;
  close(): Promise<void>;
}

export async function createWorld(): Promise<World> {
  const clock = createTestClock();
  const ids = createTestIds(11);
  const db = await createTestDatabase({ clock });
  const build = createBuild(db.owner, clock);
  await buildIdentity(build, { id: identityId, name: 'Dana Reyes', email: 'dana@codonic.dev' });
  await buildOrganization(build, { id: orgId, name: 'Codonic', time_zone: 'Europe/Berlin' });
  await buildMembership(build, { id: membershipId, org_id: orgId, identity_id: identityId, role: 'owner' });
  const machines = createMachines({ hard: { agents: true } });
  const queued: JobToQueue[] = [];
  const filled = new Set<string>(['events', 'tasks']);
  let count = 0;

  async function query<Row>(text: string, values: unknown[] = []): Promise<Row[]> {
    return db.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await sql`set local role none`.execute(trx);
      const { rows } = await trx.executeQuery<Row>(CompiledQuery.raw(text, values));
      return rows;
    });
  }

  async function insert(table: string, values: Record<string, unknown> = {}): Promise<string> {
    count += 1;
    filled.add(table);
    const number = count;
    const id = (words: string) => idOf(`${number}:${words}`);
    const sample = shapeOf(table).sample({ index: 0, orgId, identityId, membershipId, id, at: SAMPLE_NOW });
    const row = { id: id('row'), ...sample, ...values };
    if ('product_id' in row && !('product_id' in values)) Object.assign(row, { product_id: productId });
    await db.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      // The keys to other tables are not checked, and nothing else is left out.
      await sql`set local role none`.execute(trx);
      await sql`set local session_replication_role = replica`.execute(trx);
      await trx
        .insertInto(table as 'facts')
        .values(row as never)
        .execute();
    });
    return String(row.id);
  }

  await insert('products', { id: productId, key: 'mrfix', name: 'MrFix' });

  async function clear(table: string): Promise<void> {
    await db.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await sql`set local role none`.execute(trx);
      await sql`set local session_replication_role = replica`.execute(trx);
      await sql`delete from ${sql.table(table)}`.execute(trx);
    });
  }

  const databaseOf = (caller: ApiCaller): Database => (caller.server === 'admin' ? db.admin : db.api);
  return {
    db,
    clock,
    ids,
    machines,
    productId,
    membershipId,
    queued,
    insert,
    query,
    clear,
    async reset() {
      for (const table of filled) if (table !== 'products') await clear(table);
      await query('delete from products where id <> $1', [productId]);
      queued.length = 0;
    },
    async row(table, id) {
      const [row] = await query<Record<string, unknown>>(`select * from ${table} where id = $1`, [id]);
      if (row === undefined) throw new Error(`${table} ${id} is not there`);
      return row;
    },
    events: (id) =>
      query('select name, state_before, state_after from events where record_id = $1 order by number, name', [
        id,
      ]),
    as: (caller, operation, work) =>
      databaseOf(caller).transaction(databaseCaller(caller, orgId), (trx) =>
        work({
          trx,
          caller,
          operation,
          orgId,
          clock,
          ids,
          async emit(event: EventToWrite) {
            const { number } = await trx
              .insertInto('events')
              .values({
                org_id: orgId,
                name: event.name,
                record_kind: event.record.kind,
                record_id: event.record.id,
                product_id: event.product_id ?? null,
                state_before: event.state_before ?? null,
                state_after: event.state_after ?? null,
                params: JSON.stringify(event.params ?? {}) as never,
                caller_kind: caller.kind,
                operation,
              })
              .returning('number')
              .executeTakeFirstOrThrow();
            return number;
          },
          async enqueue(job) {
            queued.push(job);
          },
        }),
      ),
    at: (ms) => new Date(clock.now().getTime() + ms),
    async close() {
      await db.drop();
    },
  };
}
