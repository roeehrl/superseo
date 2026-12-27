import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { buildPlatformApproval } from '@superseo/testing/builders/mcp_events_platform';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { loginIdOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runOps } from '../../../src/ops.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let made = 0;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

function request(org: { id: string; name: string } = codonic, values: Record<string, unknown> = {}) {
  // Each is newer than the one before.
  made += 1;
  return buildPlatformApproval(app.build, {
    asked_by: staff.owner.identityId,
    org_id: org.id,
    org_name: org.name,
    asked_at: app.build.at(made),
    reason: 'They asked us to close the account',
    input: {
      deletes: 'organization',
      org_id: org.id,
      organization: org.name,
      what: 'The organization with everything it holds: every row and every file',
      counts: [
        { kind: 'Files', row_count: 3, size_bytes: 1200 },
        { kind: 'Events', row_count: 40, size_bytes: null },
      ],
    },
    ...values,
  });
}

/** A request as customer.delete makes it, with the fingerprint that its page shows. */
async function asked(org_id: string = codonic.id, reason = 'They asked us to close the account') {
  const answer = await app.staffAgent.administer.call('customer.delete', { org_id, reason });
  if (answer.status !== 'pending_approval') throw new Error(`It answered ${JSON.stringify(answer)}`);
  return { approval_id: answer.approval.id, fingerprint: answer.approval.fingerprint };
}
const accessOf = async (org_id: string) =>
  (
    await app.database
      .pool('superseo_owner')
      .query('select * from access_log where org_id = $1 order by at, id', [org_id])
  ).rows;

conforms('admin', 'approval', () => app, {
  'approval.list': () => ({}),
  'approval.get': async () => ({ approval_id: (await request()).id }),
  'approval.approve': () => asked(),
  'approval.reject': async () => ({
    approval_id: (await asked()).approval_id,
    reason: 'They changed their mind',
  }),
});

describe('approval.list', () => {
  test('lists by state, the newest first, and in pages', async () => {
    const day = 86_400_000;
    const decided = { decided_by: staff.owner.identityId, decided_at: app.build.at() };
    const waiting = await request();
    const over = await request(codonic, { expires_at: app.build.at(-1) });
    const unused = await request(codonic, { state: 'approved', expires_at: app.build.at(-day), ...decided });
    const no = await request(codonic, {
      state: 'rejected',
      decided_reason: 'Wrong organization',
      ...decided,
    });
    const used = await request(codonic, { state: 'used', used_at: app.build.at(), ...decided });
    const ids = async (states?: ('pending' | 'expired' | 'rejected' | 'used' | 'approved')[]) =>
      (
        await app.staff.support.ok('approval.list', {
          limit: 200,
          ...(states === undefined ? {} : { states }),
        })
      ).items.map(({ id }) => id);
    expect((await ids()).slice(0, 5)).toEqual([used.id, no.id, unused.id, over.id, waiting.id]);
    expect(await ids(['pending'])).toContain(waiting.id);
    expect(await ids(['pending', 'approved'])).not.toContain(over.id);
    // The sweep has not come by, and their time is over all the same.
    expect(await ids(['expired'])).toEqual([unused.id, over.id]);
    expect((await ids(['rejected', 'used'])).slice(0, 2)).toEqual([used.id, no.id]);
    expect(await ids(['rejected', 'used'])).not.toContain(waiting.id);

    const first = await app.staff.support.ok('approval.list', { limit: 2 });
    expect(first.items.map(({ id }) => id)).toEqual([used.id, no.id]);
    expect(first.items[1]).toMatchObject({
      state: 'rejected',
      decided: { by: staff.owner.name, at: app.build.at().toISOString(), reason: 'Wrong organization' },
    });
    const second = await app.staff.support.ok('approval.list', {
      limit: 2,
      cursor: first.next_cursor ?? '',
    });
    expect(second.items.map(({ id }) => id)).toEqual([unused.id, over.id]);
  });

  test('of one organization, and of the scope of a scoped admin', async () => {
    const there = await request(tidewater);
    const gone = await request(tidewater, { org_id: null, org_name: 'Closed Works' });
    const list = async (caller: 'admin' | 'scoped', org_id?: string) =>
      (
        await app.staff[caller].ok('approval.list', {
          limit: 200,
          ...(org_id === undefined ? {} : { org_id }),
        })
      ).items;
    expect((await list('admin', tidewater.id)).map(({ id }) => id)).toEqual([there.id]);
    const all = await list('admin');
    // The organization is gone, and its name stays.
    expect(all.find(({ id }) => id === gone.id)?.organization).toEqual({ id: null, name: 'Closed Works' });
    const scoped = await list('scoped');
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.every(({ organization }) => organization?.id === codonic.id)).toBe(true);
    expect(await app.staff.scoped.refused('approval.list', { org_id: tidewater.id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('approval.get', () => {
  test('says who asked and why, and what happens after a yes', async () => {
    const { id } = await request(codonic, {
      asked_via_login_id: loginIdOf(staff.owner.identityId, 'administer'),
    });
    const got = await app.staff.support.ok('approval.get', { approval_id: id });
    expect(got).toMatchObject({
      id,
      operation: 'customer.delete',
      organization: { id: codonic.id, name: 'Codonic' },
      asked_by: {
        identity_id: staff.owner.identityId,
        name: staff.owner.name,
        via: "The platform owner's coding agent",
      },
      reason: 'They asked us to close the account',
      state: 'pending',
      decided: null,
      used_at: null,
      counts: [
        { kind: 'Files', row_count: 3, size_bytes: 1200 },
        { kind: 'Events', row_count: 40, size_bytes: null },
      ],
    });
    expect(got.does).toContain('delete an organization');
    expect(got.what_happens[0]).toContain('43 rows');
    expect(got.what_happens.join(' ')).toContain('35 days');
    expect(got.fingerprint).not.toBe('');
    const [listed] = (await app.staff.support.ok('approval.list', { limit: 1 })).items;
    expect(got).toMatchObject(listed ?? {});
  });

  test('is not found for another organization, out of scope, or for nothing', async () => {
    const harbour = await buildOrganization(app.build, { name: 'Harbour' });
    const { id: approval_id } = await request(harbour);
    expect(await app.staff.scoped.refused('approval.get', { approval_id })).toMatchObject({
      reason: 'not_found',
    });
    expect(
      await app.staff.admin.refused('approval.get', { approval_id, org_id: tidewater.id }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await app.staff.admin.ok('approval.get', { approval_id, org_id: harbour.id })).toMatchObject({
      organization: { name: 'Harbour' },
    });
    expect(await app.staff.admin.refused('approval.get', { approval_id: randomUUID() })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('the access log of the customer', () => {
  test('has each read of a request, whether or not the call names the organization', async () => {
    const org = await buildOrganization(app.build, { name: 'Reading Works' });
    const { id: approval_id } = await request(org);
    const reads = async () =>
      (await accessOf(org.id)).filter(({ operation }) => operation === 'approval.get');
    await app.staff.support.ok('approval.get', { approval_id });
    expect(await reads()).toMatchObject([
      {
        kind: 'admin_operation',
        caller_kind: 'person',
        identity_id: staff.support.identityId,
        person_name: staff.support.name,
        record_kind: 'platform_approval',
        record_id: approval_id,
      },
    ]);
    await app.staff.support.ok('approval.get', { approval_id, org_id: org.id });
    expect(await reads()).toHaveLength(2);
    await app.staffAgent.read_only.ok('approval.get', { approval_id });
    expect((await reads()).find(({ caller_kind }) => caller_kind === 'person_agent')).toMatchObject({
      login_id: loginIdOf(staff.owner.identityId, 'read_only'),
    });
    // Out of scope nothing is read, so nothing is written.
    await app.staff.scoped.refused('approval.get', { approval_id });
    expect(await reads()).toHaveLength(3);
  });

  test('is gone with the organization, and its request is still read', async () => {
    const { id: approval_id } = await request(tidewater, { org_id: null, org_name: 'Closed Works' });
    expect(await app.staff.support.ok('approval.get', { approval_id })).toMatchObject({
      organization: { id: null, name: 'Closed Works' },
    });
  });
});

describe('approval.approve', () => {
  test('refuses a request that was altered in the database, before it asks and after', async () => {
    const org = await buildOrganization(app.build, { name: 'Altered Works' });
    const yes = await asked(org.id);
    await app.database
      .pool('superseo_owner')
      .query(
        `update platform_approvals set input = jsonb_set(input, '{organization}', '"Other"') where id = $1`,
        [yes.approval_id],
      );
    const before = app.fakes.jobs.of('data.delete').length;
    for (const confirm of [false, true]) {
      const answer = await app.staff.owner.call('approval.approve', yes, { confirm });
      expect(answer).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
      expect(JSON.stringify(answer)).not.toContain('Other is deleted');
      const { rows } = await app.database
        .pool('superseo_owner')
        .query('select * from security_events where record_id = $1', [yes.approval_id]);
      expect(rows.length).toBeGreaterThan(confirm ? 1 : 0);
      expect(rows[0]).toMatchObject({
        kind: 'approval_hash_mismatch',
        record_kind: 'platform_approval',
      });
    }
    expect(await app.find('platform_approvals', yes.approval_id)).toMatchObject({ state: 'pending' });
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(before);
    // The owner can still say no to it, and then it is asked for anew.
    await app.staff.owner.ok('approval.reject', { approval_id: yes.approval_id, reason: 'It was altered' });
    expect((await asked(org.id)).approval_id).not.toBe(yes.approval_id);
  });

  test('gives no second yes to an altered request that is asked for again', async () => {
    const org = await buildOrganization(app.build, { name: 'Asked Again Works' });
    const first = await asked(org.id);
    expect((await asked(org.id)).approval_id).toBe(first.approval_id);
    await app.database
      .pool('superseo_owner')
      .query(
        `update platform_approvals set input = jsonb_set(input, '{organization}', '"Other"') where id = $1`,
        [first.approval_id],
      );
    const next = await asked(org.id);
    expect(next.approval_id).not.toBe(first.approval_id);
    expect(await app.find('platform_approvals', first.approval_id)).toMatchObject({ state: 'expired' });
    expect(await app.staff.owner.ok('approval.approve', next)).toMatchObject({ state: 'used' });
  });

  test('says with the ops tool what the confirmed call does', async () => {
    const org = await buildOrganization(app.build, { name: 'Server Works' });
    const { approval_id, fingerprint } = await asked(org.id);
    const io = { readFile: () => '', readStdin: async () => '' };
    const command = ['call', 'approval.approve', '--approval_id', approval_id, '--fingerprint', fingerprint];
    const said = await runOps(app.admin.api, command, io);
    const done = await runOps(app.admin.api, [...command, '--confirm'], io);
    expect(said.status).toBe('needs_confirm');
    expect(done.status).toBe('ok');
    expect(await app.find('platform_approvals', approval_id)).toMatchObject({ state: 'used' });
  });

  test('says what runs, then runs it once, and the customer finds it in their access log', async () => {
    const org = await buildOrganization(app.build, { name: 'Closing Works' });
    const yes = await asked(org.id);
    const before = app.fakes.jobs.of('data.delete').length;
    const would = await app.staff.owner.call('approval.approve', yes);
    expect(would).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(would)).toContain('Closing Works is deleted at once');
    expect(await app.find('platform_approvals', yes.approval_id)).toMatchObject({ state: 'pending' });
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(before);

    expect(await app.staff.owner.ok('approval.approve', yes)).toMatchObject({
      id: yes.approval_id,
      operation: 'customer.delete',
      state: 'used',
      organization: { id: org.id, name: 'Closing Works' },
      decided: { by: staff.owner.name, reason: null },
      used_at: app.clock.now().toISOString(),
    });
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(before + 1);
    expect(app.fakes.jobs.of('data.delete').at(-1)).toMatchObject({
      key: `data.delete:${yes.approval_id}`,
      payload: { org_id: org.id, approval_id: yes.approval_id },
    });
    expect(
      (await app.audit('approval.approve')).findLast(({ record_id }) => record_id === yes.approval_id),
    ).toMatchObject({
      record_kind: 'platform_approval',
      record_id: yes.approval_id,
      details: { operation: 'customer.delete', asked_by: staff.owner.identityId },
    });
    expect(
      (await app.audit('customer.delete')).find(
        ({ record_id, outcome }) => record_id === org.id && outcome === 'ok',
      ),
    ).toMatchObject({
      outcome: 'ok',
      org_id: org.id,
      record_id: org.id,
      details: { approval_id: yes.approval_id },
    });
    expect((await accessOf(org.id)).map(({ operation }) => operation)).toContain('approval.approve');
    expect(await app.staff.owner.refused('approval.approve', yes)).toMatchObject({ reason: 'state' });
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(before + 1);
  });

  test('is for what the page showed, in time, while it waits', async () => {
    const yes = await asked(tidewater.id);
    for (const confirm of [false, true]) {
      expect(
        await app.staff.owner.call(
          'approval.approve',
          { ...yes, fingerprint: '0000 0000 0000' },
          { confirm },
        ),
      ).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    }
    expect(await app.find('platform_approvals', yes.approval_id)).toMatchObject({ state: 'pending' });
    const { id: late, input_hash } = await request(codonic, { expires_at: app.build.at(-1) });
    const over = { approval_id: late, fingerprint: input_hash.toString('hex') };
    for (const confirm of [false, true]) {
      expect(await app.staff.owner.call('approval.approve', over, { confirm })).toMatchObject({
        status: 'refused',
        refusal: { reason: 'expired' },
      });
    }
    expect(
      await app.staff.owner.refused('approval.approve', { ...yes, approval_id: randomUUID() }),
    ).toMatchObject({ reason: 'not_found' });
    const { id: gone } = await request(tidewater, { org_id: null, org_name: 'Closed Works' });
    expect(await app.staff.owner.refused('approval.approve', { ...yes, approval_id: gone })).toMatchObject({
      reason: 'state',
    });
    await app.staff.owner.ok('approval.reject', { approval_id: yes.approval_id, reason: 'Not these' });
    expect(await app.staff.owner.call('approval.approve', yes)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state' },
    });
  });

  test('needs a fresh sign-in', async () => {
    const yes = await asked(tidewater.id, 'Asked again');
    app.clock.advance(11 * 60_000);
    expect((await app.staff.owner.call('approval.approve', yes, { confirm: true })).status).toBe('refused');
    expect(await app.find('platform_approvals', yes.approval_id)).toMatchObject({ state: 'pending' });
  });
});

describe('approval.reject', () => {
  test('keeps the reason and runs nothing', async () => {
    const org = await buildOrganization(app.build, { name: 'Staying Works' });
    const { approval_id } = await asked(org.id);
    const before = app.fakes.jobs.of('data.delete').length;
    const reason = 'They want to stay';
    expect(await app.staff.owner.refused('approval.reject', { approval_id, reason: ' ' })).toMatchObject({
      reason: 'invalid',
    });
    expect(await app.staff.owner.ok('approval.reject', { approval_id, reason })).toMatchObject({
      state: 'rejected',
      decided: { by: staff.owner.name, reason },
      used_at: null,
    });
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(before);
    expect(await app.find('platform_approvals', approval_id)).toMatchObject({
      state: 'rejected',
      decided_reason: reason,
    });
    expect(
      (await app.audit('approval.reject')).findLast(({ record_id }) => record_id === approval_id),
    ).toMatchObject({ reason, record_id: approval_id });
    const log = await accessOf(org.id);
    expect(log.find(({ operation }) => operation === 'approval.reject')).toMatchObject({ reason });
    expect(await app.staff.owner.refused('approval.reject', { approval_id, reason })).toMatchObject({
      reason: 'state',
    });
    expect(
      await app.staff.owner.refused('approval.reject', { approval_id: randomUUID(), reason }),
    ).toMatchObject({ reason: 'not_found' });
  });
});
