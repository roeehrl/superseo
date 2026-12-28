/** Tests for all 41 added worker metrics, the data-network metrics bind, and trialVariables config. */
import type { AddressInfo } from 'node:net';
import type { NetworkInterfaceInfo } from 'node:os';
import { ConfigError, silentLog } from '@superseo/api';
import { busOf, channels } from '@superseo/api/hub';
import { codonic, createTestApp, type TestApp, testEnvironment } from '@superseo/api/testing';
import { createFakeFiles } from '@superseo/testing/fakes/files';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { all as declaredMetrics } from '../../../infra/metrics/numbers.ts';
import { readWorkerConfig } from '../src/config.ts';
import { matchInterfaceForPeer, resolveMetricsBind } from '../src/health/bind.ts';
import { createCommsTracker } from '../src/health/comms.ts';
import {
  createFileStoreCounter,
  instrumentWorkerFileStore,
  securityEventKinds,
} from '../src/health/external.ts';
import { createMonitor, renderNumbers } from '../src/health/monitor.ts';
import { createHealthServer, createMetricsServer } from '../src/health/server.ts';
import { listenMailReports, trackExpoPush, trackMailer, trackPushService } from '../src/notifier/index.ts';
import { createTestWorker, type TestWorker, workerEnvironment } from '../src/testing.ts';

let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});

const parseSamples = (text: string, metricName: string): { labels: string; value: number }[] => {
  const prefix = `superseo_worker_${metricName}`;
  const found: { labels: string; value: number }[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith(prefix)) continue;
    const rest = line.slice(prefix.length);
    if (rest.startsWith(' ')) {
      found.push({ labels: '', value: Number(rest.trim()) });
    } else if (rest.startsWith('{')) {
      const end = rest.indexOf('} ');
      if (end > 0) found.push({ labels: rest.slice(0, end + 1), value: Number(rest.slice(end + 2)) });
    }
  }
  return found;
};

describe('worker config: METRICS_BIND and trialVariables', () => {
  const { ROUTE_TABLE: _, ...main } = testEnvironment('main');
  const whole = workerEnvironment(main);
  const read = (path: string) => `the text of ${path}`;

  it('accepts empty or missing trial and metrics-bind settings when trials are off', () => {
    const off = readWorkerConfig(
      { ...whole, METRICS_BIND: '', TRIALS_ENGINE: 'off', TRIALS_CONTAINER: '', TRIAL_KEYS_FILE: '' },
      read,
    );
    expect(off.metricsBind).toBeUndefined();
    expect(off.trials).toEqual({ engine: 'off', container: null, keys: null });

    const withEmptySecretFile = readWorkerConfig(
      { ...whole, TRIALS_ENGINE: 'off', TRIAL_KEYS_FILE: '/run/secrets/trial_keys' },
      (path) => (path === '/run/secrets/trial_keys' ? '' : read(path)),
    );
    expect(withEmptySecretFile.trials).toEqual({ engine: 'off', container: null, keys: null });

    const withMissingSecretFile = readWorkerConfig(
      { ...whole, TRIALS_ENGINE: 'off', TRIAL_KEYS_FILE: '/run/secrets/trial_keys' },
      (path) => {
        if (path === '/run/secrets/trial_keys') throw new Error('ENOENT');
        return read(path);
      },
    );
    expect(withMissingSecretFile.trials).toEqual({ engine: 'off', container: null, keys: null });
  });

  it('accepts valid METRICS_BIND and requires TRIAL_KEYS_FILE when trials are enabled', () => {
    expect(readWorkerConfig({ ...whole, METRICS_BIND: 'auto' }, read).metricsBind).toBeUndefined();
    expect(readWorkerConfig({ ...whole, METRICS_BIND: '10.0.0.5' }, read).metricsBind).toBe('10.0.0.5');

    const on = readWorkerConfig(
      {
        ...whole,
        TRIALS_ENGINE: 'tcp://trials:2375',
        TRIALS_CONTAINER: 'worker-1',
        TRIAL_KEYS_FILE: '/run/secrets/trial_keys',
      },
      (path) => (path === '/run/secrets/trial_keys' ? '{"anthropic":"k"}' : read(path)),
    );
    expect(on.trials).toEqual({
      engine: 'tcp://trials:2375',
      container: 'worker-1',
      keys: '{"anthropic":"k"}',
    });

    const problems = (env: Record<string, string>, readFile = read) => {
      try {
        readWorkerConfig(env, readFile);
        return '';
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        return (error as Error).message;
      }
    };
    expect(problems({ ...whole, METRICS_BIND: 'not-an-ip' })).toContain('METRICS_BIND');
    expect(problems({ ...whole, TRIALS_ENGINE: 'tcp://trials:2375' })).toContain('TRIAL_KEYS_FILE');
    expect(
      problems(
        { ...whole, TRIALS_ENGINE: 'tcp://trials:2375', TRIAL_KEYS_FILE: '/run/secrets/trial_keys' },
        (path) => (path === '/run/secrets/trial_keys' ? ' ' : read(path)),
      ),
    ).toContain('is empty');
  });
});

describe('worker metrics bind resolution', () => {
  const dockerInterfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
    lo: [
      {
        address: '127.0.0.1',
        netmask: '255.0.0.0',
        family: 'IPv4',
        mac: '',
        internal: true,
        cidr: '127.0.0.1/8',
      },
    ],
    eth0: [
      {
        address: '172.18.0.9',
        netmask: '255.255.0.0',
        family: 'IPv4',
        mac: '',
        internal: false,
        cidr: '172.18.0.9/16',
      },
    ],
    eth1: [
      {
        address: '172.19.0.4',
        netmask: '255.255.0.0',
        family: 'IPv4',
        mac: '',
        internal: false,
        cidr: '172.19.0.4/16',
      },
    ],
    eth2: [
      {
        address: '172.20.0.3',
        netmask: '255.255.0.0',
        family: 'IPv4',
        mac: '',
        internal: false,
        cidr: '172.20.0.3/16',
      },
    ],
  };

  it('matches the local interface on the database peer subnet and excludes out/search networks', async () => {
    expect(matchInterfaceForPeer('172.18.0.2', dockerInterfaces)).toBe('172.18.0.9');
    const resolved = await resolveMetricsBind({
      databaseUrl: 'postgres://superseo_worker:pw@postgres:5432/superseo',
      lookup: async () => ({ address: '172.18.0.2', family: 4 }),
      interfaces: () => dockerInterfaces,
    });
    expect(resolved).toEqual({ host: '172.18.0.9', sharedWithHealth: false, fallbackReason: null });
  });

  it('shares loopback health listener on local dev, honours explicit bind, and fails closed on DNS error', async () => {
    expect(await resolveMetricsBind({ databaseUrl: 'postgres://u:p@127.0.0.1:5432/superseo' })).toEqual({
      host: '127.0.0.1',
      sharedWithHealth: true,
      fallbackReason: null,
    });

    expect(
      await resolveMetricsBind({
        configured: '172.18.0.9',
        databaseUrl: 'postgres://u:p@postgres:5432/superseo',
      }),
    ).toEqual({ host: '172.18.0.9', sharedWithHealth: false, fallbackReason: null });

    expect(
      await resolveMetricsBind({
        databaseUrl: 'postgres://u:p@postgres:5432/superseo',
        lookup: async () => {
          throw new Error('EAI_AGAIN');
        },
        interfaces: () => dockerInterfaces,
      }),
    ).toEqual({ host: '127.0.0.1', sharedWithHealth: true, fallbackReason: 'database_dns_failed' });
  });

  it('separates /metrics from health routes when dedicated metrics server is used', async () => {
    const health = createHealthServer({
      monitor: worker.worker.monitor,
      clock: app.clock,
      log: silentLog,
      release: '1.0.0',
      working: () => true,
      includeMetrics: false,
    });
    const metrics = createMetricsServer({
      monitor: worker.worker.monitor,
      clock: app.clock,
      log: silentLog,
      release: '1.0.0',
    });
    await Promise.all([
      new Promise<void>((done) => health.listen(0, '127.0.0.1', done)),
      new Promise<void>((done) => metrics.listen(0, '127.0.0.1', done)),
    ]);
    try {
      const hPort = (health.address() as AddressInfo).port;
      const mPort = (metrics.address() as AddressInfo).port;
      expect((await fetch(`http://127.0.0.1:${hPort}/readyz`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${hPort}/metrics`)).status).toBe(404);
      expect((await fetch(`http://127.0.0.1:${mPort}/readyz`)).status).toBe(404);
      expect((await fetch(`http://127.0.0.1:${mPort}/metrics`, { method: 'POST' })).status).toBe(405);
      const body = await (await fetch(`http://127.0.0.1:${mPort}/metrics`)).text();
      expect(body).toContain('# TYPE superseo_worker_file_store_requests_total counter');
    } finally {
      await Promise.all([
        new Promise((done) => health.close(done)),
        new Promise((done) => metrics.close(done)),
      ]);
    }
  });
});

describe('worker Prometheus metrics coverage and accuracy', () => {
  it('emits every always-present worker metric with proper zero initialization', async () => {
    await worker.tick();
    const text = renderNumbers(await worker.worker.monitor.numbers(), app.clock.now(), '2.0.0');
    const alwaysWorker = declaredMetrics.filter((entry) => entry.program === 'worker' && entry.always);
    for (const metric of alwaysWorker) {
      expect(text, `missing ${metric.name}`).toContain(`# TYPE ${metric.name} ${metric.type}`);
      expect(
        parseSamples(text, metric.name.slice('superseo_worker_'.length)).length,
        `no series for ${metric.name}`,
      ).toBeGreaterThan(0);
    }
    expect(parseSamples(text, 'platform_mail_day').map((s) => s.labels)).toEqual([
      '{outcome="sent"}',
      '{outcome="bounced"}',
      '{outcome="complained"}',
    ]);
    expect(parseSamples(text, 'push_failing_seconds').map((s) => s.labels)).toEqual([
      '{service="expo"}',
      '{service="web"}',
    ]);
    expect(parseSamples(text, 'security_events_last_hour')).toHaveLength(securityEventKinds.length);
    expect(parseSamples(text, 'file_store_requests_total')).toEqual([
      { labels: '{outcome="ok"}', value: 0 },
      { labels: '{outcome="failed"}', value: 0 },
    ]);
  });

  it('tracks comms streaks, hard switches, and file store counters accurately', async () => {
    const comms = createCommsTracker();
    const base = app.clock.now();
    comms.recordMailSent('msg-1', new Date(base.getTime() - 120_000));
    comms.recordMailAttempt(false, new Date(base.getTime() - 90_000));
    comms.recordPushAttempt('expo', false, new Date(base.getTime() - 60_000));
    comms.recordPushAttempt('web', true, base);
    comms.recordPushTokenRefused(2, new Date(base.getTime() - 30_000));

    const fileStore = createFileStoreCounter();
    const fake = createFakeFiles({ clock: app.clock, bucket: 'files' });
    const wrapped = instrumentWorkerFileStore(fake.files, fileStore);
    await wrapped.put({ key: 'ok.txt', body: Buffer.from('hi'), content_type: 'text/plain' });
    await wrapped.get('ok.txt');
    const failing = instrumentWorkerFileStore(
      {
        ...fake.files,
        get: async (_key: string) => {
          throw new Error('boom');
        },
      },
      fileStore,
    );
    await expect(failing.get('missing.txt')).rejects.toThrow('boom');

    const monitor = createMonitor({
      pool: worker.pool,
      app: app.database.api,
      admin: app.database.admin,
      system: app.database.system,
      redis: app.main.api.redis,
      clock: app.clock,
      queue: worker.worker.services.queue,
      dispatcher: worker.worker.services.dispatcher,
      kinds: [],
      hard: { outbound: false, agents: true, mcp: false },
      comms,
      fileStore,
    });
    const text = renderNumbers(await monitor.numbers(), base, '2.0.0');
    expect(parseSamples(text, 'platform_mail_unreported_seconds')).toEqual([{ labels: '', value: 120 }]);
    expect(parseSamples(text, 'platform_mail_failing_seconds')).toEqual([{ labels: '', value: 90 }]);
    expect(parseSamples(text, 'push_failing_seconds')).toEqual([
      { labels: '{service="expo"}', value: 60 },
      { labels: '{service="web"}', value: 0 },
    ]);
    expect(parseSamples(text, 'push_tokens_refused_day')).toEqual([{ labels: '', value: 2 }]);
    expect(parseSamples(text, 'switches_on')).toEqual([
      { labels: '{switch="MCP"}', value: 1 },
      { labels: '{switch="OUTBOUND"}', value: 1 },
    ]);
    expect(parseSamples(text, 'file_store_requests_total')).toEqual([
      { labels: '{outcome="ok"}', value: 2 },
      { labels: '{outcome="failed"}', value: 1 },
    ]);

    comms.recordMailReported('msg-1');
    comms.recordMailAttempt(true, base);
    const after = renderNumbers(await monitor.numbers(), base, '2.0.0');
    expect(parseSamples(after, 'platform_mail_unreported_seconds')).toEqual([{ labels: '', value: 0 }]);
    expect(parseSamples(after, 'platform_mail_failing_seconds')).toEqual([{ labels: '', value: 0 }]);
  });

  it('records mail and push outcomes through notifier wrappers and Redis mail report events', async () => {
    const comms = createCommsTracker();
    const base = app.clock.now();
    const clock = { now: () => base };
    const mailInput = {
      kind: 'notice' as const,
      to: 'dana@codonic.dev',
      subject: 'Hi',
      text: 'Hi',
      html: '<p>Hi</p>',
      key: 'k',
    };
    const failingMailer = trackMailer({ send: async () => Promise.reject(new Error('down')) }, clock, comms);
    await expect(failingMailer.send(mailInput)).rejects.toThrow('down');
    expect(comms.snapshot(new Date(base.getTime() + 5_000)).mail_failing_ms).toBe(5_000);

    const okMailer = trackMailer({ send: async () => ({ message_id: 'msg-tracked' }) }, clock, comms);
    expect(await okMailer.send(mailInput)).toEqual({ message_id: 'msg-tracked' });
    const afterSend = comms.snapshot(new Date(base.getTime() + 10_000));
    expect(afterSend.mail_failing_ms).toBe(0);
    expect(afterSend.mail_unreported_ms).toBe(10_000);

    const stop = await listenMailReports(app.main.api.redis, comms);
    try {
      await busOf(app.main.api.redis).publish(channels.mailReported(), 'msg-tracked');
      await vi.waitFor(() =>
        expect(comms.snapshot(new Date(base.getTime() + 10_000)).mail_unreported_ms).toBe(0),
      );
    } finally {
      stop();
    }
    expect(comms.snapshot(new Date(base.getTime() + 10_000)).mail_unreported_ms).toBe(0);

    const device = { id: 'd1', kind: 'ios' as const, push_address: 'tok', web_push_keys: null };
    const message = {
      title: 'T',
      body: 'B',
      url: 'https://app.example',
      notification_id: null,
      event: null,
      tag: 't',
      urgent: false,
      lasts_seconds: 60,
      category: null,
    };
    const expo = trackExpoPush(
      {
        send: async () => [{ state: 'later', why: '503' }],
        receipts: async () => new Map([['t1', 'delivered']]),
      },
      clock,
      comms,
    );
    await expo.send([device], message);
    expect(comms.snapshot(new Date(base.getTime() + 7_000)).push_failing_ms.expo).toBe(7_000);
    await expo.receipts(['t1']);
    expect(comms.snapshot(new Date(base.getTime() + 7_000)).push_failing_ms.expo).toBe(0);

    const web = trackPushService('web', { send: async () => [{ state: 'refused' }] }, clock, comms);
    await web.send([{ ...device, kind: 'web' }], message);
    expect(comms.snapshot(new Date(base.getTime() + 7_000)).push_failing_ms.web).toBe(0);
  });

  it('computes DB-backed autonomy, browser, model, and external metrics without leaking text', async () => {
    const now = app.clock.now();
    const tenMinAgo = new Date(now.getTime() - 10 * 60_000);
    const thirtySecAgo = new Date(now.getTime() - 30_000);
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .insertInto('ai_providers')
        .values({ key: 'anthropic', name: 'Anthropic', is_enabled: true, day_budget_micros: 1000 })
        .onConflict((c) => c.column('key').doUpdateSet({ is_enabled: true, day_budget_micros: 1000 }))
        .execute();
      await trx
        .insertInto('model_calls')
        .values([
          ...Array.from({ length: 5 }, (_, idx) => ({
            org_id: codonic.id,
            task: 'writer.draft',
            provider: 'anthropic',
            model: 'claude-test',
            attempt: 1,
            cost_micros: 50,
            outcome: 'overloaded',
            created_at: new Date(thirtySecAgo.getTime() + idx * 1000),
          })),
          {
            org_id: null,
            task: 'writer.draft',
            provider: 'anthropic',
            model: 'claude-test',
            attempt: 1,
            cost_micros: 250,
            outcome: 'ok',
            created_at: new Date(now.getTime() - 5_000),
          },
          {
            org_id: codonic.id,
            task: 'writer.draft',
            provider: 'anthropic',
            model: 'claude-test',
            attempt: 1,
            cost_micros: 100,
            outcome: 'ok',
            is_shadow: true,
            created_at: new Date(now.getTime() - 4_000),
          },
        ])
        .execute();
      await sql`
        insert into security_events (at, org_id, kind)
        values (${tenMinAgo}, ${codonic.id}, 'policy_refusal')`.execute(trx);
      await sql`
        insert into provider_notices (provider, kind, noticed_on, provider_ref)
        values ('brevo', 'hard_bounce', ${now.toISOString().slice(0, 10)}, 'inv-1:hard_bounce')`.execute(trx);
      await trx
        .insertInto('browser_sessions')
        .values([
          {
            org_id: codonic.id,
            kind: 'open_web',
            allow_list: ['https://example.com/path'],
            state: 'queued',
            waits_for: 'cloud_slot',
            queued_at: new Date(now.getTime() - 120_000),
          },
          {
            org_id: codonic.id,
            kind: 'open_web',
            allow_list: ['https://example.com/path'],
            state: 'stopped',
            place: 'cloud',
            end_reason: 'no_progress',
            challenge_count: 1,
            ended_at: new Date(now.getTime() - 60_000),
          },
        ])
        .execute();
      await trx
        .insertInto('feature_switches')
        .values({ key: 'read_only', is_on: true, reason: 'drill' })
        .execute();
      await trx
        .insertInto('runners')
        .values({
          org_id: codonic.id,
          label: 'mac-mini',
          state: 'enrolled',
          public_key: Buffer.alloc(32, 1),
          enrolled_at: tenMinAgo,
          offline_since: new Date(now.getTime() - 300_000),
        })
        .execute();
      await trx
        .insertInto('connections')
        .values({
          org_id: codonic.id,
          provider: 'dataforseo',
          kind: 'numbers',
          credential_kind: 'none',
          credential_place: 'none',
          state: 'lost',
          connected_at: tenMinAgo,
          quota: { used: 0.85 },
        })
        .execute();
      const product = await trx
        .insertInto('products')
        .values({ org_id: codonic.id, key: 'shipwise', name: 'Shipwise' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('metric_sources')
        .values([
          {
            org_id: codonic.id,
            product_id: product.id,
            source: 'console_screen',
            target: 'sc-domain:shipwise.dev',
            is_on: true,
            schedule: { every: 'day' },
            next_run_at: new Date(now.getTime() - 2 * 86_400_000),
          },
          {
            org_id: codonic.id,
            product_id: product.id,
            source: 'chrome_web_store',
            target: 'ext-1',
            is_on: true,
            expires_after_days: 30,
            last_ok_at: new Date(now.getTime() - 3 * 86_400_000),
          },
        ])
        .execute();
    });

    const text = renderNumbers(await worker.worker.monitor.numbers(), now, '2.0.0');
    expect(
      parseSamples(text, 'model_calls_10m').find((s) => s.labels === '{provider="anthropic",outcome="ok"}')
        ?.value,
    ).toBe(1);
    expect(
      parseSamples(text, 'model_calls_10m').find(
        (s) => s.labels === '{provider="anthropic",outcome="failed"}',
      )?.value,
    ).toBe(5);
    expect(
      parseSamples(text, 'model_pairs_down').find((s) => s.labels === '{provider="anthropic"}')?.value,
    ).toBe(1);
    expect(
      parseSamples(text, 'platform_budget_used_ratio').find((s) => s.labels === '{provider="anthropic"}')
        ?.value,
    ).toBe(0.25);
    expect(parseSamples(text, 'model_cost_last_hour_micros')).toEqual([{ labels: '', value: 600 }]);
    expect(parseSamples(text, 'model_cost_usual_hour_micros')).toEqual([]);
    expect(parseSamples(text, 'model_cost_month_micros')).toEqual([
      { labels: '{payer="organization",agent="none"}', value: 350 },
      { labels: '{payer="platform",agent="none"}', value: 250 },
    ]);
    expect(
      parseSamples(text, 'security_events_last_hour').find((s) => s.labels === '{kind="policy_refusal"}')
        ?.value,
    ).toBe(1);
    // Unmatched sign-in/invitation bounce with zero notice emails must not inflate `platform_mail_day{outcome="bounced"}`.
    expect(parseSamples(text, 'platform_mail_day').find((s) => s.labels === '{outcome="sent"}')?.value).toBe(
      0,
    );
    expect(
      parseSamples(text, 'platform_mail_day').find((s) => s.labels === '{outcome="bounced"}')?.value,
    ).toBe(0);
    expect(parseSamples(text, 'cloud_session_wait_seconds')).toEqual([{ labels: '', value: 120 }]);
    expect(parseSamples(text, 'browser_sessions_without_progress_last_hour')).toEqual([
      { labels: '', value: 1 },
    ]);
    expect(parseSamples(text, 'browser_sessions_day')).toEqual([
      { labels: '{site="example.com",place="cloud"}', value: 1 },
    ]);
    expect(parseSamples(text, 'browser_sessions_challenged_day')).toEqual([
      { labels: '{site="example.com",place="cloud"}', value: 1 },
    ]);
    expect(parseSamples(text, 'switches_on')).toEqual([
      { labels: '{switch="switch.set read_only"}', value: 1 },
    ]);
    expect(parseSamples(text, 'runner_offline_seconds')[0]?.value).toBe(300);
    expect(parseSamples(text, 'screen_only_days_missed')).toEqual([
      { labels: `{organization="${codonic.id}",source="console_screen"}`, value: 3 },
    ]);
    expect(parseSamples(text, 'connections')).toEqual([
      { labels: `{organization="${codonic.id}",provider="dataforseo",state="lost"}`, value: 1 },
    ]);
    expect(parseSamples(text, 'provider_quota_used_ratio')).toEqual([
      { labels: '{provider="dataforseo"}', value: 0.85 },
    ]);
    expect(parseSamples(text, 'forgetting_source_age_seconds')).toEqual([
      { labels: `{organization="${codonic.id}",source="chrome_web_store"}`, value: 3 * 86_400 },
    ]);
    expect(parseSamples(text, 'database_connections_most')[0]?.value).toBeGreaterThan(0);
    expect(parseSamples(text, 'database_connections')[0]?.value).toBeGreaterThan(0);
  });
});
