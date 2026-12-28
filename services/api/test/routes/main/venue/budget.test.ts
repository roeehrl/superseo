/** The paid reads of a month, through our own connector layer. Chapter 23 section 16. */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { type JsonValue, json } from '@superseo/db';
import { buildConnection, buildConnectionSecret } from '@superseo/testing/builders/connections_browser';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { asJob } from '../../../../src/domain/machines/call.ts';

let app: TestApp;
let reached: string[] = [];
const stored = (value: JsonValue) => json(value) as never;
const org_id = codonic.id;

beforeAll(async () => {
  app = await createTestApp({
    outside: async (address) => {
      reached.push(address instanceof Request ? address.url : String(address));
      return Response.json({ meta: { result_count: 0 } });
    },
  });
});
afterAll(() => app.close());

/** A connection with a credential that the host can open, as one that a person connected. */
async function connectedX(spent_micros: number) {
  const { id: connection_id } = await buildConnection(app.build, {
    org_id,
    provider: 'x',
    kind: 'network',
    state: 'healthy',
    scopes: ['tweet.read', 'users.read'],
    quota: stored({ paid: { month: '2027-01', spent_micros } }),
  });
  const { database, clock, ids, ports } = app.main.api;
  const id = ids.next();
  const credential = { client_id: 'a', client_secret: 'b', access_token: 'c', refresh_token: 'd' };
  const ciphertext = await asJob(
    { database, clock, ids, jobs: ports.jobs },
    { server: 'main', orgId: org_id, jobKind: 'connection.health_check' },
    (call) =>
      ports.secrets.seal(
        call,
        { table: 'connection_secrets', id },
        JSON.stringify({ credential, ends_at: null }),
      ),
  );
  await buildConnectionSecret(app.build, { id, org_id, connection_id, ciphertext });
  return connection_id;
}

test('a search stops at the budget of the month, and goes on in the next one', async () => {
  const { id: venue_id } = await buildVenue(app.build, {
    network: 'x',
    name: 'X',
    verify_state: 'verified',
    listen_route: 'api',
  });
  // Ten dollars a month, until somebody sets another budget.
  const connection_id = await connectedX(10_000_000);
  const search = { venue_id, query: 'cookie banner' };
  expect(await app.as.member.refused('venue.search', search)).toMatchObject({ reason: 'budget' });
  expect(reached).toEqual([]);
  expect((await app.find('connections', connection_id))?.quota).toEqual({
    paid: { month: '2027-01', spent_micros: 10_000_000 },
  });
  app.clock.set(new Date('2027-02-01T00:00:01Z'));
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('sessions')
      .set({ expires_at: new Date('2027-03-01T00:00:00Z'), last_used_at: app.clock.now() })
      .where('identity_id', '=', people.lin.identityId)
      .execute(),
  );
  expect(await app.as.member.ok('venue.search', search)).toMatchObject({ results: [] });
  expect(reached).toHaveLength(1);
  reached = [];
});
