/** Downloads, uploads, the access log and the retention of files, over a real database. */
import { orgFileKey, type PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { buildSession } from '@superseo/testing/builders/access';
import { buildProduct } from '@superseo/testing/builders/product';
import { createFakeFiles, type FakeFiles } from '@superseo/testing/fakes/files';
import { sessionOf, tokenOf } from '@superseo/testing/world';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { WriteContext } from '../../context.ts';
import { createMachines } from '../../domain/machines/transition.ts';
import { databaseCaller } from '../../pipeline/who.ts';
import { sessionCookie } from '../../server/security.ts';
import { codonic, createTestApp, people, staff, type TestApp } from '../../testing.ts';
import {
  deleteFile,
  downloadAddress,
  fileFor,
  purgeOrganizationFiles,
  readableFiles,
  readFilesArea,
  removeOrganizationFiles,
  startUpload,
} from '../index.ts';
import plugin from '../plugin.ts';

let app: TestApp;
let store: FakeFiles;
const machines = createMachines({ hard: { agents: true } });

beforeAll(async () => {
  store = createFakeFiles({ clock: { now: () => app.clock.now() } });
  app = await createTestApp({ plugins: [plugin], ports: { files: store.files } });
});
afterAll(() => app.close());

const day = 86_400_000;
const { dana, omar, lin, sam, ravi } = people;
type Person = typeof dana | typeof omar | typeof lin | typeof sam;

async function makeFile(values: {
  kind?: 'export' | 'upload' | 'capture' | 'trace';
  state?: 'preparing' | 'ready' | 'failed';
  made_by?: string | null;
  org_id?: string | null;
  expires_at?: Date | null;
  name?: string;
  content_type?: string;
  product_id?: string | null;
}) {
  const id = crypto.randomUUID();
  const org_id = values.org_id === undefined ? codonic.id : values.org_id;
  const kind = values.kind ?? 'upload';
  const state = values.state ?? 'ready';
  const r2_key = org_id === null ? `platform/audit/${id}` : orgFileKey(org_id, kind, id);
  const body = Buffer.from(`bytes of ${id}`);
  const content_type = values.content_type ?? 'text/csv';
  if (state === 'ready') await store.files.put({ key: r2_key, body, content_type });
  return app.build.row('files', {
    id,
    org_id,
    kind,
    state,
    name: values.name ?? 'leads.csv',
    r2_key,
    content_type,
    size_bytes: body.length,
    made_by: values.made_by ?? null,
    product_id: values.product_id ?? null,
    expires_at: values.expires_at ?? null,
    ready_at: state === 'ready' ? app.clock.now() : null,
    failed_reason: state === 'failed' ? 'No space' : null,
  });
}

const cookie = (identityId: string) => ({ cookie: `${sessionCookie('main')}=${sessionOf(identityId)}` });
const bearer = (identityId: string, level: 'read_only' | 'operate' = 'read_only') => ({
  authorization: `Bearer ${tokenOf(identityId, level)}`,
});
const get = (id: string, headers: Record<string, string>, method: 'GET' | 'HEAD' = 'GET') =>
  app.main.http.inject({ method, url: `/v1/files/${id}`, headers });

const accessLog = () =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('access_log').selectAll().orderBy('created_at').execute(),
  );

const asPerson = <Result>(person: Person, work: (trx: Trx) => Promise<Result>) =>
  app.database.api.transaction(
    { kind: 'person', app: 'app', identityId: person.identityId, orgId: codonic.id, role: person.role },
    work,
  );

describe('GET /v1/files/:id', () => {
  test('gives the bytes to the person who is signed in', async () => {
    const file = await makeFile({ name: 'Städte "1".csv' });
    const answer = await get(file.id, cookie(sam.identityId));
    expect(answer.statusCode).toBe(200);
    expect(answer.body).toBe(`bytes of ${file.id}`);
    expect(answer.headers['content-type']).toBe('text/csv');
    expect(answer.headers['content-disposition']).toContain('attachment; filename="St_dte _1_.csv"');
    expect(answer.headers['x-content-type-options']).toBe('nosniff');
    expect(answer.headers['cache-control']).toBe('no-store');
  });

  test('shows a picture in the page, and answers HEAD with no bytes', async () => {
    const file = await makeFile({ content_type: 'image/png', name: 'shot.png' });
    const answer = await get(file.id, cookie(sam.identityId), 'HEAD');
    expect(answer.statusCode).toBe(200);
    expect(answer.body).toBe('');
    expect(answer.headers['content-disposition']).toMatch(/^inline;/);
    expect(Number(answer.headers['content-length'])).toBe(Number(file.size_bytes));
  });

  test('is no use of the session: an agent may have opened the screen with the picture', async () => {
    const file = await makeFile({ content_type: 'image/png', name: 'shot.png' });
    const value = `the session that reads ${file.id}`;
    const session = await buildSession(app.build, value, {
      identity_id: sam.identityId,
      current_org_id: codonic.id,
      last_used_at: app.build.at(-600_000),
    });
    const answer = await get(file.id, { cookie: `${sessionCookie('main')}=${value}` });
    expect(answer.statusCode).toBe(200);
    expect((await app.find('sessions', session.id))?.last_used_at).toEqual(session.last_used_at);
  });

  test('gives an agent the bytes under its own token', async () => {
    const file = await makeFile({});
    expect((await get(file.id, bearer(dana.identityId))).statusCode).toBe(200);
    expect((await get(file.id, { authorization: 'Bearer nonsense' })).statusCode).toBe(401);
  });

  test('gives nothing without a credential, or to a page of another site', async () => {
    const file = await makeFile({});
    expect((await get(file.id, {})).statusCode).toBe(401);
    const foreign = await get(file.id, { ...cookie(sam.identityId), origin: 'https://evil.example' });
    expect(foreign.statusCode).toBe(403);
  });

  test('a file of another organization is not there', async () => {
    const file = await makeFile({});
    expect((await get(file.id, cookie(ravi.identityId))).statusCode).toBe(404);
    expect((await get('not-an-id', cookie(sam.identityId))).statusCode).toBe(404);
  });

  test('an export is for an admin, or for who made it', async () => {
    const theirs = await makeFile({ kind: 'export', made_by: omar.membershipId });
    expect((await get(theirs.id, cookie(lin.identityId))).statusCode).toBe(403);
    expect((await get(theirs.id, cookie(dana.identityId))).statusCode).toBe(200);
    const own = await makeFile({ kind: 'export', made_by: sam.membershipId });
    expect((await get(own.id, cookie(sam.identityId))).statusCode).toBe(200);
  });

  test('says why there is nothing: not ready, or past its time', async () => {
    const preparing = await makeFile({ state: 'preparing' });
    expect((await get(preparing.id, cookie(sam.identityId))).statusCode).toBe(409);
    const old = await makeFile({ kind: 'export', made_by: sam.membershipId, expires_at: app.clock.now() });
    expect((await get(old.id, cookie(sam.identityId))).statusCode).toBe(410);
  });

  test('logs what an agent reads of a source, and not what a person reads', async () => {
    const file = await makeFile({ name: 'notes.md' });
    const product = await buildProduct(app.build, { org_id: codonic.id });
    const source = await app.build.row('product_sources', {
      org_id: codonic.id,
      product_id: product.id,
      kind: 'documents',
      file_id: file.id,
    });
    const before = (await accessLog()).length;
    await get(file.id, cookie(sam.identityId));
    expect(await accessLog()).toHaveLength(before);
    await get(file.id, bearer(dana.identityId));
    const rows = await accessLog();
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      org_id: codonic.id,
      kind: 'repository_file',
      record_kind: 'product_source',
      record_id: source.id,
      subject: 'notes.md',
      caller_kind: 'person_agent',
      identity_id: dana.identityId,
    });
  });

  test('a platform file is for the team, on the admin server', async () => {
    const file = await makeFile({ org_id: null, kind: 'export' });
    const admin = (identityId: string) =>
      app.admin.http.inject({
        url: `/v1/files/${file.id}`,
        headers: { cookie: `${sessionCookie('admin')}=${sessionOf(identityId)}` },
      });
    expect((await admin(staff.owner.identityId)).statusCode).toBe(200);
    expect((await admin(staff.support.identityId)).statusCode).toBe(403);
    expect((await get(file.id, cookie(dana.identityId))).statusCode).toBe(404);
  });
});

describe('the address a handler gives', () => {
  test('is signed for the caller, lasts five minutes and is logged for a recording', async () => {
    const file = await makeFile({});
    const address = await asPerson(dana, async (trx) => {
      const call = {
        trx,
        orgId: codonic.id,
        clock: app.clock,
        files: store.files,
        operation: 'file.get',
        caller: await app.main.api.identify({ kind: 'session', value: sessionOf(dana.identityId) }),
      };
      return downloadAddress(call, await fileFor(call, file.id));
    });
    expect(address?.expires_at.getTime()).toBe(app.clock.now().getTime() + 300_000);
    expect(store.downloads.at(-1)).toMatchObject({
      key: file.r2_key,
      caller: `person:${dana.identityId}`,
      lasts_seconds: 300,
    });
    const link = address?.link ?? '';
    expect((await store.fetch(link)).status).toBe(200);
    expect((await store.fetch(link.replace(dana.identityId, sam.identityId))).status).toBe(403);
    await app.clock.advance(300_000);
    expect((await store.fetch(link)).status).toBe(403);
  });

  test('lists only what the caller may read', async () => {
    const mine = await makeFile({ kind: 'export', made_by: lin.membershipId });
    const theirs = await makeFile({ kind: 'export', made_by: omar.membershipId });
    const caller = await app.main.api.identify({ kind: 'session', value: sessionOf(lin.identityId) });
    const ids = await asPerson(lin, async (trx) =>
      (await readableFiles({ trx, orgId: codonic.id, caller }).select('id').execute()).map((row) => row.id),
    );
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
  });
});

/** What a handler has of its context for these functions, on the machines of the platform. */
async function inContext<Result>(
  person: Person,
  operation: string,
  work: (ctx: WriteContext) => Promise<Result>,
) {
  const caller = await app.main.api.identify({ kind: 'session', value: sessionOf(person.identityId) });
  return app.database.api.transaction(databaseCaller(caller, codonic.id), (trx) => {
    const call: PortCall<Trx> = {
      trx,
      caller,
      operation,
      orgId: codonic.id,
      clock: app.clock,
      ids: app.main.api.ids,
      emit: async () => 1,
      enqueue: async () => {},
    };
    const ctx = {
      trx,
      caller,
      orgId: codonic.id,
      now: app.clock.now(),
      ids: app.main.api.ids,
      files: store.files,
      who: {
        membership_id: person.membershipId,
        identity_id: person.identityId,
        login_id: null,
        run_id: null,
      },
      inScope: () => {},
      record: () => {},
      created: (made: Parameters<typeof machines.created>[1]) => machines.created(call, made),
      transition: (change: Parameters<typeof machines.transition>[1]) => machines.transition(call, change),
    } as unknown as WriteContext;
    return work(ctx);
  });
}

const purge = () =>
  purgeOrganizationFiles(
    { database: app.database.api, files: store.files, machines, clock: app.clock, ids: app.main.api.ids },
    codonic.id,
  );

describe('an upload', () => {
  const start = (size_bytes: number, content_type = 'image/png') =>
    inContext(lin, 'file.upload_start', (ctx) =>
      startUpload(ctx, { name: 'icon.png', content_type, size_bytes }),
    );

  test('takes the announced file, and the job makes it ready', async () => {
    const upload = await start(4);
    const put = (body: string) =>
      store.fetch(upload.upload_url, { method: 'PUT', headers: { ...upload.upload_headers }, body });
    expect((await put('too long')).status).toBe(403);
    expect((await put('abcd')).status).toBe(200);
    expect((await purge()).uploads_settled).toBeGreaterThanOrEqual(1);
    expect(await app.find('files', upload.file_id)).toMatchObject({
      state: 'ready',
      kind: 'upload',
      made_by: lin.membershipId,
      expires_at: null,
    });
  });

  test('that never arrives is waited for an hour, and then failed', async () => {
    const upload = await start(4);
    await purge();
    expect(await app.find('files', upload.file_id)).toMatchObject({ state: 'preparing' });
    await app.clock.advance(3_600_000);
    await purge();
    expect(await app.find('files', upload.file_id)).toMatchObject({
      state: 'failed',
      failed_reason: 'The file did not arrive',
    });
  });

  test('that is not what was announced is removed and failed', async () => {
    const upload = await start(4);
    const row = await app.find('files', upload.file_id);
    await store.files.put({ key: row?.r2_key ?? '', body: Buffer.from('abcdef'), content_type: 'image/png' });
    await purge();
    expect(await app.find('files', upload.file_id)).toMatchObject({ state: 'failed' });
    expect(store.kept.has(row?.r2_key ?? '')).toBe(false);
  });

  test('refuses a type it does not take, and a file that is too large', async () => {
    await expect(start(4, 'text/html')).rejects.toThrow('The types that can be uploaded');
    await expect(start(21 * 1024 * 1024)).rejects.toThrow('from 1 to');
  });
});

describe('keeping and deleting', () => {
  test('a deleted file loses its bytes with the next purge', async () => {
    const file = await makeFile({ kind: 'export' });
    await inContext(dana, 'file.delete', (ctx) => deleteFile(ctx, file.id));
    expect(await app.find('files', file.id)).toMatchObject({ state: 'deleted' });
    expect((await get(file.id, cookie(dana.identityId))).statusCode).toBe(404);
    expect(store.kept.has(file.r2_key)).toBe(true);
    await purge();
    expect(store.kept.has(file.r2_key)).toBe(false);
  });

  test('a list that was taken out as a file goes after a day', async () => {
    const key = orgFileKey(codonic.id, readFilesArea, 'a-list.csv');
    await store.files.put({ key, body: Buffer.from('a'), content_type: 'text/csv' });
    await purge();
    expect(store.kept.has(key)).toBe(true);
    await app.clock.advance(86_400_001);
    await purge();
    expect(store.kept.has(key)).toBe(false);
  });

  test('a capture is not deleted by itself', async () => {
    const file = await makeFile({ kind: 'capture' });
    await expect(inContext(dana, 'file.delete', (ctx) => deleteFile(ctx, file.id))).rejects.toThrow('asset');
  });

  test('a recording is logged whoever reads it, and goes after its time, sooner where shortened', async () => {
    const session = await app.build.row('browser_sessions', {
      org_id: codonic.id,
      kind: 'open_web',
      allow_list: ['example.com'],
      place: 'cloud',
      state: 'finished',
      ended_at: app.clock.now(),
      ends_as: 'finished',
    });
    const key = orgFileKey(codonic.id, 'recording', session.id);
    await store.files.put({ key, body: Buffer.from('frames'), content_type: 'video/webm' });
    const recording = await app.build.row('recordings', {
      org_id: codonic.id,
      session_id: session.id,
      place: 'cloud',
      state: 'stored',
      file_key: key,
      size_bytes: 6,
      ended_at: app.clock.now(),
      kept_until: new Date(app.clock.now().getTime() + 30 * day),
    });
    expect((await get(recording.id, cookie(sam.identityId))).statusCode).toBe(403);
    expect((await get(recording.id, cookie(lin.identityId))).body).toBe('frames');
    expect((await accessLog()).at(-1)).toMatchObject({ kind: 'recording', record_id: recording.id });

    await app.clock.advance(10 * day);
    expect((await purge()).recordings).toBe(0);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      sql`insert into org_settings (org_id, recordings_kept_days) values (${codonic.id}, 7)
        on conflict (org_id) do update set recordings_kept_days = 7`.execute(trx),
    );
    expect((await purge()).recordings).toBe(1);
    expect(store.kept.has(key)).toBe(false);
    expect(await app.find('recordings', recording.id)).toMatchObject({ state: 'deleted', file_key: null });
  });

  test('the files of an organization go with it, and no other', async () => {
    const theirs = await makeFile({ org_id: codonic.id });
    const other = orgFileKey(ravi.identityId, 'upload', 'x');
    await store.files.put({ key: other, body: Buffer.from('x'), content_type: 'text/plain' });
    expect(await removeOrganizationFiles(store.files, codonic.id)).toBeGreaterThan(0);
    expect(store.kept.has(theirs.r2_key)).toBe(false);
    expect(store.kept.has(other)).toBe(true);
  });
});
