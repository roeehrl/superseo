import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import {
  buildBrowserSession,
  buildConnection,
  buildRecording,
} from '@superseo/testing/builders/connections_browser';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildExportSchedule, buildFile } from '@superseo/testing/builders/mcp_events_platform';
import {
  buildLead,
  buildLeadFact,
  buildMailbox,
  buildMailMessage,
  buildMailThread,
} from '@superseo/testing/builders/outreach';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAgentTrial } from '@superseo/testing/builders/search_answers';
import { buildAsset, buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let product: string;
beforeAll(async () => {
  app = await createTestApp();
  product = (await buildProduct(app.build, { org_id: codonic.id })).id;
});
afterAll(() => app.close());

const org_id = codonic.id;
const day = 86_400_000;
type Values = Partial<Parameters<typeof buildFile>[1]>;
const ready = (values: Values = {}) =>
  buildFile(app.build, {
    org_id,
    kind: 'upload',
    state: 'ready',
    size_bytes: 12,
    ready_at: app.build.at(),
    ...values,
  });
const accessLog = () =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('access_log').selectAll().where('org_id', '=', org_id).execute(),
  );
/** The rows that came since, in no order: the clock of a test stands still. */
const readsSince = async (before: Awaited<ReturnType<typeof accessLog>>) => {
  const known = new Set(before.map(({ id }) => id));
  return (await accessLog()).filter(({ id }) => !known.has(id));
};

/** A mail of a lead of the product, whose text is a file. */
async function mailOf(product_id: string, body_file_id: string) {
  const connection = await buildConnection(app.build, { org_id });
  const mailbox = await buildMailbox(app.build, {
    org_id,
    owner_member_id: people.dana.membershipId,
    connection_id: connection.id,
  });
  const lead = await buildLead(app.build, { org_id, product_id });
  const thread = await buildMailThread(app.build, { org_id, mailbox_id: mailbox.id, lead_id: lead.id });
  await buildMailMessage(app.build, { org_id, thread_id: thread.id, body_file_id });
  return thread;
}

describe('file.list', () => {
  test('says what a file is, who made it, and when it goes', async () => {
    const schedule = await buildExportSchedule(app.build, { org_id, name: 'The weekly export' });
    const run = await buildRun(app.build, { org_id, agent_type: 'operator', product_id: product });
    const byHand = await ready({
      kind: 'export',
      holds: { records: ['drafts'] },
      made_by: people.dana.membershipId,
      expires_at: app.build.at(7 * day),
    });
    const bySchedule = await buildFile(app.build, { org_id, export_schedule_id: schedule.id });
    const byRun = await ready({ kind: 'capture', run_id: run.id, product_id: product });
    const failed = await buildFile(app.build, { org_id, state: 'failed', failed_reason: 'Too large' });

    const { items } = await app.as.admin.ok('file.list', { limit: 200 });
    const of = (id: string) => items.find((item) => item.file_id === id);
    expect(of(byHand.id)).toEqual({
      file_id: byHand.id,
      name: byHand.name,
      kind: 'export',
      state: 'ready',
      content_type: 'text/csv',
      size_bytes: 12,
      product_id: null,
      holds: { records: ['drafts'] },
      made_by: { id: people.dana.membershipId, name: 'Dana Reyes', via: null },
      run_id: null,
      schedule: null,
      created_at: app.build.at().toISOString(),
      ready_at: app.build.at().toISOString(),
      expires_at: app.build.at(7 * day).toISOString(),
      failed_reason: null,
    });
    expect(of(bySchedule.id)).toMatchObject({
      state: 'preparing',
      made_by: null,
      schedule: { id: schedule.id, name: 'The weekly export' },
    });
    expect(of(byRun.id)).toMatchObject({ made_by: { id: null, name: 'The operator' }, run_id: run.id });
    expect(of(failed.id)).toMatchObject({ state: 'failed', failed_reason: 'Too large' });
  });

  test('keeps to what the caller may read, and to what is still kept', async () => {
    const theirs = await ready({ kind: 'export', made_by: people.dana.membershipId });
    const own = await ready({ kind: 'export', made_by: people.sam.membershipId });
    const upload = await ready();
    const past = await ready({ kind: 'export', expires_at: app.build.at(-1) });
    const deleted = await ready({ state: 'deleted', deleted_at: app.build.at() });
    const foreign = await ready({ org_id: tidewater.id });

    const ids = async (caller: TestApp['as']['viewer']) =>
      (await caller.ok('file.list', { limit: 200 })).items.map(({ file_id }) => file_id);
    const seen = await ids(app.as.viewer);
    expect(seen).toEqual(expect.arrayContaining([own.id, upload.id]));
    expect(seen).not.toContain(theirs.id);
    const all = await ids(app.as.admin);
    expect(all).toContain(theirs.id);
    for (const id of [past.id, deleted.id, foreign.id]) expect(all).not.toContain(id);
    expect(await ids(app.other)).toEqual([foreign.id]);
  });

  test('filters by kind, state and product, and goes on in pages', async () => {
    const mine = (await buildProduct(app.build, { org_id })).id;
    for (let n = 0; n < 3; n += 1) await ready({ kind: 'capture', product_id: mine });
    await buildFile(app.build, { org_id, kind: 'capture', product_id: mine });
    const asked = { kind: 'capture', state: 'ready', product_id: mine, limit: 2 } as const;
    const first = await app.as.viewer.ok('file.list', asked);
    expect(first.items).toHaveLength(2);
    const second = await app.as.viewer.ok('file.list', { ...asked, cursor: first.next_cursor ?? '' });
    expect(second.items).toHaveLength(1);
    expect(second.next_cursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map(({ file_id }) => file_id)).size).toBe(3);

    const agent = app.platformAgent('supervisor', { productId: mine });
    const { items } = await agent.ok('file.list', { limit: 200 });
    expect(new Set(items.map(({ product_id }) => product_id))).toEqual(new Set([mine]));

    // The file of a repeating export names its product in what it holds alone.
    const held = await ready({ kind: 'export', holds: { records: ['leads'], product_id: mine } });
    const exports = await app.as.admin.ok('file.list', { kind: 'export', product_id: mine });
    expect(exports.items).toMatchObject([{ file_id: held.id, product_id: mine }]);
  });
});

describe('file.get', () => {
  test('gives a link that opens the bytes for five minutes', async () => {
    const file = await ready({ content_type: 'text/plain' });
    await app.fakes.files.files.put({
      key: file.r2_key,
      body: Buffer.from('twelve bytes'),
      content_type: 'text/plain',
    });
    const got = await app.as.viewer.ok('file.get', { file_id: file.id });
    expect(got).toMatchObject({ file_id: file.id, name: file.name, state: 'ready', size_bytes: 12 });
    expect(got.link_expires_at).toBe(app.build.at(300_000).toISOString());
    expect(await (await app.fakes.files.fetch(got.link ?? '')).text()).toBe('twelve bytes');
  });

  test('has no link for a file that is not ready', async () => {
    const file = await buildFile(app.build, { org_id, made_by: people.sam.membershipId });
    expect(await app.as.viewer.ok('file.get', { file_id: file.id })).toMatchObject({
      state: 'preparing',
      link: null,
      link_expires_at: null,
    });
  });

  test('refuses a file of another role, one past its time, and one of another product', async () => {
    const theirs = await ready({ kind: 'export', made_by: people.dana.membershipId });
    expect(await app.as.member.refused('file.get', { file_id: theirs.id })).toMatchObject({
      reason: 'role',
      needs: 'admin',
    });
    const past = await ready({ kind: 'export', expires_at: app.build.at(-1) });
    expect(await app.as.owner.refused('file.get', { file_id: past.id })).toMatchObject({ reason: 'expired' });
    const other = await buildProduct(app.build, { org_id });
    const scoped = await ready({ product_id: other.id });
    const agent = app.platformAgent('supervisor', { productId: product });
    expect(await agent.refused('file.get', { file_id: scoped.id })).toMatchObject({ reason: 'scope' });
  });

  test('gives an agent of one product nothing that holds the data of another, or of all', async () => {
    const other = (await buildProduct(app.build, { org_id })).id;
    const agent = app.platformAgent('supervisor', { productId: product });
    const filmOf = async (product_id: string | null) => {
      const session = await buildBrowserSession(app.build, { org_id, product_id });
      return (await buildRecording(app.build, { org_id, session_id: session.id, state: 'stored' })).id;
    };
    const run = await buildRun(app.build, { org_id, agent_type: 'operator', product_id: other });
    const theirs = {
      'a film of another product': await filmOf(other),
      'a film of no product': await filmOf(null),
      'an export of the organization': (await ready({ kind: 'export', holds: { records: ['leads'] } })).id,
      'a repeating export of another product': (
        await ready({ kind: 'export', holds: { records: ['leads'], product_id: other } })
      ).id,
      'a trace of a run of another product': (await ready({ kind: 'trace', run_id: run.id })).id,
    };
    const mail = await ready();
    await mailOf(other, mail.id);
    const logged = (await accessLog()).length;
    for (const [what, file_id] of Object.entries({ ...theirs, 'a mail of another product': mail.id })) {
      expect(await agent.refused('file.get', { file_id }), what).toMatchObject({ reason: 'scope' });
    }
    expect(await accessLog()).toHaveLength(logged);

    const own = {
      film: await filmOf(product),
      repeating: (await ready({ kind: 'export', holds: { records: ['leads'], product_id: product } })).id,
    };
    for (const file_id of Object.values(own)) {
      expect(await agent.ok('file.get', { file_id })).toMatchObject({
        product_id: product,
        link: expect.any(String),
      });
    }
    // An upload of no product is the organization's own.
    expect(await agent.ok('file.get', { file_id: (await ready()).id })).toMatchObject({ product_id: null });
    expect(
      await app.as.member.ok('file.get', { file_id: theirs['a film of another product'] }),
    ).toMatchObject({
      product_id: other,
    });
  });

  test('writes the access log for a mail that an agent reads, and none for a person', async () => {
    const file = await ready({ name: 'Mail' });
    const thread = await mailOf(product, file.id);
    const before = await accessLog();
    await app.as.member.ok('file.get', { file_id: file.id });
    expect(await readsSince(before)).toEqual([]);
    await app.agent.read_only.ok('file.get', { file_id: file.id });
    await app.platformAgent('supervisor', { productId: product }).ok('file.get', { file_id: file.id });
    const rows = await readsSince(before);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        kind: 'mail_thread',
        record_kind: 'mail_thread',
        record_id: thread.id,
        operation: 'file.get',
      });
    }
    expect(new Set(rows.map(({ caller_kind }) => caller_kind))).toEqual(
      new Set(['person_agent', 'platform_agent']),
    );
  });

  test('keeps the recording of one product from the agent of another', async () => {
    const other = (await buildProduct(app.build, { org_id })).id;
    const session = await buildBrowserSession(app.build, { org_id, product_id: product });
    const { id } = await buildRecording(app.build, { org_id, session_id: session.id, state: 'stored' });
    const agent = (productId: string) => app.platformAgent('supervisor', { productId });
    expect(await agent(other).refused('file.get', { file_id: id })).toMatchObject({ reason: 'scope' });
    await agent(product).ok('file.get', { file_id: id });
  });

  test('writes the access log for a recording, and for a repository file that an agent reads', async () => {
    const session = await buildBrowserSession(app.build, { org_id });
    const recording = await buildRecording(app.build, { org_id, session_id: session.id, state: 'stored' });
    expect(await app.as.viewer.refused('file.get', { file_id: recording.id })).toMatchObject({
      reason: 'role',
      needs: 'member',
    });
    const before = await accessLog();
    const got = await app.as.member.ok('file.get', { file_id: recording.id });
    expect(got).toMatchObject({ kind: 'recording', state: 'ready', made_by: null });
    expect(got.link).toEqual(expect.any(String));

    const file = await ready({ product_id: product, name: 'README.md' });
    const source = await buildProductSource(app.build, { org_id, product_id: product, file_id: file.id });
    await app.as.member.ok('file.get', { file_id: file.id });
    await app.agent.read_only.ok('file.get', { file_id: file.id });
    const rows = await readsSince(before);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'recording',
          record_id: recording.id,
          operation: 'file.get',
          person_name: 'Lin Wei',
        }),
        expect.objectContaining({ kind: 'repository_file', record_id: source.id, subject: 'README.md' }),
      ]),
    );
  });
});

describe('file.upload_start', () => {
  const asked = { name: 'Shot 1.png', content_type: 'image/png', size_bytes: 9 };

  test('gives an address that takes the file, with its size limit', async () => {
    const answer = await app.as.member.ok('file.upload_start', { ...asked, product_id: product });
    expect(answer).toMatchObject({
      upload_headers: { 'content-type': 'image/png' },
      max_bytes: 20 * 1024 * 1024,
      expires_at: app.build.at(300_000).toISOString(),
    });
    expect(await app.find('files', answer.file_id)).toMatchObject({
      org_id,
      product_id: product,
      kind: 'upload',
      state: 'preparing',
      name: 'Shot 1.png',
      made_by: people.lin.membershipId,
      r2_key: `org/${org_id}/upload/${answer.file_id}`,
    });
    expect(answer.upload_url).toContain(answer.file_id);
  });

  test('tells its address once, and gives another for the same file while it has not arrived', async () => {
    const start = (key: string, more: object = {}) =>
      app.as.member.call('file.upload_start', { ...asked, ...more }, { key });
    const first = await start('upload-first-1');
    if (first.status !== 'ok') throw new Error(JSON.stringify(first));
    const { file_id, upload_url } = first.data;
    expect(upload_url).toBeDefined();
    // A repeat of the call finds the file, and the address was kept nowhere.
    const repeated = await start('upload-first-1');
    expect(repeated).toMatchObject({ replayed: true, data: { file_id } });
    expect(JSON.stringify(repeated)).not.toContain('upload_url');
    const stored = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('idempotency_keys').select('answer').where('org_id', '=', org_id).execute(),
    );
    expect(JSON.stringify(stored)).not.toContain(upload_url);

    await app.clock.advance(1000);
    const again = await app.as.member.ok('file.upload_start', { ...asked, file_id });
    expect(again).toMatchObject({ file_id, expires_at: app.build.at(300_000).toISOString() });
    expect(again.upload_url).toContain(file_id);
    const count = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('files').select('id').where('id', '=', file_id).execute(),
    );
    expect(count).toHaveLength(1);

    const refused = (more: object, by = app.as.member) =>
      by.refused('file.upload_start', { ...asked, file_id, ...more });
    expect(await refused({ size_bytes: 10 })).toMatchObject({ field: 'file_id' });
    // The upload is that of whoever announced it.
    expect(await refused({}, app.as.admin)).toMatchObject({ reason: 'not_found' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('files')
        .set({ created_at: app.build.at(-3_600_000) })
        .where('id', '=', file_id)
        .execute(),
    );
    expect(await refused({})).toMatchObject({ reason: 'state' });
  });

  test('refuses another type, too many bytes, a folder in the name, and a product that is not there', async () => {
    const refused = (more: object) => app.as.member.refused('file.upload_start', { ...asked, ...more });
    expect(await refused({ content_type: 'text/html' })).toMatchObject({ field: 'content_type' });
    expect(await refused({ size_bytes: 21 * 1024 * 1024 })).toMatchObject({ field: 'size_bytes' });
    expect(await refused({ name: '../a.png' })).toMatchObject({ reason: 'invalid' });
    const foreign = await buildProduct(app.build, { org_id: tidewater.id });
    expect(await refused({ product_id: foreign.id })).toMatchObject({ reason: 'not_found' });
  });
});

describe('file.delete', () => {
  test('says what goes, and deletes with a yes', async () => {
    const file = await ready({ name: 'Old list', kind: 'export' });
    const asked = await app.as.admin.call('file.delete', { file_id: file.id });
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(asked)).toContain('Deletes the export \\"Old list\\", 12 bytes.');
    expect(await app.find('files', file.id)).toMatchObject({ state: 'ready' });

    const done = await app.as.admin.ok('file.delete', { file_id: file.id });
    expect(done).toEqual({ file_id: file.id, name: 'Old list', deleted_at: app.clock.now().toISOString() });
    expect(await app.find('files', file.id)).toMatchObject({ state: 'deleted' });
    expect(await app.as.admin.refused('file.delete', { file_id: file.id })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('refuses a capture, one that is being made, and one that is in use', async () => {
    const refused = (id: string) => app.as.admin.refused('file.delete', { file_id: id });
    expect(await refused((await ready({ kind: 'capture' })).id)).toMatchObject({ reason: 'invalid' });
    const making = await buildFile(app.build, { org_id });
    expect(await refused(making.id)).toMatchObject({ reason: 'state' });
    const picture = await ready({ content_type: 'image/png', product_id: product });
    await buildAsset(app.build, { org_id, product_id: product, file_id: picture.id });
    expect((await refused(picture.id)).next?.text).toContain('An asset uses it');
    const read = await ready({ product_id: product });
    await buildProductSource(app.build, { org_id, product_id: product, file_id: read.id });
    expect((await refused(read.id)).next?.text).toContain('A source of the product');

    const result = await ready();
    await buildStoreExperiment(app.build, { org_id, product_id: product, result_file_id: result.id });
    const mail = await ready();
    await mailOf(product, mail.id);
    const transcript = await ready();
    await buildAgentTrial(app.build, { org_id, product_id: product, transcript: transcript.id });
    const shot = await ready();
    const venue = await buildVenue(app.build);
    await buildPlacement(app.build, {
      org_id,
      product_id: product,
      venue_id: venue.id,
      capture: shot.id,
    });
    const page = await ready();
    const lead = await buildLead(app.build, { org_id, product_id: product });
    await buildLeadFact(app.build, { org_id, lead_id: lead.id, capture_file_id: page.id });
    for (const [file, words] of [
      [result, 'a store experiment'],
      [mail, 'the text of a mail'],
      [transcript, 'an agent trial'],
      [shot, 'a placement'],
      [page, 'a fact about a lead'],
    ] as const) {
      const answer = await refused(file.id);
      expect(answer, words).toMatchObject({ reason: 'state' });
      expect(answer.next?.text).toContain(words);
      expect(await app.find('files', file.id)).toMatchObject({ state: 'ready' });
    }
    // The same list keeps them out of the deletion of a class, and every key to a file is in it.
    const left = await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, async (trx) => ({
      keys: await sql<{
        key: string;
      }>`select key.key from app.data_file_keys(${org_id}, 'files', ${app.build.at(day)}) key (key)`.execute(
        trx,
      ),
      tables: await sql<{ name: string }>`select conrelid::regclass::text as name from pg_constraint
        where confrelid = 'files'::regclass and contype = 'f' order by 1`.execute(trx),
    }));
    const keys = left.keys.rows.map(({ key }) => key);
    for (const file of [picture, read, result, mail, transcript, shot, page]) {
      expect(keys).not.toContain(file.r2_key);
    }
    expect(left.tables.rows.map(({ name }) => name)).toEqual([
      'agent_trials',
      'assets',
      'lead_facts',
      'mail_messages',
      'placements',
      'product_sources',
      'store_experiments',
    ]);
  });
});

conforms('main', 'file', () => app, {
  'file.list': () => ({}),
  'file.get': async () => ({ file_id: (await ready({ product_id: null })).id }),
  'file.upload_start': () => ({ name: 'Shot.png', content_type: 'image/png', size_bytes: 9 }),
  'file.delete': async () => ({ file_id: (await ready()).id }),
});
