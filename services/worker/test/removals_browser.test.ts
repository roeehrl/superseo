/**
 * What a removal takes away outside the database, from the operation that asks for it to the file store and the
 * machine that held it. The machines are brokers that dial in to the real port over a socket.
 */
import { codonic, tidewater } from '@superseo/api/testing';
import { cloudOf, createLiveApp, type LiveApp, runnerOf, signedInAt } from '@superseo/api/testing/browser';
import {
  buildBrowserSession,
  buildRecording,
  buildRunner,
  buildVaultEntry,
} from '@superseo/testing/builders/connections_browser';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { hour, minute, outcomes } from './platform_upkeep/world.ts';

const org_id = codonic.id;
const kind = 'browser.forget';
const day = 24 * hour;
const waits = [minute, 5 * minute, 30 * minute, 2 * hour, ...Array.from({ length: 14 }, () => day)];
let live: LiveApp;
let worker: TestWorker;

beforeAll(async () => {
  live = await createLiveApp();
  worker = await createTestWorker(live.app, { ports: { browser: live.port } });
});
afterAll(async () => {
  await worker.close();
  await live.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  // One test moves the clock past the 14 days after which a session that nobody used ends.
  const now = live.app.clock.now();
  const next = new Date(now.getTime() + 30 * day);
  await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('sessions').set({ signed_in_at: now, last_used_at: now, expires_at: next }).execute(),
  );
});

let taken = 0;
/** What the operations queued of this kind since the last `work`. */
const asked = () => live.app.fakes.jobs.of(kind).slice(taken);
/** Works that, and answers how each job ended. */
async function work() {
  for (const { payload, key } of asked()) await worker.add(kind, payload, { key: key ?? '' });
  taken = live.app.fakes.jobs.of(kind).length;
  return outcomes(await worker.work(), kind);
}
const isThere = (key: string) => live.app.fakes.files.kept.has(key);

async function recorded(runner_id: string | null = null) {
  const { build, clock, fakes } = live.app;
  const session = await buildBrowserSession(build, {
    org_id,
    state: 'finished',
    ...(runner_id === null ? {} : { runner_id, place: 'runner' }),
  });
  const file_key = `org/${org_id}/recording/${session.id}`;
  if (runner_id === null) {
    await fakes.files.files.put({ key: file_key, body: Buffer.from('film'), content_type: 'video/webm' });
  }
  const recording = await buildRecording(build, {
    org_id,
    session_id: session.id,
    state: 'stored',
    file_key: runner_id === null ? file_key : 'on-the-machine',
    ended_at: clock.now(),
    ...(runner_id === null ? {} : { runner_id }),
  });
  return { recording_id: recording.id, file_key };
}
async function account() {
  const venue = await buildVenue(live.app.build);
  return buildAccount(live.app.build, { org_id, venue_id: venue.id });
}

describe('browser.forget', () => {
  it('removes the film of a deleted recording from the store, and a second run finds it gone', async () => {
    const { recording_id, file_key } = await recorded();
    await live.app.as.admin.ok('browser.recording_delete', { recording_id });
    expect(isThere(file_key)).toBe(true);
    const [job] = asked();
    expect(job).toMatchObject({
      key: `${kind}:${recording_id}`,
      payload: { org_id, record_kind: 'recording', record_id: recording_id, runner_id: null, file_key },
    });
    const before = (await live.app.events()).length;
    expect(await work()).toEqual(['done']);
    expect(isThere(file_key)).toBe(false);
    await worker.add(kind, job?.payload);
    expect(await work()).toEqual(['done']);
    expect((await live.app.events()).length).toBe(before);
  });

  it('goes on for two weeks while the store does not answer, and a person may have it tried again', async () => {
    const { recording_id, file_key } = await recorded();
    await live.app.as.admin.ok('browser.recording_delete', { recording_id });
    const [job] = asked();
    live.app.fakes.files.fail();
    const ends = await work();
    for (const wait of waits) {
      await live.app.clock.advance(wait);
      live.app.fakes.files.fail();
      ends.push(...(await work()));
    }
    expect(ends).toEqual([...waits.map(() => 'tried_again'), 'failed']);
    expect(isThere(file_key)).toBe(true);
    live.app.fakes.files.fail(0);
    await worker.pool.query('delete from graphile_worker._private_jobs');
    await worker.add(kind, job?.payload);
    expect(await work()).toEqual(['done']);
    expect(isThere(file_key)).toBe(false);
  }, 60_000);

  it('leaves what was not removed after all, and what belongs to another organization', async () => {
    const { recording_id, file_key } = await recorded();
    const entry = await buildVaultEntry(live.app.build, { org_id, account_id: (await account()).id });
    const gone = { org_id, runner_id: null, file_key: null };
    await worker.add(kind, { ...gone, record_kind: 'recording', record_id: recording_id, file_key });
    await worker.add(kind, { ...gone, record_kind: 'vault_entry', record_id: entry.id });
    expect(await work()).toEqual(['done', 'done']);
    expect(isThere(file_key)).toBe(true);
    expect(await live.app.find('recordings', recording_id)).toMatchObject({ state: 'stored', file_key });
    expect(await live.app.find('vault_entries', entry.id)).toBeDefined();
  });

  it('fails at once on a payload that is none', async () => {
    await worker.add(kind, { org_id, record_kind: 'cookie', record_id: org_id, runner_id: null });
    expect(await work()).toEqual(['failed']);
  });

  it('has a runner that is on delete a film, a sign-in and the secrets of an account', async () => {
    const { id: runner_id, machine } = await runnerOf(live, 'The office machine');
    const film = await recorded(runner_id);
    const own = await account();
    const profile = await signedInAt(live, own.id, runner_id);
    const other = await account();
    const both = await signedInAt(live, other.id, runner_id);
    const secret = await buildVaultEntry(live.app.build, { org_id, account_id: other.id, runner_id });
    const alone = await buildVaultEntry(live.app.build, { org_id, account_id: own.id, runner_id });

    const { as } = live.app;
    expect(await as.admin.ok('browser.recording_delete', { recording_id: film.recording_id })).toMatchObject({
      on_runner: 'being_removed',
    });
    expect(await as.admin.ok('browser.profile_reset', { profile_id: profile.id })).toMatchObject({
      on_runner: 'being_removed',
    });
    expect(await as.admin.ok('browser.vault_remove', { vault_entry_id: alone.id })).toMatchObject({
      on_runner: 'being_removed',
    });
    expect(await as.admin.ok('account.remove', { account_id: other.id })).toMatchObject({
      on_runners: [{ runner_id, result: 'being_removed' }],
    });
    const told = () => ({
      films: machine.askedFor('recording_delete').map((one) => one.recording_id),
      sign_ins: machine.askedFor('profile_reset').map((one) => one.profile_id),
      secrets: machine.askedFor('vault_remove').map((one) => one.vault_entry_id),
    });
    // Not before the change is there.
    expect(told()).toEqual({ films: [], sign_ins: [], secrets: [] });
    expect(await work()).toEqual(['done', 'done', 'done', 'done', 'done']);
    const all = told();
    expect(all.films).toEqual([film.recording_id]);
    expect(all.sign_ins.sort()).toEqual([profile.id, both.id].sort());
    expect(all.secrets.sort()).toEqual([alone.id, secret.id].sort());
    await machine.stop();
  });

  it('is done while the machine is off, which is told when it dials in', async () => {
    const { id: runner_id, machine } = await runnerOf(live, 'The laptop');
    const profile = await signedInAt(live, (await account()).id, runner_id);
    const film = await recorded(runner_id);
    await machine.stop();
    await live.until(
      async () => (await live.port.brokers.find(`runner:${runner_id}`))?.dropped_at !== null,
      'The runner is still on',
    );
    await live.app.as.admin.ok('browser.profile_reset', { profile_id: profile.id });
    await live.app.as.admin.ok('browser.recording_delete', { recording_id: film.recording_id });
    expect(await work()).toEqual(['done', 'done']);
    expect(await worker.queued(kind)).toEqual([]);

    const back = live.broker({
      dialer: 'runner',
      identity: machine.identity,
      sealing: machine.sealing,
      holds: { profile_ids: [profile.id], vault_entry_ids: [], recording_ids: [film.recording_id] },
    });
    void back.run();
    await live.until(() => back.isUp, 'The runner did not come back');
    expect(back.welcome?.forget).toEqual({
      profile_ids: [profile.id],
      vault_entry_ids: [],
      recording_ids: [film.recording_id],
    });
    await back.stop();
  });

  it('asks a machine that is on again where it could not delete, with no transaction open', async () => {
    const { id: runner_id, machine } = await runnerOf(live, 'The full machine');
    const profile = await signedInAt(live, (await account()).id, runner_id);
    await live.app.as.admin.ok('browser.profile_reset', { profile_id: profile.id });
    const pool = live.app.database.pool('superseo_owner');
    /** Whether a transaction that read the runner is still open. One that is only passing by ends meanwhile. */
    const isHeldOpen = async () => {
      for (let look = 0; look < 40; look += 1) {
        const { rowCount } = await pool.query(
          `select from pg_locks where relation = 'runners'::regclass and granted
             and database = (select oid from pg_database where datname = current_database())`,
        );
        if (rowCount === 0) return false;
      }
      return true;
    };
    const held: boolean[] = [];
    machine.on('profile_reset', async () => {
      held.push(await isHeldOpen());
      throw new Error('The disk is read only');
    });
    const ends = await work();
    expect(held).toEqual([false]);
    expect(ends).toEqual(['tried_again']);
    machine.on('profile_reset', () => ({}));
    await live.pass(minute);
    expect(await work()).toEqual(['done']);
    expect(machine.askedFor('profile_reset')).toEqual([
      { profile_id: profile.id },
      { profile_id: profile.id },
    ]);
    expect(await worker.queued(kind)).toEqual([]);
    await machine.stop();
  });

  it('asks a machine that is on again where it gave no answer in time', async () => {
    const { id: runner_id, machine } = await runnerOf(live, 'The slow machine');
    const film = await recorded(runner_id);
    await live.app.as.admin.ok('browser.recording_delete', { recording_id: film.recording_id });
    machine.on('recording_delete', () => new Promise(() => {}));
    let ends: string[] | null = null;
    const working = work().then((all) => {
      ends = all;
    });
    await live.passUntil(() => ends !== null);
    await working;
    expect(ends).toEqual(['tried_again']);
    machine.on('recording_delete', () => ({}));
    await live.pass(minute);
    expect(await work()).toEqual(['done']);
    expect(machine.askedFor('recording_delete')).toHaveLength(2);
    await machine.stop();
  });

  it('is done where the process that held the socket died, since the machine has to dial in again', async () => {
    const { id: runner_id } = await buildRunner(live.app.build, { org_id, state: 'enrolled' });
    const dead = { link_id: 'dead', org_id, sealing_key: '', sessions_most: null, is_draining: false };
    await live.port.brokers.up(`runner:${runner_id}`, dead);
    await live.pass(minute);
    await worker.add(kind, {
      org_id,
      record_kind: 'recording',
      record_id: crypto.randomUUID(),
      runner_id,
      file_key: null,
    });
    let ends: string[] | null = null;
    const working = work().then((all) => {
      ends = all;
    });
    await live.passUntil(() => ends !== null);
    await working;
    expect(ends).toEqual(['done']);
  });

  it('waits for the session that holds a sign-in that was reset, and deletes what it did not write over', async () => {
    const { id: runner_id, machine } = await runnerOf(live, 'The shared machine');
    /** The sign-in was reset, and a person signs in anew before the job runs. */
    const heldAfterReset = async () => {
      const { id: account_id } = await account();
      const { id } = await signedInAt(live, account_id, runner_id);
      await live.app.as.admin.ok('browser.profile_reset', { profile_id: id });
      await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('browser_profiles').set({ state: 'signing_in' }).where('id', '=', id).execute(),
      );
      const session = await buildBrowserSession(live.app.build, {
        org_id,
        state: 'handoff',
        place: 'runner',
        runner_id,
        account_id,
        profile_id: id,
      });
      expect(await work()).toEqual(['waits']);
      expect((await worker.queued(kind)).map(({ attempts }) => attempts)).toEqual([0]);
      return { id, session_id: session.id };
    };
    const endWith = ({ id, session_id }: { id: string; session_id: string }, wrote: boolean) =>
      live.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        await trx
          .updateTable('browser_sessions')
          .set({ state: 'stopped', ended_at: live.app.clock.now(), end_reason: 'person_stopped' })
          .where('id', '=', session_id)
          .execute();
        await trx
          .updateTable('browser_profiles')
          .set((eb) => ({
            state: wrote ? 'ready' : 'needs_sign_in',
            ...(wrote
              ? { revision: eb('revision', '+', 1), signed_in_origins: ['https://forum.example'] }
              : {}),
          }))
          .where('id', '=', id)
          .execute();
      });

    const given_up = await heldAfterReset();
    await endWith(given_up, false);
    await live.pass(5 * minute);
    expect(await work()).toEqual(['done']);
    expect(machine.askedFor('profile_reset')).toEqual([{ profile_id: given_up.id }]);

    const made_anew = await heldAfterReset();
    await endWith(made_anew, true);
    await live.pass(5 * minute);
    expect(await work()).toEqual(['done']);
    expect(machine.askedFor('profile_reset')).toHaveLength(1);
    await machine.stop();
  });

  it('has the cloud broker delete the file of a sign-in, and keeps one that was made anew since', async () => {
    const cloud = await cloudOf(live);
    const one = await signedInAt(live, (await account()).id, null);
    await live.app.as.admin.ok('browser.profile_reset', { profile_id: one.id });
    expect(await work()).toEqual(['done']);
    expect(cloud.askedFor('profile_reset')).toEqual([{ profile_id: one.id }]);

    const two = await signedInAt(live, (await account()).id, null);
    await live.app.as.admin.ok('browser.profile_reset', { profile_id: two.id });
    // A person signed in again before the job ran, and the session wrote its cookies back.
    await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('browser_profiles')
        .set((eb) => ({
          state: 'ready',
          revision: eb('revision', '+', 1),
          signed_in_origins: ['https://forum.example'],
          file_key: 'made-anew',
          wrapped_key: Buffer.from('of its own'),
        }))
        .where('id', '=', two.id)
        .execute(),
    );
    expect(await work()).toEqual(['done']);
    expect(cloud.askedFor('profile_reset')).toHaveLength(1);
    await cloud.stop();
  });

  it('tells no runner of another organization, and none that was revoked meanwhile', async () => {
    const { id: runner_id, machine } = await runnerOf(live, 'The old machine');
    const record_id = crypto.randomUUID();
    const gone = { record_kind: 'recording', record_id, runner_id, file_key: null };
    await worker.add(kind, { ...gone, org_id: tidewater.id });
    expect(await work()).toEqual(['done']);
    expect(machine.askedFor('recording_delete')).toEqual([]);
    const revoked = await buildRunner(live.app.build, { org_id, state: 'revoked' });
    await worker.add(kind, { ...gone, org_id, runner_id: revoked.id });
    expect(await work()).toEqual(['done']);
    expect(machine.askedFor('recording_delete')).toEqual([]);
    await machine.stop();
  });
});
