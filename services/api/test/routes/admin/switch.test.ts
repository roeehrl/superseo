import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const reason = 'A test of the switch';

describe('switch.set', () => {
  test('sets a switch for one organization', async () => {
    expect(
      await app.staff.admin.ok('switch.set', {
        key: 'cloud_signed_in',
        org_id: codonic.id,
        is_on: true,
        reason,
      }),
    ).toMatchObject({ org_id: codonic.id, org_name: 'Codonic', is_on: true, on_means: 'allowed' });
    const { switches } = await app.staff.admin.ok('switch.list', { org_id: tidewater.id });
    expect(switches.filter((row) => row.key === 'cloud_signed_in' && row.is_on)).toEqual([]);
  });

  test('leaves read_only and mcp to the owner, and the kill switches to their own operation', async () => {
    expect(
      await app.staff.admin.refused('switch.set', { key: 'read_only', is_on: true, reason }),
    ).toMatchObject({
      reason: 'role',
      needs: 'owner',
    });
    const refusal = await app.staff.owner.refused('switch.set', {
      key: 'kill.outbound',
      is_on: true,
      reason,
    });
    expect(refusal).toMatchObject({ reason: 'invalid', field: 'key' });
    expect(refusal.next?.text).toContain('kill.outbound');
    expect(
      await app.staff.owner.refused('switch.set', { key: 'mcp', org_id: codonic.id, is_on: true, reason }),
    ).toMatchObject({ field: 'org_id' });
  });

  test('read_only stops every change of the main server, and can be lifted again', async () => {
    await app.staff.owner.ok('switch.set', { key: 'read_only', is_on: true, reason });
    expect(await app.as.owner.refused('settings.update', { time_zone: 'UTC' })).toMatchObject({
      reason: 'switch',
      next: { text: expect.stringContaining(reason) },
    });
    await app.as.owner.ok('settings.get', {});
    await app.staff.owner.ok('switch.set', { key: 'read_only', is_on: false, reason });
    await app.as.owner.ok('settings.update', { time_zone: 'UTC' });
  });

  test('mcp stops the calls of coding agents, and not those of people', async () => {
    await app.staff.owner.ok('switch.set', { key: 'mcp', is_on: true, reason });
    expect(await app.agent.administer.refused('settings.get', {})).toMatchObject({ reason: 'switch' });
    await app.as.viewer.ok('settings.get', {});
    await app.staff.owner.ok('switch.set', { key: 'mcp', is_on: false, reason });
    await app.agent.administer.ok('settings.get', {});
  });
});

describe('what a scoped admin sees', () => {
  test('only the organizations of the scope', async () => {
    for (const org_id of [codonic.id, tidewater.id]) {
      await app.staff.owner.ok('switch.set', { key: 'cloud_signed_in', org_id, is_on: true, reason });
    }
    const names = (rows: { org_name: string | null }[]) => new Set(rows.map((row) => row.org_name));
    expect(names((await app.staff.scoped.ok('switch.list', {})).switches)).toEqual(
      new Set([null, 'Codonic']),
    );
    expect(names((await app.staff.scoped.ok('switch.history', {})).items)).not.toContain('Tidewater');
    expect(names((await app.staff.admin.ok('switch.history', {})).items)).toContain('Tidewater');
    expect(await app.staff.scoped.refused('switch.list', { org_id: tidewater.id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

conforms('admin', 'switch', () => app, {
  'switch.list': () => ({}),
  'switch.history': () => ({}),
  'switch.set': () => ({ key: 'cloud_signed_in', is_on: true, reason }),
});
