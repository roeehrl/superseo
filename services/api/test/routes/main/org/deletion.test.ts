import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildConnection,
  buildRecording,
  buildRunner,
  buildVaultEntry,
} from '@superseo/testing/builders/connections_browser';
import { buildApproval } from '@superseo/testing/builders/draft';
import { buildChatThread } from '@superseo/testing/builders/knowledge_agents';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildLead, buildLeadPerson, buildMailbox, buildSequence } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { RunnerMessage } from '../../../../src/domain/browser/protocol.ts';
import { carryOutDeletion, countData } from '../../../../src/domain/org_data/deletion.ts';

let app: TestApp;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const asOwner = <Result>(work: Parameters<TestApp['owner']['transaction']>[1]) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, work) as Promise<Result>;
/** What the runners were told, and which of them do not answer. */
const machines = {
  told: [] as { runner_id: string; message: RunnerMessage }[],
  away: new Set<string>(),
  asked: 0,
};
const carryOut = (approval_id: string, of = org_id) =>
  carryOutDeletion(
    {
      database: app.database.api,
      admin: app.database.admin,
      system: app.database.system,
      files: app.fakes.files.files,
      browser: {
        ...app.fakes.ports.browser,
        sealing_keys: [],
        tellRunner: async (call: { orgId: string | null }, runner_id: string, message: RunnerMessage) => {
          expect(call.orgId).toBe(of);
          machines.asked += 1;
          if (machines.away.has(runner_id)) return false;
          machines.told.push({ runner_id, message });
          return true;
        },
      } as TestApp['fakes']['ports']['browser'],
      jobs: app.fakes.ports.jobs,
      ids: { next: randomUUID },
      clock: app.clock,
    },
    { org_id: of, approval_id },
  );
const put = (key: string) =>
  app.fakes.files.files.put({ key, body: Buffer.from('bytes'), content_type: 'text/plain' });
const isThere = (key: string) => app.fakes.files.kept.has(key);

/** A sequence that writes to leads. */
async function running(product_id: string) {
  const connection = await buildConnection(app.build, { org_id });
  const mailbox = await buildMailbox(app.build, {
    org_id,
    owner_member_id: people.dana.membershipId,
    connection_id: connection.id,
  });
  return buildSequence(app.build, {
    org_id,
    product_id,
    name: 'To buyers',
    state: 'running',
    mailbox_id: mailbox.id,
    approval_id: (await buildApproval(app.build, { org_id })).id,
  });
}

/** Asks as the owner, says yes, and runs what was approved. Answers the id of the request. */
async function approved(name: 'org.data_delete' | 'org.delete', input: object): Promise<string> {
  const asked = await app.as.owner.call(name, input as never);
  if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
  await app.approve(asked.approval.id);
  expect(await app.runApproved(asked.approval.id)).toMatchObject({ status: 'ok' });
  return asked.approval.id;
}

describe('org.data_delete', () => {
  test('is looked at again when the owner says yes', async () => {
    const product = await buildProduct(app.build, { org_id });
    await buildLead(app.build, { org_id, product_id: product.id });
    const asked = await app.as.owner.call('org.data_delete', { data_class: 'leads' });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const sequence = await running(product.id);
    await app.approve(asked.approval.id);
    expect(await app.runApproved(asked.approval.id)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state' },
    });
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(0);
    await asOwner((trx) => trx.deleteFrom('sequences').where('id', '=', sequence.id).execute());
    await asOwner((trx) => trx.deleteFrom('leads').where('org_id', '=', org_id).execute());
  });

  test('shows the owner the organization, the class and the counts, and changes nothing', async () => {
    const product = await buildProduct(app.build, { org_id });
    const lead = await buildLead(app.build, { org_id, product_id: product.id });
    await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    const asked = await app.agent.administer.call('org.data_delete', { data_class: 'leads', note: 'Old' });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const row = await app.find('approvals', asked.approval.id);
    expect(row?.payload).toMatchObject({
      deletes: 'data_class',
      org_id,
      organization: 'Codonic',
      data_class: 'leads',
    });
    const { counts } = (row?.payload ?? {}) as { counts: { kind: string; row_count: number }[] };
    expect(counts).toContainEqual({ kind: 'leads', row_count: 1, size_bytes: null });
    expect(counts).toContainEqual({ kind: 'lead_people', row_count: 2, size_bytes: null });
    expect(await app.find('leads', lead.id)).toBeDefined();
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(0);

    await app.approve(asked.approval.id);
    expect(await app.runApproved(asked.approval.id)).toMatchObject({
      status: 'ok',
      data: { state: 'deleting', data_class: 'leads' },
    });
    expect(app.fakes.jobs.of('data.delete')).toMatchObject([
      { payload: { org_id, approval_id: asked.approval.id }, key: `data.delete:${asked.approval.id}` },
    ]);
    expect((await app.audit('org.data_delete')).at(-1)?.details).toMatchObject({ data_class: 'leads' });

    // What came after the request was not shown, so it stays.
    await app.clock.advance(1000);
    const later = await buildLead(app.build, {
      org_id,
      product_id: product.id,
      created_at: app.clock.now(),
    });
    const foreignProduct = await buildProduct(app.build, { org_id: tidewater.id });
    const foreign = await buildLead(app.build, { org_id: tidewater.id, product_id: foreignProduct.id });
    expect(await carryOut(asked.approval.id)).toMatchObject({ deleted: 'data_class', rows: 3 });
    expect(await app.find('leads', lead.id)).toBeUndefined();
    expect(await app.find('leads', later.id)).toBeDefined();
    expect(await app.find('leads', foreign.id)).toBeDefined();
    expect(await carryOut(asked.approval.id)).toMatchObject({ rows: 0 });
  });

  test('removes the files with the rows, and leaves the mark of a recording', async () => {
    const session = await buildBrowserSession(app.build, { org_id });
    const file_key = `org/${org_id}/recording/one`;
    const recording = await buildRecording(app.build, {
      org_id,
      session_id: session.id,
      state: 'stored',
      place: 'cloud',
      file_key,
      size_bytes: 5,
      ended_at: app.clock.now(),
      kept_until: new Date(app.clock.now().getTime() + 86_400_000),
      created_at: app.clock.now(),
    });
    await put(file_key);
    const id = await approved('org.data_delete', { data_class: 'recordings' });
    expect(isThere(file_key)).toBe(true);
    expect(await carryOut(id)).toEqual({
      deleted: 'data_class',
      rows: 1,
      files: 1,
      on_runners: 0,
      not_reached: 0,
    });
    expect(isThere(file_key)).toBe(false);
    expect(await app.find('recordings', recording.id)).toMatchObject({ state: 'deleted', file_key: null });
  });

  test('has a film on a runner removed there, now or when the runner is back', async () => {
    const [here, away] = [
      await buildRunner(app.build, { org_id, state: 'enrolled' }),
      await buildRunner(app.build, { org_id, state: 'enrolled' }),
    ];
    const filmOn = async (runner_id: string) => {
      const session = await buildBrowserSession(app.build, { org_id, place: 'runner', runner_id });
      const { id } = await buildRecording(app.build, {
        org_id,
        session_id: session.id,
        place: 'runner',
        runner_id,
        state: 'stored',
        file_key: `film-${session.id}`,
        created_at: app.clock.now(),
      });
      return id;
    };
    const film = await filmOn(here.id);
    const others = [await filmOn(away.id), await filmOn(away.id)];
    const id = await approved('org.data_delete', { data_class: 'recordings' });
    await app.clock.advance(1000);
    const later = await filmOn(here.id);
    machines.away.add(away.id);
    machines.asked = 0;
    expect(await carryOut(id)).toMatchObject({ rows: 3, files: 0, on_runners: 1, not_reached: 2 });
    expect(machines.told).toEqual([
      { runner_id: here.id, message: { kind: 'recording_delete', recording_id: film } },
    ]);
    expect(machines.asked, 'a machine that is off is asked once').toBe(2);
    // The mark keeps its runner: what is deleted here is what the machine forgets at its next welcome.
    for (const other of others) {
      expect(await app.find('recordings', other)).toMatchObject({ state: 'deleted', runner_id: away.id });
    }
    expect(await app.find('recordings', later)).toMatchObject({ state: 'stored' });
  });

  test('takes the exports, and leaves a file that is being made', async () => {
    const done = await buildFile(app.build, {
      org_id,
      state: 'ready',
      size_bytes: 5,
      ready_at: app.clock.now(),
    });
    const making = await buildFile(app.build, { org_id });
    await put(done.r2_key);
    await app.clock.advance(1000);
    const id = await approved('org.data_delete', { data_class: 'files' });
    await carryOut(id);
    expect(await app.find('files', done.id)).toBeUndefined();
    expect(isThere(done.r2_key)).toBe(false);
    expect(await app.find('files', making.id)).toBeDefined();
  });

  test('refuses a class with nothing in it, and leads that a sequence is writing to', async () => {
    expect(await app.as.owner.refused('org.data_delete', { data_class: 'answers' })).toMatchObject({
      reason: 'state',
    });
    const product = await buildProduct(app.build, { org_id });
    await buildLead(app.build, { org_id, product_id: product.id });
    const sequence = await running(product.id);
    const refused = await app.as.owner.refused('org.data_delete', { data_class: 'leads' });
    expect(refused).toMatchObject({ reason: 'state' });
    expect(refused.next?.text).toContain('"To buyers" is running');
    await asOwner((trx) => trx.deleteFrom('sequences').where('id', '=', sequence.id).execute());
  });
});

describe('org.delete', () => {
  test('needs a yes, and then nothing of the organization is left', async () => {
    const foreign = await buildFile(app.build, { org_id: tidewater.id });
    const own = `org/${org_id}/capture/one`;
    await put(own);
    await put(foreign.r2_key);
    await buildChatThread(app.build, { org_id, owner_identity_id: people.lin.identityId });
    const runner = await buildRunner(app.build, { org_id, state: 'enrolled' });
    const session = await buildBrowserSession(app.build, { org_id, place: 'runner', runner_id: runner.id });
    const film = await buildRecording(app.build, {
      org_id,
      session_id: session.id,
      place: 'runner',
      runner_id: runner.id,
      state: 'stored',
      file_key: 'film-last',
    });
    const venue = await buildVenue(app.build);
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
    const profile = await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      place: 'runner',
      runner_id: runner.id,
    });
    const entry = await buildVaultEntry(app.build, {
      org_id,
      account_id: account.id,
      place: 'runner',
      runner_id: runner.id,
    });
    machines.told = [];
    const id = await approved('org.delete', {});
    const row = await app.find('approvals', id);
    expect(row?.payload).toMatchObject({ deletes: 'organization', organization: 'Codonic' });
    expect(app.fakes.jobs.of('data.delete').at(-1)?.payload).toEqual({ org_id, approval_id: id });
    expect(await app.find('organizations', org_id)).toBeDefined();
    const counts = await app.database.api.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      countData(trx, 'organization'),
    );
    expect(counts).toContainEqual({ kind: 'people', row_count: 4, size_bytes: null });

    expect(await carryOut(id)).toMatchObject({ deleted: 'organization', rows: 1 });
    expect(await app.find('organizations', org_id)).toBeUndefined();
    expect(isThere(own)).toBe(false);
    expect(machines.told.filter(({ runner_id }) => runner_id === runner.id)).toEqual([
      { runner_id: runner.id, message: { kind: 'recording_delete', recording_id: film.id } },
      { runner_id: runner.id, message: { kind: 'profile_reset', profile_id: profile.id } },
      { runner_id: runner.id, message: { kind: 'vault_remove', vault_entry_id: entry.id } },
    ]);
    expect(isThere(foreign.r2_key)).toBe(true);
    expect(await app.find('organizations', tidewater.id)).toBeDefined();
    const tables = await asOwner<{ rows: { name: string }[] }>((trx) =>
      sql`select c.relname as name from pg_class c join pg_attribute a on a.attrelid = c.oid
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and a.attname = 'org_id' and not a.attisdropped`.execute(trx),
    );
    expect(tables.rows.length).toBeGreaterThan(100);
    for (const { name } of tables.rows) {
      const left = await asOwner<{ rows: unknown[] }>((trx) =>
        sql`select 1 from ${sql.table(name)} where org_id = ${org_id} limit 1`.execute(trx),
      );
      expect(left.rows, name).toEqual([]);
    }
    const [line] = (await app.audit('org.delete')).filter((entry) => entry.about_org_id === org_id);
    expect(line).toMatchObject({ job_kind: 'data.delete', details: { approval_id: id } });
    expect(await carryOut(id), 'a second run finds it done').toEqual({
      deleted: 'gone',
      rows: 0,
      files: 0,
      on_runners: 0,
      not_reached: 0,
    });
  });
});
