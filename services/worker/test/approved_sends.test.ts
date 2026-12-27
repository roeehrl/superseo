/** `send.approved` from the operation to its end, over Gmail and dev.to. Chapter 19 section 7, chapter 21 section 8. */

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { reply as cameIn } from '../../api/test/routes/main/thread/world.ts';
import { answerWith, createWorld, hour, minute, org_id, type World } from './approved_sends/world.ts';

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

describe('a single note', () => {
  test('leaves once by the yes of a person, and its thread, its text and its person say so', async () => {
    const { asked, person, lead, draft, version } = await world.note();
    const id = await world.yes(asked);
    expect(await world.send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.outside.mails).toMatchObject([
      { headers: { Subject: 'A question', To: expect.stringContaining(String(person.email)) } },
    ]);
    const payload = (await world.approval(id)).payload as { body: string };
    expect(payload.body).toContain(version.body);
    expect(world.outside.mails[0]?.text.replaceAll('\r\n', '\n').trim(), 'as it was approved').toBe(
      payload.body.trim(),
    );
    expect(await world.approval(id)).toMatchObject({ state: 'used', sends_done: 1, sending_since: null });
    expect(await world.stateOf('drafts', draft.id)).toBe('sent');
    const thread = await world.only(
      sql<{ id: string }>`select * from mail_threads where approval_id = ${id}`,
    );
    expect(thread).toMatchObject({ lead_id: lead.id, lead_person_id: person.id, state: 'awaiting_reply' });
    expect(await world.eventsOf(id, thread.id)).toEqual(
      expect.arrayContaining(['approval.used', 'thread.opened']),
    );

    expect(await world.send(id), 'a second run finds its work done').toMatchObject([{ outcome: 'done' }]);
    expect(world.outside.sends).toBe(1);
  });

  test('stays where it is while the organization is paused', async () => {
    const { asked } = await world.note();
    const id = await world.yes(asked);
    await app.as.owner.ok('org.outbound_pause', { reason: 'A look' } as never);
    expect(await world.send(id)).toMatchObject([{ outcome: 'waits' }]);
    expect(world.outside.asked).toEqual([]);
    await app.as.owner.ok('org.outbound_resume', {} as never);
    app.clock.advance(10 * minute);
    await world.send(id);
    expect(world.outside.sends).toBe(1);
  });

  test('does not reach somebody who is on the do-not-contact list by now', async () => {
    const { asked, person } = await world.note();
    const id = await world.yes(asked);
    await app.as.member.ok('suppression.add', {
      kind: 'address',
      value: person.email,
      reason: 'by_hand',
    } as never);
    await world.send(id);
    expect(world.outside.sends).toBe(0);
    expect(await world.stateOf('approvals', id)).toBe('cancelled');
  });

  test('does not leave when Gmail refuses it, and a person hears why', async () => {
    const { asked } = await world.note();
    const id = await world.yes(asked);
    world.outside.breaks = () =>
      answerWith(
        { error: { code: 400, message: 'Invalid To header', errors: [{ reason: 'invalidArgument' }] } },
        400,
      );
    await world.send(id);
    expect(world.outside.sends).toBe(0);
    expect(await world.approval(id)).toMatchObject({
      state: 'approved',
      sending_since: null,
      refused_reason: expect.stringContaining('Invalid To header'),
    });
    // It has no task of its own, so one is made for the person.
    expect(await world.query(sql`select kind, record_kind from tasks where record_id = ${id}`)).toEqual([
      { kind: 'outreach.unsorted', record_kind: 'approval' },
    ]);
  });
});

describe('an answer in a thread', () => {
  test('goes into the thread, which waits for them again', async () => {
    const { asked, thread } = await world.answer();
    const id = await world.yes(asked);
    expect(await world.send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.outside.mails.at(-1)).toMatchObject({
      threadId: thread.gmail_thread_id,
      headers: { Subject: expect.stringContaining('A note'), 'In-Reply-To': expect.any(String) },
    });
    expect(await app.find('mail_threads', thread.id)).toMatchObject({
      state: 'awaiting_reply',
      approval_id: id,
    });
    expect(await world.eventsOf(thread.id)).toContain('thread.answered');
    expect(await world.stateOf('approvals', id)).toBe('used');
  });

  test('leaves the thread with a person when they wrote once more while it left', async () => {
    const made = await world.answer();
    const id = await world.yes(made.asked);
    // Gmail took it, and nobody heard. Meanwhile the sync read another message.
    world.outside.breaks = 'after';
    expect(await world.send(id)).toMatchObject([{ outcome: 'waits' }]);
    app.clock.advance(minute);
    await cameIn(app, made, 'And what does it cost?', {
      reply_kind: 'interested',
      happened_at: app.clock.now(),
    });
    app.clock.advance(10 * minute);
    await world.send(id);
    expect(world.outside.sends).toBe(1);
    expect(await world.stateOf('approvals', id)).toBe('used');
    expect(await world.stateOf('mail_threads', made.thread.id)).toBe('needs_answer');
  });
});

describe('a post on dev.to', () => {
  test('is a placement that is watched, and its task is done', async () => {
    const { asked, task, draft, place, version } = await world.post('dev_to');
    const id = await world.yes(asked);
    expect(await world.send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.outside.articles).toMatchObject([{ title: draft.title, body_markdown: version.body }]);
    const now = app.clock.now();
    const [placement] = await world.placed(id);
    expect(placement).toMatchObject({
      url: `https://dev.to/codonic/article-${world.outside.articles[0]?.id}`,
      state: 'recorded',
      route: 'api',
      venue_id: place.id,
      task_id: task.id,
      next_check_at: new Date(now.getTime() + 10 * minute),
      replies_until: new Date(now.getTime() + 14 * 24 * hour),
    });
    expect(await world.stateOf('tasks', task.id)).toBe('done');
    expect(await world.stateOf('drafts', draft.id)).toBe('sent');
    expect(await world.eventsOf(id, task.id, placement?.id)).toEqual(
      expect.arrayContaining(['approval.used', 'placement.recorded', 'task.done']),
    );
    await world.send(id);
    expect(world.outside.sends).toBe(1);
    expect(await world.placed(id)).toHaveLength(1);
  });

  test('that is refused waits for a person, who may send it again', async () => {
    const { asked, task } = await world.post('dev_to');
    const id = await world.yes(asked);
    world.outside.breaks = () => answerWith({ error: 'Title is not nice', status: 422 }, 422);
    await world.send(id);
    expect(await world.approval(id)).toMatchObject({
      state: 'approved',
      sending_since: null,
      refused_reason: expect.stringContaining('Title is not nice'),
    });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    expect(await world.eventsOf(task.id)).toContain('task.send_refused');
    await app.as.member.ok('placement.send_retry', { approval_id: id } as never);
    await world.send(id);
    expect(await world.stateOf('approvals', id)).toBe('used');
    expect(world.outside.sends).toBe(1);
  });

  test('waits for a limit and for a fault of dev.to without using a try', async () => {
    const { asked } = await world.post('dev_to');
    const id = await world.yes(asked);
    world.outside.breaks = () =>
      answerWith({ error: 'Slow down', status: 429 }, 429, { 'retry-after': '300' });
    expect(await world.send(id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await world.approval(id)).toMatchObject({ state: 'approved', sending_since: null });
    app.clock.advance(20 * minute);
    await world.moving(world.send(id));
    expect(await world.stateOf('approvals', id)).toBe('used');
  });

  test('whose key dev.to no longer takes goes to a person, and the connection notes it', async () => {
    const { asked, task, connection_id } = await world.post('dev_to');
    const id = await world.yes(asked);
    world.outside.breaks = () => answerWith({ error: 'unauthorized', status: 401 }, 401);
    expect(await world.send(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await app.find('connections', connection_id)).toMatchObject({
      last_error: expect.stringContaining('unauthorized'),
      first_refused_at: app.clock.now(),
    });
    expect(await world.stateOf('tasks', task.id)).toBe('needs_person');
    expect(await world.approval(id)).toMatchObject({ state: 'approved', refused_reason: expect.any(String) });
  });

  test('whose text was changed after the yes is void', async () => {
    const { asked, version } = await world.post('dev_to');
    const id = await world.yes(asked);
    await world.query(sql`update draft_versions set body = 'Something else' where id = ${version.id}`);
    await world.send(id);
    expect(world.outside.sends).toBe(0);
    expect(await world.stateOf('approvals', id)).toBe('void');
    expect(await world.eventsOf(id)).toContain('approval.void');
  });

  test('without a connection of its account goes to a person', async () => {
    const { asked, account } = await world.post('dev_to');
    const id = await world.yes(asked);
    await world.query(sql`update accounts set connection_id = null where id = ${account.id}`);
    await world.send(id);
    expect((await world.approval(id)).refused_reason).toBe('The account on dev.to is not connected');
  });
});

test('a post on a network without a way in is left to a person, and nothing is asked there', async () => {
  const { asked, task } = await world.post('lobsters');
  const id = await world.yes(asked);
  await world.send(id);
  expect((await world.approval(id)).refused_reason).toContain('takes no post from an application');
  expect(await world.stateOf('tasks', task.id)).toBe('needs_person');
});

test('an item that is gone is no work', async () => {
  await world.worker.add('send.approved', { org_id, approval_id: '00000000-0000-4000-8000-000000000001' });
  expect(await world.work()).toMatchObject([{ outcome: 'done' }]);
});

describe('an item that nobody could send', () => {
  test('is handed over when every try failed, and is not sent blindly after that', async () => {
    const { asked, task } = await world.post('dev_to');
    const id = await world.yes(asked);
    // An answer without its form says nothing of what became of it.
    world.outside.breaks = () => answerWith({ odd: true });
    const outcomes = (await world.send(id)).map(({ outcome }) => outcome);
    for (let tries = 0; tries < 20 && (await world.stateOf('tasks', task.id)) === 'sending'; tries += 1) {
      app.clock.advance(6 * hour);
      world.outside.breaks = () => answerWith({ odd: true });
      outcomes.push(...(await world.moving(world.work())).map(({ outcome }) => outcome));
    }
    // Each try looked at dev.to first, and the last came when the item might not leave any more.
    expect(outcomes.filter((one) => one !== 'done')).toEqual(outcomes.slice(1).map(() => 'tried_again'));
    const reads = world.outside.asked.filter((one) => one.startsWith('GET'));
    expect(reads).toHaveLength(outcomes.length - 2);
    // It may be there after all, so it keeps its mark and is never sent blindly.
    expect(await world.approval(id)).toMatchObject({ state: 'approved', sending_since: expect.any(Date) });
    expect(await world.stateOf('tasks', task.id)).toBe('needs_person');
    expect(world.outside.sends).toBe(0);
  });

  test('never leaves after its last moment', async () => {
    const { asked } = await world.post('dev_to');
    const id = await world.yes(asked);
    const { use_by } = (await world.approval(id)) as { use_by: Date };
    app.clock.advance(use_by.getTime() - app.clock.now().getTime() + minute);
    await world.send(id);
    expect(world.outside.sends).toBe(0);
    expect(await world.stateOf('approvals', id)).not.toBe('used');
  });

  test.each([
    ['goes to a person with its mark after the last try, when it was given to dev.to', true],
    ['can be sent again by a person after the last try, when nothing was given to anybody', false],
  ])('%s', async (_name, isGiven) => {
    const { asked, task } = await world.post('dev_to');
    const id = await world.yes(asked);
    if (isGiven) world.outside.breaks = () => answerWith({ odd: true });
    else world.script('dev_to', { send_article: new Error('A fault of ours') });
    const { payload } = app.fakes.jobs.of('send.approved').at(-1) ?? { payload: {} };
    await world.worker.add('send.approved', payload as Record<string, unknown>);
    await world.worker.pool.query('update graphile_worker._private_jobs set attempts = 16');
    expect(await world.moving(world.work())).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.stateOf('tasks', task.id)).toBe('needs_person');
    expect(await world.approval(id)).toMatchObject(
      isGiven
        ? { state: 'approved', sending_since: expect.any(Date) }
        : {
            state: 'approved',
            sending_since: null,
            refused_reason: expect.stringContaining('could not send it'),
          },
    );
  });
});

describe('an item that may be at its provider', () => {
  /** Dev.to answered without its form, and nobody could look it up before its last try. */
  async function doubtful() {
    const made = await world.post('dev_to');
    const id = await world.yes(made.asked);
    world.outside.breaks = () => answerWith({ odd: true });
    const { payload } = app.fakes.jobs.of('send.approved').at(-1) ?? { payload: {} };
    await world.worker.add('send.approved', payload as Record<string, unknown>);
    await world.worker.pool.query('update graphile_worker._private_jobs set attempts = 16');
    await world.moving(world.work());
    app.clock.advance(minute);
    return { ...made, id };
  }
  /** What the consumer hears of the last events. */
  async function heard() {
    await world.worker.add('event.dispatch');
    await world.moving(world.worker.work());
  }

  test('says so where a person sees it', async () => {
    const { id, task } = await doubtful();
    expect(await world.approval(id)).toMatchObject({
      sending_since: expect.any(Date),
      refused_at: expect.any(Date),
      refused_reason: expect.stringContaining('If it is there, record its address'),
    });
    expect(await world.stateOf('tasks', task.id)).toBe('needs_person');
  });

  test('is used once a person records its address', async () => {
    const { id, task } = await doubtful();
    await app.as.member.ok('placement.record', {
      task_id: task.id,
      url: 'https://dev.to/codonic/article-99',
    } as never);
    await heard();
    expect(await world.approval(id)).toMatchObject({ state: 'used', sending_since: null, sends_done: 1 });
    expect(world.outside.sends).toBe(0);
  });

  test('ends when a person says that it is not there, and can be asked for again', async () => {
    const { id, task, draft, version } = await doubtful();
    await app.as.member.ok('task.skip', { task_id: task.id, reason: 'It is not there' } as never);
    await heard();
    expect(await world.approval(id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'A person looked at the provider, and it is not there',
    });
    expect(await world.stateOf('drafts', draft.id)).toBe('ready');
    const again = await app.as.member.call('approval.request', { draft_version_id: version.id });
    expect(again.status).toBe('pending_approval');
  });
});
