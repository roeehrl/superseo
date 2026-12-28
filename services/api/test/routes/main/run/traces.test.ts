/** Traces as files, and the organization's own trace store. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { askedRun } from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const org_id = codonic.id;
const set = (input: Parameters<typeof app.as.owner.ok<'run.trace_destination_set'>>[1]) =>
  app.as.owner.ok('run.trace_destination_set', input);
const secrets = () =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('connection_secrets')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('used_for', '=', 'trace_header')
      .execute(),
  );
const jobOf = (run_id: string) =>
  app.fakes.jobs
    .of('data.trace_export')
    .filter(({ payload }) => (payload as { run_id: string }).run_id === run_id);

describe('run.trace_export', () => {
  test('lists a file for each run and queues what fills it', async () => {
    const one = await askedRun(app);
    const two = await askedRun(app);
    const answer = await app.as.owner.ok('run.trace_export', { run_ids: [one.id, two.id, one.id] });
    expect(answer).toMatchObject({ to: 'file', destination: null });
    expect(answer.files.map(({ run_id }) => run_id)).toEqual([one.id, two.id]);
    const [file] = answer.files;
    expect(await app.find('files', file?.file_id ?? '')).toMatchObject({
      kind: 'trace',
      state: 'preparing',
      run_id: one.id,
      name: `trace-researcher-${one.id.slice(0, 8)}.json`,
    });
    expect(jobOf(one.id)).toHaveLength(1);
    expect(jobOf(two.id)).toHaveLength(1);
  });

  test('refuses a run that is not there, and a destination that is not set', async () => {
    const { id } = await askedRun(app);
    const nobody = '00000000-0000-4000-8000-0000000000ff';
    expect((await app.as.owner.refused('run.trace_export', { run_ids: [id, nobody] })).reason).toBe(
      'not_found',
    );
    expect(jobOf(id)).toHaveLength(0);
    expect(
      await app.as.owner.refused('run.trace_export', { run_ids: [id], to: 'destination' }),
    ).toMatchObject({
      reason: 'state',
      next: { operation: 'run.trace_destination_set' },
    });
  });
});

describe('the destination', () => {
  const url = 'https://traces.codonic.example.com/v1/traces';
  const header = 'Authorization: Bearer the-secret';

  test('is set with a header that no answer shows, and is used by an export', async () => {
    expect(await app.as.admin.ok('run.trace_destination_get', {})).toEqual({ destination: null });
    const { destination } = await set({ url, header });
    expect(destination).toMatchObject({
      url,
      carries: 'time_and_cost',
      header_set_at: app.build.at().toISOString(),
      set_by: { name: 'Dana Reyes' },
    });
    const [secret] = await secrets();
    expect(secret?.ciphertext.toString('utf8')).not.toContain('the-secret');
    expect(JSON.stringify(await app.audit('run.trace_destination_set'))).not.toContain('the-secret');
    const { id } = await askedRun(app);
    const sent = await app.as.owner.ok('run.trace_export', { run_ids: [id], to: 'destination' });
    expect(sent).toEqual({ to: 'destination', files: [], destination: url });
    expect(jobOf(id)).toHaveLength(1);
  });

  test('keeps its header on the same host, and asks for it again on another', async () => {
    const [before] = await secrets();
    const moved = await set({ url: `${url}/two`, carries: 'content' });
    expect(moved.destination).toMatchObject({ carries: 'content', header_set_at: expect.any(String) });
    expect((await secrets()).map(({ id }) => id)).toEqual([before?.id]);
    expect(
      await app.as.owner.refused('run.trace_destination_set', { url: 'https://other.example.com/x' }),
    ).toMatchObject({ reason: 'invalid', field: 'header' });
    await set({ url: `${url}/two`, header: 'x-key: another' });
    const after = await secrets();
    expect(after).toHaveLength(1);
    expect(after[0]?.id).not.toBe(before?.id);
    expect((await set({ url: `${url}/two`, header: null })).destination).toMatchObject({
      header_set_at: null,
    });
    expect(await secrets()).toEqual([]);
  });

  test('says what it changes first', async () => {
    const would = (input: object) =>
      app.as.owner.call('run.trace_destination_set', input as { url: string }, { confirm: false });
    expect(await would({ url, header })).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('stored sealed') },
    });
    expect(await would({ url: `${url}/two` })).toMatchObject({
      would: { what: expect.stringContaining('without a header') },
    });
    expect(await would({ url: null })).toMatchObject({
      would: { what: expect.stringContaining('no longer sent') },
    });
  });

  test('refuses an address inside a network, and what does not go together', async () => {
    const refused = async (input: object) =>
      (await app.as.owner.refused('run.trace_destination_set', input as { url: string })).field;
    for (const bad of ['http://traces.example.com', 'https://127.0.0.1/x', 'https://localhost/x', 'traces']) {
      expect(await refused({ url: bad })).toBe('url');
    }
    expect(await refused({ url, header: 'one\ntwo' })).toBe('header');
    expect(await refused({ url: null, header: 'x' })).toBe('header');
    expect(await refused({ url: null, carries: 'content' })).toBe('carries');
  });

  test('is cleared with its header, and a second time changes nothing', async () => {
    await set({ url, header });
    expect(await set({ url: null })).toEqual({ destination: null });
    expect(await secrets()).toEqual([]);
    const events = (await app.events()).length;
    expect(await set({ url: null })).toEqual({ destination: null });
    expect((await app.events()).length).toBe(events);
  });
});
