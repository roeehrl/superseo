/**
 * What a broker reports beside the plain run of a session: a code from the mailbox, gaps, a film, a refused
 * pass, a sign-in that the site ended, releases, and a Redis that lost its memory. Chapter 24 section 10.
 */
import { FaultError, openBox } from '@superseo/browser-protocol';
import { json } from '@superseo/db';
import { buildConnection, buildVaultEntry } from '@superseo/testing/builders/connections_browser';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import {
  buildOpenWeb,
  buildSignedIn,
  change,
  site,
  switchOff,
  switchOn,
} from '../../../test/routes/main/browser/world.ts';
import { channelOn, channels } from '../../hub/bus.ts';
import { codonic } from '../../testing.ts';
import { cloudOf, createLiveApp, endAll, type LiveApp, noted, runnerOf, signedInAt } from './world.ts';

const org_id = codonic.id;
const origin = `https://${site}`;
const job = { kind: 'job', app: 'app' } as const;
/** What the mailbox rule finds. The connector itself is tested where it is. */
const mailbox: { asked: unknown[]; answer: { found: boolean; code: string | null } } = {
  asked: [],
  answer: { found: false, code: null },
};
let live: LiveApp;
beforeAll(async () => {
  live = await createLiveApp({
    ports: {
      connectors: {
        host: {
          read: async (orgId: string, request: object) => {
            mailbox.asked.push({ orgId, ...request });
            return { answer: { ...mailbox.answer, arrived_at: null } };
          },
        },
      } as never,
    },
  });
});
afterAll(() => live.close());
afterEach(async () => {
  await switchOff(live.app, 'cloud_signed_in');
  await endAll(live);
  await live.stopBrokers();
});

const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string) =>
  live.until(async () => (await session(id))?.state === state, `The session is not ${state}`);
const recordingOf = (id: string) =>
  live.app.owner.transaction(job, (trx) =>
    trx.selectFrom('recordings').selectAll().where('session_id', '=', id).executeTakeFirst(),
  );
const listed = (record_id: string) =>
  live.app.owner.transaction(job, (trx) =>
    trx.selectFrom('security_events').selectAll().where('record_id', '=', record_id).execute(),
  );

const minutes = (n: number) => new Date(live.app.clock.now().getTime() + n * 60_000);
const inVault = (account_id: string, at = origin, kind = 'password') =>
  buildVaultEntry(live.app.build, { org_id, account_id, kind, origin: at });
/** The account's codes come by mail, and its password is in the vault for this site. */
async function codesByMail(account_id: string, venue_id: string) {
  await live.app.owner.transaction(job, (trx) =>
    trx
      .updateTable('venues')
      .set({ browser_rule: json({ may_write: true, code_sender: 'no-reply@forum.example' }) as never })
      .where('id', '=', venue_id)
      .execute(),
  );
  await change(live.app, 'accounts', account_id, { code_source: 'mailbox_rule' });
  await inVault(account_id);
  mailbox.asked.length = 0;
}
const nobody = { from: 'nobody', reason: 'code_without_source' };

async function openWeb() {
  const { task } = await buildOpenWeb(live.app, { state: 'finished' });
  const { id } = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
  return id;
}
async function signedInCloud() {
  await switchOn(live.app, 'cloud_signed_in');
  const cloud = await cloudOf(live);
  const { task, account, venue } = await buildSignedIn(live.app);
  const profile = await signedInAt(live, account.id, null);
  const { id } = await live.app.as.member.ok('browser.session_open', {
    task_id: task.id,
    account_id: account.id,
  });
  await live.port.wake(org_id);
  await inState(id, 'running');
  return { cloud, id, account, venue, profile };
}

it('starts what waits when an event of the organization is handed on, and by the clock without one', async () => {
  await cloudOf(live);
  const { redis } = live.app.main.api;
  const first = await openWeb();
  await redis.publish(channelOn(redis, channels.events(org_id)), '1');
  await inState(first, 'running');
  const second = await openWeb();
  await live.passUntil(async () => (await session(second))?.state === 'running', 10_000);
});

it('reads a code by the fixed rule, seals it to the broker, and logs that it was read', async () => {
  const { cloud, id, account, venue } = await signedInCloud();
  await codesByMail(account.id, venue.id);
  const connection = await buildConnection(live.app.build, { org_id, provider: 'gmail', state: 'healthy' });
  const asked_at = live.app.clock.now().toISOString();
  const asked = { session_id: id, origin, asks_for: 'mail_code' as const, asked_at, tries: 0 };

  const waits = await cloud.report('code_source', asked);
  expect(waits).toEqual({ from: 'wait', again_at: expect.any(String) });
  expect(mailbox.asked).toEqual([
    {
      orgId: org_id,
      provider: 'gmail',
      connection_id: connection.id,
      method: 'sign_in_code',
      args: { sender: 'no-reply@forum.example', asked_at },
    },
  ]);
  mailbox.answer = { found: true, code: '482913' };
  const found = await cloud.report('code_source', asked);
  if (found.from !== 'mailbox') throw new Error(`The answer is ${found.from}`);
  expect(found.origin).toBe(origin);
  const what = { purpose: 'mailed_code', id } as const;
  expect(openBox([live.cloud.sealing.private_key], found.sealed_code, what).toString()).toBe('482913');
  const read = await live.app.owner.transaction(job, (trx) =>
    trx.selectFrom('access_log').selectAll().where('kind', '=', 'sign_in_code').execute(),
  );
  expect(read).toMatchObject([{ org_id, account_id: account.id, site: origin, record_id: id }]);
  expect(JSON.stringify(read)).not.toContain('482913');

  // No mail came within ten minutes: a person is asked.
  mailbox.answer = { found: false, code: null };
  const long_ago = new Date(live.app.clock.now().getTime() - 10 * 60_000).toISOString();
  expect(await cloud.report('code_source', { ...asked, asked_at: long_ago })).toEqual({
    from: 'nobody',
    reason: 'code_without_source',
  });
  // An admin turned sign-in by the platform off: no code and no password is typed.
  await change(live.app, 'org_settings', org_id, { signin_from_vault: false });
  expect(await cloud.report('code_source', asked)).toMatchObject({ from: 'nobody' });
  await change(live.app, 'org_settings', org_id, { signin_from_vault: true });
});

it('logs access_log when a matching sign-in email was read even if no code could be parsed', async () => {
  const { cloud, id, account, venue } = await signedInCloud();
  await codesByMail(account.id, venue.id);
  await buildConnection(live.app.build, { org_id, provider: 'gmail', state: 'healthy' });
  mailbox.answer = { found: true, code: null };
  const asked_at = live.app.clock.now().toISOString();
  expect(
    await cloud.report('code_source', { session_id: id, origin, asks_for: 'mail_code', asked_at, tries: 0 }),
  ).toEqual(nobody);
  const read = await live.app.owner.transaction(job, (trx) =>
    trx
      .selectFrom('access_log')
      .selectAll()
      .where('kind', '=', 'sign_in_code')
      .where('record_id', '=', id)
      .execute(),
  );
  expect(read.length).toBeGreaterThanOrEqual(1);
  for (const row of read) {
    expect(row).toMatchObject({
      org_id,
      account_id: account.id,
      site: origin,
      record_id: id,
      subject: 'no-reply@forum.example',
      reason: expect.stringContaining('without a usable code'),
    });
  }
});

it('does not end a browser that comes up while its mail is waited for', async () => {
  await switchOn(live.app, 'cloud_signed_in');
  const cloud = await cloudOf(live);
  cloud.settings.comes_up = false;
  const { task, account, venue } = await buildSignedIn(live.app);
  await signedInAt(live, account.id, null);
  await codesByMail(account.id, venue.id);
  await buildConnection(live.app.build, { org_id, provider: 'gmail', state: 'healthy' });
  mailbox.answer = { found: false, code: null };
  const { id } = await live.app.as.member.ok('browser.session_open', {
    task_id: task.id,
    account_id: account.id,
  });
  await live.port.wake(org_id);
  await live.until(() => cloud.sessions.has(id));
  const asked_at = live.app.clock.now().toISOString();
  const asked = { session_id: id, origin, asks_for: 'mail_code' as const, asked_at, tries: 0 };
  for (let after = 0; after < 9; after += 1) {
    expect(await cloud.report('code_source', asked), `${after} minutes`).toMatchObject({ from: 'wait' });
    await live.pass(60_000);
    expect(await session(id), `${after + 1} minutes`).toMatchObject({ state: 'starting' });
  }
  // The mail came at last, and nothing gets on after it: the 3 minutes of a browser that comes up are over.
  await live.passUntil(async () => (await session(id))?.state === 'failed', 4 * 60_000);
  expect(await session(id)).toMatchObject({ end_reason: 'browser_not_started' });
});

it('gives a mailed code to the site of the vault entry alone, whichever page asks for one', async () => {
  const { cloud, id, account, venue } = await signedInCloud();
  await codesByMail(account.id, venue.id);
  await buildConnection(live.app.build, { org_id, provider: 'gmail', state: 'healthy' });
  mailbox.answer = { found: true, code: '482913' };
  const asked = {
    session_id: id,
    origin: 'https://shop.example',
    asks_for: 'mail_code' as const,
    asked_at: live.app.clock.now().toISOString(),
    tries: 0,
  };
  // A second site on the list of the session shows "Enter the code we sent you".
  expect(await cloud.report('code_source', asked)).toEqual(nobody);
  expect(mailbox.asked).toEqual([]);
  expect(await cloud.report('code_source', { ...asked, origin })).toMatchObject({ from: 'mailbox', origin });
});

it('looks for a mail only from the moment that the page asked, in this session', async () => {
  const { cloud, id, account, venue } = await signedInCloud();
  await codesByMail(account.id, venue.id);
  await buildConnection(live.app.build, { org_id, provider: 'gmail', state: 'healthy' });
  mailbox.answer = { found: true, code: '482913' };
  const ask = (asked_at: Date) =>
    cloud.report('code_source', {
      session_id: id,
      origin,
      asks_for: 'mail_code',
      asked_at: asked_at.toISOString(),
      tries: 0,
    });
  for (const wrong of [new Date('2020-01-01T00:00:00Z'), minutes(-1), minutes(2)]) {
    expect(await ask(wrong)).toEqual(nobody);
  }
  // The session is old enough, and the question is not young enough.
  await change(live.app, 'browser_sessions', id, { starting_at: minutes(-14) });
  expect(await ask(minutes(-11))).toEqual(nobody);
  expect(mailbox.asked).toEqual([]);
  expect(await ask(minutes(-9))).toMatchObject({ from: 'mailbox' });
});

it('counts the codes that it gave, whatever the machine says of its tries', async () => {
  const { cloud, id, account, venue } = await signedInCloud();
  await codesByMail(account.id, venue.id);
  await buildConnection(live.app.build, { org_id, provider: 'gmail', state: 'healthy' });
  mailbox.answer = { found: true, code: '482913' };
  const asked_at = live.app.clock.now().toISOString();
  const asked = { session_id: id, origin, asks_for: 'mail_code' as const, asked_at, tries: 0 };
  const answers = await Promise.all([1, 2, 3].map(() => cloud.report('code_source', asked)));
  expect(answers.map(({ from }) => from).sort()).toEqual(['mailbox', 'nobody', 'nobody']);
  expect(answers).toContainEqual({ from: 'nobody', reason: 'code_without_source' });
  // The page took one: what it asks next is another step.
  await live.pass(1_000);
  await cloud.report('code_entered', { session_id: id, origin, source: 'mailbox_rule', at: asked_at });
  await live.pass(1_000);
  const next = { ...asked, asked_at: live.app.clock.now().toISOString() };
  expect(await cloud.report('code_source', next)).toMatchObject({ from: 'mailbox' });
});

it('sends an authenticator secret only where the account makes its codes from it', async () => {
  await switchOn(live.app, 'cloud_signed_in');
  const cloud = await cloudOf(live);
  const opened = async (code_source: string) => {
    const { task, account } = await buildSignedIn(live.app);
    await signedInAt(live, account.id, null);
    await change(live.app, 'accounts', account.id, { code_source });
    await inVault(account.id);
    await inVault(account.id, origin, 'totp_seed');
    const { id } = await live.app.as.member.ok('browser.session_open', {
      task_id: task.id,
      account_id: account.id,
    });
    await live.port.wake(org_id);
    await inState(id, 'running');
    const { sign_in } = cloud.askedFor('session_open').at(-1) ?? {};
    return sign_in?.vault.map(({ kind }) => kind).sort();
  };
  expect(await opened('mailbox_rule')).toEqual(['password']);
  expect(await opened('none')).toEqual(['password']);
  await endAll(live);
  // The rows are over, and its places are free when it has let go of them itself.
  cloud.sessions.clear();
  expect(await opened('authenticator')).toEqual(['password', 'totp_seed']);
  expect(await opened('both')).toEqual(['password', 'totp_seed']);
});

it('keeps the gaps, and stores the film of a cloud session under the organization', async () => {
  const { cloud, id } = await signedInCloud();
  const from = live.app.clock.now().toISOString();
  await cloud.report('gap', { session_id: id, from, until: null, why: 'vault_fill' });
  const until = new Date(live.app.clock.now().getTime() + 2_000).toISOString();
  await cloud.report('gap', { session_id: id, from, until, why: 'vault_fill' });
  expect((await recordingOf(id))?.gaps).toEqual([{ from, until, why: 'vault_fill' }]);
  await live.app.as.member.ok('browser.session_close', { session_id: id, goal_met: true });
  await live.port.wake(org_id);
  await live.until(async () => (await recordingOf(id))?.state === 'stored');
  const film = await recordingOf(id);
  expect(film?.file_key).toBe(`org/${org_id}/recordings/${film?.id}`);
  expect(film?.kept_until?.getTime()).toBe((film?.ended_at?.getTime() ?? 0) + 30 * 86_400_000);
});

it('asks for a new sign-in when the site has signed the account out', async () => {
  const { cloud, id, profile } = await signedInCloud();
  const detail = 'The site shows its sign-in page';
  await cloud.report('session_failed', {
    session_id: id,
    reason: 'signed_out',
    detail,
    cookies_changed: false,
  });
  expect(await session(id)).toMatchObject({ state: 'failed', end_reason: 'signed_out' });
  expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({ state: 'needs_sign_in' });
});

it('lets nobody write over a profile that another session has written since', async () => {
  const { cloud, id, profile } = await signedInCloud();
  const saves = { session_id: id, profile_id: profile.id, signed_in_here: false };
  await change(live.app, 'browser_profiles', profile.id, { revision: 7 });
  expect(await cloud.report('profile_save', saves)).toMatchObject({ may: false });
  expect(await cloud.report('profile_save', { ...saves, signed_in_here: true })).toEqual({
    may: true,
    revision: 8,
  });
  await change(live.app, 'browser_profiles', profile.id, { state: 'needs_sign_in', state_reason: 'Reset' });
  expect(await cloud.report('profile_save', { ...saves, signed_in_here: true })).toMatchObject({
    may: false,
  });
});

it('puts a runner that refuses a pass on the security list', async () => {
  const { task, account } = await buildSignedIn(live.app);
  const { id: runner_id, machine } = await runnerOf(live, 'Strict');
  await signedInAt(live, account.id, runner_id);
  machine.on('session_open', () => {
    throw new FaultError('pass_refused', 'forum.example is not on the list of this machine');
  });
  const { id } = await live.app.as.member.ok('browser.session_open', {
    task_id: task.id,
    account_id: account.id,
  });
  await live.port.wake(org_id);
  await inState(id, 'failed');
  expect(await session(id)).toMatchObject({ end_reason: 'pass_refused' });
  await live.until(async () => (await listed(runner_id)).length === 1);
  expect(await listed(runner_id)).toMatchObject([{ kind: 'runner_pass_refused', org_id }]);
});

it('offers a runner the newest release of its channel, and keeps what came of it', async () => {
  await live.app.build.row('releases', {
    kind: 'runner',
    version: '1.1.0',
    channel: 'stable',
    state: 'offered',
    commit_sha: 'a'.repeat(40),
    images: json({ runner: `sha256:${'b'.repeat(64)}` }) as never,
    signature: 'signed',
    signing_key_id: 'release-1',
    released_at: live.app.clock.now(),
  });
  const { id, machine } = await runnerOf(live, 'Behind');
  expect(machine.welcome?.update).toMatchObject({ version: '1.1.0', signing_key_id: 'release-1' });
  const result = {
    version: '1.1.0',
    at: live.app.clock.now().toISOString(),
    stayed: true,
    took_seconds: 40,
    back_to: null,
  };
  await machine.report('updated', result);
  expect((await live.app.find('runners', id))?.last_update).toEqual(result);
  // The app shows what became of it. Why is for the log and for the security list.
  const failed = { ...result, version: '1.2.0', stayed: false, back_to: '1.1.0' };
  await machine.report('updated', { ...failed, reason: 'did_not_start' });
  expect((await live.app.find('runners', id))?.last_update).toEqual(failed);
  expect((await live.app.as.admin.ok('runner.get', { runner_id: id })).last_update).toEqual(failed);
  expect(await noted(live, id, 'runner_release_refused')).toEqual([]);
});

it('offers a release that comes out while the runner is connected, once', async () => {
  const { machine } = await runnerOf(live, 'Stays connected');
  const release = (version: string) => ({
    kind: 'runner',
    version,
    channel: 'stable',
    state: 'offered',
    commit_sha: 'c'.repeat(40),
    images: json({ runner: `sha256:${'d'.repeat(64)}` }) as never,
    signature: 'signed',
    signing_key_id: 'release-1',
    released_at: live.app.clock.now(),
  });
  expect(machine.welcome?.update?.version).not.toBe('1.3.0');
  await live.app.build.row('releases', release('1.3.0'));
  await live.passUntil(() => machine.askedFor('update').length > 0, 90_000);
  await live.pass(130_000);
  expect(machine.askedFor('update')).toMatchObject([{ version: '1.3.0', signature: 'signed' }]);
  await live.app.build.row('releases', release('1.4.0'));
  await live.passUntil(() => machine.askedFor('update').length > 1, 90_000);
  expect(machine.askedFor('update').at(-1)).toMatchObject({ version: '1.4.0' });
});

it('puts a release that nobody signed on the security list, once, however it hears of it', async () => {
  const { id, machine } = await runnerOf(live, 'Lied to');
  const forged = {
    version: '9.9.9',
    at: live.app.clock.now().toISOString(),
    stayed: false,
    took_seconds: 0,
    back_to: '1.0.0',
    reason: 'bad_signature' as const,
  };
  await machine.report('updated', forged);
  const events = () => noted(live, id, 'runner_release_refused');
  await live.until(async () => (await events()).length === 1);
  await machine.stop();
  // It says the same at its next dial-in, and something new.
  for (const [last_update, count] of [
    [forged, 1],
    [{ ...forged, version: '9.9.10', reason: 'unknown_key' as const }, 2],
  ] as const) {
    const { identity, sealing } = machine;
    const again = live.broker({ dialer: 'runner', identity, sealing, about: { last_update } });
    void again.run();
    await live.until(() => again.isUp);
    expect(await events()).toHaveLength(count);
    await again.stop();
  }
  expect(await events()).toMatchObject([{ org_id }, { org_id }]);
});

it('goes on after Redis lost everything: the next beat says who is there', async () => {
  const { id, cloud } = await signedInCloud();
  const { redis } = live.app.main.api;
  await redis.del('browser:brokers', 'browser:orgs', `browser:org_of:${id}`);
  await live.passUntil(async () => (await live.port.brokers.find('cloud'))?.link_id, 25_000);
  // The switch that stops everything finds the organization again too.
  expect(await live.port.brokers.busy()).toContain(org_id);
  expect((await live.port.brokers.find('cloud'))?.dropped_at).toBeNull();
  expect(cloud.isUp).toBe(true);
  expect(await live.port.brokers.orgOfSession(id)).toBe(org_id);
  expect(await session(id)).toMatchObject({ state: 'running' });
});
