/**
 * A database that was restored from a backup, and what went out since. Chapter 25 section 8, chapter 21 section 23.
 * Each test sends for real, or puts at the provider what was sent, and then sets the database back.
 */
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { mailVenue, started } from '../../api/test/routes/main/outreach/world.ts';
import { createTestWorker } from '../src/testing.ts';
import { createWorld, hour, minute, org_id, type World } from './approved_sends/world.ts';

// A backup and its restore copy every table.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let world: World;
let app: World['app'];
beforeEach(async () => {
  world = await createWorld();
  ({ app } = world);
});
afterEach(() => world.close());

/** The operator starts it. Whatever it is asked, it sends nothing. */
async function reconcile() {
  const { sends } = world.outside;
  await world.worker.add('restore.reconcile');
  const ends = (await world.moving(world.worker.work())).filter(({ kind }) => kind === 'restore.reconcile');
  expect(world.outside.sends, 'nothing is written at a provider').toBe(sends);
  return ends;
}
const threads = () =>
  world.query(sql<Record<string, unknown>>`select * from mail_threads where org_id = ${org_id}`);

describe('what a person had let go', () => {
  test('is marked where its provider has it, and is not sent again', async () => {
    const note = await world.note();
    const id = await world.yes(note.asked);
    const restore = await world.backup();
    await world.send(id);
    expect(world.outside.sends).toBe(1);
    await restore();
    expect(await world.stateOf('approvals', id)).toBe('approved');

    app.clock.advance(minute);
    expect(await reconcile()).toMatchObject([{ outcome: 'done' }]);
    expect(await world.approval(id)).toMatchObject({ state: 'used', sends_done: 1 });
    expect(await world.stateOf('drafts', note.draft.id)).toBe('sent');
    expect(await threads()).toMatchObject([{ approval_id: id, state: 'awaiting_reply' }]);
    await world.send(id);
    expect(world.outside.sends).toBe(1);

    const events = (await app.events()).length;
    expect(await reconcile(), 'a second run finds its work done').toMatchObject([{ outcome: 'done' }]);
    expect(await app.events()).toHaveLength(events);
    expect(await threads()).toHaveLength(1);
  });

  test('stays as it is where its provider does not have it', async () => {
    const note = await world.note();
    const id = await world.yes(note.asked);
    await reconcile();
    expect(await world.approval(id)).toMatchObject({ state: 'approved', sending_since: null });
    // Once the owner turns sending on, it leaves as it would have.
    await world.send(id);
    expect(world.outside.sends).toBe(1);
  });

  test('is found while OUTBOUND is off, which nobody but the owner turns on', async () => {
    const note = await world.note();
    const id = await world.yes(note.asked);
    const restore = await world.backup();
    await world.send(id);
    await restore();
    const quiet = await createTestWorker(app, { environment: { OUTBOUND: 'off' } });
    try {
      await quiet.add('restore.reconcile');
      expect((await quiet.work())[0]).toMatchObject({ kind: 'restore.reconcile', outcome: 'done' });
      expect(await world.stateOf('approvals', id)).toBe('used');
      const next = await world.yes((await world.note()).asked);
      await quiet.add('send.approved', { org_id, approval_id: next });
      expect(await quiet.work()).toContainEqual(
        expect.objectContaining({ kind: 'send.approved', outcome: 'waits' }),
      );
      expect(world.outside.sends).toBe(1);
    } finally {
      await quiet.close();
    }
  });

  test('is recorded as an answer in its thread, and as a post with its place', async () => {
    const answer = await world.answer();
    const answered = await world.yes(answer.asked);
    const post = await world.post('dev_to');
    const posted = await world.yes(post.asked);
    const restore = await world.backup();
    await world.send(answered);
    await world.moving(world.send(posted));
    expect(world.outside.sends).toBe(2);
    await restore();
    await reconcile();
    expect(await world.stateOf('mail_threads', answer.thread.id)).toBe('awaiting_reply');
    expect(await world.stateOf('approvals', answered)).toBe('used');
    expect(await world.stateOf('approvals', posted)).toBe('used');
    expect(await world.placed(posted)).toMatchObject([
      { url: expect.stringContaining('https://dev.to/codonic/'), venue_id: post.place.id },
    ]);
    expect(await world.stateOf('tasks', post.task.id)).toBe('done');
  });

  test('is withdrawn where nobody can be asked, and says so', async () => {
    const { asked, connection_id } = await world.post('dev_to');
    const id = await world.yes(asked);
    await app.as.owner.ok('connection.disconnect', { connection_id });
    await reconcile();
    expect(await world.approval(id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: expect.stringContaining('nobody can say whether this went out'),
    });
    expect(await world.placed(id)).toEqual([]);
  });
});

test('a request whose yes is lost with the backup is closed when it had gone out', async () => {
  const post = await world.post('dev_to');
  const { id: waits } = (post.asked as unknown as { approval: { id: string } }).approval;
  const other = await world.post('dev_to');
  const { id: unsent } = (other.asked as unknown as { approval: { id: string } }).approval;
  const restore = await world.backup();
  await world.yes(post.asked);
  await world.moving(world.send(waits));
  await restore();
  expect(await world.stateOf('approvals', waits)).toBe('pending');
  await reconcile();
  expect(await world.approval(waits)).toMatchObject({
    state: 'cancelled',
    cancel_reason: 'It had gone out before the database was restored',
  });
  expect(await world.placed(waits)).toHaveLength(1);
  expect(await world.stateOf('drafts', post.draft.id)).toBe('sent');
  expect(await world.stateOf('tasks', post.task.id)).toBe('done');
  expect(await world.approval(unsent), 'one that did not leave still waits').toMatchObject({
    state: 'pending',
    cancel_reason: null,
  });
  await reconcile();
  expect(await world.placed(waits)).toHaveLength(1);
});

test('every standing approval is paused first, and its items are looked up all the same', async () => {
  const { id } = await world.places.give();
  const post = await world.post('dev_to');
  const sent = await world.yes(post.asked);
  const other = await world.yes((await world.post('dev_to')).asked);
  const restore = await world.backup();
  await world.moving(world.send(sent));
  await restore();
  // Both were let go by the standing approval, and not by a person.
  await world.query(sql`update approvals set kind = 'standing', standing_approval_id = ${id}, standing_kind = 'post_api',
    waits_because = null, second_reader = 'agreed', expires_at = null,
    decided_by = null, decided_session_id = null, decided_channel = null, decided_at = null
    where id in (${sent}, ${other})`);
  await reconcile();
  expect(await app.find('standing_approvals', id)).toMatchObject({ state: 'paused' });
  expect(await world.eventsOf(id)).toContain('standing.paused');
  expect(await world.approval(sent)).toMatchObject({ state: 'cancelled' });
  expect(await world.placed(sent)).toHaveLength(1);
  expect(await world.stateOf('tasks', post.task.id)).toBe('done');
  expect(await world.approval(other)).toMatchObject({
    state: 'cancelled',
    cancel_reason: 'Its standing approval was paused: The database was restored from a backup',
  });
  expect(await world.placed(other)).toEqual([]);
  await reconcile();
  expect(await world.placed(sent)).toHaveLength(1);
  expect((await world.eventsOf(id)).filter((name) => name === 'standing.paused')).toHaveLength(1);
});

test('a provider that does not answer is asked again, after everybody else', async () => {
  const post = await world.post('dev_to');
  const posted = await world.yes(post.asked);
  const note = await world.note();
  const noted = await world.yes(note.asked);
  const restore = await world.backup();
  await world.moving(world.send(posted));
  await world.send(noted);
  await restore();
  world.outside.reads = (url) => (url.host === 'dev.to' ? new Response('{}', { status: 503 }) : null);
  const [end] = await reconcile();
  expect(end?.outcome).toBe('waits');
  expect(end?.next?.getTime()).toBeGreaterThan(app.clock.now().getTime());
  expect(await world.stateOf('approvals', noted)).toBe('used');
  expect(await world.stateOf('approvals', posted)).toBe('approved');
  world.outside.reads = null;
  app.clock.advance(hour);
  await world.moving(world.worker.work());
  expect(await world.stateOf('approvals', posted)).toBe('used');
});

test('the messages of a sequence that had gone out are marked, and no person gets one twice', async () => {
  await mailVenue(app);
  const of = await started(app, world.places.product.id);
  await world.mailboxOf(of.mailbox as never);
  const { payload } = (await world.approval(of.approval_id)) as {
    payload: {
      messages: { to: string; position: number; subject: string; body: string; enrollment_id: string }[];
    };
  };
  const first = payload.messages.find(({ position }) => position === 1);
  if (first === undefined) throw new Error('The sequence has no message');
  await world.query(sql`update sequence_messages set scheduled_at = ${app.clock.now()} where position = 1`);
  app.clock.advance(minute);
  world.keep({ headers: { To: first.to, Subject: first.subject }, text: first.body });
  await reconcile();
  const rows = await world.query(
    sql<{ enrollment_id: string; position: number; state: string }>`
      select enrollment_id, position, state from sequence_messages where sequence_id = ${of.id} order by position`,
  );
  const sent = rows.filter(({ state }) => state === 'sent');
  expect(sent).toMatchObject([{ enrollment_id: first.enrollment_id, position: 1 }]);
  expect(rows.filter(({ state }) => state === 'planned')).toHaveLength(rows.length - 1);
  expect(await app.find('sequence_enrollments', first.enrollment_id)).toMatchObject({
    state: 'waiting',
    step_sent: 1,
    thread_id: expect.any(String),
  });
  expect(await world.approval(of.approval_id)).toMatchObject({ sends_done: 1 });
  await reconcile();
  expect(await world.approval(of.approval_id)).toMatchObject({ sends_done: 1 });
});
