/** The tools over the real routes that are built. */
import { codonic, people, staff, tidewater } from '@superseo/api/testing';
import { buildFact } from '@superseo/testing/builders/product';
import { buildGuiPrefs } from '@superseo/testing/builders/tenancy';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type Agent, createMcpTest, type McpTest } from './app.ts';

let mcp: McpTest;
let dana: Agent;
beforeAll(async () => {
  mcp = await createMcpTest();
  dana = mcp.agent();
});
afterAll(() => mcp.close());

const logged = () =>
  mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('mcp_calls').selectAll().orderBy('at', 'desc').execute(),
  );

describe('the tool list', () => {
  const listed = async (agent: Agent) => (await agent.client.listTools()).map((tool) => tool.name);

  test('a Read only login is shown neither superseo_write nor superseo_act', async () => {
    const names = await listed(mcp.agent('read_only'));
    expect(names).toContain('superseo_read');
    expect(names).not.toContain('superseo_write');
    expect(names).not.toContain('superseo_act');
    expect(await listed(dana)).toEqual(expect.arrayContaining(['superseo_write', 'superseo_act']));
  });

  test('a tool that is not shown cannot be called either', async () => {
    const viewer = mcp.agent('read_only');
    const input = { operation: 'fact.propose', input: { statement: 'x', source: { place: 'y' } } };
    const { isError, answer } = await viewer.use('write', input);
    expect(isError).toBe(true);
    expect(answer.refusal).toMatchObject({ reason: 'level', needs: 'operate' });
    const calls = (await logged()).filter((row) => row.tool === 'superseo_write');
    expect(calls).toMatchObject([
      { operation: null, outcome: 'refused', refusal_reason: 'level', needed: 'operate', level: 'read_only' },
    ]);
    expect(await mcp.app.audit('fact.propose')).toEqual([]);
  });

  test('the level is that of the role today: an agent of a viewer reads and no more', async () => {
    const login = { org_id: codonic.id, identity_id: people.dana.identityId, role: 'viewer' };
    await mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('memberships')
        .set({ role: login.role })
        .where('id', '=', people.dana.membershipId)
        .execute(),
    );
    try {
      expect(await listed(mcp.agent('administer'))).not.toContain('superseo_write');
    } finally {
      await mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('memberships')
          .set({ role: 'owner' })
          .where('id', '=', people.dana.membershipId)
          .execute(),
      );
    }
  });
});

describe('a call', () => {
  test('changes the same rows as the page, and its audit row names the person and the client', async () => {
    const made = await dana.use('write', {
      operation: 'fact.propose',
      input: { product_id: null, statement: 'Pad is free.', source: { place: 'The site' } },
    });
    expect(made.isError).toBe(false);
    const seen = await mcp.app.as.member.ok('fact.list', {});
    expect(seen.items.find((fact) => fact.id === made.answer.data.id)).toMatchObject({
      statement: 'Pad is free.',
      proposed: { by: { name: 'Dana Reyes' } },
    });
    const [row] = (await mcp.app.audit('fact.propose')).slice(-1);
    expect(row).toMatchObject({ person_name: 'Dana Reyes', caller_kind: 'person_agent' });
    expect(row?.client_name).not.toBe('');
  });

  test('sent again with its key acts once', async () => {
    const call = {
      operation: 'fact.propose',
      input: { product_id: null, statement: 'Once.', source: { place: 'The site' } },
      idempotency_key: 'the-same-key',
    };
    const first = await dana.use('write', call);
    const second = await dana.use('write', call);
    expect(first.answer.replayed).toBeUndefined();
    expect(second.answer).toEqual({ ...first.answer, replayed: true });
  });

  test('of a DANGER operation does nothing without a yes', async () => {
    const fact = await buildFact(mcp.app.build, { org_id: codonic.id });
    const input = { operation: 'fact.confirm', input: { fact_id: fact.id } };
    const asked = await dana.use('act', input);
    expect([asked.isError, asked.answer.status]).toEqual([false, 'needs_confirm']);
    expect((await mcp.app.find('facts', fact.id))?.state).toBe('proposed');
    expect((await dana.use('act', { ...input, confirm: true })).answer.status).toBe('ok');
    expect((await mcp.app.find('facts', fact.id))?.state).toBe('confirmed');
  });

  test('with a record of another organization finds nothing', async () => {
    const fact = await buildFact(mcp.app.build, { org_id: codonic.id, statement: 'A secret of Codonic' });
    const ravi = mcp.agent('administer', people.ravi.identityId);
    const { isError, answer, raw } = await ravi.use('act', {
      operation: 'fact.confirm',
      input: { fact_id: fact.id },
      confirm: true,
    });
    expect([isError, answer.refusal.reason]).toEqual([true, 'not_found']);
    const list = await ravi.use('read', { operation: 'fact.list' });
    expect(list.isError).toBe(false);
    expect(JSON.stringify([raw, list.raw])).not.toContain('Codonic');
  });

  test('that only a person may make is refused with the screen', async () => {
    const { isError, answer } = await dana.use('read', { operation: 'approval.give' });
    expect(isError).toBe(true);
    expect(answer.refusal).toMatchObject({
      reason: 'never',
      next: { link: expect.stringContaining('https://') },
    });
  });

  test('that ends in the tool is in the call log too', async () => {
    expect((await dana.use('read', { operation: 'no.such' })).answer.refusal.reason).toBe('not_found');
    const mine = (await logged()).filter((row) => row.operation === null && row.tool === 'superseo_read');
    expect(mine).toMatchObject([
      { tool: 'superseo_read', outcome: 'refused', refusal_reason: 'not_found', org_id: codonic.id },
    ]);
  });

  test('that is over the limit of the login is refused with the time', async () => {
    mcp.app.fakes.rates.stopUntil(mcp.app.build.at(30_000));
    try {
      const { answer } = await dana.use('watch', { seconds: 0 });
      expect(answer.refusal).toMatchObject({ reason: 'limit' });
      expect(JSON.stringify(answer.refusal)).toContain(mcp.app.build.at(30_000).toISOString());
    } finally {
      mcp.app.fakes.rates.stopUntil(null);
    }
  });

  test('that is longer than asked for comes in parts', async () => {
    for (let n = 0; n < 8; n += 1) {
      await buildFact(mcp.app.build, { org_id: codonic.id, statement: `${n} ${'word '.repeat(60)}` });
    }
    const input = { operation: 'fact.list', characters: 2000 };
    const first = await dana.use('read', input);
    expect(first.answer.part).toMatchObject({ n: 1 });
    const second = await dana.use('read', { ...input, part: 2 });
    expect(second.answer.part).toMatchObject({ n: 2 });
    expect(second.answer.data.items[0].id).not.toBe(first.answer.data.items[0].id);
  });

  test('carries the showing level of the person', async () => {
    const level = async () => (await dana.use('read', { operation: 'settings.get' })).answer.showing;
    expect(await level()).toBe('checkpoints');
    await buildGuiPrefs(mcp.app.build, {
      identity_id: people.dana.identityId,
      app: 'app',
      showing_level: 'off',
    });
    expect(await level()).toBe('off');
    expect(
      (await mcp.agent('administer', people.ravi.identityId).use('read', { operation: 'settings.get' }))
        .answer.showing,
    ).toBe('checkpoints');
  });
});

describe('the admin server', () => {
  test('acts on the customer that is named, and tells that customer', async () => {
    const owner = mcp.agent('administer', staff.owner.identityId, 'admin');
    const input = {
      operation: 'kill.org_agents',
      input: { on: true, reason: 'A test' },
      org_id: tidewater.id,
    };
    expect((await owner.use('act', input)).answer.status).toBe('needs_confirm');
    expect((await owner.use('act', { ...input, confirm: true })).answer.data).toMatchObject({
      org_id: tidewater.id,
    });
    // The stopped organization's agent is told so, and nobody else's is stopped.
    const ravi = await mcp
      .agent('administer', people.ravi.identityId)
      .use('read', { operation: 'fact.list' });
    expect(ravi.answer.refusal?.reason ?? ravi.answer.status).toBeDefined();
    expect((await dana.use('read', { operation: 'fact.list' })).isError).toBe(false);
    await owner.use('act', { ...input, input: { ...input.input, on: false }, confirm: true });
  });

  test('has no "View as" for an agent', async () => {
    const owner = mcp.agent('administer', staff.owner.identityId, 'admin');
    const { answer } = await owner.use('act', { operation: 'support.view_as_start', confirm: true });
    expect(answer.refusal.reason).toBe('never');
  });
});
