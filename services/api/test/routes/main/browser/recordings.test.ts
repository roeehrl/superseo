import { people } from '@superseo/api/testing';
import { actionLineSchema } from '@superseo/browser-protocol';
import { json } from '@superseo/db';
import { buildHandoff, buildRecording, buildRunner } from '@superseo/testing/builders/connections_browser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keepingOf } from '../../../../src/domain/browser/keeping.ts';
import {
  type BrowserApp,
  buildOpenWeb,
  buildRunning,
  buildSignedIn,
  createBrowserApp,
  failsAtTheEnd,
  forgetQueued,
  logLine,
  org_id,
  page,
  picture,
} from './world.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
let app: BrowserApp;
beforeAll(async () => {
  app = await createBrowserApp();
  app.fakes.browser.answer(() => picture);
});
afterAll(() => app.close());

const at = (ms: number) => new Date(app.clock.now().getTime() + ms);

/** A session that is over, with a film in the store and a log of two steps. */
async function recorded(values: Record<string, unknown> = {}, session: Record<string, unknown> = {}) {
  const made = await buildOpenWeb(app, { state: 'finished', ...session });
  const file_key = `org/${org_id}/recording/${made.session.id}`;
  await app.fakes.files.files.put({ key: file_key, body: Buffer.from('film'), content_type: 'video/webm' });
  const recording = await buildRecording(app.build, {
    org_id,
    session_id: made.session.id,
    state: 'stored',
    file_key,
    size_bytes: 4,
    duration_ms: 90_000,
    started_at: at(-10 * minute),
    ended_at: at(-8 * minute),
    action_log: json([
      logLine(1, at(-9 * minute)),
      logLine(2, at(-8 * minute), { frame: null, element: null, by: 'person', what: 'person_worked' }),
    ]) as never,
    gaps: json([{ from: at(-9 * minute), until: at(-8 * minute), why: 'person' }]) as never,
    ...values,
  });
  return { ...made, recording, file_key };
}

const watched = (id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('access_log').selectAll().where('record_id', '=', id).execute(),
  );

describe('browser.frame_get', () => {
  it('has the page as it is, and a smaller picture for a connected agent', async () => {
    const { session } = await buildOpenWeb(app);
    const input = { session_id: session.id };
    expect(await app.as.viewer.ok('browser.frame_get', input)).toEqual({ ...input, ...picture });
    expect(app.fakes.browser.asked.at(-1)).toEqual({
      session_id: session.id,
      command: 'frame',
      args: { bytes_most: 3 * 1024 * 1024 },
    });
    // The biggest picture it asks for goes into its answer whole.
    const base64 = Buffer.alloc(13_500, 1).toString('base64');
    app.fakes.browser.answer(() => ({ ...picture, base64 }));
    const answer = await app.agent.read_only.call('browser.frame_get', input);
    expect(answer).toMatchObject({ status: 'ok', data: { base64 } });
    expect(answer).not.toHaveProperty('part');
    expect(app.fakes.browser.asked.at(-1)?.args).toEqual({ bytes_most: 13_500 });
    app.fakes.browser.answer(() => picture);
  });

  it('is there while a session waits for a person, and never while one is attached', async () => {
    const { session } = await buildOpenWeb(app, { state: 'handoff' });
    const { id: handoff_id } = await buildHandoff(app.build, { org_id, session_id: session.id });
    const input = { session_id: session.id };
    await app.as.viewer.ok('browser.frame_get', input);
    await app.as.member.ok('browser.handoff_take', { handoff_id });
    const asked = app.fakes.browser.asked.length;
    expect(await app.as.member.refused('browser.frame_get', input)).toMatchObject({ reason: 'state' });
    expect(app.fakes.browser.asked).toHaveLength(asked);
  });

  it('refuses a session that is over', async () => {
    const { session } = await buildOpenWeb(app, { state: 'finished' });
    expect(await app.as.viewer.refused('browser.frame_get', { session_id: session.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.recording_list' },
    });
  });
});

describe('browser.recording_list', () => {
  it('lists by account, session and product, newest first, in pages', async () => {
    const signedIn = await buildSignedIn(app);
    const session = await buildRunning(app, signedIn, { state: 'finished' });
    const older = await buildRecording(app.build, {
      org_id,
      session_id: session.id,
      state: 'stored',
      started_at: at(-60 * minute),
    });
    const { product, account, task } = signedIn;
    const other = await buildOpenWeb(app, { state: 'finished', product_id: product.id });
    const newer = await buildRecording(app.build, { org_id, session_id: other.session.id, state: 'lost' });
    const list = async (input: object) =>
      (await app.as.viewer.ok('browser.recording_list', input)).items.map(({ id }) => id);
    expect(await app.as.viewer.ok('browser.recording_list', { account_id: account.id })).toMatchObject({
      items: [
        {
          id: older.id,
          state: 'stored',
          is_kept: true,
          place: 'cloud',
          kind: 'signed_in',
          account: { id: account.id },
          task: { id: task.id },
        },
      ],
    });
    expect(await list({ product_id: product.id })).toEqual([newer.id, older.id]);
    expect(await list({ session_id: session.id })).toEqual([older.id]);
    expect(await list({ product_id: product.id, only_kept: true })).toEqual([older.id]);
    const one = await app.as.viewer.ok('browser.recording_list', { product_id: product.id, limit: 1 });
    const next = { product_id: product.id, limit: 1, cursor: one.next_cursor ?? '' };
    expect(await app.as.viewer.ok('browser.recording_list', next)).toMatchObject({
      items: [{ id: older.id }],
      next_cursor: null,
    });
  });

  it('counts the days that the organization keeps them today', async () => {
    const { session, recording } = await recorded({ ended_at: at(-8 * day), kept_until: at(22 * day) });
    const only = { session_id: session.id, only_kept: true };
    expect((await app.as.viewer.ok('browser.recording_list', only)).items).toHaveLength(1);
    const days = (recordings_kept_days: number | null) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('org_settings').set({ recordings_kept_days }).where('org_id', '=', org_id).execute(),
      );
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .insertInto('org_settings')
        .values({ org_id })
        .onConflict((oc) => oc.doNothing())
        .execute(),
    );
    await days(7);
    expect((await app.as.viewer.ok('browser.recording_list', only)).items).toEqual([]);
    expect(await app.as.member.ok('browser.recording_get', { recording_id: recording.id })).toMatchObject({
      is_kept: false,
      kept_until: at(-day).toISOString(),
      link: null,
      actions: [],
      frames: [],
    });
    expect(await app.as.viewer.ok('browser.session_get', { session_id: session.id })).toMatchObject({
      recording: { kept_until: at(-day).toISOString() },
    });
    // The replay and the welcome of a machine ask the same rule, with no context of a handler.
    const isKept = await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const keeping = await keepingOf({ trx, orgId: org_id, now: app.clock.now() });
      return keeping.isKept(recording);
    });
    expect(isKept).toBe(false);
    await days(null);
  });
});

describe('browser.recording_get', () => {
  it('has the log, the frames, the gaps, the times it was held and the film, and logs who watched', async () => {
    const { recording, session } = await recorded();
    await buildHandoff(app.build, {
      org_id,
      session_id: session.id,
      state: 'returned',
      opened_at: at(-9 * minute),
      taken_by: people.dana.membershipId,
      taken_at: at(-9 * minute),
      ended_at: at(-8 * minute),
    });
    const answer = await app.as.member.call('browser.recording_get', { recording_id: recording.id });
    if (answer.status !== 'ok') throw new Error(answer.status);
    expect(answer.data).toMatchObject({
      id: recording.id,
      duration_ms: 90_000,
      size_bytes: 4,
      actions: [
        { n: 1, what: 'press', address: page },
        { n: 2, by: 'person' },
      ],
      gaps: [{ why: 'person' }],
      holds: [{ reason: 'sign_in', state: 'returned', taken_by: { name: people.dana.name } }],
      frames: [{ frame: 'frame-1', n: 1, offset_ms: minute }],
    });
    // The page named the button: it is told as text from outside.
    expect(JSON.stringify(answer.data)).not.toContain('element');
    expect(answer.outside).toMatchObject([{ text: 'Step 1: Post' }]);
    const film = await app.fakes.files.fetch(answer.data.link ?? '');
    expect(await film.text()).toBe('film');
    expect(await watched(recording.id)).toMatchObject([
      { kind: 'recording', operation: 'browser.recording_get', identity_id: people.lin.identityId },
    ]);
  });

  it('leaves the film of a runner on its machine, and logs the reading all the same', async () => {
    const runner = await buildRunner(app.build, { org_id, state: 'enrolled' });
    const { recording } = await recorded(
      { runner_id: runner.id, file_key: 'on-the-machine' },
      { runner_id: runner.id },
    );
    expect(await app.as.member.ok('browser.recording_get', { recording_id: recording.id })).toMatchObject({
      place: 'runner',
      runner: { id: runner.id },
      is_kept: true,
      link: null,
      actions: [{ n: 1 }, { n: 2 }],
    });
    expect(await watched(recording.id)).toHaveLength(1);
  });

  it('still has the log of a session whose film was lost, for as long as the film would have been kept', async () => {
    const lost = { state: 'lost', file_key: null, size_bytes: null, duration_ms: null };
    const { recording, session } = await recorded({ ...lost, kept_until: null });
    const get = () => app.as.member.ok('browser.recording_get', { recording_id: recording.id });
    expect(await get()).toMatchObject({
      state: 'lost',
      is_kept: false,
      link: null,
      actions: [{ n: 1 }, { n: 2 }],
      gaps: [{ why: 'person' }],
      frames: [{ n: 1 }],
    });
    const old = await recorded({
      ...lost,
      ended_at: at(-31 * day),
      started_at: at(-32 * day),
      kept_until: null,
    });
    expect(await app.as.member.ok('browser.recording_get', { recording_id: old.recording.id })).toMatchObject(
      { actions: [], gaps: [] },
    );
    expect(await app.as.viewer.ok('browser.session_get', { session_id: old.session.id })).toMatchObject({
      actions: [],
    });
    expect((await app.as.viewer.ok('browser.session_get', { session_id: session.id })).actions).toHaveLength(
      2,
    );
  });

  it('has the text of an approved write, and of no other step', async () => {
    const text = 'Pad 2 is out';
    const { recording, session } = await recorded({
      action_log: json([
        logLine(1, at(-9 * minute), { what: 'type', text, once: 'a-key' }),
        // None of these is a released write, whatever the broker sends with it.
        logLine(2, at(-9 * minute), { what: 'type', text: 'a search', once: null }),
        logLine(3, at(-9 * minute), { what: 'vault_fill', by: 'broker', text: 'secret-1', once: 'a-key' }),
        logLine(4, at(-9 * minute), { what: 'person_worked', by: 'person', text: 'secret-2', once: 'a-key' }),
        logLine(5, at(-9 * minute)),
      ]) as never,
    });
    const texts = [text, null, null, null, null];
    const film = await app.as.member.ok('browser.recording_get', { recording_id: recording.id });
    expect(film.actions.map((action) => action.text)).toEqual(texts);
    const shown = await app.as.viewer.ok('browser.session_get', { session_id: session.id });
    expect(shown.actions.map((action) => action.text)).toEqual(texts);
    // The broker can send it: its line has the same field.
    const { n: _n, cost_micros: _cost, ...line } = logLine(1, at(0), { what: 'type', text, once: 'a-key' });
    expect(actionLineSchema.parse({ n: 1, ...line })).toMatchObject({ text });
  });

  it('shows a platform agent of another product nothing', async () => {
    const { recording } = await recorded();
    const other = await buildOpenWeb(app);
    const agent = app.platformAgent('supervisor', { productId: other.product.id });
    const answer = await agent.call('browser.recording_get', { recording_id: recording.id });
    expect(answer).toMatchObject({ status: 'refused' });
  });
});

describe('browser.recording_delete', () => {
  it('removes the film and the log before their time, and says who did it', async () => {
    const { recording, file_key } = await recorded();
    const input = { recording_id: recording.id };
    const asked = await app.as.admin.call('browser.recording_delete', input);
    expect(asked).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('It cannot be brought back') },
    });
    expect(app.fakes.files.kept.has(file_key)).toBe(true);
    expect(await app.as.admin.ok('browser.recording_delete', input)).toMatchObject({
      state: 'deleted',
      is_kept: false,
      deleted_by: { name: 'Omar Haddad' },
      deleted_at: app.clock.now().toISOString(),
      on_runner: null,
    });
    // The film goes once the deletion is there, and cannot be undone.
    expect(app.fakes.files.kept.has(file_key)).toBe(true);
    expect(await forgetQueued(app)).toEqual(['removed']);
    expect(app.fakes.files.kept.has(file_key)).toBe(false);
    expect(await app.find('recordings', recording.id)).toMatchObject({ file_key: null, action_log: [] });
    const count = (await app.events()).length;
    await app.as.admin.ok('browser.recording_delete', input);
    expect((await app.events()).length).toBe(count);
  });

  it('leaves the film where it is when the deletion fails at its end', async () => {
    const { recording, file_key } = await recorded();
    await failsAtTheEnd(app, 'browser.recording_delete', () =>
      app.as.admin.call('browser.recording_delete', { recording_id: recording.id }, { confirm: true }),
    );
    await forgetQueued(app);
    expect(app.fakes.files.kept.has(file_key)).toBe(true);
    expect(await app.find('recordings', recording.id)).toMatchObject({ state: 'stored', file_key });
  });

  it('is done on the machine that has it, now or when it is back', async () => {
    const runner = await buildRunner(app.build, { org_id, state: 'enrolled' });
    const make = async () =>
      (await recorded({ runner_id: runner.id, file_key: 'on-the-machine' }, { runner_id: runner.id }))
        .recording;
    const recording_id = (await make()).id;
    expect(await app.as.admin.ok('browser.recording_delete', { recording_id })).toMatchObject({
      on_runner: 'being_removed',
    });
    expect(app.machines.told).toEqual([]);
    expect(await forgetQueued(app)).toEqual(['removed']);
    expect(app.machines.told).toEqual([
      { runner_id: runner.id, message: { kind: 'recording_delete', recording_id } },
    ]);
    app.machines.isOn = false;
    const later = await app.as.admin.ok('browser.recording_delete', { recording_id: (await make()).id });
    expect(later).toMatchObject({ on_runner: 'being_removed' });
    expect(await forgetQueued(app)).toEqual(['when_back']);
    app.machines.isOn = true;
  });

  it('says that a film on a revoked runner has to be deleted there by hand', async () => {
    const runner = await buildRunner(app.build, { org_id, state: 'revoked' });
    const { recording } = await recorded(
      { runner_id: runner.id, file_key: 'on-the-machine' },
      { runner_id: runner.id },
    );
    const input = { recording_id: recording.id };
    const before = app.machines.told.length;
    expect(await app.as.admin.call('browser.recording_delete', input)).toMatchObject({
      would: { what: expect.stringContaining('delete it on that machine by hand') },
    });
    expect(await app.as.admin.ok('browser.recording_delete', input)).toMatchObject({
      state: 'deleted',
      on_runner: 'out_of_reach',
    });
    expect(await forgetQueued(app)).toEqual([]);
    expect(app.machines.told).toHaveLength(before);
  });

  it('refuses one that is being made', async () => {
    const { session } = await buildOpenWeb(app);
    const { id } = await buildRecording(app.build, { org_id, session_id: session.id });
    expect(await app.as.admin.refused('browser.recording_delete', { recording_id: id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_close' },
    });
  });
});
