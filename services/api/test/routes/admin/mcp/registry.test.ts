/** Who calls the admin server, and what there is to call on it. */
import { codonic, createTestApp, staff, type TestApp } from '@superseo/api/testing';
import { contractsOf } from '@superseo/api-contract/openapi';
import { isBuiltContract } from '@superseo/api-contract/ops';
import { adminOperations, mainOperations, type OperationEntry } from '@superseo/api-contract/registry';
import { buildSupportSession } from '@superseo/testing/builders/mcp_events_platform';
import { loginIdOf, sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const lines: readonly OperationEntry[] = adminOperations;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

describe('mcp.whoami', () => {
  test('names a person of the team, and the organizations of a scoped admin', async () => {
    expect(await app.staff.support.ok('mcp.whoami', {})).toEqual({
      kind: 'person',
      person: {
        identity_id: staff.support.identityId,
        name: staff.support.name,
        email: staff.support.email,
      },
      role: 'support',
      level: null,
      client: null,
      showing_level: 'checkpoints',
      job_kind: null,
      scope: null,
      view_as: null,
    });
    expect((await app.staff.scoped.ok('mcp.whoami', {})).scope).toEqual([codonic]);
  });

  test('has the showing level of the admin app, and an agent whose login is over in 8 hours', async () => {
    const chosen = { identity_id: staff.owner.identityId };
    await app.build.row('gui_prefs', { ...chosen, app: 'app', mode: 'power', showing_level: 'off' });
    await app.build.row('gui_prefs', { ...chosen, app: 'admin', showing_level: 'result' });
    expect(await app.staffAgent.read_only.ok('mcp.whoami', {})).toMatchObject({
      kind: 'person_agent',
      role: 'owner',
      level: 'read_only',
      showing_level: 'result',
      client: {
        name: "The platform owner's coding agent",
        login_id: loginIdOf(staff.owner.identityId, 'read_only'),
        renews: false,
      },
    });
  });

  test('says inside "View as" where one is, and names a job', async () => {
    const session = await buildSupportSession(app.build, {
      identity_id: staff.owner.identityId,
      org_id: codonic.id,
      org_name: 'Codonic',
      reads_as_role: 'member',
    });
    const caller = await app.admin.api.identify(
      { kind: 'session', value: sessionOf(staff.owner.identityId) },
      { supportSessionId: session.id },
    );
    if (caller.kind !== 'support') throw new Error('No session is open');
    expect(await app.adminCaller(caller).ok('mcp.whoami', {})).toMatchObject({
      kind: 'support',
      person: { name: staff.owner.name },
      view_as: {
        session_id: session.id,
        organization: codonic,
        reads_as_role: 'member',
        may_write: false,
        ends_at: session.ends_at.toISOString(),
      },
    });
    const job = {
      kind: 'job',
      server: 'admin',
      channel: null,
      orgId: null,
      jobKind: 'sweep.timers',
    } as const;
    expect(await app.adminCaller(job).ok('mcp.whoami', {})).toMatchObject({
      kind: 'job',
      job_kind: 'sweep.timers',
      person: null,
      role: null,
      scope: null,
    });
  });
});

describe('mcp.operation_list', () => {
  const namesOf = async (who: Pick<TestApp['staff']['owner'], 'ok'>) => {
    // Small pages: an answer to an agent is cut to a size, and its next part would have to be asked for.
    const names: string[] = [];
    let next: string | null | undefined;
    do {
      const page = await who.ok('mcp.operation_list', { limit: 20, cursor: next ?? undefined });
      names.push(...page.items.map(({ name }) => name));
      next = page.next_cursor;
    } while (next !== null);
    return names;
  };

  test('is the admin registry: whole for a person, and cut to the level of an agent', async () => {
    expect(await namesOf(app.staff.support)).toEqual(lines.map(({ name }) => name));
    expect(await namesOf(app.staffAgent.read_only)).toEqual(
      lines.filter(({ agents, effect }) => agents === 'yes' && effect === 'READ').map(({ name }) => name),
    );
    expect(await namesOf(app.staffAgent.administer)).toEqual(
      lines.filter(({ agents }) => agents === 'yes').map(({ name }) => name),
    );
  });

  test('says which role a line needs, and has no group of the main server alone', async () => {
    const { items } = await app.staff.admin.ok('mcp.operation_list', { group: 'support' });
    expect(items).toMatchObject([
      { name: 'support.view_as_list', role: 'admin', in_role: true, level: 'read_only' },
      {
        name: 'support.view_as_start',
        role: 'owner',
        in_role: false,
        level: null,
        never: { reason: 'viewas', screen: 'AdminSupport' },
      },
      { name: 'support.view_as_write_enable' },
      { name: 'support.view_as_end', in_role: false, level: 'administer' },
    ]);
    expect(mainOperations.some(({ group }) => group === 'draft')).toBe(true);
    expect(await app.staff.admin.refused('mcp.operation_list', { group: 'draft' })).toMatchObject({
      reason: 'invalid',
      field: 'group',
    });
  });

  test('goes on where the page before ended', async () => {
    const first = await app.staff.owner.ok('mcp.operation_list', { words: 'login', limit: 2 });
    const second = await app.staff.owner.ok('mcp.operation_list', {
      words: 'login',
      limit: 100,
      cursor: first.next_cursor ?? '',
    });
    expect([...first.items, ...second.items]).toHaveLength(first.total);
    expect(new Set([...first.items, ...second.items].map(({ name }) => name)).size).toBe(first.total);
  });
});

describe('mcp.operation_get', () => {
  test('marks a secret field, and names the tools of this server', async () => {
    const { input_schema, workflow_tools } = await app.staff.owner.ok('mcp.operation_get', {
      name: 'provider.key_set',
    });
    expect(input_schema.properties).toMatchObject({ key: { writeOnly: true } });
    expect(workflow_tools).toEqual([]);
    const list = await app.staff.owner.ok('mcp.operation_get', { name: 'kill.list' });
    expect(list.workflow_tools).toEqual(['superseoadmin_overview']);
  });

  test('gives the line, its address and the exact schema of its input', async () => {
    expect(
      await app.staffAgent.read_only.ok('mcp.operation_get', { name: 'support.view_as_write_enable' }),
    ).toMatchObject({
      name: 'support.view_as_write_enable',
      role: 'owner',
      agents: 'never',
      never: { reason: 'viewas', screen: 'AdminSupport' },
      level: null,
      method: 'POST',
      path: '/v1/support/view_as_write_enable',
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['org_id', 'session_id', 'reason'],
      },
    });
    expect(await app.staff.support.ok('mcp.operation_get', { name: 'audit.list' })).toMatchObject({
      method: 'GET',
      in_role: true,
      input_schema: { properties: { outcome: { enum: expect.arrayContaining(['refused']) } } },
    });
  });

  // One call for each line of the registry.
  test('knows every operation that is built', { timeout: 60_000 }, async () => {
    for (const { name, group } of lines) {
      const contract = (await contractsOf('admin', group)).operations[name];
      if (contract === undefined || !isBuiltContract(contract)) continue;
      const { input_schema } = await app.staff.owner.ok('mcp.operation_get', { name });
      expect(input_schema.type, name).toBe('object');
    }
  });

  test('names the closest ones for a wrong name', async () => {
    const refusal = await app.staff.owner.refused('mcp.operation_get', { name: 'kill.outbond' });
    expect(refusal).toMatchObject({ reason: 'invalid', field: 'name' });
    expect(refusal.next?.text).toContain('kill.outbound');
  });
});
