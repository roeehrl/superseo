import { readdirSync, readFileSync } from 'node:fs';
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { jobs as jobManifest } from '@superseo/api-contract/manifest/jobs';
import { insteadOfRetry, queueOfKind, retriedAfterGivingUp } from '@superseo/api-contract/ops/admin/job';
import type { WorkerRecord } from '@superseo/api-contract/ops/admin/worker';
import { prepareQueue } from '@superseo/db/queue';
import { buildJobAck, buildSupportSession } from '@superseo/testing/builders/mcp_events_platform';
import { buildNotification, buildNotificationDelivery } from '@superseo/testing/builders/tenancy';
import { sessionOf } from '@superseo/testing/world';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { dropWorkerRecord, keepWorkerRecord } from '../../../src/domain/fleet/workers.ts';
import { conforms } from '../../conforms.ts';

const missing = '00000000-0000-4000-8000-00000000dead';
const minute = 60_000;
let app: TestApp;
let pool: pg.Pool;
const at = (minutes: number) => new Date(app.clock.now().getTime() + minutes * minute);

beforeAll(async () => {
  app = await createTestApp();
  pool = new pg.Pool({ connectionString: app.database.url, max: 2 });
  pool.on('error', () => undefined);
  pool.on('connect', (client) => client.on('error', () => undefined));
  await prepareQueue(pool);
});
afterAll(async () => {
  await pool?.end();
  await app?.close();
});
beforeEach(async () => {
  await pool.query('delete from graphile_worker._private_jobs');
  await pool.query('delete from job_acks');
});

interface Sample {
  kind?: string;
  org_id?: string | null;
  /** Minutes from now. */
  due?: number;
  tries?: number;
  error?: string;
  running?: boolean;
}
/** Puts a job into the queue as the worker left it. Answers its number. */
async function add(sample: Sample = {}): Promise<string> {
  const {
    kind = 'mail.sync',
    org_id = codonic.id,
    due = 0,
    tries = 0,
    error = null,
    running = false,
  } = sample;
  const payload = { ...(org_id === null ? {} : { org_id }), private_part: 'a-private-mailbox' };
  await pool.query('select app.queue_job($1, $2, null, $3, null)', [kind, payload, at(due)]);
  const { rows } = await pool.query(
    `update graphile_worker._private_jobs set attempts = $1, last_error = $2, created_at = $3,
        locked_at = $4, locked_by = $5
      where id = (select max(id) from graphile_worker._private_jobs) returning id::text`,
    [tries, error, at(-60), running ? at(-1) : null, running ? 'worker-1' : null],
  );
  return rows[0].id;
}
const failed = (sample: Sample = {}) => add({ tries: 25, error: 'The mailbox did not answer', ...sample });
const list = (input = {}) => app.staff.support.ok('job.list', input);
const idsOf = (page: { items: { id: string }[] }) => page.items.map(({ id }) => id);

describe('job.list', () => {
  test('has what failed and what is tried again, the newest first, and never its content', async () => {
    const first = await failed();
    const again = await add({ kind: 'run.step', tries: 2, due: 5, error: 'Too busy' });
    await add();
    const page = await list();
    expect(page.items).toMatchObject([
      {
        id: again,
        kind: 'run.step',
        queue: 'runs',
        state: 'retrying',
        tries: 2,
        due_at: at(5).toISOString(),
      },
      {
        id: first,
        queue: 'mail',
        org_id: codonic.id,
        org_name: 'Codonic',
        state: 'failed',
        tries: 25,
        most_tries: 25,
        error: 'The mailbox did not answer',
        queued_at: at(-60).toISOString(),
        started_at: null,
        looked_at: null,
      },
    ]);
    expect(JSON.stringify(page)).not.toContain('a-private-mailbox');
  });

  test('takes a state, a queue, a kind, an organization and a moment', async () => {
    const mail = await failed();
    const collect = await failed({ kind: 'collect.site_crawl', org_id: tidewater.id });
    const running = await add({ kind: 'run.step', running: true });
    expect(idsOf(await list({ state: 'running' }))).toEqual([running]);
    expect((await list({ state: 'running' })).items[0]?.started_at).toBe(at(-1).toISOString());
    expect(idsOf(await list({ queue: 'mail' }))).toEqual([mail]);
    expect(idsOf(await list({ queue: 'export' }))).toEqual([]);
    expect(idsOf(await list({ kind: 'collect.site_crawl' }))).toEqual([collect]);
    expect(idsOf(await list({ kind: 'collect.site_crawl', queue: 'mail' }))).toEqual([]);
    expect(idsOf(await list({ org_id: tidewater.id }))).toEqual([collect]);
    expect(idsOf(await list({ since: at(-60).toISOString() }))).toEqual([collect, mail]);
    expect(idsOf(await list({ since: at(-59).toISOString() }))).toEqual([]);
  });

  test('comes in pages', async () => {
    const all = [await failed(), await failed(), await failed()].reverse();
    const first = await list({ limit: 2 });
    expect(idsOf(first)).toEqual(all.slice(0, 2));
    const rest = await list({ limit: 2, cursor: first.next_cursor });
    expect(idsOf(rest)).toEqual(all.slice(2));
    expect(rest.next_cursor).toBeNull();
    const foreign = Buffer.from(JSON.stringify([at(0).toISOString(), codonic.id])).toString('base64url');
    for (const cursor of [foreign, 'nonsense']) {
      expect(await app.staff.support.refused('job.list', { cursor })).toMatchObject({ field: 'cursor' });
    }
  });

  test('counts each queue by state, with its oldest waiting job against its line', async () => {
    await add({ due: -12 });
    await add({ due: -3 });
    await add({ due: 30 });
    await add({ running: true });
    await add({ kind: 'notify.send', due: -11 });
    await add({ kind: 'run.step', due: -4 });
    await failed({ kind: 'data.export' });
    const { queues } = await list({ queue: 'mail' });
    const queue = (key: string) => queues.find((one) => one.queue === key);
    expect(queues).toHaveLength(8);
    expect(queue('mail')).toMatchObject({
      waiting: 2,
      scheduled: 1,
      running: 1,
      failed: 0,
      oldest_waiting_since: at(-12).toISOString(),
      alert: { warn_minutes: 10, page_minutes: 60 },
      over: 'warn',
    });
    expect(queue('notify')).toMatchObject({ waiting: 1, over: 'page' });
    expect(queue('runs')).toMatchObject({ waiting: 1, over: null });
    expect(queue('export')).toMatchObject({ waiting: 0, failed: 1, oldest_waiting_since: null, alert: null });
  });

  test('shows a scoped admin the platform’s own jobs and those of the scope', async () => {
    const own = await failed();
    const platform = await failed({ kind: 'retention.purge', org_id: null });
    const theirs = await failed({ org_id: tidewater.id });
    expect(idsOf(await app.staff.scoped.ok('job.list', {}))).toEqual([platform, own]);
    expect(await app.staff.scoped.refused('job.get', { org_id: tidewater.id, job_id: theirs })).toMatchObject(
      {
        reason: 'not_found',
      },
    );
    expect(
      await app.staff.scoped.refused('job.retry', { org_id: tidewater.id, job_id: theirs }),
    ).toMatchObject({
      reason: 'not_found',
    });
  });

  test('puts every kind of job into one of the queues', () => {
    const queues = new Set(jobManifest.map(({ key }) => queueOfKind(key)));
    expect([...queues].sort()).toEqual([
      'browser',
      'collect',
      'export',
      'mail',
      'notify',
      'other',
      'runs',
      'sample',
    ]);
    expect(queueOfKind('listen.keyword_monitor')).toBe('browser');
    expect(queueOfKind('listen.hacker_news')).toBe('collect');
    expect(queueOfKind('gone.long_ago')).toBe('other');
  });
});

describe('the notifier in job.list', () => {
  const org_id = codonic.id;
  const membership_id = people.dana.membershipId;
  const notice = (more: object = {}) =>
    buildNotification(app.build, {
      org_id,
      record_kind: 'standing_approval',
      record_id: codonic.id,
      record_key: `stream-${app.build.next()}`,
      created_at: at(-10),
      ...more,
    });
  const send = (notification_id: string, more: object = {}) =>
    buildNotificationDelivery(app.build, {
      org_id,
      membership_id,
      notification_id,
      channel: 'push',
      ...more,
    });
  beforeEach(async () => {
    await pool.query('truncate notifications cascade');
  });

  test('has the oldest unsent notice and the sends of a day by channel', async () => {
    const { id } = await notice({ urgency: 'fyi' });
    await send(id, { due_at: at(-9) });
    await send(id, { due_at: at(-20), channel: 'email', failed_reason: 'ended' });
    await send(id, { due_at: at(60) });
    await send(id, { due_at: at(-8), sent_at: at(-8) });
    await send(id, { due_at: at(-7), sent_at: at(-7), failed_reason: 'bounced', channel: 'email' });
    await send(id, { due_at: at(-6), failed_reason: 'no_device' });
    await send(id, { due_at: at(-60 * 25), failed_reason: 'no_device' });
    const { notifier } = await list();
    expect(notifier).toEqual({
      oldest_unsent_since: at(-9).toISOString(),
      sends: [
        { channel: 'in_app', sent: 0, failed: 0 },
        { channel: 'push', sent: 1, failed: 1 },
        { channel: 'email', sent: 0, failed: 1 },
        { channel: 'digest', sent: 0, failed: 0 },
      ],
      notices: {
        sent: { stop: 0, needs_you: 0, fyi: 1 },
        nudged: 0,
        to_backup: 0,
        to_owners: 0,
        not_acted: [
          { urgency: 'stop', open: 0, oldest_at: null },
          { urgency: 'needs_you', open: 0, oldest_at: null },
        ],
        snoozed: 0,
      },
      reached_nobody: [],
    });
  });

  test('says how the notices land: sent, nudged, passed on, and not acted on', async () => {
    const day = 60 * 24;
    const old = await notice({
      created_at: at(-3 * day),
      state: 'escalated',
      told_backup_at: at(-2 * day),
      told_owners_at: at(-60),
    });
    const nudged = await notice({ state: 'nudged', told_backup_at: at(-5) });
    const asks = await notice({ urgency: 'needs_you', created_at: at(-20) });
    await notice({
      urgency: 'needs_you',
      state: 'snoozed',
      snoozed_until: at(day),
      created_at: at(-2 * day),
    });
    await notice({ state: 'acted', acted_at: at(-1), acted_by: membership_id });
    await notice({ urgency: 'fyi', org_id: tidewater.id });
    const nudge = (id: string, due: number, more = {}) =>
      send(id, { step: 'nudge', due_at: at(due), channel: 'in_app', ...more });
    // Two nudges, the first on three channels, of which one waited for the end of the quiet hours.
    await nudge(nudged.id, -8);
    await nudge(nudged.id, -8, { channel: 'push' });
    await nudge(nudged.id, -7, { channel: 'email' });
    await nudge(nudged.id, -4);
    // To a person who has the app turned off.
    await nudge(asks.id, -2, { channel: 'email' });
    // Not in these 24 hours, not yet, and no nudge.
    await nudge(old.id, -2 * day);
    await nudge(asks.id, 30);
    await send(old.id, { step: 'escalation', due_at: at(-60), channel: 'in_app' });

    const { notices } = (await list()).notifier;
    expect(notices).toEqual({
      sent: { stop: 2, needs_you: 1, fyi: 1 },
      nudged: 3,
      to_backup: 1,
      to_owners: 1,
      not_acted: [
        { urgency: 'stop', open: 2, oldest_at: at(-3 * day).toISOString() },
        { urgency: 'needs_you', open: 1, oldest_at: at(-20).toISOString() },
      ],
      snoozed: 1,
    });
    // An admin with a scope counts the organizations of it alone.
    expect((await app.staff.scoped.ok('job.list', {})).notifier.notices.sent).toEqual({
      stop: 2,
      needs_you: 1,
      fyi: 0,
    });
  });

  test('names each stop that neither push nor email brought to anybody, until somebody looks at it', async () => {
    const lost = await notice({ params: JSON.stringify({ name: 'a-private-name' }) });
    await send(lost.id, { channel: 'in_app', sent_at: at(-10) });
    await send(lost.id, { failed_reason: 'no_device' });
    await send(lost.id, { channel: 'email', failed_reason: 'address_fails' });
    const reached = await notice();
    await send(reached.id, { failed_reason: 'no_device' });
    await send(reached.id, { channel: 'email', sent_at: at(-9) });
    await notice({ created_at: at(-4) });
    await notice({ urgency: 'needs_you' });
    await notice({ state: 'acted', acted_at: at(-1), acted_by: membership_id });
    await notice({ state: 'closed', closed_at: at(-8) });
    const theirs = await notice({
      org_id: tidewater.id,
      state: 'closed',
      closed_at: at(-1),
      created_at: at(-11),
    });

    const of = async (staffOf: 'support' | 'scoped') =>
      (await app.staff[staffOf].ok('job.list', {})).notifier.reached_nobody;
    const seen = await of('support');
    expect(seen).toEqual([
      {
        notification_id: lost.id,
        org_id,
        org_name: 'Codonic',
        event: 'standing.paused',
        at: at(-10).toISOString(),
        channels_failed: ['push', 'email'],
        looked_at: null,
      },
      expect.objectContaining({ notification_id: theirs.id, channels_failed: [] }),
    ]);
    expect((await of('scoped')).map(({ notification_id }) => notification_id)).toEqual([lost.id]);

    // One that was looked at goes below the others for a week, and then away.
    const ack = await buildJobAck(app.build, {
      job_id: null,
      notification_id: lost.id,
      acked_by: staff.admin.identityId,
      note: 'Called them',
    });
    expect(await of('support')).toMatchObject([
      { notification_id: theirs.id },
      { notification_id: lost.id, looked_at: { by: staff.admin.email, note: 'Called them' } },
    ]);
    await pool.query('update job_acks set acked_at = $1 where id = $2', [at(-60 * 24 * 8), ack.id]);
    expect(await of('support')).toHaveLength(1);

    // A second look takes the place of the first.
    const mark = { org_id, notification_id: lost.id, note: 'They answered' };
    expect(await app.staff.scoped.ok('job.ack', mark)).toMatchObject({
      job: null,
      notice: { notification_id: lost.id, looked_at: { by: staff.scoped.email, note: 'They answered' } },
    });
    expect((await pool.query('select id from job_acks')).rows).toEqual([{ id: ack.id }]);
    for (const notification_id of [theirs.id, reached.id]) {
      expect(await app.staff.scoped.refused('job.ack', { ...mark, notification_id })).toMatchObject({
        reason: 'not_found',
      });
    }
  });
});

describe('jobs inside "View as"', () => {
  test('are those of its one organization, and those of nobody', async () => {
    const own = await failed();
    const other = await failed({ org_id: tidewater.id });
    const { id: supportSessionId } = await buildSupportSession(app.build, {
      identity_id: staff.owner.identityId,
      org_id: codonic.id,
      org_name: 'Codonic',
    });
    const caller = await app.admin.api.identify(
      { kind: 'session', value: sessionOf(staff.owner.identityId) },
      { supportSessionId },
    );
    if (caller.kind !== 'support') throw new Error('No session is open');
    const session = app.adminCaller(caller);
    const { items } = await session.ok('job.list', { limit: 100 });
    expect(items.map(({ id }) => id)).toContain(own);
    expect(items.map(({ id }) => id)).not.toContain(other);
    expect(new Set(items.map(({ org_id }) => org_id))).not.toContain(tidewater.id);
    for (const org_id of [undefined, codonic.id, tidewater.id]) {
      expect((await session.refused('job.get', { org_id, job_id: other })).reason).toBe('not_found');
    }
    expect(await session.ok('job.get', { org_id: codonic.id, job_id: own })).toMatchObject({ id: own });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('support_sessions')
        .set({ ended_at: app.clock.now(), how_ended: 'by_hand', ended_by: staff.owner.identityId })
        .where('id', '=', supportSessionId)
        .execute(),
    );
  });
});

describe('job.get', () => {
  test('has the error and what its kind does, and no payload', async () => {
    const job_id = await failed();
    await buildJobAck(app.build, { job_id: Number(job_id), acked_by: staff.owner.identityId, note: 'Known' });
    const got = await app.staff.support.ok('job.get', { org_id: codonic.id, job_id });
    expect(got).toMatchObject({
      id: job_id,
      state: 'failed',
      error: 'The mailbox did not answer',
      does: jobManifest.find(({ key }) => key === 'mail.sync')?.does,
      looked_at: { by: staff.owner.email, note: 'Known' },
    });
    expect(JSON.stringify(got)).not.toContain('a-private-mailbox');
    const unknown = await failed({ kind: 'gone.long_ago' });
    expect(await app.staff.support.ok('job.get', { org_id: codonic.id, job_id: unknown })).toMatchObject({
      queue: 'other',
      retry: null,
      does: expect.stringContaining('earlier release'),
    });
  });

  test('is told whose job it is, and says so in the access log of that organization', async () => {
    const rows = () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('access_log').select('org_id').where('operation', '=', 'job.get').execute(),
      );
    const before = await rows();
    const job_id = await failed();
    expect(await app.staff.support.refused('job.get', { job_id })).toMatchObject({
      reason: 'invalid',
      field: 'org_id',
      next: { text: expect.stringContaining(codonic.id) },
    });
    const own = await failed({ kind: 'retention.purge', org_id: null });
    expect(await app.staff.support.ok('job.get', { job_id: own })).toMatchObject({ org_id: null });
    expect(await rows()).toEqual(before);
    await app.staff.support.ok('job.get', { org_id: codonic.id, job_id });
    expect((await rows()).slice(before.length)).toEqual([{ org_id: codonic.id }]);
  });

  test('does not find a job that is done', async () => {
    expect(await app.staff.support.refused('job.get', { job_id: '999999999' })).toMatchObject({
      reason: 'not_found',
    });
    expect(await app.staff.support.refused('job.get', { job_id: '1; drop' })).toMatchObject({
      reason: 'invalid',
    });
  });
});

describe('job.retry', () => {
  test('queues a failed job again, and forgets that somebody looked at it', async () => {
    const job_id = await failed();
    await buildJobAck(app.build, { job_id: Number(job_id), acked_by: staff.owner.identityId });
    expect(await app.staff.admin.ok('job.retry', { org_id: codonic.id, job_id })).toMatchObject({
      id: job_id,
      state: 'waiting',
      tries: 0,
      due_at: at(0).toISOString(),
      looked_at: null,
    });
    expect((await pool.query('select * from job_acks')).rows).toEqual([]);
    const [audited] = (await app.audit('job.retry')).slice(-1);
    expect(audited).toMatchObject({
      record_id: `00000000-0000-4000-8000-${job_id.padStart(12, '0')}`,
      record_name: 'mail.sync',
      details: { job_id, kind: 'mail.sync', org_id: codonic.id, tries_before: 25 },
    });
  });

  test('brings the next try of a job forward, and leaves every other job alone', async () => {
    const retrying = await add({ tries: 2, due: 30, error: 'Too busy' });
    expect(await app.staff.scoped.ok('job.retry', { org_id: codonic.id, job_id: retrying })).toMatchObject({
      state: 'waiting',
    });
    for (const [state, job_id] of [
      ['running', await add({ running: true })],
      ['waiting', await add()],
      ['scheduled', await add({ due: 30 })],
    ] as const) {
      expect(await app.staff.admin.refused('job.retry', { org_id: codonic.id, job_id })).toMatchObject({
        reason: 'state',
        next: { text: expect.stringContaining(state) },
      });
    }
    expect(await app.staff.support.refused('job.retry', { job_id: retrying })).toMatchObject({
      reason: 'role',
    });
  });
});

test('platform jobs and org jobs share one scope rule across retry, ack, and cancel', async () => {
  const retryPlatform = await failed({ kind: 'retention.purge', org_id: null });
  const ackPlatform = await failed({ kind: 'retention.purge', org_id: null });
  const cancelPlatform = await add({ kind: 'retention.purge', org_id: null });
  const retryOrg = await failed({ org_id: codonic.id });
  const ackOrg = await failed({ org_id: codonic.id });
  const cancelOrg = await add({ org_id: codonic.id });
  const otherOrg = await failed({ org_id: tidewater.id });
  const { id: supportSessionId } = await buildSupportSession(app.build, {
    identity_id: staff.owner.identityId,
    org_id: codonic.id,
    org_name: 'Codonic',
    write_enabled_at: app.clock.now(),
    write_reason: 'Checking job scope',
  });
  const caller = await app.admin.api.identify(
    { kind: 'session', value: sessionOf(staff.owner.identityId) },
    { supportSessionId },
  );
  if (caller.kind !== 'support') throw new Error('No session is open');
  const viewAs = app.adminCaller(caller);

  try {
    // Support cannot mutate any job, platform or org.
    for (const [op, input] of [
      ['job.retry', { job_id: retryPlatform }],
      ['job.ack', { job_id: ackPlatform, note: 'Seen' }],
      ['job.cancel', { job_id: cancelPlatform }],
      ['job.retry', { org_id: codonic.id, job_id: retryOrg }],
      ['job.ack', { org_id: codonic.id, job_id: ackOrg, note: 'Seen' }],
      ['job.cancel', { org_id: codonic.id, job_id: cancelOrg }],
    ] as const) {
      expect(await app.staff.support.refused(op, input), `support ${op}`).toMatchObject({ reason: 'role' });
    }

    // Scoped admin cannot mutate platform jobs (missing org_id or bogus org_id) or out-of-scope org jobs.
    expect(await app.staff.scoped.refused('job.retry', { job_id: retryPlatform })).toMatchObject({
      field: 'org_id',
    });
    expect(
      await app.staff.scoped.refused('job.retry', { org_id: codonic.id, job_id: retryPlatform }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await app.staff.scoped.refused('job.ack', { job_id: ackPlatform, note: 'Seen' })).toMatchObject({
      field: 'org_id',
    });
    expect(
      await app.staff.scoped.refused('job.ack', { org_id: codonic.id, job_id: ackPlatform, note: 'Seen' }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await app.staff.scoped.refused('job.cancel', { job_id: cancelPlatform })).toMatchObject({
      reason: 'role',
    });
    expect(
      await app.staff.scoped.refused('job.ack', { org_id: tidewater.id, job_id: otherOrg, note: 'Seen' }),
    ).toMatchObject({ reason: 'not_found' });
    expect(
      await app.staff.scoped.refused('job.cancel', { org_id: codonic.id, job_id: cancelOrg }),
    ).toMatchObject({ reason: 'role' });

    // "View as" is scoped to its single organization, so platform jobs are out of bounds on all three ops.
    for (const [op, input] of [
      ['job.retry', { job_id: retryPlatform }],
      ['job.ack', { job_id: ackPlatform, note: 'Seen' }],
      ['job.cancel', { job_id: cancelPlatform }],
    ] as const) {
      expect(await viewAs.refused(op, input), `viewAs missing org ${op}`).toMatchObject({
        field: 'org_id',
      });
      expect(await viewAs.refused(op, { ...input, org_id: codonic.id }), `viewAs org ${op}`).toMatchObject({
        reason: 'not_found',
      });
    }

    // Scoped admin may retry and ack jobs of its own organization.
    expect(await app.staff.scoped.ok('job.retry', { org_id: codonic.id, job_id: retryOrg })).toMatchObject({
      org_id: codonic.id,
      state: 'waiting',
    });
    expect(
      await app.staff.scoped.ok('job.ack', { org_id: codonic.id, job_id: ackOrg, note: 'Seen' }),
    ).toMatchObject({ job: { id: ackOrg, org_id: codonic.id, looked_at: { note: 'Seen' } } });

    // Unscoped admin may mutate platform jobs (without org_id) and org jobs (with org_id).
    expect(
      await app.staff.admin.refused('job.ack', { org_id: codonic.id, job_id: ackPlatform, note: 'Seen' }),
    ).toMatchObject({ reason: 'not_found' });
    expect(
      await app.staff.admin.refused('job.cancel', { org_id: codonic.id, job_id: cancelPlatform }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await app.staff.admin.ok('job.retry', { job_id: retryPlatform })).toMatchObject({
      org_id: null,
      state: 'waiting',
    });
    expect(await app.staff.admin.ok('job.ack', { job_id: ackPlatform, note: 'Seen' })).toMatchObject({
      job: { id: ackPlatform, org_id: null, looked_at: { note: 'Seen' } },
      notice: null,
    });
    expect(await app.staff.admin.ok('job.cancel', { job_id: cancelPlatform })).toMatchObject({
      job_id: cancelPlatform,
      org_id: null,
      org_name: null,
    });
    expect(await app.staff.admin.ok('job.cancel', { org_id: codonic.id, job_id: cancelOrg })).toMatchObject({
      job_id: cancelOrg,
      org_id: codonic.id,
      org_name: 'Codonic',
    });
  } finally {
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('support_sessions')
        .set({ ended_at: app.clock.now(), how_ended: 'by_hand', ended_by: staff.owner.identityId })
        .where('id', '=', supportSessionId)
        .execute(),
    );
  }
});

describe('a job that closed its record when it gave up', () => {
  test.each([
    ['data.export', 'starts it again'],
    ['data.trace_export', 'asks for it again'],
    ['release.second_reader', 'was asked to decide'],
    ['send.approved', 'has the item now'],
    ['send.pull_request', 'asks again'],
  ])('%s is not queued again, and says what helps', async (kind, instead) => {
    const job_id = await failed({ kind });
    expect(await app.staff.admin.refused('job.retry', { org_id: codonic.id, job_id })).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining(instead), operation: 'job.ack' },
    });
    expect(await app.staff.support.ok('job.get', { org_id: codonic.id, job_id })).toMatchObject({
      state: 'failed',
      cannot_retry: expect.stringContaining(instead),
    });
    // Before its last try nothing was closed.
    const retrying = await add({ kind, tries: 2, due: 30, error: 'Too busy' });
    expect(await app.staff.support.ok('job.get', { org_id: codonic.id, job_id: retrying })).toMatchObject({
      cannot_retry: null,
    });
    expect(await app.staff.admin.ok('job.retry', { org_id: codonic.id, job_id: retrying })).toMatchObject({
      state: 'waiting',
    });
  });

  test('is of a kind that the worker has a `gaveUp` for, and each of those says whether it is tried again', () => {
    const folder = new URL('../../../../worker/src/jobs/', import.meta.url);
    const closing = readdirSync(folder)
      .filter((file) => file.endsWith('.ts'))
      .filter((file) => /^\s+(async )?gaveUp\b/m.test(readFileSync(new URL(file, folder), 'utf8')))
      .map((file) => file.slice(0, -'.ts'.length));
    // A kind that is unbuilt has no file to look into, and no release starts with one.
    const unbuilt: string[] = JSON.parse(readFileSync(new URL('unbuilt.generated.json', folder), 'utf8'));
    const listed = jobManifest.map(({ key }) => key).filter((key) => insteadOfRetry(key) !== null);
    const built = [...listed, ...retriedAfterGivingUp].filter((key) => !unbuilt.includes(key));
    expect(built.sort()).toEqual(closing.sort());
  });
});

describe('a change of one organization’s job or notice', () => {
  const org_id = codonic.id;
  test('names the organization, whose access log then has it', async () => {
    const lost = await buildNotification(app.build, {
      org_id,
      record_kind: 'standing_approval',
      record_id: missing,
      created_at: at(-10),
    });
    const inputs = [
      ['job.retry', { job_id: await failed() }],
      ['job.ack', { job_id: await failed(), note: 'Seen' }],
      ['job.ack', { notification_id: lost.id, note: 'Called them' }],
      ['job.cancel', { job_id: await add() }],
    ] as const;
    for (const [operation, input] of inputs) {
      expect(await app.staff.admin.refused(operation, input), operation).toMatchObject({
        reason: 'invalid',
        field: 'org_id',
      });
      expect(
        await app.staff.admin.refused(operation, { ...input, org_id: tidewater.id }),
        operation,
      ).toMatchObject({ reason: 'not_found' });
      const logged = async () =>
        (
          await pool.query("select * from access_log where org_id = $1 and kind = 'admin_operation'", [
            org_id,
          ])
        ).rows.length;
      const before = await logged();
      await app.staff.admin.ok(operation, { ...input, org_id });
      expect(await logged(), operation).toBe(before + 1);
      expect((await app.audit(operation)).at(-1), operation).toMatchObject({ org_id });
    }
  });

  test('is not for a job of the platform, which belongs to no organization', async () => {
    const job_id = await failed({ kind: 'retention.purge', org_id: null });
    expect(await app.staff.admin.refused('job.retry', { org_id, job_id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('job.ack', () => {
  test('marks a failed job, which stays in the list and does not run again', async () => {
    const job_id = await failed();
    const answer = await app.staff.scoped.ok('job.ack', {
      org_id: codonic.id,
      job_id,
      note: ' The mailbox is closed ',
    });
    expect(answer).toMatchObject({
      job: {
        id: job_id,
        state: 'failed',
        looked_at: { by: staff.scoped.email, at: at(0).toISOString(), note: 'The mailbox is closed' },
      },
      notice: null,
    });
    expect((await list()).items).toEqual([answer.job]);
    const [audited] = (await app.audit('job.ack')).slice(-1);
    expect(audited).toMatchObject({ record_name: 'mail.sync', reason: 'The mailbox is closed' });
    await app.staff.admin.ok('job.ack', { org_id: codonic.id, job_id, note: 'Removed' });
    expect((await pool.query('select note from job_acks')).rows).toEqual([{ note: 'Removed' }]);
  });

  test('is for one thing that failed', async () => {
    const note = 'Seen';
    const retrying = await add({ tries: 2, due: 30, error: 'Too busy' });
    expect(
      await app.staff.admin.refused('job.ack', { org_id: codonic.id, job_id: retrying, note }),
    ).toMatchObject({
      reason: 'state',
    });
    const both = { job_id: await failed(), notification_id: codonic.id, note };
    for (const input of [both, { note }]) {
      expect(await app.staff.admin.refused('job.ack', input)).toMatchObject({ field: 'job_id' });
    }
    const theirs = await failed({ org_id: tidewater.id });
    expect(
      await app.staff.scoped.refused('job.ack', { org_id: tidewater.id, job_id: theirs, note }),
    ).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('job.cancel', () => {
  test('takes a job that waits out of the queue, whatever it waits for', async () => {
    for (const [was, job_id] of [
      ['waiting', await add()],
      ['scheduled', await add({ due: 30 })],
      ['retrying', await add({ tries: 2, due: 30, error: 'Too busy' })],
    ] as const) {
      expect(await app.staff.admin.call('job.cancel', { org_id: codonic.id, job_id })).toMatchObject({
        status: 'needs_confirm',
        would: { what: expect.stringContaining('Takes the job mail.sync of Codonic out of the queue') },
      });
      expect(
        await app.staff.admin.ok('job.cancel', { org_id: codonic.id, job_id, reason: 'Queued twice' }),
      ).toEqual({
        job_id,
        kind: 'mail.sync',
        org_id: codonic.id,
        org_name: 'Codonic',
        was,
        cancelled_at: at(0).toISOString(),
      });
      expect(await app.staff.admin.refused('job.get', { org_id: codonic.id, job_id })).toMatchObject({
        reason: 'not_found',
      });
    }
    const [audited] = (await app.audit('job.cancel')).slice(-1);
    expect(audited).toMatchObject({ reason: 'Queued twice', details: { state_before: 'retrying' } });
    const own = await add({ kind: 'retention.purge', org_id: null });
    expect(await app.staff.admin.ok('job.cancel', { job_id: own })).toMatchObject({ org_name: null });
  });

  test('leaves a job that runs or is over', async () => {
    for (const [state, job_id] of [
      ['running', await add({ running: true })],
      ['failed', await failed()],
    ] as const) {
      expect(await app.staff.admin.refused('job.cancel', { org_id: codonic.id, job_id })).toMatchObject({
        reason: 'state',
        next: { text: expect.stringContaining(state) },
      });
      expect(await app.staff.support.ok('job.get', { org_id: codonic.id, job_id })).toMatchObject({ state });
    }
  });
});

describe('job.stats', () => {
  /** What the worker does at the end of every sweep. */
  const sweep = () =>
    app.database.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .insertInto('platform_settings')
        .values({
          key: 'worker.schedule',
          value: JSON.stringify({ swept_at: app.clock.now().toISOString() }),
        })
        .onConflict((conflict) =>
          conflict
            .column('key')
            .doUpdateSet({ value: JSON.stringify({ swept_at: app.clock.now().toISOString() }) }),
        )
        .execute(),
    );
  const stats = (input = {}) => app.staff.support.ok('job.stats', input);
  beforeEach(async () => {
    await pool.query("delete from platform_settings where key like 'job.depths.%'");
  });

  test('has the depth of each queue over the range, from what the sweep counted', async () => {
    const began = app.clock.now();
    await add({ due: -20 });
    await add({ due: -2 });
    await add({ kind: 'mail.sync', running: true });
    await failed({ kind: 'run.step' });
    await sweep();
    await pool.query('delete from graphile_worker._private_jobs where locked_at is null and attempts = 0');
    await app.clock.advance(minute);
    // Fewer in the same 5 minutes: the moment with the most is the one that stays.
    await sweep();
    await app.clock.advance(5 * minute);
    await sweep();

    const got = await stats({ range: '1h', queue: 'mail' });
    expect(got).toMatchObject({
      range: '1h',
      point_minutes: 5,
      from: at(-60).toISOString(),
      total: { alert: { waiting: 500, for_minutes: 15 }, waiting: 0, is_over: false },
    });
    const slot = (moment: Date) =>
      new Date(Math.floor(moment.getTime() / (5 * minute)) * 5 * minute).toISOString();
    expect(got.total.points).toEqual([
      { at: slot(began), waiting: 2 },
      { at: slot(app.clock.now()), waiting: 0 },
    ]);
    expect(got.queues).toMatchObject([
      {
        queue: 'mail',
        running: 1,
        alert: { warn_minutes: 10, page_minutes: 60 },
        points: [
          { at: slot(began), waiting: 2, running: 1, failed: 0, oldest_waited_seconds: 1200 },
          { at: slot(app.clock.now()), waiting: 0, running: 1, oldest_waited_seconds: 0 },
        ],
      },
    ]);
    const day = await stats();
    expect(day).toMatchObject({ range: '24h', point_minutes: 15 });
    expect(day.queues).toHaveLength(8);
    expect(day.queues.find(({ queue }) => queue === 'runs')?.points[0]).toMatchObject({ failed: 1 });
    expect((await stats({ range: '7d' })).total.points[0]).toMatchObject({ waiting: 2 });
  });

  test('has what was done and what failed for good, from what the workers count', async () => {
    const tell = (id: string, moment: Date, ended: WorkerRecord['ended'], stops = false) =>
      app.database.admin.transaction({ kind: 'job', app: 'admin' }, (trx) => {
        const word = {
          id,
          release: '1.2.0',
          started_at: at(-300).toISOString(),
          heartbeat_at: moment.toISOString(),
          concurrency: 8,
          kinds: ['mail.sync'],
          running: [],
          jobs_done: 0,
          tries_failed: 0,
          jobs_failed: 0,
          ended,
        };
        return (stops ? dropWorkerRecord : keepWorkerRecord)(trx, word, moment);
      });
    const none = await stats();
    expect(none.total.ended).toBeNull();
    expect(none.queues[0]?.ended).toBeNull();

    // Two workers at once, and each says the sum since it started. A sum that did not change adds nothing.
    const before = at(-120);
    await Promise.all([
      tell('w1', before, { 'mail.sync': [5, 1] }),
      tell('w2', before, { 'run.step': [2, 0] }),
    ]);
    await tell('w1', before, { 'mail.sync': [7, 1], 'gone.long_ago': [0, 1] });
    await tell('w1', before, { 'mail.sync': [7, 1], 'gone.long_ago': [0, 1] });
    const day = await stats();
    expect(day.total.ended).toEqual({ done: 9, failed: 2 });
    const of = (queue: string) => day.queues.find((one) => one.queue === queue)?.ended;
    expect([of('mail'), of('runs'), of('other'), of('export')]).toEqual([
      { done: 7, failed: 1 },
      { done: 2, failed: 0 },
      { done: 0, failed: 1 },
      { done: 0, failed: 0 },
    ]);
    // In the last hour no worker said a word.
    expect((await stats({ range: '1h' })).total.ended).toBeNull();

    // What a worker did since its last word is counted when it stops, and one that starts begins at nothing.
    await pool.query("insert into platform_settings (key, value) values ('job.ended.2026-12-01T09', '{}')");
    await tell('w1', at(0), { 'mail.sync': [8, 1], 'gone.long_ago': [0, 1] }, true);
    await tell('w1', at(0), { 'mail.sync': [3, 0] });
    expect((await stats({ range: '1h' })).total.ended).toEqual({ done: 4, failed: 0 });
    expect((await stats({ range: '7d' })).total.ended).toEqual({ done: 13, failed: 2 });
    const { rows } = await pool.query("select key from platform_settings where key like 'job.ended.%'");
    expect(rows).toHaveLength(2);
  });

  test('says when more than 500 jobs have waited for 15 minutes', async () => {
    const depth = async (moments: Record<number, number>) => {
      const samples: Record<string, Record<string, unknown>> = {};
      for (const [minutes, n] of Object.entries(moments)) {
        const iso = at(Number(minutes)).toISOString();
        const key = `job.depths.${iso.slice(0, 10)}`;
        samples[key] = { ...samples[key], [iso.slice(11, 16)]: { n, kinds: {} } };
      }
      await pool.query("delete from platform_settings where key like 'job.depths.%'");
      for (const [key, value] of Object.entries(samples)) {
        await pool.query('insert into platform_settings (key, value) values ($1, $2)', [key, value]);
      }
      return (await stats({ range: '1h' })).total.is_over;
    };
    const deep = { [-15]: 600, [-10]: 600, [-5]: 600, 0: 600 };
    expect(await depth(deep)).toBe(false);
    await pool.query(
      `insert into graphile_worker._private_jobs (task_id, payload, run_at)
       select j.task_id, '{}', $1::timestamptz from (select id as task_id from graphile_worker._private_tasks limit 1) j,
         generate_series(1, 501)`,
      [at(-1)],
    );
    expect(await depth(deep)).toBe(true);
    expect(await depth({ ...deep, [-10]: 500 })).toBe(false);
    expect(await depth({ [-5]: 600, 0: 600 })).toBe(false);
  });

  test('keeps 8 days of samples, and never stops the sweep', async () => {
    await pool.query(
      "insert into platform_settings (key, value) values ('job.depths.2026-12-01', '{}'), ('job.depths.2027-01-09', '{}')",
    );
    await sweep();
    const keys = async () =>
      (
        await pool.query("select key from platform_settings where key like 'job.depths.%' order by key")
      ).rows.map(({ key }) => key);
    expect(await keys()).toEqual(['job.depths.2027-01-09', 'job.depths.2027-01-12']);
    // A row that cannot be compared with: the count fails, and the sweep still keeps its own row.
    const slot = new Date(Math.floor(at(1).getTime() / (5 * minute)) * 5 * minute).toISOString();
    await pool.query("update platform_settings set value = $1 where key = 'job.depths.2027-01-12'", [
      { [slot.slice(11, 16)]: { n: 'broken' } },
    ]);
    await app.clock.advance(minute);
    await sweep();
    const { rows } = await pool.query("select value from platform_settings where key = 'worker.schedule'");
    expect(rows[0].value).toEqual({ swept_at: app.clock.now().toISOString() });
    const kept = await pool.query("select value from platform_settings where key = 'job.depths.2027-01-12'");
    expect(kept.rows[0].value).toEqual({ [slot.slice(11, 16)]: { n: 'broken' } });
    await pool.query("delete from platform_settings where key like 'job.depths.%'");
  });
});

conforms('admin', 'job', () => app, {
  'job.list': () => ({}),
  'job.stats': () => ({}),
  'job.get': async () => ({ org_id: codonic.id, job_id: await failed() }),
  'job.retry': async () => ({ org_id: codonic.id, job_id: await failed() }),
  'job.ack': async () => ({ org_id: codonic.id, job_id: await failed(), note: 'Seen' }),
  'job.cancel': async () => ({ org_id: codonic.id, job_id: await add() }),
  'job.schedule_list': () => ({}),
  'job.schedule_set': () => ({ kind: 'run.audit' as const, cron: '0 4 * * *' }),
});
