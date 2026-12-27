/** `app.delete_organization` on the real migrations, with a row in every table of the tenancy map: chapter 02. */
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';
import { insertStatement, sampleWorld } from '../src/testing/sample.ts';
import { loadTenancyMap } from '../tenancy-map.ts';

const map = await loadTenancyMap();
const a = sampleWorld('a');
const b = sampleWorld('b');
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

const tablesWith = async (column: string) =>
  (
    await client.query<{ name: string }>(
      `select c.relname as name from pg_class c join pg_attribute t on t.attrelid = c.oid
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
          and t.attname = $1 and not t.attisdropped order by 1`,
      [column],
    )
  ).rows.map(({ name }) => name);
async function countOf(org: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of await tablesWith('org_id')) {
    const { rows } = await client.query<{ n: number }>(
      `select count(*)::int as n from ${pg.escapeIdentifier(table)} where org_id = $1`,
      [org],
    );
    if (rows[0]?.n) counts[table] = rows[0].n;
  }
  return counts;
}

it('removes every row of the organization, whatever holds what, and none of another', async () => {
  await client.query('begin');
  // The samples point at records that are not there, so they are written without their keys being checked.
  await client.query('set local session_replication_role = replica');
  const its = new Set(await tablesWith('org_id')).add('organizations');
  for (const [table, shape] of Object.entries(map.tables).filter(([name]) => its.has(name)))
    for (const w of [a, b]) {
      const { text, values } = insertStatement(table, shape.sample(w));
      await client.query(text, values);
    }
  await client.query('set local session_replication_role = origin');
  await client.query('commit');
  const before = await countOf(b.orgId);
  expect(Object.keys(before).length).toBeGreaterThan(120);

  const deleted = async () =>
    (await client.query('select app.delete_organization($1, $2, null) as yes', [a.orgId, 'org.data_delete']))
      .rows[0].yes;
  expect(await deleted()).toBe(true);
  expect(await countOf(a.orgId)).toEqual({});
  expect(await countOf(b.orgId)).toEqual(before);
  expect(await deleted()).toBe(false);
});

it('removes an organization whose released sequence, approval and people hold each other', async () => {
  await client.query('begin');
  const org = '00000000-0000-4000-8000-0000000000c1';
  const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
  const add = async (table: string, row: Record<string, unknown>) => {
    const { text, values } = insertStatement(table, row);
    await client.query(text, values);
  };
  await add('organizations', { id: org, name: 'Held' });
  await add('identities', { id: id(1), email: 'held@people.example', name: 'Held' });
  await add('memberships', { id: id(2), org_id: org, identity_id: id(1), role: 'owner' });
  await add('products', { id: id(3), org_id: org, key: 'held', name: 'Held' });
  await add('mailboxes', {
    id: id(4),
    org_id: org,
    owner_member_id: id(2),
    address: 'held@people.example',
    domain: 'people.example',
    state: 'removed',
  });
  await add('approvals', {
    ...map.tables.approvals?.sample(a),
    id: id(5),
    org_id: org,
    product_id: id(3),
    state: 'approved',
    decided_by: id(2),
    decided_at: a.at,
    decided_channel: 'app',
    decided_session_id: id(7),
    use_by: a.at,
  });
  await add('sequences', {
    ...map.tables.sequences?.sample(a),
    id: id(6),
    org_id: org,
    product_id: id(3),
    state: 'running',
    mailbox_id: id(4),
    approval_id: id(5),
    payload_hash: Buffer.alloc(32),
    not_after: a.at,
  });
  const { rows } = await client.query('select app.delete_organization($1, $2, null) as yes', [org, 'x']);
  expect(rows).toEqual([{ yes: true }]);
  expect(await countOf(org)).toEqual({});
  await client.query('rollback');
});
