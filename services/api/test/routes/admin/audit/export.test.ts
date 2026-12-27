/** The file of a range of the audit log, and the security events. */
import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { buildAuditEntry, buildSecurityEvent } from '@superseo/testing/builders/mcp_events_platform';
import { loginIdOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const { dana } = people;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

describe('audit.export', () => {
  test('lists a file of the platform, and queues the job that makes it', async () => {
    const row = (at: string, more: Partial<Parameters<typeof buildAuditEntry>[1]> = {}) =>
      buildAuditEntry(app.build, {
        org_id: null,
        app: 'admin',
        operation: 'price.set',
        identity_id: staff.owner.identityId,
        at: new Date(at),
        ...more,
      });
    await row('2027-01-03T23:59:59Z');
    await row('2027-01-04T00:00:00Z');
    await row('2027-01-05T23:59:59Z');
    await row('2027-01-06T00:00:00Z');
    await row('2027-01-05T12:00:00Z', {
      operation: 'approval.give',
      app: 'app',
      org_id: codonic.id,
      identity_id: dana.identityId,
      membership_id: dana.membershipId,
    });
    const made = await app.staff.admin.ok('audit.export', { from: '2027-01-04', to: '2027-01-05' });
    expect(made).toEqual({
      file_id: made.file_id,
      name: 'audit-log-2027-01-04-to-2027-01-05.csv',
      format: 'csv',
      state: 'preparing',
      from: '2027-01-04',
      to: '2027-01-05',
      row_count: 2,
      path: `/v1/files/${made.file_id}`,
    });
    expect(await app.find('files', made.file_id)).toMatchObject({
      org_id: null,
      kind: 'export',
      state: 'preparing',
      r2_key: `platform/export/${made.file_id}`,
      content_type: 'text/csv',
      holds: { records: ['audit_log'], from: '2027-01-04', to: '2027-01-05' },
      made_by: null,
      made_by_identity_id: staff.admin.identityId,
      made_via_login_id: null,
    });
    expect(app.fakes.jobs.of('data.export').at(-1)).toMatchObject({
      payload: { file_id: made.file_id },
      key: `data.export:${made.file_id}`,
    });
    expect((await app.audit('audit.export')).at(-1)).toMatchObject({
      org_id: null,
      record_kind: 'file',
      record_id: made.file_id,
      record_name: made.name,
      details: { from: '2027-01-04', to: '2027-01-05', format: 'csv', row_count: 2 },
    });
  });

  test('takes everything that is kept without a range, as JSON where that is asked for, for an agent too', async () => {
    const made = await app.staffAgent.administer.ok('audit.export', { format: 'json' });
    expect(made).toMatchObject({ name: 'audit-log.json', from: null, to: null });
    expect(await app.find('files', made.file_id)).toMatchObject({
      content_type: 'application/json',
      made_by_identity_id: staff.owner.identityId,
      made_via_login_id: loginIdOf(staff.owner.identityId, 'administer'),
    });
    expect((await app.staff.admin.ok('audit.export', { to: '2027-01-05' })).name).toBe(
      'audit-log-to-2027-01-05.csv',
    );
  });

  test('refuses a range that ends before it begins, and says of one with no rows that it has none', async () => {
    const before = app.fakes.jobs.of('data.export').length;
    expect(
      await app.staff.admin.refused('audit.export', { from: '2027-01-05', to: '2027-01-04' }),
    ).toMatchObject({ reason: 'invalid', field: 'to' });
    expect(app.fakes.jobs.of('data.export')).toHaveLength(before);
    const empty = await app.staff.admin.ok('audit.export', { from: '2026-12-01', to: '2026-12-01' });
    expect(empty.row_count).toBe(0);
  });
});

describe('audit.security_list', () => {
  const day = { from: '2027-01-07T00:00:00.000Z', to: '2027-01-08T00:00:00.000Z' };
  const at = (minute: number) => new Date(Date.parse(day.from) + minute * 60_000);
  const loginId = loginIdOf(dana.identityId, 'operate');
  let ids: Record<'reuse' | 'signIns' | 'injection' | 'theirs', string>;
  beforeAll(async () => {
    const { build } = app;
    const of = async (minute: number, values: Parameters<typeof buildSecurityEvent>[1]) =>
      (await buildSecurityEvent(build, { at: at(minute), ...values })).id;
    ids = {
      reuse: await of(1, {
        org_id: codonic.id,
        kind: 'refresh_token_reuse',
        record_kind: 'mcp_login',
        record_id: loginId,
        identity_id: dana.identityId,
        login_id: loginId,
      }),
      signIns: await of(2, { org_id: null, kind: 'failed_sign_ins' }),
      injection: await of(3, { org_id: codonic.id, kind: 'possible_injection', run_id: randomUUID() }),
      theirs: await of(4, { org_id: tidewater.id, kind: 'refresh_token_reuse' }),
    };
  });
  const idsOf = async (input: object) =>
    (await app.staff.admin.ok('audit.security_list', { ...day, ...input })).items.map(({ id }) => id);

  test('gives each by ids, the newest first, with how many there are of each kind', async () => {
    const { items, counts } = await app.staff.admin.ok('audit.security_list', day);
    expect(items.map(({ id }) => id)).toEqual([ids.theirs, ids.injection, ids.signIns, ids.reuse]);
    expect(counts).toEqual({
      total: 4,
      by_kind: [
        { kind: 'refresh_token_reuse', count: 2 },
        { kind: 'failed_sign_ins', count: 1 },
        { kind: 'possible_injection', count: 1 },
      ],
    });
    expect(items[3]).toEqual({
      id: ids.reuse,
      at: at(1).toISOString(),
      kind: 'refresh_token_reuse',
      organization: codonic,
      record: { kind: 'mcp_login', id: loginId },
      person: { identity_id: dana.identityId, name: dana.name },
      login_id: loginId,
      run_id: null,
    });
    expect(items[2]).toMatchObject({ organization: null, record: null, person: null });
  });

  test('is filtered by kind, organization, person and range, and comes in pages', async () => {
    expect(await idsOf({ kind: 'refresh_token_reuse' })).toEqual([ids.theirs, ids.reuse]);
    expect(await idsOf({ org_id: codonic.id })).toEqual([ids.injection, ids.reuse]);
    expect(await idsOf({ identity_id: dana.identityId })).toEqual([ids.reuse]);
    expect(await idsOf({ from: at(3).toISOString() })).toEqual([ids.theirs, ids.injection]);
    const first = await app.staff.admin.ok('audit.security_list', { ...day, limit: 3 });
    const second = await app.staff.admin.ok('audit.security_list', {
      ...day,
      limit: 3,
      cursor: first.next_cursor ?? '',
    });
    expect(second.items.map(({ id }) => id)).toEqual([ids.reuse]);
    expect(second).toMatchObject({ next_cursor: null, counts: null });
    expect(
      await app.staff.admin.refused('audit.security_list', { from: day.to, to: day.from }),
    ).toMatchObject({ reason: 'invalid', field: 'to' });
  });
});
