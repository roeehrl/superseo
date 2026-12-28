import { createTestApp, staff, type TestApp } from '@superseo/api/testing';
import { createTestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { parseCommand, parseFirstOwner, runOps } from '../../src/ops.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const files: Record<string, string> = { '/input.json': '{"key":"cloud_signed_in","reason":"From a file"}' };
const io = { readFile: (path: string) => files[path] ?? '', readStdin: async () => '' };
const run = (...argv: string[]) => runOps(app.admin.api, argv, io);

test('reads a command', () => {
  expect(parseCommand(['call', 'a.b', '--on', '--name', 'x', '--count', '5', '--confirm'])).toEqual({
    operation: 'a.b',
    readOnly: false,
    fields: new Map<string, string | true>([
      ['on', true],
      ['name', 'x'],
      ['count', '5'],
    ]),
    file: undefined,
    confirm: true,
    as: undefined,
  });
  expect(() => parseCommand(['do', 'a.b'])).toThrow('ops <call|read>');
});

test('runs an operation as the platform owner, through the pipeline', async () => {
  expect(await run('call', 'kill.outbound', '--on')).toMatchObject({ status: 'needs_confirm' });
  expect(await run('call', 'kill.outbound', '--on', '--confirm')).toMatchObject({
    status: 'ok',
    data: { is_on: true, reason: 'Run with the ops tool', set_by: staff.owner.email },
  });
  expect(await app.audit('kill.outbound')).toContainEqual(
    expect.objectContaining({ outcome: 'ok', channel: 'ops', identity_id: staff.owner.identityId }),
  );
  expect(
    await run('call', 'switch.set', '--file', '/input.json', '--is_on', 'true', '--confirm'),
  ).toMatchObject({
    data: { key: 'cloud_signed_in', reason: 'From a file' },
  });
  expect(await run('read', 'switch.list')).toMatchObject({ status: 'ok' });
});

test('has no power of its own', async () => {
  await expect(run('read', 'kill.outbound', '--on')).rejects.toThrow('use ops call');
  await expect(run('call', 'settings.get')).rejects.toThrow('no settings.get');
  await expect(run('read', 'switch.list', '--as', 'nobody@superseo.example')).rejects.toThrow(
    'no such owner',
  );
  expect(await run('call', 'kill.outbound', '--off', '--confirm')).toMatchObject({
    status: 'refused',
    refusal: { reason: 'invalid' },
  });
});

const runWithStdin = (stdin: string, ...argv: string[]) =>
  runOps(app.admin.api, argv, {
    readFile: (path: string) => files[path] ?? '',
    readStdin: async () => stdin,
  });

test('reads secret stdin as JSON object for non-text secret fields and plain string otherwise', async () => {
  const list = await run('read', 'connector.list', '--limit', '50');
  if (list.status !== 'ok') throw new Error(`Expected ok, got ${list.status}`);
  const google = (list.data as { items: Array<{ id: string; provider: string }> }).items.find(
    (item) => item.provider === 'google',
  );
  expect(google).toBeDefined();
  const saved = await runWithStdin(
    '{"client_id":"test-id","client_secret":"test-secret"}',
    'call',
    'connector.key_set',
    '--connector_id',
    google?.id ?? '',
  );
  expect(saved).toMatchObject({ status: 'ok', data: { provider: 'google', key: { is_set: true } } });
  const badJson = await runWithStdin(
    '{not-json',
    'call',
    'connector.key_set',
    '--connector_id',
    google?.id ?? '',
  );
  expect(badJson).toMatchObject({ status: 'refused', refusal: { reason: 'invalid' } });
  const provider = await runWithStdin(
    'sk-test-plain-0123456789',
    'call',
    'provider.key_set',
    '--provider',
    'anthropic',
  );
  expect(provider).toMatchObject({ status: 'ok' });
});

describe('first-owner', () => {
  test('validates arguments and normalizes email', () => {
    expect(parseFirstOwner(['first-owner', ' Owner@Example.COM '])).toBe('owner@example.com');
    expect(() => parseFirstOwner(['first-owner'])).toThrow('ops first-owner <email>');
    expect(() => parseFirstOwner(['first-owner', 'a@b.example', 'extra'])).toThrow('ops first-owner <email>');
    expect(() => parseFirstOwner(['first-owner', 'not-an-email'])).toThrow('Not a valid email');
  });

  test('refuses when an owner already exists and on the main route table', async () => {
    await expect(run('first-owner', 'second@superseo.example')).rejects.toThrow('already has an owner');
    await expect(runOps(app.main.api, ['first-owner', 'second@superseo.example'], io)).rejects.toThrow(
      'ROUTE_TABLE=admin',
    );
  });

  test('creates the first owner on an empty platform_staff table and refuses any second attempt', async () => {
    const empty = await createTestDatabase();
    try {
      const api = { ...app.admin.api, database: empty.admin };
      const first = await runOps(api, ['first-owner', 'Founder@Superseo.Example'], io);
      expect(first).toMatchObject({
        status: 'ok',
        data: { email: 'founder@superseo.example', role: 'owner', state: 'invited' },
      });
      await expect(runOps(api, ['first-owner', 'other@superseo.example'], io)).rejects.toThrow(
        'already has an owner',
      );
      await expect(runOps(api, ['first-owner', 'founder@superseo.example'], io)).rejects.toThrow(
        'already has an owner',
      );
      const { rows } = await empty
        .pool('superseo_owner')
        .query<{ email: string; role: string; state: string; identity_id: string | null }>(
          'select email, role, state, identity_id from platform_staff',
        );
      expect(rows).toEqual([
        { email: 'founder@superseo.example', role: 'owner', state: 'invited', identity_id: null },
      ]);
    } finally {
      await empty.drop();
    }
  });
});
