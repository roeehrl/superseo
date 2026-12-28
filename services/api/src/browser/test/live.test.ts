/** The live view: its pass, who sees the pictures and whose keys go to the page. Chapter 24 section 10. */
import {
  dialPaths,
  livePassSchema,
  subprotocol,
  type ToViewer,
  toViewerSchema,
} from '@superseo/browser-protocol';
import { openWithWs } from '@superseo/testing/fakes/browser-broker';
import { sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { buildSignedIn, change, site, switchOff, switchOn } from '../../../test/routes/main/browser/world.ts';
import { sessionCookie } from '../../server/security.ts';
import { codonic, people } from '../../testing.ts';
import { createLiveApp, endAll, type LiveApp, runnerOf, signedInAt } from './world.ts';

let live: LiveApp;
let machine: Awaited<ReturnType<typeof runnerOf>>['machine'];
let id: string;
beforeAll(async () => {
  live = await createLiveApp();
});
afterAll(() => live.close());
beforeEach(async () => {
  await endAll(live);
  await live.stopBrokers();
  const { task, account } = await buildSignedIn(live.app);
  const runner = await runnerOf(live, 'Office');
  machine = runner.machine;
  await signedInAt(live, account.id, runner.id);
  ({ id } = await live.app.as.member.ok('browser.session_open', {
    task_id: task.id,
    account_id: account.id,
  }));
  await live.port.wake(codonic.id);
  await live.until(async () => (await live.app.find('browser_sessions', id))?.state === 'running');
});

const ask = (who: { identityId: string }, session = id, mode = 'watch', origin?: string) =>
  live.app.main.http.inject({
    method: 'GET',
    url: `/v1/browser-sessions/${session}/live?mode=${mode}`,
    headers: {
      cookie: `${sessionCookie('main')}=${sessionOf(who.identityId)}`,
      origin: origin ?? live.app.main.api.config.appOrigin,
    },
  });
const passFor = async (...given: Parameters<typeof ask>) => {
  const answer = await ask(...given);
  expect(answer.statusCode, answer.body).toBe(200);
  return livePassSchema.parse(answer.json()).pass;
};

function look(pass: string, session = id) {
  const heard: ToViewer[] = [];
  const codes: number[] = [];
  const url = `${live.origin.replace('http', 'ws')}/v1/browser-sessions/${session}/live?pass=${pass}`;
  const socket = openWithWs(url, subprotocol, {
    message: (text) => heard.push(toViewerSchema.parse(JSON.parse(text))),
    closed: (code) => codes.push(code),
  });
  const kinds = (t: ToViewer['t']) => heard.filter((message) => message.t === t);
  return {
    heard,
    codes,
    kinds,
    say: (message: unknown) => socket.send(JSON.stringify(message)),
    leave: () => socket.close(1000, 'left'),
  };
}

it('gives a pass for one session and one use, that runs out', async () => {
  const pass = await passFor(people.sam);
  const first = look(pass);
  await live.until(() => first.kinds('frame').length > 0);
  expect(first.heard[0]).toEqual({
    t: 'state',
    session_state: 'running',
    hands: 'agent',
    may_type: false,
    handoff_id: null,
  });

  const again = look(pass);
  await live.until(() => again.codes.length === 1);
  expect(again.codes).toEqual([4401]);
  expect(again.heard).toEqual([]);

  const other = look(await passFor(people.sam), crypto.randomUUID());
  await live.until(() => other.codes.length === 1);
  expect(other.codes).toEqual([4401]);

  const late = await passFor(people.sam);
  // Redis forgets it by its own time, so what the server asks of Redis is looked at.
  const { redis } = live.app.main.api;
  expect(await redis.ttl(`browser:live_pass:${late}`)).toBeLessThanOrEqual(30);
  await redis.del(`browser:live_pass:${late}`);
  const tooLate = look(late);
  await live.until(() => tooLate.codes.length === 1);
  expect(tooLate.codes).toEqual([4401]);
  first.leave();
});

it('is for people of the organization, in the page of the app', async () => {
  expect((await ask(people.ravi)).statusCode).toBe(404);
  expect((await ask(people.lin, 'no-id')).statusCode).toBe(404);
  expect((await ask(people.lin, id, 'watch', 'https://evil.example')).statusCode).toBe(400);
  const bare = await live.app.main.http.inject({ method: 'GET', url: `/v1/browser-sessions/${id}/live` });
  expect(bare.statusCode).toBe(401);
  for (const url of Object.values(dialPaths)) {
    expect((await live.app.main.http.inject({ method: 'GET', url })).statusCode).toBe(426);
    expect((await live.app.admin.http.inject({ method: 'GET', url })).statusCode).toBe(404);
  }
});

it('sends the next picture when the page has shown the one before it', async () => {
  const page = look(await passFor(people.lin));
  await live.until(() => page.kinds('frame').length === 1);
  await machine.show(id);
  await machine.show(id);
  // Both have reached the view, which holds back what the page has not asked for.
  await live.pass(100);
  const shown = page.kinds('frame')[0];
  expect(page.kinds('frame')).toHaveLength(1);
  page.say({ t: 'shown', n: (shown as { n: number }).n });
  await live.until(() => page.kinds('frame').length === 2);
  // The newest one, and not the one that waited before it.
  expect((page.kinds('frame')[1] as { n: number }).n).toBe((shown as { n: number }).n + 2);
  page.leave();
  await live.passUntil(async () => !(await machine.show(id)).goes_on);
});

it('takes the keys of the person who took the hand-off over, and shows it to nobody else', async () => {
  const { handoff_id } = await machine.report('hand_off', {
    session_id: id,
    reason: 'captcha',
    detail: 'A puzzle',
    origin: `https://${site}`,
  });
  const mine = look(await passFor(people.lin));
  const theirs = look(await passFor(people.omar));
  await live.until(() => mine.kinds('state').length === 1 && theirs.kinds('state').length === 1);
  const text = { t: 'input', events: [{ kind: 'text', text: '482913' }] };
  mine.say(text);
  await live.until(() => mine.kinds('not_taken').length === 1);
  expect(machine.askedFor('live_input')).toEqual([]);

  await live.app.as.member.ok('browser.handoff_take', { handoff_id });
  await live.port.wake(codonic.id);
  await live.until(() => machine.sessions.get(id)?.hands === 'person');
  await live.until(() => (mine.kinds('state').at(-1) as { may_type: boolean }).may_type);
  await live.until(() => theirs.kinds('blank').length > 0);
  expect(theirs.kinds('blank').at(-1)).toEqual({ t: 'blank', why: 'person_types' });

  const before = theirs.kinds('frame').length;
  mine.say(text);
  await live.until(() => machine.askedFor('live_input').length === 1);
  expect(machine.askedFor('live_input')).toEqual([{ session_id: id, events: text.events }]);
  await live.until(
    async () =>
      (await live.app.find('handoffs', handoff_id))?.last_input_at?.getTime() ===
      live.app.clock.now().getTime(),
  );
  for (const { n } of mine.kinds('frame') as { n: number }[]) mine.say({ t: 'shown', n });
  await machine.show(id);
  theirs.say(text);
  await live.until(() => theirs.kinds('not_taken').length === 1);
  expect(theirs.kinds('frame')).toHaveLength(before);
  expect(machine.askedFor('live_input')).toHaveLength(1);
  // What was typed is in no table that tells what happened.
  expect(JSON.stringify([await live.app.events(), machine.faults])).not.toContain('482913');
  mine.leave();
  theirs.leave();
});

it('ends when the session is over, when the person may no longer look, and after ten minutes', async () => {
  const page = look(await passFor(people.lin));
  await live.until(() => page.kinds('frame').length === 1);
  await live.app.as.member.ok('browser.session_close', { session_id: id });
  await live.port.wake(codonic.id);
  await live.passUntil(() => page.codes.length === 1);
  expect(page.heard.at(-1)).toEqual({ t: 'ended', why: 'session_over' });
  expect((await ask(people.lin)).statusCode).toBe(409);
});

it('shows nothing of a suspended organization, and ends what is open', async () => {
  const pass = await passFor(people.sam);
  const view = look(pass);
  await live.until(() => view.kinds('frame').length > 0);
  await switchOn(live.app, 'abuse.suspend');
  await live.passUntil(() => view.codes.length > 0, 10_000);
  expect(view.kinds('ended')).toEqual([{ t: 'ended', why: 'not_allowed' }]);
  const answer = await ask(people.sam);
  expect(answer.statusCode).toBeGreaterThanOrEqual(400);
  expect(answer.body).toContain('suspended');
  await switchOff(live.app, 'abuse.suspend');
});

it('lets go of a person who was signed out', async () => {
  const page = look(await passFor(people.sam));
  await live.until(() => page.kinds('state').length === 1);
  const member = { state: 'removed', removed_at: live.app.clock.now() };
  const set = (values: object) =>
    live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('memberships').set(values).where('id', '=', people.sam.membershipId).execute(),
    );
  const before = await live.app.find('memberships', people.sam.membershipId);
  await set(member);
  await live.passUntil(() => page.codes.length === 1);
  expect(page.heard.at(-1)).toEqual({ t: 'ended', why: 'not_allowed' });
  await set({ state: before?.state, removed_at: before?.removed_at });

  const long = look(await passFor(people.lin));
  await live.until(() => long.kinds('state').length === 1);
  await live.passUntil(() => long.codes.length === 1, 11 * 60_000);
  expect(long.heard.at(-1)).toEqual({ t: 'ended', why: 'time_over' });
}, 60_000);

it('writes down who watched, once for each view and before the first picture', async () => {
  const watched = () =>
    live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('access_log')
        .selectAll()
        .where('record_kind', '=', 'browser_session')
        .where('record_id', '=', id)
        .execute(),
    );
  await passFor(people.sam);
  expect(await watched()).toEqual([]);
  const view = look(await passFor(people.sam));
  await live.until(() => view.kinds('state').length > 0);
  const session = await live.app.find('browser_sessions', id);
  expect(await watched()).toMatchObject([
    {
      org_id: codonic.id,
      kind: 'recording',
      operation: 'browser.session_get',
      subject: 'live view',
      account_id: session?.account_id,
      membership_id: people.sam.membershipId,
    },
  ]);
  await live.until(() => view.kinds('frame').length > 0);
  await live.pass(5_000);
  expect(await watched()).toHaveLength(1);
  view.leave();
});

it('plays no recording that the organization no longer keeps', async () => {
  await live.app.as.member.ok('browser.session_close', { session_id: id, goal_met: true });
  await live.port.wake(codonic.id);
  await live.until(() => machine.sessions.size === 0);
  await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('recordings')
      .set({ ended_at: new Date(live.app.clock.now().getTime() - 8 * 86_400_000) })
      .where('session_id', '=', id)
      .execute(),
  );
  const played = async () => {
    const page = look(await passFor(people.lin, id, 'replay'));
    await live.until(() => {
      page.say({ t: 'more', offset: 0 });
      return page.heard.length > 0 || page.codes.length > 0;
    });
    page.leave();
    return page.heard[0]?.t;
  };
  expect(await played()).toBe('film');
  await change(live.app, 'org_settings', codonic.id, { recordings_kept_days: 7 });
  expect(await played()).not.toBe('film');
  await change(live.app, 'org_settings', codonic.id, { recordings_kept_days: 30 });
});

it('plays the recording that lies on the runner, and writes down who saw it', async () => {
  expect((await ask(people.sam, id, 'replay')).statusCode).toBe(403);
  await live.app.as.member.ok('browser.session_close', { session_id: id, goal_met: true });
  await live.port.wake(codonic.id);
  await live.until(() => machine.sessions.size === 0);
  const page = look(await passFor(people.lin, id, 'replay'));
  await live.until(async () => {
    page.say({ t: 'more', offset: 0 });
    return page.kinds('piece').length > 0;
  });
  expect(page.heard[0]).toEqual({ t: 'film', content_type: 'video/webm', size_bytes: 12 });
  expect(page.kinds('piece')[0]).toEqual({
    t: 'piece',
    offset: 0,
    base64: Buffer.from('a short film').toString('base64'),
    is_last: true,
  });
  const film = await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('recordings').select('id').where('session_id', '=', id).executeTakeFirst(),
  );
  const seen = await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('access_log')
      .selectAll()
      .where('record_kind', '=', 'recording')
      .where('record_id', '=', film?.id ?? '')
      .where('membership_id', '=', people.lin.membershipId)
      .execute(),
  );
  expect(seen).toHaveLength(1);
  page.leave();
});
