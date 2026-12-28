/** The security events that no record has: chapter 25 section 9. Each pages the owner by its row. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createLog } from '../../src/log-writer.ts';
import { createSecurityNotes } from '../../src/security-notes.ts';

const hour = 3_600_000;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const kinds = async () => {
  const { items } = await app.staff.owner.ok('audit.security_list', {});
  return items.map(({ kind }) => kind);
};

test('a request to the admin server from the internet gets nothing, and is told once an hour', async () => {
  const from = (remoteAddress: string, url = '/healthz') =>
    app.admin.http.inject({ method: 'GET', url, remoteAddress });
  for (const inside of ['127.0.0.1', '100.101.102.103', '10.0.0.4'])
    expect((await from(inside)).statusCode, inside).toBe(200);
  expect(await kinds()).toEqual([]);
  const answer = await from('8.8.4.4');
  expect(answer.statusCode).toBe(404);
  expect(answer.body).toBe('');
  expect((await from('8.8.4.4', '/v1/audit/list')).statusCode).toBe(404);
  // Through the edge it is the address that the edge saw.
  const forwarded = await app.admin.http.inject({
    method: 'GET',
    url: '/healthz',
    remoteAddress: '10.0.0.4',
    headers: { 'x-forwarded-for': '8.8.8.8' },
  });
  expect(forwarded.statusCode).toBe(404);
  expect(await kinds()).toEqual(['admin_name_public']);
  // The main server is there for everybody.
  const main = await app.main.http.inject({ method: 'GET', url: '/healthz', remoteAddress: '8.8.4.4' });
  expect(main.statusCode).toBe(200);
});

test('something shaped like a secret on its way into the log is hidden, and told', async () => {
  const { database, server } = app.main.api;
  const notes = createSecurityNotes({
    server,
    clock: app.clock,
    database: () => database,
    log: () => undefined,
  });
  const lines: string[] = [];
  const told: Promise<void>[] = [];
  const log = createLog({
    level: 'info',
    clock: app.clock,
    write: (line) => void lines.push(line),
    onSecret: () => void told.push(notes.note('secret_in_log')),
  });
  const token = `ghp_${'a1B2'.repeat(9)}`;
  // A field that is named as a secret is left out by its name, and a line that is not written holds nothing.
  log.info({ token: 'whatever it is', url: 'https://pad.example/?page=2' }, 'A call');
  log.debug({ said: token }, 'Not written');
  expect(told).toEqual([]);
  log.error({ error: new Error(`GitHub refused ${token}`) }, 'A call failed');
  log.warn({ inside: [{ address: `https://pad.example/?access_token=${token}` }] }, 'Again');
  expect(told).toHaveLength(2);
  await Promise.all(told);
  expect(lines).toHaveLength(3);
  expect(lines.join('')).not.toContain(token);
  const found = async () => (await kinds()).filter((kind) => kind === 'secret_in_log');
  expect(await found()).toHaveLength(1);
  // What still goes on an hour later is told again.
  await app.clock.advance(hour);
  await notes.note('secret_in_log');
  const { rows } = await app.database
    .pool('superseo_owner')
    .query("select from security_events where kind = 'secret_in_log'");
  expect(rows).toHaveLength(2);
});
