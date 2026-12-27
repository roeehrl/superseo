/** The logins, the calls and the tokens as AgentLogins lists them. Chapter 18b section 4.1. */
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { buildApiToken, buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { buildMcpCall } from '@superseo/testing/builders/mcp_events_platform';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const { dana, omar, lin, sam, ravi } = people;
const hour = 3_600_000;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const loginOf = async (identity_id: string, more: object = {}) =>
  buildLogin(app.build, {
    client_id: (await buildMcpClient(app.build)).id,
    identity_id,
    org_id: codonic.id,
    ...more,
  });

describe('mcp.login_list', () => {
  test('gives a member their own, with its life, its end and its calls', async () => {
    const { build } = app;
    const client = await buildMcpClient(build, { name: 'Registered itself', is_verified: false });
    const ended = await loginOf(lin.identityId, {
      client_id: client.id,
      level: 'operate',
      state: 'ended',
      approved_at: build.at(-2 * hour),
      ended_at: build.at(-hour),
      ended_by: omar.identityId,
      ended_reason: 'by_admin',
    });
    const active = await loginOf(lin.identityId, { approved_at: build.at(-hour) });
    await buildMcpCall(build, {
      org_id: codonic.id,
      login_id: ended.id,
      at: build.at(-1.5 * hour),
      outcome: 'refused',
      refusal_reason: 'level',
    });
    const { items } = await app.as.member.ok('mcp.login_list', {});
    expect(items.map(({ id }) => id)).toEqual([active.id, ended.id]);
    expect(items[1]).toEqual({
      id: ended.id,
      client: { id: client.id, name: 'Registered itself', is_verified: false },
      person: { identity_id: lin.identityId, name: lin.name, role: 'member' },
      level: 'operate',
      state: 'ended',
      approved_at: build.at(-2 * hour).toISOString(),
      renewed_at: null,
      expires_at: ended.expires_at.toISOString(),
      renews: true,
      ended: { at: build.at(-hour).toISOString(), why: 'by_admin', by: omar.name },
      calls: { total: 1, refused: 1 },
      last_call: {
        at: build.at(-1.5 * hour).toISOString(),
        tool: 'read',
        operation: 'fact.list',
        outcome: 'refused',
      },
    });
    expect((await app.as.member.ok('mcp.login_list', { state: 'ended' })).items).toEqual([items[1]]);
    expect((await app.as.member.ok('mcp.login_list', { login_id: active.id })).items).toEqual([items[0]]);
  });

  test("gives an admin everyone's of the organization, and one member's where that is asked for", async () => {
    const theirs = await loginOf(ravi.identityId, { org_id: tidewater.id });
    const { items } = await app.as.admin.ok('mcp.login_list', { limit: 100 });
    expect(new Set(items.map(({ person }) => person.name))).toEqual(new Set([dana.name, lin.name]));
    expect(items.map(({ id }) => id)).not.toContain(theirs.id);
    const one = await app.as.admin.ok('mcp.login_list', { identity_id: lin.identityId });
    expect(one.items).toHaveLength(2);
    const first = await app.as.admin.ok('mcp.login_list', { limit: 2 });
    const second = await app.as.admin.ok('mcp.login_list', { limit: 100, cursor: first.next_cursor ?? '' });
    expect([...first.items, ...second.items]).toEqual(items);
  });

  test("refuses a member another's, and finds nothing by the id of one", async () => {
    const own = await app.as.viewer.ok('mcp.login_list', { identity_id: sam.identityId });
    expect(own.items).toEqual([]);
    for (const line of ['mcp.login_list', 'mcp.call_list'] as const) {
      expect(await app.as.viewer.refused(line, { identity_id: dana.identityId })).toMatchObject({
        reason: 'role',
        needs: 'admin',
      });
    }
    const { id: login_id } = await loginOf(dana.identityId);
    expect((await app.as.viewer.ok('mcp.login_list', { login_id })).items).toEqual([]);
  });
});

describe('mcp.call_list', () => {
  // The clock stands at 09:00 on 12 January.
  const at = (hoursAgo: number) => app.build.at(-hoursAgo * hour);
  let loginId: string;
  let tokenId: string;
  let ids: string[];
  beforeAll(async () => {
    const { build } = app;
    loginId = (await loginOf(sam.identityId)).id;
    const token = await buildApiToken(build, 'script.calls', {
      kind: 'script',
      label: 'Nightly',
      identity_id: sam.identityId,
      org_id: codonic.id,
    });
    tokenId = token.id;
    const by = { org_id: codonic.id, identity_id: sam.identityId, login_id: loginId };
    const calls = [
      await buildMcpCall(build, { ...by, at: at(30) }),
      await buildMcpCall(build, { ...by, at: at(2.5), duration_ms: 84 }),
      await buildMcpCall(build, {
        ...by,
        at: at(2.25),
        operation: 'settings.update',
        tool: 'act',
        effect: 'DANGER',
        outcome: 'refused',
        refusal_reason: 'level',
        needed: 'administer',
      }),
      await buildMcpCall(build, { ...by, at: at(2), effect: 'DANGER', outcome: 'pending_approval' }),
      await buildMcpCall(build, { ...by, at: at(1), operation: 'draft.save', effect: 'WRITE' }),
      await buildMcpCall(build, {
        ...by,
        login_id: null,
        token_id: tokenId,
        at: at(0.5),
        tool: 'overview',
        operation: null,
        effect: null,
      }),
    ];
    ids = calls.map(({ id }) => id).reverse();
    await buildMcpCall(build, { org_id: tidewater.id, identity_id: ravi.identityId, at: at(1) });
  });
  const idsOf = async (input: object) =>
    (await app.as.viewer.ok('mcp.call_list', input)).items.map(({ id }) => id);

  test('gives a person their own calls, with what they did and no body', async () => {
    const { items, counts } = await app.as.viewer.ok('mcp.call_list', {});
    expect(items.map(({ id }) => id)).toEqual(ids);
    expect(items[3]).toEqual({
      id: ids[3],
      at: at(2.25).toISOString(),
      login_id: loginId,
      token_id: null,
      client: 'A coding agent',
      person: { identity_id: sam.identityId, name: sam.name },
      level: 'operate',
      tool: 'act',
      operation: 'settings.update',
      effect: 'DANGER',
      outcome: 'refused',
      refusal: { reason: 'level', needs: 'administer' },
      duration_ms: 12,
    });
    expect(counts).toEqual({
      total: 6,
      refused: 1,
      waiting: 1,
      by_effect: { READ: 2, WRITE: 1, DANGER: 1, none: 1 },
    });
  });

  test('counts the last 24 hours by the hour, those without a call too', async () => {
    const { hours } = await app.as.viewer.ok('mcp.call_list', {});
    expect(hours).toHaveLength(24);
    expect(hours[0]?.at).toBe('2027-01-11T10:00:00.000Z');
    expect(hours[23]?.at).toBe('2027-01-12T09:00:00.000Z');
    expect(hours.filter(({ ran, refused }) => ran + refused > 0)).toEqual([
      { at: '2027-01-12T06:00:00.000Z', ran: 1, refused: 1 },
      { at: '2027-01-12T07:00:00.000Z', ran: 1, refused: 0 },
      { at: '2027-01-12T08:00:00.000Z', ran: 2, refused: 0 },
    ]);
    const before = await app.as.viewer.ok('mcp.call_list', { to: '2027-01-11T04:00:00.000Z' });
    expect(before.hours[23]).toEqual({ at: '2027-01-11T03:00:00.000Z', ran: 1, refused: 0 });
  });

  test('is filtered by login, token, operation, outcome and range, and comes in pages', async () => {
    expect(await idsOf({ login_id: loginId })).toEqual(ids.slice(1));
    expect(await idsOf({ token_id: tokenId })).toEqual(ids.slice(0, 1));
    expect(await idsOf({ operation: 'draft.save' })).toEqual([ids[1]]);
    expect(await idsOf({ outcome: 'pending_approval' })).toEqual([ids[2]]);
    expect(await idsOf({ from: at(24).toISOString(), to: at(2).toISOString() })).toEqual(ids.slice(3, 5));
    const first = await app.as.viewer.ok('mcp.call_list', { limit: 4 });
    const second = await app.as.viewer.ok('mcp.call_list', { limit: 4, cursor: first.next_cursor ?? '' });
    expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(ids);
    expect(second).toMatchObject({ counts: null, hours: [], next_cursor: null });
  });

  test("gives an admin everyone's of the organization, and a member none of another's", async () => {
    const all = await app.as.admin.ok('mcp.call_list', { limit: 100 });
    expect(all.items.map(({ id }) => id)).toEqual(expect.arrayContaining(ids));
    expect(all.items.every(({ person }) => person?.identity_id !== ravi.identityId)).toBe(true);
    const one = await app.as.admin.ok('mcp.call_list', { identity_id: sam.identityId });
    expect(one.items.map(({ id }) => id)).toEqual(ids);
    expect((await app.as.member.ok('mcp.call_list', { login_id: loginId })).items).toEqual([]);
  });
});

describe('mcp.token_list', () => {
  test("gives the caller's own by label and expiry, and never a value or its hash", async () => {
    const { build } = app;
    const token = (value: string, more: object) =>
      buildApiToken(build, value, {
        kind: 'script',
        label: value,
        identity_id: omar.identityId,
        org_id: codonic.id,
        level: 'read_only',
        ...more,
      });
    const late = await token('script.late', { created_at: build.at(-48 * hour), expires_at: build.at(-1) });
    const revoked = await token('script.revoked', {
      created_at: build.at(-24 * hour),
      state: 'revoked',
      revoked_at: build.at(-hour),
    });
    const made = await app.as.admin.ok('mcp.token_create', {
      label: 'Weekly numbers export',
      level: 'read_only',
      expires_in_days: 30,
    });
    const others = await token('script.others', { identity_id: dana.identityId });
    const { items } = await app.as.admin.ok('mcp.token_list', {});
    expect(items.map(({ id, state }) => [id, state])).toEqual([
      [made.id, 'active'],
      [revoked.id, 'revoked'],
      [late.id, 'expired'],
    ]);
    expect(items[0]).toEqual({
      id: made.id,
      label: 'Weekly numbers export',
      level: 'read_only',
      state: 'active',
      created_at: app.clock.now().toISOString(),
      expires_at: made.expires_at,
      last_used_at: null,
      revoked_at: null,
    });
    expect(items[1]?.revoked_at).toBe(build.at(-hour).toISOString());
    expect(JSON.stringify(items)).not.toContain(made.token);

    const owners = (await app.agent.read_only.ok('mcp.token_list', {})).items;
    expect(owners.map(({ id }) => id)).toEqual([others.id]);
    expect((await app.as.admin.ok('mcp.token_list', { state: 'expired' })).items).toEqual([items[2]]);
    const first = await app.as.admin.ok('mcp.token_list', { limit: 2 });
    const second = await app.as.admin.ok('mcp.token_list', { limit: 2, cursor: first.next_cursor ?? '' });
    expect([...first.items, ...second.items]).toEqual(items);
  });

  test('is empty for whoever is no person', async () => {
    expect((await app.job('sweep.timers').ok('mcp.token_list', {})).items).toEqual([]);
  });
});
