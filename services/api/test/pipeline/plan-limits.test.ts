/** The limits of a plan where they are held: chapter 18b section 5.2 and chapter 25 section 14. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

/** A limit of the organization's own, or none. */
const limit = async (key: string, value: number | null) => {
  await app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
    await trx.deleteFrom('plan_limits').where('org_id', '=', codonic.id).where('key', '=', key).execute();
    if (value === null) return;
    await trx
      .insertInto('plan_limits')
      .values({ source: 'own', org_id: codonic.id, key, value, reason: 'As agreed' })
      .execute();
  });
};

describe('a limit of the plan', () => {
  test('stops an upload that would pass the size of the files that are kept', async () => {
    const upload = { name: 'icon.png', content_type: 'image/png', size_bytes: 2048 };
    await limit('files_kept', 1024);
    expect(await app.as.member.refused('file.upload_start', upload)).toMatchObject({ reason: 'limit' });
    await limit('files_kept', null);
    await app.as.member.ok('file.upload_start', upload);
  });

  test('stops one more login of a coding agent', async () => {
    const request = await buildLogin(app.build, {
      client_id: (await buildMcpClient(app.build)).id,
      identity_id: null,
      org_id: null,
      state: 'pending',
      level: null,
      approved_at: null,
      expires_at: app.build.at(600_000),
    });
    const input = { login_id: request.id, level: 'read_only' } as const;
    await limit('agent_logins', 0);
    expect(await app.as.member.refused('mcp.login_approve', input)).toMatchObject({ reason: 'limit' });
    await limit('agent_logins', null);
    await app.as.member.ok('mcp.login_approve', input);
  });

  test('lowers the calls that one login may make in a minute, and never raises them', async () => {
    const amount = async () => {
      app.clock.advance(61_000);
      await app.agent.read_only.ok('fact.list', {});
      return app.fakes.rates.taken.at(-1)?.amount;
    };
    const usual = (await amount()) ?? 0;
    await limit('calls_a_minute', usual * 2);
    expect(await amount()).toBe(usual);
    await limit('calls_a_minute', 3);
    expect(await amount()).toBe(3);
    await limit('calls_a_minute', null);
    expect(await amount()).toBe(usual);
  });
});
