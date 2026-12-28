/**
 * One approved post from the yes of a person to the page: `send.approved` opens the session, an Operator works it,
 * and `browser.act` submits it through this broker and a real browser. Chapter 19 section 7, chapter 21 section 14.
 */
import { rm } from 'node:fs/promises';
import { codonic } from '@superseo/api/testing';
import { createLiveApp, type LiveApp, signedInAt } from '@superseo/api/testing/browser';
import { systemClock } from '@superseo/api-contract/primitives';
import { buildTask } from '@superseo/testing/builders/plans';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createPlaces } from '../../api/test/routes/main/approval/world.ts';
// By its path: the images of the broker are built without the worker, so the package does not depend on it.
import { createTestWorker, type TestWorker } from '../../worker/src/testing.ts';
import { type Broker, createBroker } from '../src/broker.ts';
import { createLog } from '../src/log.ts';
import { createCloudPlace } from '../src/place/cloud.ts';
import { openSocket } from '../src/socket.ts';
import { createSite, type Site } from './site.ts';
import { hasJail, programsOf, until, volumeDir, workDir } from './world.ts';

// Each of them starts a browser in its jail, which only Linux has.
const it = test.runIf(hasJail);

const org_id = codonic.id;
const rule = JSON.stringify({ may_write: true, search_fields: [] });
const host = 'forum.example';
const job = { kind: 'job', app: 'app' } as const;
let live: LiveApp;
let site: Site;
let worker: TestWorker;
let broker: Broker;
let places: Awaited<ReturnType<typeof createPlaces>>;
/** How many posts the forum has. */
let posts = 0;
const dirs: string[] = [];
const logged: string[] = [];

beforeAll(async () => {
  site = await createSite(({ path, method }) => {
    if (path === '/posts' && method === 'POST') {
      posts += 1;
      return { status: 303, headers: { location: `/post/${posts}` } };
    }
    if (path.startsWith('/post/'))
      return '<title>The post</title><h1>It is there</h1><a href="/logout">Log out</a>';
    if (path === '/new') {
      return '<title>New post</title><h1>New post</h1><a href="/logout">Log out</a><form action="/posts" method="post"><label>Text <textarea name="text"></textarea></label><button>Post it</button></form>';
    }
    return '<title>The forum</title><h1>Welcome back</h1><a href="/logout">Log out</a>';
  });
  live = await createLiveApp();
  const { app } = live;
  await app.build.row('feature_switches', { key: 'cloud_signed_in', org_id, is_on: true, reason: 'A test' });
  worker = await createTestWorker(app, { ports: { browser: live.port } });
  places = await createPlaces(app);
  const [work, volume] = [await workDir(), await volumeDir()];
  dirs.push(work, volume);
  const log = createLog({ level: 'debug', clock: app.clock, write: (line) => void logged.push(line) });
  const pass_keys = app.main.api.ports.secrets.passPublicKeys();
  broker = await createBroker({
    place: createCloudPlace({ ...live.cloud, pass_keys, profiles: volume, release: '1.2.3', log }),
    origin: live.origin,
    socket: openSocket,
    programs: programsOf(site),
    reach: site.reach,
    fetch: app.fakes.files.fetch,
    clock: app.clock,
    pace: systemClock,
    log,
    sessions_most: 2,
    work,
    volume,
  });
  void broker.run();
  await until(() => broker.isConnected, 'The broker did not come up');
});
afterAll(async () => {
  await broker?.destroy();
  await worker?.close();
  await live?.close();
  await site?.close();
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

const approvals = (draft_version_id: string) =>
  live.app.owner.transaction(job, (trx) =>
    trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', org_id)
      .where((where) =>
        where.or([where('draft_version_id', '=', draft_version_id), where('operation', '=', 'browser.act')]),
      )
      .execute(),
  );
const sessionOfApproval = (id: string) =>
  live.app.owner.transaction(job, (trx) =>
    trx.selectFrom('browser_sessions').selectAll().where('approval_id', '=', id).executeTakeFirst(),
  );
const tighten = (breakpoints: object) =>
  live.app.owner.transaction(job, (trx) =>
    trx
      .updateTable('org_settings')
      .set({ breakpoints: JSON.stringify(breakpoints) as never })
      .where('org_id', '=', org_id)
      .execute(),
  );

/** A text of an agent for the forum, from an account that is signed in there. */
async function post() {
  const { app } = live;
  const place = await places.placeWith({
    hosts: [host],
    url: `https://${host}/`,
    post_route: 'browser',
    browser_rule: rule,
  });
  // An account belongs to the whole network. A person has one there, and each test has its own.
  const whole = places.account.venue_id as string;
  await app.owner.transaction(job, async (trx) => {
    await trx.updateTable('accounts').set({ owner_id: null }).where('venue_id', '=', whole).execute();
    await trx
      .updateTable('venues')
      .set({ hosts: [host], url: `https://${host}/`, browser_rule: rule as never })
      .where('id', '=', whole)
      .execute();
  });
  const account = await places.accountWith();
  const profile = await signedInAt(live, account.id, null);
  // There is no file of it yet: the forum of this test knows everybody.
  await app.owner.transaction(job, (trx) =>
    trx.updateTable('browser_profiles').set({ revision: 0 }).where('id', '=', profile.id).execute(),
  );
  const task = await buildTask(app.build, {
    org_id,
    product_id: places.product.id,
    venue_id: place.id,
    account_id: account.id,
    kind: 'communities.community_post',
    route: 'browser',
    state: 'preparing',
  });
  const { version } = await places.text(
    { task_id: task.id, account_id: account.id, route: 'browser' },
    { venue_id: place.id, title: 'A plain editor' },
  );
  const asked = await app.agent.operate.call('approval.request', { draft_version_id: version.id });
  if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
  return { task, version, id: asked.approval.id, asked: asked.approval };
}

/** What the Operator does, by the session that it is given. Answers what each of its calls came back with. */
function operator(session: () => string, text: string, draft_version_id: string) {
  const { app } = live;
  const heard: string[] = [];
  const call = (name: string, input: () => object, takesMs = 0) => ({
    act: (request: { messages: readonly unknown[] }) => {
      heard.push(JSON.stringify(request.messages.at(-1)));
      return { toolCalls: [{ name: `browser__${name}`, input: input() }], takesMs };
    },
  });
  const steps = [
    // It thinks until its session is up: the test moves the clock then.
    call('read', () => ({ session_id: session(), url: `https://${host}/new` }), 1_000),
    call('act', () => ({
      session_id: session(),
      address: `https://${host}/new`,
      fields: [{ name: 'Text', value: text }],
      control: 'Post it',
      draft_version_id,
      confirm: true,
    })),
    call('session_close', () => ({ session_id: session() })),
  ].map(({ act }) => act);
  const end = (request: { messages: readonly unknown[] }) => {
    heard.push(JSON.stringify(request.messages.at(-1)));
    return {
      output: {
        outcome: 'goal_met',
        value: null,
        url: `https://${host}/post/${posts}`,
        evidence: { passage: null, screenshot_file_id: null },
        why: '',
        handoff_reason: null,
      },
    };
  };
  for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
    provider.script('operator.act', ...([...steps, end] as unknown as [never]));
  }
  return heard;
}

/** From the yes until the job says that the item is gone. */
async function send(made: Awaited<ReturnType<typeof post>>) {
  const { app } = live;
  const { id, version } = made;
  let session_id = '';
  const heard = operator(() => session_id, version.body ?? '', version.id);
  await app.approve(id);
  expect(await app.runApproved(id)).toMatchObject({ status: 'ok' });
  const queued = app.fakes.jobs.of('send.approved').findLast(({ payload }) => payload.approval_id === id);
  await worker.add('send.approved', queued?.payload as never);
  let ends: readonly { kind: string; outcome: string }[] | null = null;
  const working = worker.work().then((all) => {
    ends = all;
  });
  await until(async () => {
    await live.port.wake(org_id);
    const session = await sessionOfApproval(id);
    session_id = session?.id ?? '';
    return session?.state === 'running';
  }, 'The session did not come up').catch(async (error: Error) => {
    throw new Error(`${error.message}\n${JSON.stringify(await sessionOfApproval(id))}\n${logged.join('\n')}`);
  });
  await live.pass(1_000);
  await until(() => ends !== null, 'The Operator did not end').catch((error: Error) => {
    throw new Error(`${error.message}\n${heard.join('\n')}`);
  });
  await working;
  const asked = (await approvals(version.id)).filter(({ state }) => state === 'pending');
  expect(
    asked.map(({ operation, breakpoint }) => [operation, breakpoint]),
    'nobody is asked a second time',
  ).toEqual([]);
  await until(async () => {
    await live.port.wake(org_id);
    return (await sessionOfApproval(id))?.ended_at !== null;
  }, 'The session did not close');
  await live.pass(60_000);
  const last = (await worker.work()).filter(({ kind }) => kind === 'send.approved');
  return { heard, last, session: await sessionOfApproval(id) };
}

async function wentOnce(made: Awaited<ReturnType<typeof post>>) {
  const before = posts;
  const { heard, last, session } = await send(made);
  const posted = site.askedFor('/posts').slice(before);
  expect(posted, heard.slice(1).join('\n').slice(0, 4000)).toHaveLength(1);
  const text = new URLSearchParams(Buffer.from(posted[0]?.body ?? '', 'latin1').toString()).get('text');
  expect(text?.replaceAll('\r\n', '\n')).toBe(made.version.body);
  expect(last).toMatchObject([{ outcome: 'done' }]);
  expect(session).toMatchObject({ kind: 'signed_in', state: 'finished', task_id: made.task.id });
  // The one yes is used, and nobody was asked for another.
  const all = await approvals(made.version.id);
  expect(all.map(({ id, state, sends_done }) => [id, state, sends_done])).toEqual([[made.id, 'used', 1]]);
  const placed = await live.app.owner.transaction(job, (trx) =>
    trx.selectFrom('placements').selectAll().where('approval_id', '=', made.id).execute(),
  );
  expect(placed).toMatchObject([{ url: `https://${host}/post/${before + 1}` }]);
  // The log has the text of an approved write, to the character (24 section 10).
  const { actions } = await live.app.as.member.ok('browser.session_get', { session_id: session?.id ?? '' });
  expect(actions.map(({ text }) => text).filter((one) => one !== null)).toEqual([made.version.body]);
}

it('goes out once, through one session of one Operator', async () => {
  const made = await post();
  await wentOnce(made);
});

it('is not asked for a second time by the breakpoint that a person already answered', async () => {
  await tighten({ browser_write: { set_by: null, set_at: '2027-01-12T09:00:00.000Z' } });
  const made = await post();
  const [row] = await approvals(made.version.id).then((all) => all.filter(({ id }) => id === made.id));
  expect(row).toMatchObject({ kind: 'breakpoint', breakpoint: 'browser_write' });
  await wentOnce(made);
});
