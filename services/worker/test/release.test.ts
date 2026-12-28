/** The jobs of standing approvals, of defaults and of events, from the sweep to what they leave. */

import { silentLog } from '@superseo/api';
import { makeSigningSecret } from '@superseo/api/hub';
import { createReleaseWorld, type ReleaseWorld } from '@superseo/api/testing/release';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { jobCall } from '../src/api.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
let world: ReleaseWorld;
let worker: TestWorker;
let logged: unknown[][];
beforeEach(async () => {
  world = await createReleaseWorld();
  logged = [];
  const log = { ...silentLog, info: (...line: unknown[]) => void logged.push(line) };
  worker = await createTestWorker(world.app, { consumers: [], log });
  await worker.tick();
});
afterEach(async () => {
  await worker.close();
  await world.app.close();
});

describe('a standing approval', () => {
  it('says that it ends 3 days before, once, and ends on its date', async () => {
    const { id, ends_at } = await world.standing({
      ends_at: new Date(world.clock.now().getTime() + 10 * day).toISOString(),
    });
    const end = new Date(ends_at);
    world.clock.advanceTo(new Date(end.getTime() - 3 * day - minute));
    await worker.tick();
    expect(await world.events('standing.ending_soon')).toHaveLength(0);
    world.clock.advance(minute);
    await worker.tick();
    expect(await world.events('standing.ending_soon')).toHaveLength(1);
    world.clock.advance(day);
    await worker.tick();
    expect(await world.events('standing.ending_soon')).toHaveLength(1);
    expect((await world.standingRow(id)).state).toBe('active');
    world.clock.advanceTo(end);
    await worker.tick();
    expect((await world.standingRow(id)).state).toBe('ended');
    expect(await world.events('standing.ended')).toHaveLength(1);
  });

  it('that ended while the worker was down is ended by its first sweep', async () => {
    const { id, ends_at } = await world.standing();
    world.clock.advanceTo(new Date(new Date(ends_at).getTime() + 2 * day));
    await worker.tick();
    expect((await world.standingRow(id)).state).toBe('ended');
  });

  it('re-evaluates waiting approvals inside its scope and propagates errors', async () => {
    world.app.fakes.providers.gemini.script('reviewer.second', {
      output: { answer: 'agree', reason: 'It is the weekly note', words: [] },
    });
    const version = await world.draft();
    const asked = await world.agent.call('approval.request', world.post(version), { confirm: true });
    const { approval } = asked as unknown as { approval: { id: string } };
    expect(await world.row(approval.id)).toMatchObject({ state: 'pending' });
    const { id } = await world.standing();
    await worker.add('release.recheck', { org_id: world.org_id, standing_approval_id: id });
    expect(await worker.work()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'release.recheck', outcome: 'done' }),
        expect.objectContaining({ kind: 'release.second_reader', outcome: 'done' }),
      ]),
    );

    await worker.add('release.recheck', { org_id: world.org_id, standing_approval_id: id });
    await worker.add('standing.expire', { org_id: world.org_id, standing_approval_id: id });
    const { app: db } = worker.worker.services;
    const origTx = db.transaction.bind(db);
    db.transaction = (() => Promise.reject(new Error('db down'))) as typeof db.transaction;
    try {
      const ends = await worker.work();
      expect(ends.filter(({ kind }) => kind === 'release.recheck').map(({ outcome }) => outcome)).toEqual([
        'tried_again',
      ]);
      expect(ends.filter(({ kind }) => kind === 'standing.expire').map(({ outcome }) => outcome)).toContain(
        'failed',
      );
    } finally {
      db.transaction = origTx;
    }
  });
});

describe('the second reader', () => {
  const asks = async (standingId: string) => {
    const version = await world.draft();
    await world.agent.call('approval.request', world.post(version), { confirm: true });
    const reads = () =>
      worker.add('release.second_reader', {
        org_id: world.org_id,
        draft_version_id: version.id,
        standing_approval_id: standingId,
      });
    return { version, reads };
  };

  it('lets the item go when it agrees, once, and its cost counts against the standing approval', async () => {
    const { gemini } = world.app.fakes.providers;
    gemini.script('reviewer.second', {
      output: { answer: 'agree', reason: 'It is the weekly note', words: [] },
    });
    const { id } = await world.standing();
    const { version, reads } = await asks(id);
    expect(world.did).toEqual([]);
    await reads();
    expect((await worker.work())[0]).toMatchObject({ kind: 'release.second_reader', outcome: 'done' });
    expect(world.did).toHaveLength(1);
    const [asked] = gemini.asked('reviewer.second');
    const text = JSON.stringify(asked?.messages);
    expect(text).toContain(version.text);
    expect(text).toContain('for Codonic Editor');
    expect(Number((await world.standingRow(id)).spent_part_micros)).toBeGreaterThan(0);

    await reads();
    expect((await worker.work())[0]).toMatchObject({ outcome: 'done' });
    expect(world.did).toHaveLength(1);
    expect(gemini.asked('reviewer.second')).toHaveLength(1);
  });

  it('says in the log and in the audit why a released item did not run', async () => {
    world.app.fakes.providers.gemini.script('reviewer.second', {
      output: { answer: 'agree', reason: 'It is the weekly note', words: [] },
    });
    const { version, reads } = await asks((await world.standing()).id);
    await worker.pool.query(
      `update approvals set payload = payload || '{"added": "later"}' where draft_version_id = $1`,
      [version.id],
    );
    await reads();
    expect((await worker.work())[0]).toMatchObject({ kind: 'release.second_reader', outcome: 'done' });
    expect(world.did).toEqual([]);
    // The agreement made the approved row, with the payload that was changed.
    const { rows } = await worker.pool.query(
      "select id, operation from approvals where draft_version_id = $1 and state = 'void'",
      [version.id],
    );
    expect(rows).toHaveLength(1);
    const [{ id, operation }] = rows;
    expect(logged).toContainEqual([
      expect.objectContaining({ approval_id: id, reason: 'state' }),
      'A released item did not run',
    ]);
    expect((await world.app.audit(operation)).at(-1)).toMatchObject({ outcome: 'refused', record_id: id });
  });

  it('sends nothing when it disagrees or cannot run, and never asks the writer’s own provider', async () => {
    const { anthropic, gemini } = world.app.fakes.providers;
    const { id } = await world.standing();
    gemini.script('reviewer.second', {
      output: { answer: 'disagree', reason: 'It promises a date', words: ['note'] },
    });
    await (await asks(id)).reads();
    await worker.work();
    gemini.setKeyAccepted(false);
    const { reads } = await asks(id);
    await reads();
    // It is tried again in 5 minutes, by a job of its own.
    expect((await worker.work())[0]).toMatchObject({ kind: 'release.second_reader', outcome: 'done' });
    expect((await worker.queued('release.second_reader')).map(({ run_at }) => run_at)).toEqual([
      new Date(world.clock.now().getTime() + 5 * minute),
    ]);
    expect(world.did).toEqual([]);
    expect(anthropic.asked('reviewer.second')).toEqual([]);
  });
});

describe('a reading that does not come to an end', () => {
  const waits = async (more: Record<string, unknown> = {}, draft: object = {}) => {
    const { id } = await world.standing(more);
    const version = await world.draft(draft);
    const answer = await world.agent.call('approval.request', world.post(version), { confirm: true });
    const { approval } = answer as unknown as { approval: { id: string } };
    const payload = { org_id: world.org_id, draft_version_id: version.id, standing_approval_id: id };
    return { standingId: id, version, approvalId: approval.id, payload };
  };
  const agrees = () =>
    world.app.fakes.providers.gemini.script('reviewer.second', {
      output: { answer: 'agree', reason: 'It is the weekly note', words: [] },
    });

  it('that uses up the budget makes an ordinary request of its item, which a person is told of', async () => {
    agrees();
    const { standingId, approvalId, payload } = await waits({ budget_cents: 1 });
    await worker.pool.query('update standing_approvals set spent_part_micros = 9999 where id = $1', [
      standingId,
    ]);
    await worker.add('release.second_reader', payload);
    expect((await worker.work())[0]).toMatchObject({ outcome: 'done' });
    expect(await world.standingRow(standingId)).toMatchObject({ state: 'paused', trip: 'budget' });
    expect(await world.row(approvalId)).toMatchObject({
      state: 'pending',
      waits_because: 'standing_paused',
      second_reader: 'agreed',
    });
    expect(await world.events('approval.requested')).toHaveLength(1);
    expect(world.did).toEqual([]);
  });

  it('because the answered mail is not there, is tried again and then given to a person', async () => {
    const connection = await world.build.row('connections', {
      org_id: world.org_id,
      provider: 'gmail',
      kind: 'mail',
      credential_kind: 'oauth',
      state: 'healthy',
      connected_at: world.build.at(),
    });
    const mailbox = await world.build.row('mailboxes', {
      org_id: world.org_id,
      connection_id: connection.id,
      owner_member_id: people.dana.membershipId,
      address: 'dana@mail.codonic.dev',
      domain: 'mail.codonic.dev',
      state: 'sending',
    });
    const audience = await world.build.row('audiences', {
      org_id: world.org_id,
      product_id: world.product.id,
      name: 'Tool makers',
      state: 'confirmed',
      confirmed_at: world.build.at(),
    });
    const campaign = await world.build.row('campaigns', {
      org_id: world.org_id,
      product_id: world.product.id,
      audience_id: audience.id,
      name: 'Spring',
      state: 'active',
    });
    const lead = await world.build.row('leads', {
      org_id: world.org_id,
      product_id: world.product.id,
      campaign_id: campaign.id,
      audience_id: audience.id,
      kind: 'buyer',
      name: 'A company',
      source: 'run',
    });
    const thread = await world.build.row('mail_threads', {
      org_id: world.org_id,
      mailbox_id: mailbox.id,
      lead_id: lead.id,
      gmail_thread_id: 'thread',
    });
    await world.build.row('mail_messages', {
      org_id: world.org_id,
      thread_id: thread.id,
      gmail_message_id: 'message',
      direction: 'inbound',
      happened_at: world.build.at(),
    });
    const { approvalId, payload, version } = await waits({}, { mail_thread_id: thread.id });
    await worker.add('release.second_reader', payload);
    expect((await worker.work())[0]).toMatchObject({ outcome: 'done' });
    expect((await world.app.find('drafts', version.draft_id))?.second_reader_retry_at).toEqual(
      new Date(world.clock.now().getTime() + 5 * minute),
    );
    expect(await world.events('approval.requested')).toHaveLength(0);
    for (let tries = 0; tries < 13; tries += 1) {
      world.clock.advance(5 * minute);
      await worker.tick();
    }
    expect(await world.row(approvalId)).toMatchObject({
      state: 'pending',
      second_reader: 'not_run',
      second_reader_reason: expect.any(String),
    });
    expect(await world.events('approval.requested')).toHaveLength(1);
    expect(await worker.queued('release.second_reader')).toEqual([]);
    const { rows } = await worker.pool.query('select queue_group from tasks where record_id = $1', [
      version.draft_id,
    ]);
    expect(rows).toEqual([{ queue_group: 'unblock' }]);
  });

  it('because its job was lost, is taken up by the sweep', async () => {
    agrees();
    await waits();
    // Nothing is in the queue: the test server keeps its jobs to itself.
    world.clock.advance(4 * minute);
    await worker.tick();
    expect(world.did).toEqual([]);
    world.clock.advance(minute);
    await worker.tick();
    expect(world.did).toHaveLength(1);
  });

  it('because its job failed for good, is given to a person', async () => {
    const { payload, approvalId } = await waits();
    await worker.pool.query('update standing_approvals set scope = $1 where id = $2', [
      '{}',
      payload.standing_approval_id,
    ]);
    await worker.add('release.second_reader', payload);
    const outcomes: string[] = [];
    for (let tries = 0; tries < 12 && !outcomes.includes('failed'); tries += 1) {
      const ends = await worker.work();
      outcomes.push(...ends.filter(({ kind }) => kind === 'release.second_reader').map((end) => end.outcome));
      world.clock.advance(day);
    }
    expect(outcomes.at(-1)).toBe('failed');
    expect(await world.events('approval.requested')).toHaveLength(1);
    expect((await world.row(approvalId)).second_reader_reason).not.toBeNull();
  });

  it('skips reading and settles pending rows when the standing approval is no longer active', async () => {
    agrees();
    const { standingId, approvalId, version, payload } = await waits();
    await worker.pool.query(
      "update standing_approvals set state = 'paused', paused_at = $2, pause_reason = 'Paused for test' where id = $1",
      [standingId, world.clock.now()],
    );
    await worker.add('release.second_reader', payload);
    expect((await worker.work())[0]).toMatchObject({ kind: 'release.second_reader', outcome: 'done' });
    expect(world.app.fakes.providers.gemini.asked('reviewer.second')).toEqual([]);
    expect((await world.app.find('drafts', version.draft_id))?.second_reader_since).toBeNull();
    expect(await worker.queued('release.second_reader')).toEqual([]);
    expect(await world.row(approvalId)).toMatchObject({
      state: 'pending',
      second_reader: 'not_run',
      second_reader_reason: 'The standing approval is no longer active.',
    });
  });

  it('pauses and settles without daily retry when standing approval budget is already spent', async () => {
    agrees();
    const { standingId, approvalId, version, payload } = await waits({ budget_cents: 1 });
    await worker.pool.query('update standing_approvals set spent_cents = 1 where id = $1', [standingId]);
    await worker.add('release.second_reader', payload);
    expect((await worker.work())[0]).toMatchObject({ kind: 'release.second_reader', outcome: 'done' });
    expect(world.app.fakes.providers.gemini.asked('reviewer.second')).toEqual([]);
    expect(await world.standingRow(standingId)).toMatchObject({ state: 'paused', trip: 'budget' });
    expect((await world.app.find('drafts', version.draft_id))?.second_reader_since).toBeNull();
    expect(await worker.queued('release.second_reader')).toEqual([]);
    expect(await world.row(approvalId)).toMatchObject({
      state: 'pending',
      second_reader: 'not_run',
      second_reader_reason: 'The standing approval budget is spent.',
    });
  });

  it('gives up without tripping or daily retry when the per-reading ceiling ($0.03) is reached', async () => {
    agrees();
    const { standingId, approvalId, version, payload } = await waits();
    const callId = world.app.main.api.ids.next();
    await worker.pool.query(
      `insert into model_calls (id, org_id, task, provider, model, attempt, cost_micros, outcome, created_at)
       values ($1, $2, 'reviewer.second', 'gemini', 'gemini-test', 1, 30000, 'ok', $3)`,
      [callId, world.org_id, world.clock.now()],
    );
    await worker.pool.query('update approvals set second_reader_call_id = $1 where id = $2', [
      callId,
      approvalId,
    ]);
    await worker.add('release.second_reader', payload);
    expect((await worker.work())[0]).toMatchObject({ kind: 'release.second_reader', outcome: 'done' });
    expect(world.app.fakes.providers.gemini.asked('reviewer.second')).toEqual([]);
    expect((await world.standingRow(standingId)).state).toBe('active');
    expect((await world.app.find('drafts', version.draft_id))?.second_reader_since).toBeNull();
    expect(await worker.queued('release.second_reader')).toEqual([]);
    expect(await world.row(approvalId)).toMatchObject({
      state: 'pending',
      second_reader: 'not_run',
      second_reader_reason: 'The second reader budget ceiling ($0.03) was reached.',
    });
  });
});

describe('a decision that nobody answered', () => {
  const proposed = () =>
    world.build.row('audiences', {
      org_id: world.org_id,
      product_id: world.product.id,
      name: 'Android developers',
      state: 'proposed',
      answer_by: new Date(world.clock.now().getTime() + 24 * hour),
      default_action: 'accept',
    });
  const defaultedAt = async (id: string) => (await world.app.find('audiences', id))?.defaulted_at ?? null;

  it('waits until its time, and then the platform takes its own option, once', async () => {
    const { id } = await proposed();
    world.clock.advance(23 * hour);
    await worker.tick();
    expect(await defaultedAt(id)).toBeNull();
    world.clock.advance(hour);
    const ends = await worker.tick();
    expect(ends.filter(({ kind }) => kind === 'decision.default')).toMatchObject([{ outcome: 'done' }]);
    expect(await defaultedAt(id)).toEqual(world.clock.now());
    world.clock.advance(minute);
    const more = await worker.tick();
    expect(more.filter(({ kind }) => kind === 'decision.default')).toEqual([]);
    expect(await world.events('decision.defaulted')).toHaveLength(1);
  });

  it('is not taken while the agents are paused, and is at the first sweep after', async () => {
    const { id } = await proposed();
    await world.change('org_settings', { agents_paused: true, agents_paused_at: world.clock.now() });
    world.clock.advance(25 * hour);
    await worker.tick();
    expect(await defaultedAt(id)).toBeNull();
    await world.change('org_settings', { agents_paused: false, agents_paused_at: null });
    world.clock.advance(minute);
    await worker.tick();
    expect(await defaultedAt(id)).toEqual(world.clock.now());
  });
});

describe('an event', () => {
  const inOrg = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) => {
    const { app: database, clock, ids, jobs } = worker.worker.services;
    const about = { jobKind: 'sweep.timers', orgId: world.org_id, clock, ids, jobs } as const;
    return database.transaction({ kind: 'job', app: 'app', orgId: world.org_id }, (trx) =>
      work(jobCall({ ...about, trx })),
    );
  };
  const tell = () =>
    inOrg((call) => call.emit({ name: 'pause.ended', record: { kind: 'org_settings', id: world.org_id } }));

  it('is handed on by the job that its transaction queued', async () => {
    const number = await tell();
    expect(await worker.queued('event.dispatch')).toHaveLength(1);
    world.clock.advance(2000);
    expect(await worker.worker.monitor.numbers()).toMatchObject({ dispatcher_lag_ms: 2000 });
    await worker.work();
    const event = (await world.app.events()).find((entry) => entry.number === number);
    expect(event?.published_at).toEqual(world.clock.now());
    expect(await worker.worker.monitor.numbers()).toMatchObject({ dispatcher_lag_ms: 0, sweep_age_ms: 2000 });
  });

  it('goes to a webhook as a job, which queues its own next try until it arrives', async () => {
    const { secrets } = worker.worker.services.ports;
    const { id: secret_id } = await inOrg((call) => makeSigningSecret(call, secrets, null));
    const { id } = await world.build.row('webhooks', {
      org_id: world.org_id,
      url: 'https://hooks.example/in',
      events: ['pause.*'],
      secret_id,
    });
    worker.address.answers(500);
    const number = await tell();
    await worker.work();
    expect(worker.address.posted).toHaveLength(1);
    const [next] = await worker.queued('webhook.deliver');
    expect(next).toMatchObject({ payload: { org_id: world.org_id, webhook_id: id, event_number: number } });
    worker.address.answers(204);
    world.clock.advanceTo(next?.run_at ?? world.clock.now());
    await worker.work();
    expect(worker.address.posted).toHaveLength(2);
    expect((await world.app.find('webhooks', id))?.last_ok_at).toEqual(world.clock.now());
    expect(await worker.queued('webhook.deliver')).toEqual([]);
  });
});
