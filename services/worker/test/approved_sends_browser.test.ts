/** An approved item that leaves through a browser session. Chapter 19 sections 7 and 10, chapter 21 section 14. */
import { json } from '@superseo/db';
import {
  buildBrowserSession,
  buildHandoff,
  buildRecording,
} from '@superseo/testing/builders/connections_browser';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { storeWorld } from '../../api/test/routes/main/store/world.ts';
import { scriptBrowser } from '../src/testing.ts';
import { briefOf } from './agent_reading/world.ts';
import { createWorld, minute, org_id, type World } from './approved_sends/world.ts';

// Several minutes of the clock pass in one test, with a database behind each of them.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let world: World;
let app: World['app'];
beforeAll(async () => {
  world = await createWorld();
  ({ app } = world);
});
afterAll(() => world.close());
beforeEach(() => world.reset());

/** A form of a directory, which needs no account. */
async function form() {
  const host = `directory-${app.build.next()}.example`;
  const made = await world.post('directory', {
    venue: { post_route: 'browser', hosts: [host], url: `https://${host}/` },
    draft: { account_id: null, route: 'browser' },
    task: { kind: 'communities.directory_submission' },
  });
  return { ...made, id: await world.yes(made.asked) };
}
const sessionsOf = (id: string) =>
  world.query(
    sql<
      Record<string, unknown>
    >`select * from browser_sessions where approval_id = ${id} order by queued_at, created_at`,
  );
const said = (why: string, outcome = 'goal_not_met') => {
  const output = {
    outcome,
    value: null,
    url: null,
    evidence: { passage: null, screenshot_file_id: null },
    why,
    handoff_reason: null,
  };
  for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
    provider.script('operator.act', { output });
  }
};
const own = <End extends { kind: string }>(ends: readonly End[]) =>
  ends.filter(({ kind }) => kind === 'send.approved');

describe('an item of the browser', () => {
  test('gets one session with its approval and its payload, and is handed over when nothing was sent', async () => {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    said('The form is closed');
    const { id, task } = await form();
    await world.queued(id);
    const ends = await browser.workThrough(world.worker);
    expect(own(ends).at(-1)).toMatchObject({ outcome: 'done' });
    const [session, ...more] = await sessionsOf(id);
    expect(more).toEqual([]);
    expect(session?.state, 'a session that nobody works is not left open').toBe('finished');
    expect(session).toMatchObject({ approval_id: id, task_id: task.id });
    expect(await world.approval(id)).toMatchObject({
      state: 'approved',
      sending_since: null,
      refused_reason: 'The form is closed',
    });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    expect(browser.typed, 'the job types nothing itself').toEqual([]);

    await world.send(id);
    expect(await sessionsOf(id), 'the same item again opens nothing').toHaveLength(1);

    app.clock.advance(minute);
    await app.as.member.ok('placement.send_retry', { approval_id: id } as never);
    said('It is still closed');
    await world.queued(id);
    await browser.workThrough(world.worker);
    expect(await sessionsOf(id), 'a person who tries again gets a session of its own').toHaveLength(2);
    expect((await world.approval(id)).refused_reason).toBe('It is still closed');
  });

  test('has no second session while the first one works, and is done once the broker has sent it', async () => {
    scriptBrowser(app, () => ({ tree: 'x' }));
    said('It is submitted', 'goal_met');
    const { id } = await form();
    expect(own(await world.send(id))).toMatchObject([{ outcome: 'waits' }]);
    await world.query(sql`update runs set state = 'running', finished_at = null
      where trigger_detail ->> 'key' like ${`send.approved:${id}:%`}`);
    await world.worker.pool.query('delete from graphile_worker._private_jobs');
    expect(own(await world.send(id))).toMatchObject([{ outcome: 'waits' }]);
    expect(await sessionsOf(id)).toHaveLength(1);
    await world.query(
      sql`update approvals set state = 'used', sends_done = 1, used_at = ${app.clock.now()} where id = ${id}`,
    );
    expect(own(await world.send(id))).toMatchObject([{ outcome: 'done' }]);
    expect((await world.approval(id)).refused_reason).toBeNull();
  });

  test('waits while somebody else carries it out', async () => {
    scriptBrowser(app, () => ({ tree: 'x' }));
    const { id } = await form();
    const opener = await world.only(
      sql<{ id: string }>`select id from memberships where org_id = ${org_id} limit 1`,
    );
    await buildBrowserSession(app.build, {
      org_id,
      product_id: world.places.product.id,
      approval_id: id,
      opened_by: opener.id,
      goal: 'The person does it',
    });
    expect(own(await world.send(id))).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + minute) },
    ]);
    expect(await sessionsOf(id)).toHaveLength(1);
  });

  test('opens nothing while the organization is paused, and nothing after the text was changed', async () => {
    scriptBrowser(app, () => ({ tree: 'x' }));
    const { id, version } = await form();
    await app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    expect(own(await world.send(id))).toMatchObject([{ outcome: 'waits' }]);
    await app.as.owner.ok('org.outbound_resume', {} as never);
    await world.query(sql`update draft_versions set body = 'Something else' where id = ${version.id}`);
    app.clock.advance(10 * minute);
    await world.send(id);
    expect(await world.stateOf('approvals', id)).toBe('void');
    expect(await sessionsOf(id)).toEqual([]);
  });

  /** The page asked for a person during the write, as `browser.act` leaves it. */
  async function handedOff(reason: string) {
    const browser = scriptBrowser(app, () => ({ tree: 'x' }));
    said('A person has to pass the check', 'needs_person');
    const made = await form();
    await world.queued(made.id);
    expect(own(await world.work())).toMatchObject([{ outcome: 'waits' }]);
    const [session] = await sessionsOf(made.id);
    const session_id = String(session?.id);
    const now = app.clock.now();
    await world.query(sql`update browser_sessions set state = 'handoff', place = 'cloud', waits_for = null,
      starting_at = ${now}, running_at = ${now}, deadline_at = ${new Date(now.getTime() + 60 * minute)}
      where id = ${session_id}`);
    const handoff = await buildHandoff(app.build, { org_id, session_id, reason: 'captcha', state: 'taken' });
    await world.query(sql`update approvals set refused_at = ${now}, refused_reason = ${reason}
      where id = ${made.id}`);
    app.clock.advance(minute);
    expect(own(await world.work()), 'it waits as long as the person works').toMatchObject([
      { outcome: 'waits' },
    ]);
    app.clock.advance(minute);
    expect(own(await world.work())).toMatchObject([{ outcome: 'waits' }]);
    await world.query(
      sql`update handoffs set state = 'returned', ended_at = ${app.clock.now()} where id = ${handoff.id}`,
    );
    await world.query(sql`update browser_sessions set state = 'running' where id = ${session_id}`);
    return { ...made, browser, session_id };
  }

  test('goes on in the same session once the person has handed it back', async () => {
    const { id, session_id, task } = await handedOff('The page asked for something that a person has to do');
    said('It is submitted', 'goal_met');
    app.clock.advance(minute);
    expect(own(await world.work())).toMatchObject([{ outcome: 'waits' }]);
    expect(await world.approval(id)).toMatchObject({ refused_at: null, refused_reason: null });
    const run = await world.only(
      sql<{ id: string }>`select id from runs where trigger_detail ->> 'key' = ${`send.approved:${id}:1`}`,
    );
    expect(await briefOf(app, run.id)).toMatchObject({ session_id, approval_id: id });
    expect(await sessionsOf(id), 'no second session is opened').toHaveLength(1);
    await world.query(sql`update approvals set state = 'used', sends_done = 1, used_at = ${app.clock.now()}
      where id = ${id}`);
    app.clock.advance(minute);
    expect(own(await world.work())).toMatchObject([{ outcome: 'done' }]);
    expect(await world.stateOf('tasks', task.id)).not.toBe('needs_person');
  });

  test.each([
    ['in a signed-in session, whose write has the key of the item', true],
    ['on the open web, whose write has a key of its own', false],
  ])('is not submitted a second time after a press %s', async (_name, isKeyed) => {
    const reason = 'It was pressed, and nobody knows yet whether it was sent. A person looks on the site';
    const { id, session_id, task, version } = await handedOff(reason);
    const at = app.clock.now().toISOString();
    const line = {
      n: 1,
      at,
      by: 'agent',
      what: 'press',
      address: null,
      outcome: 'failed',
      reason: 'No answer',
      cost_micros: 0,
      frame: null,
      once: isKeyed ? id : 'the hash of the page and its fields',
      write: isKeyed ? null : { approval_id: id, draft_version_id: version.id, submits: true },
    };
    await buildRecording(app.build, { org_id, session_id, action_log: json([line]) as never });
    app.clock.advance(minute);
    await world.work();
    expect(await world.approval(id)).toMatchObject({ state: 'approved', refused_reason: reason });
    expect(await world.stateOf('tasks', task.id)).toBe('needs_person');
    const runs = await world.query(
      sql`select id from runs where trigger_detail ->> 'key' = ${`send.approved:${id}:1`}`,
    );
    expect(runs).toEqual([]);
  });

  test('that started an experiment in the console of Google Play makes it run', async () => {
    const stores = storeWorld(app);
    const of = await stores.listed('google_play');
    const { id: play } = await buildVenue(app.build, { network: 'google_play', name: 'Google Play' });
    await stores.signedIn(play);
    const { id: experiment } = await stores.planned(of);
    const id = await stores.ask('store.experiment_start', experiment);
    await app.approve(id);
    expect((await app.runApproved(id)).status).toBe('ok');
    expect((await world.approval(id)).route).toBe('browser');
    const at = app.clock.now();
    await world.query(sql`update approvals set state = 'used', sends_done = 1, used_at = ${at}, leaves_at = ${at}
      where id = ${id}`);
    await world.send(id);
    expect(await app.find('store_experiments', experiment)).toMatchObject({
      state: 'running',
      start_approval_id: id,
      started_at: at,
    });
    expect(await world.eventsOf(experiment)).toContain('experiment.started');
    await world.send(id);
    expect((await world.eventsOf(experiment)).filter((name) => name === 'experiment.started')).toHaveLength(
      1,
    );
  });
});
