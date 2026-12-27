/**
 * A database that was restored from a backup, and what went out since. Chapter 25 section 8, chapter 21 section 23.
 * Each test sends for real, or puts at the provider what was sent, and then sets the database back.
 */
import { buildBrowserSession, buildRecording } from '@superseo/testing/builders/connections_browser';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { mailVenue, started } from '../../api/test/routes/main/outreach/world.ts';
import { storeWorld } from '../../api/test/routes/main/store/world.ts';
import { nameAtStore } from '../src/approved_sends_jobs/index.ts';
import { classNoteKey } from '../src/platform_upkeep_jobs/deletions.ts';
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

const cannotSay = expect.stringContaining('nobody can say whether this went out');
/** The task that asks a person to look. */
const lookFor = (id: string) =>
  world.query(sql<{ reason: string }>`select kind, state, reason from tasks where record_id = ${id}`);

describe('what was asked for after the backup', () => {
  test('is found by its text, and gets the request that is missing', async () => {
    let restore = async () => {};
    const post = await world.post('dev_to', {
      before: async () => {
        restore = await world.backup();
      },
    });
    const id = await world.yes(post.asked);
    await world.moving(world.send(id));
    expect(world.outside.sends).toBe(1);
    await restore();
    expect(await app.find('approvals', id)).toBeUndefined();
    expect(await world.stateOf('drafts', post.draft.id)).toBe('ready');

    app.clock.advance(hour);
    expect(await reconcile()).toMatchObject([{ outcome: 'done' }]);
    const about = sql<{ id: string; state: string; cancel_reason: string }>`
      select id, state, cancel_reason from approvals where draft_version_id = ${post.version.id}`;
    const [lost, ...more] = await world.query(about);
    expect(more).toEqual([]);
    expect(lost).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'It had gone out before the database was restored',
    });
    expect(await world.placed(lost?.id ?? '')).toMatchObject([
      { url: expect.stringContaining('https://dev.to/codonic/'), venue_id: post.place.id },
    ]);
    expect(await world.stateOf('drafts', post.draft.id)).toBe('sent');
    expect(await world.stateOf('tasks', post.task.id)).toBe('done');
    const again = await app.as.member.call('approval.request', { draft_version_id: post.version.id });
    expect(again.status, 'it cannot be asked for a second time').toBe('refused');

    await reconcile();
    expect(await world.query(about)).toHaveLength(1);
    expect(await world.placed(lost?.id ?? '')).toHaveLength(1);
  });

  test('is found where a standing approval let it go, which nobody was asked about', async () => {
    let restore = async () => {};
    const post = await world.post('dev_to', {
      before: async () => {
        restore = await world.backup();
      },
    });
    const id = await world.yes(post.asked);
    const standing = await world.places.give();
    await world.query(sql`update approvals set kind = 'standing', standing_approval_id = ${standing.id},
      standing_kind = 'post_api', waits_because = null, second_reader = 'agreed', expires_at = null,
      decided_by = null, decided_session_id = null, decided_channel = null, decided_at = null where id = ${id}`);
    await world.moving(world.send(id));
    expect(world.outside.sends).toBe(1);
    await restore();
    expect(await app.find('standing_approvals', standing.id)).toBeUndefined();
    await reconcile();
    expect(await world.stateOf('drafts', post.draft.id)).toBe('sent');
    expect(await world.stateOf('tasks', post.task.id)).toBe('done');
  });

  test('is left alone where the provider does not have it', async () => {
    const post = await world.post('dev_to', { before: async () => {} });
    await world.query(sql`delete from approvals where draft_version_id = ${post.version.id}`);
    await world.query(sql`update drafts set state = 'ready' where id = ${post.draft.id}`);
    await reconcile();
    expect(await world.stateOf('drafts', post.draft.id)).toBe('ready');
    expect(
      await world.query(sql`select id from approvals where draft_version_id = ${post.version.id}`),
    ).toEqual([]);
    expect(await lookFor(post.draft.id)).toEqual([]);
  });

  test('is found as an answer in its thread', async () => {
    let restore = async () => {};
    const answer = await world.answer(async () => {
      restore = await world.backup();
    });
    await world.send(await world.yes(answer.asked));
    expect(world.outside.sends).toBe(1);
    await restore();
    expect(await world.stateOf('mail_threads', answer.thread.id)).toBe('needs_answer');
    await reconcile();
    expect(await world.stateOf('mail_threads', answer.thread.id)).toBe('awaiting_reply');
    expect(await world.stateOf('drafts', answer.draft.id)).toBe('sent');
  });

  test('is looked at by a person where it is a note, whose link to opt out was lost with its request', async () => {
    let restore = async () => {};
    const note = await world.note(async () => {
      restore = await world.backup();
    });
    await world.send(await world.yes(note.asked));
    await restore();
    await reconcile();
    expect(await world.stateOf('drafts', note.draft.id)).toBe('ready');
    expect(await lookFor(note.draft.id)).toMatchObject([{ kind: 'outreach.unsorted', reason: cannotSay }]);
    await reconcile();
    expect(await lookFor(note.draft.id)).toHaveLength(1);
  });

  test('is found as the messages of a sequence that is a draft again', async () => {
    await mailVenue(app);
    const of = await started(app, world.places.product.id);
    await world.mailboxOf(of.mailbox as never);
    const { payload } = (await world.approval(of.approval_id)) as {
      payload: { messages: { to: string; position: number; subject: string; body: string }[] };
    };
    const first = payload.messages.find(({ position }) => position === 1);
    if (first === undefined) throw new Error('The sequence has no message');
    await world.worker.pool.query(`begin; set local session_replication_role = replica;
      update sequences set state = 'draft' where id = '${of.id}';
      update sequence_enrollments set state = 'scheduled', next_send_at = null where sequence_id = '${of.id}';
      delete from approvals where id = '${of.approval_id}'; commit`);
    app.clock.advance(minute);
    world.keep({ headers: { To: first.to, Subject: first.subject }, text: first.body });
    const at = app.clock.now();
    app.clock.advance(hour);
    await reconcile();
    const sent = await world.query(sql`select position, sent_at from sequence_messages
      where sequence_id = ${of.id} and state = 'sent'`);
    expect(sent).toEqual([{ position: 1, sent_at: at }]);
  });

  test('is found as an experiment that Apple has', async () => {
    const stores = storeWorld(app);
    const of = await stores.listed('app_store', { connected: true });
    await world.query(sql`update product_sources set store_item_id = '4242' where id = ${of.source_id}`);
    const { id } = await stores.planned(of);
    const row = (await app.find('store_experiments', id)) as unknown as Pick<
      Parameters<typeof nameAtStore>[0],
      'element' | 'store' | 'locale'
    >;
    const name = nameAtStore({
      experiment_id: id,
      element: row.element,
      store: row.store,
      locale: row.locale,
    });
    const at = { started_at: null, ended_at: null, treatments: [] };
    world.script('app_store_connect', {
      experiments: { experiments: [{ id: 'exp-1', name, state: 'WAITING_FOR_REVIEW', ...at }] },
    });
    await reconcile();
    expect(await world.stateOf('store_experiments', id)).toBe('in_review');
  });
});

test('what was deleted for good after the backup is deleted again, before anything else', async () => {
  const session = await buildBrowserSession(app.build, { org_id });
  const file_key = `org/${org_id}/recording/${session.id}`;
  const recording = await buildRecording(app.build, {
    org_id,
    session_id: session.id,
    state: 'stored',
    place: 'cloud',
    file_key,
    size_bytes: 5,
  });
  app.clock.advance(minute);
  const now = app.clock.now().toISOString();
  await world.worker.backups.files.put({
    key: classNoteKey(org_id, 'recordings', 1),
    body: Buffer.from(
      JSON.stringify({
        deletes: 'data_class',
        org_id,
        approval_id: recording.id,
        data_class: 'recordings',
        made_until: now,
        noted_at: now,
      }),
    ),
    content_type: 'application/json',
  });
  expect(await reconcile()).toMatchObject([{ outcome: 'done' }]);
  expect(await app.find('recordings', recording.id)).toMatchObject({ state: 'deleted', file_key: null });
});

describe('where nobody can say whether it left', () => {
  test('a request that waits is withdrawn too, since its yes may be lost', async () => {
    const { asked, connection_id, draft } = await world.post('dev_to');
    const { id } = (asked as unknown as { approval: { id: string } }).approval;
    await app.as.owner.ok('connection.disconnect', { connection_id });
    await reconcile();
    expect(await world.approval(id)).toMatchObject({ state: 'cancelled', cancel_reason: cannotSay });
    expect(await world.stateOf('drafts', draft.id)).toBe('ready');
    expect(await lookFor(id)).toMatchObject([{ kind: 'communities.venue_review', reason: cannotSay }]);
    await reconcile();
    expect(await lookFor(id)).toHaveLength(1);
  });

  test('an item of a paused standing approval says the same, and not only that it was paused', async () => {
    const { id: standing } = await world.places.give();
    const { asked, connection_id } = await world.post('dev_to');
    const id = await world.yes(asked);
    await world.query(sql`update approvals set kind = 'standing', standing_approval_id = ${standing},
      standing_kind = 'post_api', waits_because = null, second_reader = 'agreed', expires_at = null,
      decided_by = null, decided_session_id = null, decided_channel = null, decided_at = null where id = ${id}`);
    await app.as.owner.ok('connection.disconnect', { connection_id });
    await reconcile();
    expect(await world.approval(id)).toMatchObject({ state: 'cancelled', cancel_reason: cannotSay });
    expect(await lookFor(id)).toHaveLength(1);
  });
});

test('what is found is dated when it was posted, and its caps count on that day', async () => {
  const post = await world.post('dev_to');
  const id = await world.yes(post.asked);
  await world.query(sql`update accounts set first_used_at = null where id = ${post.account.id}`);
  const restore = await world.backup();
  const at = app.clock.now();
  await world.moving(world.send(id));
  const [article] = world.outside.articles;
  const sentAt = new Date(article?.at ?? at);
  await restore();
  app.clock.advance(30 * hour);
  await reconcile();
  const [placement] = await world.placed(id);
  expect(placement?.posted_at).toEqual(sentAt);
  expect(placement?.replies_until).toEqual(new Date(sentAt.getTime() + 14 * 24 * hour));
  expect((await world.approval(id)).leaves_at).toEqual(sentAt);
  expect((await app.find('accounts', post.account.id))?.first_used_at).toEqual(sentAt);
});
