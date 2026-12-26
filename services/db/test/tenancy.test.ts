/**
 * Chapter 26 section 5, on the real migrations: the catalog check, the column conventions, and the isolation
 * test on every table of the tenancy map.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';
import { checkConventions, checkRoles, checkTenancy } from '../src/testing/schema-check.ts';
import { loadTenancyMap } from '../tenancy-map.ts';
import { describeIsolation } from './isolation.ts';

const map = await loadTenancyMap();
let db: TestDatabase;
let client: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
});
afterAll(async () => {
  await client?.end();
  await db?.drop();
});

describe('the catalog', () => {
  it('has every table and function of the map, with the policies and grants of its shape', async () => {
    expect(await checkTenancy(client, map)).toEqual([]);
  });

  it('keeps the column conventions', async () => {
    expect(await checkConventions(client)).toEqual([]);
  });

  it('has five roles of which only the owner and the backup pass the policies', async () => {
    expect(await checkRoles(client)).toEqual([]);
  });
});

describe('isolation', () => describeIsolation(map));
