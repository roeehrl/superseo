/** Who calls, what there is to call, and which clients hold a login. */
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import { contractsOf } from '@superseo/api-contract/openapi';
import { isBuiltContract } from '@superseo/api-contract/ops';
import { mainOperations, type OperationEntry } from '@superseo/api-contract/registry';
import { buildApiToken, buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { buildRun, buildRunStep } from '@superseo/testing/builders/knowledge_agents';
import { buildAuditEntry, buildMcpCall, buildRelease } from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct } from '@superseo/testing/builders/product';
import { loginIdOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const { dana, lin, sam } = people;
const lines: readonly OperationEntry[] = mainOperations;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

/** Every page of a list, with the first one. */
async function whole<First extends { items: unknown[]; next_cursor: string | null }>(
  page: (cursor?: string) => Promise<First>,
) {
  const first = await page();
  const items: First['items'][number][] = [...first.items];
  let next = first.next_cursor;
  while (next !== null) {
    const more = await page(next);
    items.push(...more.items);
    next = more.next_cursor;
  }
  return { first, items };
}

describe('mcp.whoami', () => {
  test('names a person with the role of today', async () => {
    expect(await app.as.viewer.ok('mcp.whoami', {})).toEqual({
      kind: 'person',
      person: { identity_id: sam.identityId, name: sam.name, email: sam.email },
      organization: { id: codonic.id, name: 'Codonic' },
      role: 'viewer',
      level: null,
      client: null,
      showing_level: 'checkpoints',
      job_kind: null,
      agent: null,
    });
  });

  test('names both identities of an agent login, and the showing level that its person chose', async () => {
    await app.build.row('gui_prefs', {
      identity_id: dana.identityId,
      app: 'app',
      mode: 'simple',
      showing_level: 'steps',
    });
    const operate = await app.agent.operate.ok('mcp.whoami', {});
    expect(operate).toMatchObject({
      kind: 'person_agent',
      person: { name: dana.name },
      role: 'owner',
      level: 'operate',
      showing_level: 'steps',
      client: {
        name: "Dana's coding agent",
        is_verified: true,
        login_id: loginIdOf(dana.identityId, 'operate'),
        token_id: null,
        renews: true,
      },
    });
    expect((await app.agent.administer.ok('mcp.whoami', {})).client?.renews).toBe(false);
    expect((await app.otherAgent.ok('mcp.whoami', {})).organization).toEqual(tidewater);
  });

  test('gives a script by its label, at the lower of its level and the role', async () => {
    const value = 'script.whoami';
    const token = await buildApiToken(app.build, value, {
      kind: 'script',
      label: 'The nightly export',
      identity_id: sam.identityId,
      org_id: codonic.id,
      level: 'operate',
    });
    const caller = await app.main.api.identify({ kind: 'token', value });
    if (caller.kind !== 'person_agent' || caller.server !== 'main')
      throw new Error('No agent of this server');
    expect(await app.caller({ ...caller, server: 'main' }).ok('mcp.whoami', {})).toMatchObject({
      level: 'read_only',
      role: 'viewer',
      client: {
        name: 'The nightly export',
        is_verified: null,
        login_id: null,
        token_id: token.id,
        expires_at: token.expires_at.toISOString(),
        renews: false,
      },
    });
  });

  test('names an agent of the platform and a job, which have no person', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id });
    const nobody = { person: null, role: null, level: null, client: null, showing_level: null };
    expect(
      await app.platformAgent('supervisor', { productId: product.id }).ok('mcp.whoami', {}),
    ).toMatchObject({
      ...nobody,
      kind: 'platform_agent',
      agent: { type: 'supervisor', product_id: product.id },
    });
    expect(await app.job('sweep.timers').ok('mcp.whoami', {})).toMatchObject({
      ...nobody,
      kind: 'job',
      job_kind: 'sweep.timers',
      agent: null,
    });
  });
});

describe('mcp.operation_list', () => {
  test('gives a person every line, with the role each needs', async () => {
    const { first, items } = await whole((cursor) =>
      app.as.viewer.ok('mcp.operation_list', { limit: 200, cursor }),
    );
    expect(items.map(({ name }) => name)).toEqual(lines.map(({ name }) => name));
    expect(first.total).toBe(lines.length);
    expect(first.groups.reduce((sum, { count }) => sum + count, 0)).toBe(lines.length);
    const line = (name: string) => items.find((item) => item.name === name);
    expect(line('settings.get')).toMatchObject({ in_role: true, tool: 'read', level: 'read_only' });
    expect(line('member.invite')).toMatchObject({
      agents: 'never',
      never: { reason: 'member', screen: 'Settings' },
      role: 'admin',
      in_role: false,
      level: null,
      tool: null,
    });
  });

  test('is cut to the level of an agent login', async () => {
    // Small pages: an answer to an agent is cut to a size, and its next part would have to be asked for.
    const of = async (level: 'read_only' | 'operate' | 'administer') =>
      (await whole((cursor) => app.agent[level].ok('mcp.operation_list', { limit: 20, cursor }))).items;
    const [read, operate, administer] = [await of('read_only'), await of('operate'), await of('administer')];
    expect(new Set(read.map(({ effect }) => effect))).toEqual(new Set(['READ']));
    expect(new Set(operate.map(({ level }) => level))).toEqual(new Set(['read_only', 'operate']));
    expect(operate.length).toBeGreaterThan(read.length);
    expect(administer.map(({ name }) => name)).toEqual(
      lines.filter(({ agents }) => agents === 'yes').map(({ name }) => name),
    );
  });

  test('gives an agent of the platform the operations of its type', async () => {
    const { items } = await whole((cursor) =>
      app.platformAgent('supervisor').ok('mcp.operation_list', { limit: 200, cursor }),
    );
    expect(items.map(({ name }) => name).sort()).toEqual([...agentOperations('supervisor')].sort());
  });

  test('finds by group, by words, by effect, by release and by who may call', async () => {
    const list = app.as.owner.ok;
    const names = async (input: Parameters<typeof list<'mcp.operation_list'>>[1]) =>
      (await list('mcp.operation_list', { limit: 200, ...input })).items.map(({ name }) => name);
    const wanted = (is: (line: OperationEntry) => boolean) => lines.filter(is).map(({ name }) => name);
    expect(await names({ group: 'mcp' })).toEqual(wanted(({ group }) => group === 'mcp'));
    expect(await names({ group: 'mcp', words: 'Token  LABEL' })).toEqual(['mcp.token_list']);
    expect(await names({ words: 'draft.save' })).toContain('draft.save');
    expect(await names({ words: 'xylophone' })).toEqual([]);
    expect(await names({ release: 'person' })).toEqual(wanted(({ release }) => release === 'person'));
    expect(await names({ agents: 'never' })).toEqual(wanted(({ agents }) => agents === 'never'));
    expect(await names({ group: 'fact', effect: 'DANGER' })).toEqual(
      wanted(({ group, effect }) => group === 'fact' && effect === 'DANGER'),
    );
  });

  test('refuses a group and a cursor that are not there, and gives the groups with the first page alone', async () => {
    const wrong = await app.as.owner.refused('mcp.operation_list', { group: 'drafts' });
    expect(wrong).toMatchObject({ reason: 'invalid', field: 'group' });
    expect(wrong.next?.text).toContain('draft');
    expect(await app.as.owner.refused('mcp.operation_list', { cursor: 'nonsense' })).toMatchObject({
      reason: 'invalid',
      field: 'cursor',
    });
    const first = await app.as.owner.ok('mcp.operation_list', { group: 'mcp', limit: 3 });
    expect(first.groups).toMatchObject([{ name: 'mcp' }]);
    const second = await app.as.owner.ok('mcp.operation_list', {
      group: 'mcp',
      limit: 3,
      cursor: first.next_cursor ?? '',
    });
    expect(second.groups).toEqual([]);
    expect(second.total).toBe(first.total);
    expect(second.items[0]?.name).toBe('mcp.client_list');
  });
});

test('the address of the registry has the whole filter in it', async () => {
  const { show } = await app.as.owner.call('mcp.operation_list', {
    words: 'login',
    group: 'mcp',
    effect: 'DANGER',
    release: 'confirm',
    agents: 'never',
  });
  expect(show?.result).toEqual({
    screen: 'Operations',
    params: { q: 'login', group: 'mcp', effect: 'DANGER', release: 'confirm', agents: 'never' },
  });
});

describe('the build', () => {
  test('is the release of the servers that was recorded last, with its parity test', async () => {
    expect((await app.as.viewer.ok('mcp.operation_list', { limit: 1 })).build).toBeNull();
    const passed = app.build.at(-3_600_000);
    await buildRelease(app.build, { version: '1.0.0', released_at: app.build.at(-3_000_000) });
    const newest = await buildRelease(app.build, {
      version: '1.1.0',
      released_at: app.build.at(-2_000_000),
      parity_passed_at: passed,
    });
    await buildRelease(app.build, { kind: 'web', version: '7', released_at: app.build.at(-1_000_000) });
    const { build, next_cursor } = await app.as.viewer.ok('mcp.operation_list', { limit: 1 });
    expect(build).toEqual({
      version: '1.1.0',
      commit_sha: newest.commit_sha,
      released_at: newest.released_at.toISOString(),
      parity_passed_at: passed.toISOString(),
    });
    const second = await app.as.viewer.ok('mcp.operation_list', { limit: 1, cursor: next_cursor ?? '' });
    expect(second).not.toHaveProperty('build');

    await buildRelease(app.build, { version: '1.2.0', released_at: app.build.at() });
    expect((await app.as.viewer.ok('mcp.operation_list', { limit: 1 })).build).toMatchObject({
      version: '1.2.0',
      parity_passed_at: null,
    });
  });
});

describe('how often an operation was called', () => {
  const org_id = codonic.id;
  const day = 86_400_000;
  const useOf = async (name: string) => (await app.as.admin.ok('mcp.operation_get', { name })).calls;

  test('counts the changes of 28 days by the kind of caller, those of this organization alone', async () => {
    const operation = 'draft.discard';
    const saved = (values: object, id = org_id) =>
      buildAuditEntry(app.build, { org_id: id, operation, ...values });
    await saved({});
    await saved({ caller_kind: 'platform_agent', channel: null, agent_type: 'drafter' });
    await saved({ caller_kind: 'platform_agent', channel: null, agent_type: 'drafter' });
    await saved({ caller_kind: 'person_agent', outcome: 'refused', refusal_reason: 'state' });
    await saved({ at: app.build.at(-29 * day) });
    await saved({ operation: 'draft.recheck' });
    await saved({}, tidewater.id);
    // The call of the agent above, which is one call and not two.
    await buildMcpCall(app.build, { org_id, operation, effect: 'WRITE' });
    expect(await useOf(operation)).toEqual({
      since: app.build.at(-28 * day).toISOString(),
      total: 4,
      by_caller: [
        { kind: 'platform_agent', count: 2 },
        { kind: 'person', count: 1 },
        { kind: 'person_agent', count: 1 },
      ],
      counts_people: true,
    });
  });

  test('counts the reads of agents, and says that those of people are not kept', async () => {
    const operation = 'draft.list';
    await app.as.member.ok(operation, {});
    await buildMcpCall(app.build, { org_id, operation });
    await buildMcpCall(app.build, { org_id, operation, at: app.build.at(-29 * day) });
    await buildMcpCall(app.build, { org_id: tidewater.id, operation });
    const run = await buildRun(app.build, { org_id, agent_type: 'drafter' });
    const step = (seq: number, values: object) =>
      buildRunStep(app.build, { org_id, run_id: run.id, seq, ...values });
    await step(1, { kind: 'tool_call', operation });
    await step(2, { kind: 'tool_call', operation });
    await step(3, { kind: 'tool_call', operation: 'draft.get' });
    expect(await useOf(operation)).toMatchObject({
      total: 3,
      by_caller: [
        { kind: 'platform_agent', count: 2 },
        { kind: 'person_agent', count: 1 },
      ],
      counts_people: false,
    });
    expect(await useOf('budget.get')).toMatchObject({ total: 0, by_caller: [] });
  });

  test('is told to whoever may read the whole log, and to no one else', async () => {
    const name = 'draft.save';
    for (const caller of [app.as.owner, app.as.admin, app.agent.read_only, app.job('decision.default')]) {
      expect(await caller.ok('mcp.operation_get', { name })).toHaveProperty('calls');
    }
    for (const caller of [app.as.member, app.as.viewer]) {
      expect(await caller.ok('mcp.operation_get', { name })).not.toHaveProperty('calls');
    }
  });
});

describe('mcp.operation_get', () => {
  test('names the workflow tools that wrap the line, the closest first', async () => {
    const wrap = async (name: string) =>
      (await app.as.owner.ok('mcp.operation_get', { name })).workflow_tools;
    expect(await wrap('draft.save')).toEqual(['superseo_draft_save']);
    expect(await wrap('outreach.sequence_start')).toEqual(['superseo_release_request']);
    expect((await wrap('run.step_get'))[0]).toBe('superseo_trace');
    expect(await wrap('queue.get')).toEqual(['superseo_queue', 'superseo_overview']);
    expect(await wrap('settings.update'), 'only a call tool carries it').toEqual([]);
    expect(await wrap('mcp.token_create'), 'no agent may call it').toEqual([]);
  });

  test('marks a secret field, and no other', async () => {
    const { input_schema } = await app.as.owner.ok('mcp.operation_get', { name: 'browser.vault_set' });
    const fields = input_schema.properties as Record<string, { writeOnly?: boolean }>;
    expect(fields.sealed).toMatchObject({ type: 'string', writeOnly: true });
    expect(Object.keys(fields).filter((name) => fields[name]?.writeOnly)).toEqual(['sealed']);
  });

  test('gives the line, its address and the exact schema of its input', async () => {
    expect(await app.as.viewer.ok('mcp.operation_get', { name: 'mcp.token_create' })).toMatchObject({
      name: 'mcp.token_create',
      agents: 'never',
      never: { reason: 'login' },
      method: 'POST',
      path: '/v1/mcp/token_create',
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'level', 'expires_in_days'],
        properties: { level: { enum: ['read_only', 'operate', 'administer'] } },
      },
    });
    const read = await app.agent.read_only.ok('mcp.operation_get', { name: 'mcp.operation_list' });
    expect(read).toMatchObject({ method: 'GET', path: '/v1/mcp/operation_list', tool: 'read' });
    // A field with a first value may be left out.
    expect(read.input_schema.required).toBeUndefined();
  });

  test('says of a line above the level what is missing', async () => {
    expect(await app.agent.read_only.ok('mcp.operation_get', { name: 'mcp.login_end' })).toMatchObject({
      level: 'operate',
      in_role: true,
    });
  });

  // One call for each line of the registry.
  test('knows every operation', { timeout: 60_000 }, async () => {
    for (const { name, group } of lines) {
      const contract = (await contractsOf('main', group)).operations[name];
      expect(contract !== undefined && isBuiltContract(contract), name).toBe(true);
      const { input_schema } = await app.as.owner.ok('mcp.operation_get', { name });
      expect(input_schema.type, name).toBe('object');
    }
  });

  test('names the closest ones for a wrong name, and never one of the other server', async () => {
    const refusal = await app.as.owner.refused('mcp.operation_get', { name: 'draft.sav' });
    expect(refusal).toMatchObject({ reason: 'invalid', field: 'name' });
    expect(refusal.next?.text).toContain('draft.save');
    const other = await app.as.owner.refused('mcp.operation_get', { name: 'kill.outbound' });
    expect(other).toMatchObject({ reason: 'invalid', field: 'name' });
    const agent = app.platformAgent('supervisor');
    expect((await agent.refused('mcp.operation_get', { name: 'mcp.token_create' })).reason).toBe('invalid');
  });
});

describe('mcp.client_list', () => {
  test('marks each as verified or not, and shows a person those of their own logins', async () => {
    const { build } = app;
    const itself = await buildMcpClient(build, {
      name: 'Registered itself',
      registered_by: 'dynamic',
      is_verified: false,
    });
    const ofOthers = await buildMcpClient(build, { name: "Tidewater's own" });
    const ofNobody = await buildMcpClient(build, { name: 'No login yet' });
    const given = { org_id: codonic.id, identity_id: lin.identityId, client_id: itself.id };
    await buildLogin(build, { ...given, last_used_at: build.at(-60_000) });
    await buildLogin(build, { ...given, expires_at: build.at(-1) });
    await buildLogin(build, {
      ...given,
      state: 'ended',
      ended_at: build.at(),
      ended_reason: 'by_person',
      last_used_at: build.at(-90_000),
    });
    await buildLogin(build, {
      org_id: tidewater.id,
      identity_id: people.ravi.identityId,
      client_id: ofOthers.id,
    });

    const own = await app.as.member.ok('mcp.client_list', {});
    expect(own.items).toEqual([
      {
        id: itself.id,
        client_id: itself.client_id,
        name: 'Registered itself',
        is_verified: false,
        registered_by: 'dynamic',
        redirect_uris: ['http://127.0.0.1/callback'],
        registered_at: itself.created_at.toISOString(),
        active_logins: 1,
        last_used_at: build.at(-60_000).toISOString(),
      },
    ]);
    expect((await app.as.viewer.ok('mcp.client_list', {})).items).toEqual([]);

    const all = (await app.as.admin.ok('mcp.client_list', {})).items.map(({ id }) => id);
    expect(all).toContain(itself.id);
    expect(all).toHaveLength(2);
    expect(all).not.toContain(ofOthers.id);
    expect(all).not.toContain(ofNobody.id);
    const verified = await app.as.admin.ok('mcp.client_list', { is_verified: true });
    expect(verified.items).toMatchObject([{ name: "Dana's coding agent", active_logins: 3 }]);
    expect((await app.agent.read_only.ok('mcp.client_list', {})).items).toHaveLength(2);
    expect((await app.platformAgent('supervisor').ok('mcp.client_list', {})).items).toHaveLength(2);

    const { items } = await whole((cursor) => app.as.admin.ok('mcp.client_list', { limit: 1, cursor }));
    expect(items.map(({ id }) => id)).toEqual(all);
  });

  test('leaves out a request that nobody answered', async () => {
    const client = await buildMcpClient(app.build);
    await buildLogin(app.build, {
      client_id: client.id,
      identity_id: null,
      org_id: null,
      state: 'pending',
      level: null,
      approved_at: null,
    });
    const { items } = await app.as.owner.ok('mcp.client_list', { limit: 100 });
    expect(items.map(({ id }) => id)).not.toContain(client.id);
  });
});
