import { codonic, createTestApp, staff, type TestApp } from '@superseo/api/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const reason = 'A test of the switch';

describe('the kill switches', () => {
  test('kill.outbound stops it for everyone, with its reason, its audit row and its event', async () => {
    expect(await app.staff.owner.call('kill.outbound', { on: true, reason })).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('every organization') },
    });
    expect((await app.staff.owner.ok('kill.list', {})).switches).toHaveLength(2);
    expect(await app.staff.owner.ok('kill.outbound', { on: true, reason })).toMatchObject({
      key: 'kill.outbound',
      is_on: true,
      org_id: null,
      reason,
      set_by: staff.owner.email,
    });
    expect((await app.events(null)).at(-1)).toMatchObject({
      name: 'pause.started',
      record_kind: 'feature_switch',
      params: { paused: 'platform', kind_of_work: 'outbound' },
    });
    // The same again changes nothing, so there is no second event.
    const before = (await app.events(null)).length;
    await app.staff.owner.ok('kill.outbound', { on: true, reason });
    expect(await app.events(null)).toHaveLength(before);
    await app.staff.owner.ok('kill.outbound', { on: false, reason });
    expect((await app.events(null)).at(-1)?.name).toBe('pause.ended');
  });

  test("kill.org_agents stops one organization's agents, and that organization reads who did it", async () => {
    await app.staff.owner.ok('kill.org_agents', { org_id: codonic.id, on: true, reason });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'pause.started',
      params: { kind_of_work: 'agents' },
    });
    const { rows } = await app.database
      .pool('superseo_owner')
      .query('select kind, operation, reason from access_log where org_id = $1', [codonic.id]);
    expect(rows).toContainEqual({ kind: 'admin_operation', operation: 'kill.org_agents', reason });
    expect((await app.staff.owner.ok('kill.list', {})).switches.at(-1)).toMatchObject({
      org_name: 'Codonic',
      is_on: true,
    });
    await app.staff.owner.ok('kill.org_agents', { org_id: codonic.id, on: false, reason });
    expect(
      await app.staff.owner.refused('kill.org_agents', {
        org_id: '00000000-0000-4000-8000-000000000001',
        on: true,
        reason,
      }),
    ).toMatchObject({ reason: 'not_found' });
  });

  test.each(['kill.outbound', 'kill.browser', 'kill.org_agents'] as const)(
    '%s is for the owner',
    async (name) => {
      const input = { on: true, reason, ...(name === 'kill.org_agents' ? { org_id: codonic.id } : {}) };
      expect(await app.staff.admin.refused(name, input)).toMatchObject({ reason: 'role', needs: 'owner' });
      expect(await app.staff.support.refused(name, input)).toMatchObject({ reason: 'role' });
      expect(await app.staffAgent.read_only.refused(name, input)).toMatchObject({ reason: 'level' });
      expect(await app.staff.owner.refused(name, { ...input, reason: '' })).toMatchObject({
        reason: 'invalid',
        field: 'reason',
      });
    },
  );

  test('kill.browser, by the coding agent of the owner', async () => {
    await app.staffAgent.administer.ok('kill.browser', { on: true, reason });
    const { items } = await app.staff.owner.ok('switch.history', { key: 'kill.browser' });
    expect(items[0]).toMatchObject({
      before: false,
      after: true,
      reason,
      by: 'Platform Owner',
      via: "The platform owner's coding agent",
    });
    await app.staff.owner.ok('kill.browser', { on: false, reason });
  });
});

conforms('admin', 'kill', () => app, {
  'kill.list': () => ({}),
  'kill.outbound': () => ({ on: true, reason }),
  'kill.org_agents': () => ({ org_id: codonic.id, on: true, reason }),
  'kill.browser': () => ({ on: true, reason }),
});
