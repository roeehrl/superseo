/**
 * The isolation test of chapter 26 section 5, for every table of a tenancy map: one row for each of two
 * organizations, and what each role and each caller can read and write of them.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Caller, setCaller } from '../src/caller.ts';
import type { DatabaseRole } from '../src/pool.ts';
import type { TableShape, TenancyMap } from '../src/tenancy.ts';
import { createTestDatabase, type TestDatabaseOptions } from '../src/testing/index.ts';
import { insertStatement, platformSample, sampleWorld } from '../src/testing/sample.ts';

const a = sampleWorld('a');
const b = sampleWorld('b');
const nobody: Caller = { kind: 'job', app: 'app' };
const personOfA: Caller = { kind: 'person', app: 'app', orgId: a.orgId, identityId: a.identityId };
const colleagueOfA: Caller = { ...personOfA, identityId: a.id('colleague') };
const adminOf = (caller: Partial<Caller>): Caller => ({ kind: 'person', app: 'admin', ...caller });

/** What a statement did: how many rows it reached, or that it was refused. */
type Outcome = number | 'refused';
const REFUSED = '42501';
const TAKEN = '23505';

/** The statement of src/caller.ts, for a plain connection. */
function compile(caller: Caller): { text: string; values: string[] } {
  const node = setCaller(caller, new Date('2027-01-12T09:00:00Z')).toOperationNode() as unknown as {
    sqlFragments: string[];
    parameters: { value: string }[];
  };
  const text = node.sqlFragments.reduce((sum, part, index) => `${sum}$${index}${part}`);
  return { text, values: node.parameters.map(({ value }) => value) };
}

/** Declares the tests. A database of its own is made for them. */
export function describeIsolation(map: TenancyMap, options: TestDatabaseOptions = {}): void {
  let client: pg.Client;
  let drop: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    const db = await createTestDatabase(options);
    drop = db.drop;
    client = new pg.Client({ connectionString: db.url });
    await client.connect();
  });
  afterAll(async () => {
    await client?.end();
    await drop?.();
  });

  async function as<Result>(
    role: DatabaseRole,
    caller: Caller,
    work: () => Promise<Result>,
  ): Promise<Result | 'refused'> {
    await client.query('savepoint step');
    try {
      await client.query(`set local role ${role}`);
      const { text, values } = compile(caller);
      await client.query(text, values);
      return await work();
    } catch (error) {
      if ((error as pg.DatabaseError).code === REFUSED) return 'refused';
      throw error;
    } finally {
      await client.query('rollback to savepoint step');
    }
  }

  describe.each(Object.entries(map.tables))('%s', (table, shape) => {
    const name = pg.escapeIdentifier(table);
    const place = `(tableoid::text || ctid::text)`;
    let rows: { a: string; b: string; platform: string | null };

    const run = async (text: string, values: unknown[] = []): Promise<number> =>
      (await client.query(text, values)).rowCount ?? 0;
    const add = async (row: Record<string, unknown>): Promise<string> => {
      const { text, values } = insertStatement(table, row);
      return (
        (await client.query<{ place: string }>(`${text} returning ${place} as place`, values)).rows[0]
          ?.place ?? ''
      );
    };
    const count = (where: string) => run(`select from ${name} where ${place} = $1`, [where]);

    /** Which of the sample rows a caller reads: 'a', 'b' and 'platform'. */
    const reads = (role: DatabaseRole, caller: Caller) =>
      as(role, caller, async () => {
        const seen: string[] = [];
        for (const [key, where] of Object.entries(rows)) if (where && (await count(where))) seen.push(key);
        return seen;
      });
    const inserts = (role: DatabaseRole, caller: Caller, row: Record<string, unknown>): Promise<Outcome> =>
      as(role, caller, async () => {
        const { text, values } = insertStatement(table, row);
        try {
          return await run(text, values);
        } catch (error) {
          // The policy comes before the unique index, so the row was allowed.
          if ((error as pg.DatabaseError).code === TAKEN) return 1;
          throw error;
        }
      });
    const updates = (role: DatabaseRole, caller: Caller, where: string): Promise<Outcome> =>
      as(role, caller, () => run(`update ${name} set created_at = created_at where ${place} = $1`, [where]));
    const deletes = (role: DatabaseRole, caller: Caller, where: string): Promise<Outcome> =>
      as(role, caller, () => run(`delete from ${name} where ${place} = $1`, [where]));

    const inTransaction = (work: () => Promise<void>) => async () => {
      await client.query('begin');
      try {
        // The rows of other tables that a sample points at are not there, so the foreign keys are not checked.
        await client.query('set local session_replication_role = replica');
        rows = {
          a: await add(shape.sample(a)),
          b: await add(shape.sample(b)),
          platform: hasPlatformRows(shape)
            ? await add(platformSample(shape, sampleWorld('a', 'platform')))
            : null,
        };
        await work();
      } finally {
        await client.query('rollback');
      }
    };

    const isForEveryone =
      shape.shape === 'platform' || (shape.shape === 'secret' && shape.holder === 'platform');
    const readsPlatformRows = hasPlatformRows(shape) && shape.platformRows === 'shared';
    const apiWrites = isForEveryone
      ? shape.shape === 'platform' && shape.apiWrite
      : !('apiWrite' in shape) || shape.apiWrite;
    const changes = shape.shape !== 'log' && !shape.appendOnly;

    it(
      'shows the main app what is the caller’s',
      inTransaction(async () => {
        const own = isForEveryone ? ['a', 'b'] : ['a', ...(readsPlatformRows ? ['platform'] : [])];
        expect(await reads('superseo_api', personOfA)).toEqual(own);
        expect(await reads('superseo_api', nobody)).toEqual(
          own.filter((key) => isForEveryone || key === 'platform'),
        );
      }),
    );

    it(
      'lets the main app write what is the caller’s',
      inTransaction(async () => {
        const mine = shape.sample(sampleWorld('a', 'second'));
        const theirs = shape.sample(sampleWorld('b', 'second'));
        expect(await inserts('superseo_api', personOfA, mine)).toBe(apiWrites ? 1 : 'refused');
        expect(await updates('superseo_api', personOfA, rows.a)).toBe(apiWrites && changes ? 1 : 'refused');
        expect(await deletes('superseo_api', personOfA, rows.a)).toBe(apiWrites && changes ? 1 : 'refused');
        if (isForEveryone) return;
        expect(await inserts('superseo_api', personOfA, theirs)).toBe('refused');
        expect(await inserts('superseo_api', nobody, mine)).toBe('refused');
        expect(await updates('superseo_api', personOfA, rows.b)).toBe(apiWrites && changes ? 0 : 'refused');
        expect(await deletes('superseo_api', personOfA, rows.b)).toBe(apiWrites && changes ? 0 : 'refused');
      }),
    );

    if (hasPlatformRows(shape)) {
      it(
        'keeps platform rows out of the main app’s hands',
        inTransaction(async () => {
          const row = platformSample(shape, sampleWorld('a', 'second'));
          expect(await inserts('superseo_api', personOfA, row)).toBe('refused');
          const mayAdd = shape.platformRows === 'hidden' && apiWrites;
          expect(await inserts('superseo_api', nobody, row)).toBe(mayAdd ? 1 : 'refused');
          for (const caller of [personOfA, nobody]) {
            const none = apiWrites && changes ? 0 : 'refused';
            expect(await updates('superseo_api', caller, rows.platform ?? '')).toBe(none);
            expect(await deletes('superseo_api', caller, rows.platform ?? '')).toBe(none);
          }
        }),
      );
    }

    if (shape.shape === 'org_private') {
      it(
        'shows a colleague only what is shared',
        inTransaction(async () => {
          expect(await reads('superseo_api', colleagueOfA)).toEqual([]);
          expect(await deletes('superseo_api', colleagueOfA, rows.a)).toBe(0);
          rows = {
            ...rows,
            a: await add({ ...shape.sample(sampleWorld('a', 'shared')), [shape.sharedColumn]: true }),
          };
          expect(await reads('superseo_api', colleagueOfA)).toEqual(['a']);
        }),
      );
    }

    it(
      'shows the admin app what the map says',
      inTransaction(async () => {
        const [unnamed, named] = adminReads(shape);
        expect(await reads('superseo_admin', adminOf({ identityId: a.id('admin') }))).toEqual(unnamed);
        expect(await reads('superseo_admin', adminOf({ orgId: a.orgId, identityId: a.id('admin') }))).toEqual(
          named,
        );
        // The role alone opens nothing of a customer's: the transaction has to be the admin app's.
        if (hasReach(shape) && shape.adminRead !== 'none' && !shape.walled) {
          expect(await reads('superseo_admin', personOfA)).toEqual([]);
        }
      }),
    );

    it(
      'lets the admin app write what the map says',
      inTransaction(async () => {
        const row = shape.sample(sampleWorld('a', 'second'));
        const other = shape.sample(sampleWorld('b', 'second'));
        const named = adminOf({ orgId: a.orgId, identityId: a.identityId });
        const support: Caller = { ...named, kind: 'support' };
        if (hasReach(shape)) {
          const level = shape.walled ? 'none' : shape.adminWrite;
          expect(await inserts('superseo_admin', named, row)).toBe(level === 'named' ? 1 : 'refused');
          expect(await inserts('superseo_admin', support, row)).toBe(level === 'none' ? 'refused' : 1);
          expect(await inserts('superseo_admin', support, other)).toBe('refused');
          expect(await inserts('superseo_admin', adminOf({}), row)).toBe('refused');
          const reached = level === 'none' || !changes ? 'refused' : level === 'named' ? 1 : 0;
          expect(await updates('superseo_admin', named, rows.a)).toBe(reached);
          expect(await deletes('superseo_admin', named, rows.b)).toBe(reached === 'refused' ? 'refused' : 0);
        } else if (shape.shape === 'platform') {
          expect(await inserts('superseo_admin', named, row)).toBe(1);
          expect(await updates('superseo_admin', named, rows.a)).toBe(changes ? 1 : 'refused');
          expect(await inserts('superseo_admin', personOfA, row)).toBe('refused');
        } else if (shape.shape === 'person') {
          expect(await inserts('superseo_admin', named, row)).toBe(1);
          expect(await inserts('superseo_admin', named, other)).toBe('refused');
        } else {
          expect(await inserts('superseo_admin', support, row)).toBe('refused');
          expect(await updates('superseo_admin', support, rows.a)).toBe('refused');
        }
      }),
    );

    it(
      'is closed to the system role, and can only be read by the backup',
      inTransaction(async () => {
        const row = shape.sample(sampleWorld('a', 'second'));
        expect(await reads('superseo_system', personOfA)).toBe('refused');
        expect(await inserts('superseo_system', personOfA, row)).toBe('refused');
        expect(await reads('superseo_backup', nobody)).toEqual([
          'a',
          'b',
          ...(rows.platform ? ['platform'] : []),
        ]);
        expect(await inserts('superseo_backup', personOfA, row)).toBe('refused');
        expect(await deletes('superseo_backup', personOfA, rows.a)).toBe('refused');
      }),
    );
  });
}

type Reach = Extract<TableShape, { adminRead: unknown }>;

function hasReach(shape: TableShape): shape is Reach {
  return shape.shape === 'org' || shape.shape === 'log';
}

function hasPlatformRows(shape: TableShape): shape is Reach {
  return hasReach(shape) && shape.platformRows !== 'none';
}

/** What the admin app reads while no organization is named, and while a is. */
function adminReads(shape: TableShape): [unnamed: string[] | 'refused', named: string[] | 'refused'] {
  if (shape.shape === 'platform')
    return [
      ['a', 'b'],
      ['a', 'b'],
    ];
  if (shape.shape === 'person') return [[], []];
  if (!hasReach(shape) || shape.walled || shape.adminRead === 'none') return ['refused', 'refused'];
  const platform = hasPlatformRows(shape) ? ['platform'] : [];
  return [shape.adminRead === 'all' ? ['a', 'b', ...platform] : platform, ['a']];
}
