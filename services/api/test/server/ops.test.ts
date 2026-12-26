import { createTestApp, staff, type TestApp } from '@superseo/api/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { parseCommand, runOps } from '../../src/ops.ts';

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
