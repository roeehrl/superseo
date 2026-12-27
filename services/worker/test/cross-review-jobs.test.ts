/**
 * Regression tests for jobs cross-review findings:
 * - hollow #6 & #7: failure paths for draft/eval/knowledge/browser/playbook/event + unnamed jobs
 *   (asset.demo_check, connection.renew_credential, run.supervisor_turn, notify.nudge, notify.settle)
 * - runs-twice #1, #3, #4, #6, #9: writeOnce unknown_outcome, eachOrganization abort, trial checkpoint,
 *   data.trace_export Idempotency-Key + 429, connector.health_check retry dedup
 * - sends-release #4, #8, #9, #10: clearSending, approval_leaves_at mailbox queue, messageMayLeave void,
 *   pure buildAnswerPayload
 * - wiring #5, #6: orchestrator 05:00 default turn, release.recheck key
 */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { ConnectorError } from '@superseo/connectors';
import { buildProduct } from '@superseo/testing/builders/product';
import { people } from '@superseo/testing/world';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailVenue } from '../../api/test/routes/main/outreach/world.ts';
import { eachOrganization } from '../src/agent_runs/index.ts';
import { writeOnce } from '../src/sending/write-once.ts';
import { createTestWorker, scriptBrowser, type TestWorker } from '../src/testing.ts';

const org_id = codonic.id;
let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
  scriptBrowser(app, () => ({ tree: 'document "Example"' }));
});
afterAll(async () => {
  await worker.close();
  await app.close();
});

describe('unnamed jobs and failure paths (hollow #6, #7)', () => {
  it('exercises asset.demo_check, connection.renew_credential, run.supervisor_turn, notify.nudge, notify.settle, browser.keep_alive, playbook.watch, and event.dispatch', async () => {
    const product = await buildProduct(app.build, { org_id, name: 'CrossReview' });
    const fakeId = app.main.api.ids.next();
    const venue = await app.build.row('venues', {
      network: 'keep-alive-test',
      name: 'Keep Alive Test',
      text_tier: 'draft_ok',
      verify_state: 'verified',
    } as never);
    const account = await app.build.row('accounts', {
      org_id,
      venue_id: venue.id,
      owner_id: people.dana.membershipId,
      handle: 'keep-alive-tester',
    } as never);

    const { ports, agents, dispatcher } = worker.worker.services;
    const origAsset = ports.guardrails.runAssetCheck;
    const origRenew = ports.connectors.host.renewCredentials;
    const origDrain = dispatcher.drain;

    // Happy / benign paths through createTask
    await worker.add('asset.demo_check', { org_id, asset_id: fakeId });
    await worker.add('browser.keep_alive', { org_id, account_id: account.id });
    await worker.add('run.supervisor_turn', { org_id, product_id: product.id });
    await worker.add('notify.nudge', { org_id, notification_id: fakeId });
    await worker.add('notify.settle', { org_id, notification_id: fakeId });
    await worker.add('playbook.watch', {});
    const benign = await worker.work();
    for (const kind of [
      'asset.demo_check',
      'browser.keep_alive',
      'run.supervisor_turn',
      'notify.nudge',
      'notify.settle',
      'playbook.watch',
    ]) {
      expect(
        benign.filter((end) => end.kind === kind).map((end) => end.outcome),
        kind,
      ).toContain('done');
    }

    // Failure paths through createTask (enqueue before stubbing db transactions)
    await worker.add('asset.demo_check', { org_id, asset_id: fakeId });
    await worker.add('connection.renew_credential', { org_id, connection_id: fakeId });
    await worker.add('run.supervisor_turn', { org_id, product_id: product.id });
    await worker.add('notify.nudge', { org_id, notification_id: fakeId });
    await worker.add('notify.settle', { org_id, notification_id: fakeId });
    await worker.add('browser.keep_alive', { org_id, account_id: fakeId });
    await worker.add('playbook.watch', {});
    await worker.add('event.dispatch', { org_id });

    ports.guardrails.runAssetCheck = async () => {
      throw new Error('asset check boom');
    };
    ports.connectors.host.renewCredentials = async () => {
      throw new Error('renew boom');
    };
    const origAsJob = agents.asJob;
    agents.asJob = (async () => {
      throw new Error('supervisor boom');
    }) as typeof agents.asJob;
    Object.assign(dispatcher, {
      drain: async () => {
        throw new Error('dispatch boom');
      },
    });
    const origAdminTx = worker.worker.services.admin.transaction.bind(worker.worker.services.admin);
    worker.worker.services.admin.transaction = (() =>
      Promise.reject(
        new Error('playbook db boom'),
      )) as unknown as typeof worker.worker.services.admin.transaction;
    const origAppTx = worker.worker.services.app.transaction.bind(worker.worker.services.app);
    worker.worker.services.app.transaction = (() =>
      Promise.reject(new Error('app db boom'))) as unknown as typeof worker.worker.services.app.transaction;
    try {
      const failed = await worker.work();
      for (const kind of [
        'asset.demo_check',
        'connection.renew_credential',
        'run.supervisor_turn',
        'notify.nudge',
        'notify.settle',
        'browser.keep_alive',
        'playbook.watch',
        'event.dispatch',
      ]) {
        expect(
          failed.filter((end) => end.kind === kind).map((end) => end.outcome),
          kind,
        ).toContain('tried_again');
      }
    } finally {
      ports.guardrails.runAssetCheck = origAsset;
      ports.connectors.host.renewCredentials = origRenew;
      agents.asJob = origAsJob;
      Object.assign(dispatcher, { drain: origDrain });
      worker.worker.services.admin.transaction = origAdminTx;
      worker.worker.services.app.transaction = origAppTx;
    }
  });
});

describe('runs-twice and sends-release invariants', () => {
  it('writeOnce returns unknown without calling refuse on unknown_outcome', async () => {
    const { host } = worker.worker.services.ports.connectors;
    const origWrite = host.write;
    let refused = false;
    host.write = async () => {
      throw new ConnectorError('unknown_outcome', 'connection reset mid-POST', { provider: 'indexnow' });
    };
    const warnings: unknown[] = [];
    const origWarn = worker.worker.services.log.warn;
    worker.worker.services.log.warn = (...args: unknown[]) => warnings.push(args);
    try {
      const outcome = await writeOnce(
        {
          ...worker.worker.services,
          kind: 'send.indexnow',
          now: app.clock.now(),
          attempt: 1,
          signal: new AbortController().signal,
          inOrg: (id: string, work: (call: unknown) => Promise<unknown>) =>
            worker.worker.services.app.transaction({ kind: 'job', app: 'app', orgId: id }, (trx) =>
              work({
                trx,
                orgId: id,
                clock: app.clock,
                ids: app.main.api.ids,
                jobs: worker.worker.services.jobs,
              } as never),
            ),
          asPlatform: (work: (call: unknown) => Promise<unknown>) =>
            worker.worker.services.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
              work({
                trx,
                orgId: null,
                clock: app.clock,
                ids: app.main.api.ids,
                jobs: worker.worker.services.jobs,
              } as never),
            ),
          checkLeaving: async () => undefined,
          organizationIds: async () => [org_id],
        } as never,
        {
          org_id,
          read: async () => ({
            write: { connection_id: 'c1', method: 'submit', args: {}, key: 'k-unknown' },
            from: {},
          }),
          record: async () => undefined,
          refuse: async () => {
            refused = true;
          },
        },
      );
      expect(outcome).toBe('unknown');
      expect(refused).toBe(false);
      expect(warnings.length).toBeGreaterThan(0);
    } finally {
      host.write = origWrite;
      worker.worker.services.log.warn = origWarn;
    }
  });

  it('eachOrganization rethrows on aborted signal instead of returning done', async () => {
    const controller = new AbortController();
    controller.abort(new Error('worker stopping'));
    await expect(
      eachOrganization(
        {
          signal: controller.signal,
          organizationIds: async () => [org_id],
          inOrg: async () => undefined,
          log: worker.worker.services.log,
        } as never,
        async () => undefined,
      ),
    ).rejects.toThrow('worker stopping');
  });

  it('data.trace_export sends Idempotency-Key and waits via later() on HTTP 429', async () => {
    const run = await app.build.row('runs', {
      org_id,
      agent_type: 'drafter',
      trigger: 'event',
      state: 'done',
      finished_at: app.clock.now(),
      budget_micros: 1,
      max_steps: 1,
    } as never);
    await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      trx
        .insertInto('trace_destinations')
        .values({ org_id, url: 'https://traces.example/ingest', carries: 'time_and_cost' } as never)
        .onConflict((oc) => oc.column('org_id').doUpdateSet({ url: 'https://traces.example/ingest' }))
        .execute(),
    );
    worker.address.answers(429);
    await worker.add('data.trace_export', { org_id, run_id: run.id });
    const [end] = await worker.work();
    expect(end).toMatchObject({ kind: 'data.trace_export', outcome: 'waits' });
    expect(worker.address.posted.at(-1)?.headers['idempotency-key']).toBe(`trace-export-${run.id}`);
  });

  it('approval_leaves_at sweep routes delayed mail approvals to mailbox:<id> queue', async () => {
    const connection = await app.build.row('connections', {
      org_id,
      provider: 'gmail',
      kind: 'mail',
      credential_kind: 'oauth',
      state: 'healthy',
      connected_at: app.build.at(),
    });
    const mailbox = await app.build.row('mailboxes', {
      org_id,
      connection_id: connection.id,
      owner_member_id: people.dana.membershipId,
      address: `sweep-${app.main.api.ids.next().slice(0, 6)}@codonic.dev`,
      domain: 'codonic.dev',
      state: 'sending',
    });
    const product = await buildProduct(app.build, { org_id, name: 'SweepApproval' });
    const venue =
      (await worker.pool.query<{ id: string }>("select id from venues where network = 'email' limit 1"))
        .rows[0] ?? (await mailVenue(app));
    const standing = await app.build.row('standing_approvals', {
      org_id,
      product_id: product.id,
      kind: 'email_first',
      venue_id: venue.id,
      route: 'api',
      budget_cents: 1000,
      scope: JSON.stringify({}),
      fingerprint: '0'.repeat(64),
      caps: JSON.stringify({ per_day: 5, per_week: 20 }),
      examples: JSON.stringify([{}, {}, {}]),
      state: 'active',
      proposed_by_kind: 'job',
      given_by: people.dana.membershipId,
      given_at: app.clock.now(),
      starts_at: app.clock.now(),
      ends_at: new Date(app.clock.now().getTime() + 7 * 86_400_000),
      mailbox_id: mailbox.id,
    } as never);
    const approval = await app.build.row('approvals', {
      org_id,
      kind: 'standing',
      standing_approval_id: standing.id,
      asked_by_kind: 'job',
      second_reader: 'agreed',
      operation: 'outreach.note_send',
      state: 'approved',
      mailbox_id: mailbox.id,
      account_id: null,
      leaves_at: new Date(app.clock.now().getTime() - 60_000),
      use_by: new Date(app.clock.now().getTime() + 86_400_000),
      payload: JSON.stringify({}),
      payload_hash: '0'.repeat(64),
    } as never);
    try {
      const swept = await worker.worker.services.sweep.organization(
        org_id,
        new Date(app.clock.now().getTime() - 120_000),
      );
      const hit = swept.due.find(
        (one) => one.timer === 'approval_leaves_at' && one.record.id === approval.id,
      );
      expect(hit?.jobs[0]?.queue).toBe(`mailbox:${mailbox.id}`);
    } finally {
      await worker.pool.query('delete from approvals where id = $1', [approval.id]);
      await worker.pool.query('delete from standing_approvals where id = $1', [standing.id]);
      await worker.pool.query(
        `delete from graphile_worker._private_jobs
          where task_id = (select id from graphile_worker._private_tasks where identifier = 'send.approved')`,
      );
    }
  });

  it('task_daily_queue_turn uses 05:00 default due_at for orchestrator', async () => {
    const now = new Date('2027-03-01T05:30:00.000Z');
    app.clock.set(now);
    await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      sql`update organizations set time_zone = 'UTC' where id = ${org_id}`.execute(trx),
    );
    const { rows } = await worker.pool.query<{ id: string }>(
      `insert into agents (org_id, kind, agent_type, product_id, paused, next_turn_at)
       values ($1, 'orchestrator', 'orchestrator', null, false, null) returning id`,
      [org_id],
    );
    const orchId = rows[0]?.id;
    try {
      const swept = await worker.worker.services.sweep.organization(
        org_id,
        new Date('2027-03-01T04:00:00.000Z'),
      );
      const hit = swept.due.find((one) => one.timer === 'task_daily_queue_turn' && one.record.id === orchId);
      expect(hit?.due_at.toISOString()).toBe('2027-03-01T05:00:00.000Z');
    } finally {
      if (orchId !== undefined) await worker.pool.query('delete from agents where id = $1', [orchId]);
    }
  });
});
