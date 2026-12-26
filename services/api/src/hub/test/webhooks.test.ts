/** Webhooks: what is sent, how it is signed, and what happens when an address does not answer. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import type { PortCall } from '@superseo/api-contract/ports';
import { isPublicIp as isPublicAddress } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { createFakeWebhookAddress, type FakeWebhookAddress } from '@superseo/testing/fakes/webhook-address';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createSweep } from '../../domain/machines/sweep.ts';
import { silentLog } from '../../log.ts';
import { createDispatcher } from '../dispatcher.ts';
import { webhookAddressProblem } from '../webhooks/address.ts';
import { createDeliveries, type Deliveries, isWebhookEvent, webhookConsumer } from '../webhooks/deliver.ts';
import { nextTryAt, triesMost } from '../webhooks/schedule.ts';
import { makeSigningSecret, openSigningSecret } from '../webhooks/secret.ts';
import { createWebhookSender } from '../webhooks/send.ts';
import { isSigned, newSigningSecret, signedHeaders } from '../webhooks/sign.ts';
import { jobCall } from '../write.ts';
import { someId, tell } from './parts.ts';

let app: TestApp;
let address: FakeWebhookAddress;
let deliveries: Deliveries;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  // The webhooks of the test before want nothing any more.
  await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await trx.deleteFrom('webhook_deliveries').execute();
    await trx.deleteFrom('webhooks').execute();
  });
  address = createFakeWebhookAddress();
  deliveries = createDeliveries({
    database: app.database.api,
    redis: app.main.api.redis,
    clock: app.clock,
    ids: app.main.api.ids,
    jobs: app.fakes.ports.jobs,
    machines: app.fakes.ports.machines,
    secrets: app.fakes.ports.secrets,
    sender: address,
  });
  await dispatch();
});

const inOrg = <Result>(orgId: string, work: (call: PortCall<Trx>) => Promise<Result>) =>
  app.database.api.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
    work(
      jobCall({
        trx,
        jobKind: 'webhook.deliver',
        orgId,
        clock: app.clock,
        ids: app.main.api.ids,
        jobs: app.fakes.ports.jobs,
      }),
    ),
  );

async function webhook(events: string[], orgId: string = codonic.id) {
  const { id: secretId, secret } = await inOrg(orgId, (call) =>
    makeSigningSecret(call, app.fakes.ports.secrets, null),
  );
  const row = await app.build.row('webhooks', {
    org_id: orgId,
    url: 'https://hooks.example.com/superseo',
    events,
    secret_id: secretId,
    made_by: orgId === codonic.id ? people.omar.membershipId : people.ravi.membershipId,
  });
  return { id: row.id, secret, secretId };
}
const webhookNow = async (id: string) => {
  const row = await app.find('webhooks', id);
  if (row === null || row === undefined) throw new Error('The webhook is gone');
  return row;
};
const tries = (id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('webhook_deliveries')
      .select(['try', 'state', 'response_code', 'next_try_at', 'event_number', 'org_id'])
      .where('webhook_id', '=', id)
      .orderBy('at')
      .orderBy('try')
      .execute(),
  );
const dispatch = () =>
  createDispatcher({
    system: app.database.system,
    database: app.database.api,
    redis: app.main.api.redis,
    clock: app.clock,
    log: silentLog,
    consumers: [webhookConsumer(app.fakes.ports.jobs)],
  }).drain();
/** The deliveries that were queued since a point in the list. */
const queued = (from: number) =>
  app.fakes.jobs.added.slice(from).filter((job) => job.kind === 'webhook.deliver');
const job = (webhookId: string, number: number | null, orgId: string = codonic.id) => ({
  org_id: orgId,
  webhook_id: webhookId,
  event_number: number,
});

test('the dispatcher queues one job for each event that a webhook of the organization wants', async () => {
  const some = await webhook(['approval.requested', 'run.*']);
  const later = await webhook(['run.done']);
  const theirs = await webhook(['run.done'], tidewater.id);
  await tell(app);
  const approval = await tell(app, {
    name: 'approval.requested',
    record: { kind: 'approval', id: someId() },
  });
  const run = await tell(app, { name: 'run.done', record: { kind: 'run', id: someId() } });
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('webhooks').set({ sends_after_number: run }).where('id', '=', later.id).execute(),
  );
  const from = app.fakes.jobs.added.length;
  await dispatch();
  expect(queued(from)).toEqual(
    [approval, run].map((number) => ({
      kind: 'webhook.deliver',
      payload: { org_id: codonic.id, webhook_id: some.id, event_number: number },
      key: `webhook:${some.id}:${number}`,
      run_at: null,
      queue: null,
    })),
  );
  expect(await tries(theirs.id)).toEqual([]);
  expect(isWebhookEvent('run.*') && isWebhookEvent('run.done') && isWebhookEvent('fact.confirm')).toBe(true);
  expect(isWebhookEvent('run.dance') || isWebhookEvent('*') || isWebhookEvent('customer.note_add')).toBe(
    false,
  );
});

test('a delivery is signed, carries the event as an admin reads it, and is written down once', async () => {
  const { id, secret } = await webhook(['task.done']);
  const task = { kind: 'task', id: someId() };
  const number = await tell(app, { name: 'task.done', record: task, state_after: 'done' });
  expect(await deliveries.deliver(job(id, number))).toEqual({
    state: 'delivered',
    try: 1,
    response_code: 204,
    next_try_at: null,
  });
  const [post] = address.posted;
  expect(post?.url).toBe('https://hooks.example.com/superseo');
  expect(isSigned(secret, post?.headers ?? {}, post?.body ?? '', app.clock.now())).toBe(true);
  expect(isSigned(secret, post?.headers ?? {}, `${post?.body} `, app.clock.now())).toBe(false);
  expect(isSigned(newSigningSecret(), post?.headers ?? {}, post?.body ?? '', app.clock.now())).toBe(false);
  const late = new Date(app.clock.now().getTime() + 301_000);
  expect(isSigned(secret, post?.headers ?? {}, post?.body ?? '', late)).toBe(false);
  expect(JSON.parse(post?.body ?? '')).toMatchObject({
    type: 'task.done',
    timestamp: app.clock.now().toISOString(),
    organization_id: codonic.id,
    data: { number, name: 'task.done', record: task, state_after: 'done' },
  });
  expect(await webhookNow(id)).toMatchObject({ state: 'active', last_event_number: number });
  expect((await webhookNow(id)).last_ok_at).toEqual(app.clock.now());
  // The job ran twice.
  expect((await deliveries.deliver(job(id, number))).state).toBe('skipped');
  expect(address.posted).toHaveLength(1);
  expect(await tries(id)).toHaveLength(1);
});

test('the signature is that of the Standard Webhooks specification', () => {
  // The example of the specification itself.
  const headers = signedHeaders(
    'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    'msg_p5jXN8AQM9LWM0D4loKWxJek',
    new Date(1_614_265_330_000),
    '{"test": 2432232314}',
  );
  expect(headers['webhook-signature']).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
});

test('what one person owns, or another organization, is not sent', async () => {
  const { id } = await webhook(['chat.*', 'task.*']);
  const chat = await app.build.row('chat_threads', {
    org_id: codonic.id,
    owner_identity_id: people.lin.identityId,
    agent_type: 'orchestrator',
  });
  const number = await tell(app, { name: 'chat.send', record: { kind: 'chat_thread', id: chat.id } });
  expect((await deliveries.deliver(job(id, number))).state).toBe('skipped');
  const task = await tell(app);
  expect((await deliveries.deliver(job(id, task, tidewater.id))).state).toBe('skipped');
  expect(address.posted).toEqual([]);
});

test('an address that fails is tried 12 times over 24 hours, and then the webhook pauses itself', async () => {
  const { id } = await webhook(['task.created']);
  const number = await tell(app);
  const began = app.clock.now().getTime();
  address.answers(500);
  const gaps: number[] = [];
  for (let nth = 1; nth < triesMost; nth += 1) {
    const from = app.fakes.jobs.added.length;
    const done = await deliveries.deliver(job(id, number));
    expect(done).toMatchObject({ state: 'retrying', try: nth, response_code: 500 });
    const next = done.next_try_at ?? app.clock.now();
    expect(queued(from)).toEqual([
      {
        kind: 'webhook.deliver',
        payload: { org_id: codonic.id, webhook_id: id, event_number: number },
        key: `webhook:${id}:${number}`,
        run_at: next,
        queue: null,
      },
    ]);
    expect(await webhookNow(id)).toMatchObject({ state: 'failing', failing_since: new Date(began) });
    // Too early changes nothing.
    expect((await deliveries.deliver(job(id, number))).state).toBe('skipped');
    gaps.push(next.getTime() - app.clock.now().getTime());
    await app.clock.advance(next.getTime() - app.clock.now().getTime());
  }
  expect(gaps.every((gap, index) => index === 0 || gap > (gaps[index - 1] ?? 0))).toBe(true);
  expect(app.clock.now().getTime() - began).toBe(24 * 3_600_000);
  address.answers(null);
  expect(await deliveries.deliver(job(id, number))).toEqual({
    state: 'failed',
    try: 12,
    response_code: null,
    next_try_at: null,
  });
  expect(address.posted).toHaveLength(12);
  expect(new Set(address.posted.map((post) => post.headers['webhook-id'])).size).toBe(1);
  expect(await webhookNow(id)).toMatchObject({ state: 'paused', paused_at: app.clock.now() });
  const told = (await app.events()).filter((event) => event.record_id === id);
  expect(told.map((event) => event.name)).toEqual(['webhook.failing', 'webhook.paused_itself']);
  expect(told[1]).toMatchObject({
    caller_kind: 'job',
    job_kind: 'webhook.deliver',
    operation: null,
    state_before: 'failing',
    state_after: 'paused',
    params: { event_number: number, response_code: null, tries: 12, made_by: people.omar.membershipId },
  });

  // Nothing is sent, and no job is made, until a person resumes it. Then it starts with the next event.
  const meanwhile = await tell(app);
  const from = app.fakes.jobs.added.length;
  await dispatch();
  expect(queued(from)).toEqual([]);
  expect((await deliveries.deliver(job(id, meanwhile))).state).toBe('skipped');
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('webhooks')
      .set({
        state: 'active',
        paused_at: null,
        failing_since: null,
        sends_after_number: meanwhile,
        resumed_at: app.clock.now(),
      })
      .where('id', '=', id)
      .execute(),
  );
  address.answers(200);
  expect((await deliveries.deliver(job(id, meanwhile))).state).toBe('skipped');
  expect((await deliveries.deliver(job(id, await tell(app)))).state).toBe('delivered');
  app.clock.set('2027-01-12T09:00:00Z');
});

test('a later success leaves it failing, and a redirect is no success', async () => {
  const { id } = await webhook(['task.created']);
  const number = await tell(app);
  address.answers(302);
  expect((await deliveries.deliver(job(id, number))).state).toBe('retrying');
  await app.clock.advance(60_000);
  address.answers(200);
  expect(await deliveries.deliver(job(id, number))).toMatchObject({ state: 'delivered', try: 2 });
  expect(await webhookNow(id)).toMatchObject({ state: 'failing', last_ok_at: app.clock.now() });
  expect(nextTryAt(12, app.clock.now())).toBeNull();
});

test('two jobs for one try, and a webhook removed or paused meanwhile, write nothing twice', async () => {
  const { id } = await webhook(['task.created']);
  const number = await tell(app);
  address.whileAnswering(async () => {
    // Another job for the same try, while the address takes its time.
    expect((await deliveries.deliver(job(id, number))).state).toBe('skipped');
  });
  expect((await deliveries.deliver(job(id, number))).state).toBe('delivered');
  expect(address.posted).toHaveLength(1);
  expect((await deliveries.deliver(job(id, number))).state).toBe('skipped');
  expect(await tries(id)).toHaveLength(1);

  // The same for a retry, and each try is one request.
  const late = await tell(app);
  address.answers(500);
  await deliveries.deliver(job(id, late));
  await app.clock.advance(60_000);
  address.answers(200);
  address.whileAnswering(async () => {
    expect((await deliveries.deliver(job(id, late))).state).toBe('skipped');
  });
  expect(await deliveries.deliver(job(id, late))).toMatchObject({ state: 'delivered', try: 2 });
  expect(address.posted).toHaveLength(3);

  const next = await tell(app);
  address.answers(500);
  address.whileAnswering(async () => {
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('webhooks')
        .set({ state: 'paused', paused_at: app.clock.now(), failing_since: app.clock.now() })
        .where('id', '=', id)
        .execute(),
    );
  });
  expect(await deliveries.deliver(job(id, next))).toMatchObject({ state: 'failed', next_try_at: null });
  expect((await webhookNow(id)).state).toBe('paused');
});

test('a test event says how the address answers, and changes nothing', async () => {
  const { id } = await webhook(['task.created']);
  address.answers(404);
  expect(await deliveries.deliver(job(id, null))).toEqual({
    state: 'failed',
    try: 1,
    response_code: 404,
    next_try_at: null,
  });
  address.answers(200);
  expect((await deliveries.deliver({ org_id: codonic.id, webhook_id: id })).state).toBe('delivered');
  expect(JSON.parse(address.posted[1]?.body ?? '')).toMatchObject({ type: 'webhook.test', data: null });
  expect(await webhookNow(id)).toMatchObject({ state: 'active', last_ok_at: null, last_event_number: null });
  expect(await tries(id)).toHaveLength(2);
});

test('a retry whose job was lost is queued by the sweep under the same key, once it is late', async () => {
  const { id } = await webhook(['task.created']);
  const number = await tell(app);
  const { api, system, admin } = app.database;
  const { jobs, machines } = app.fakes.ports;
  const sweep = createSweep({
    app: api,
    system,
    admin,
    clock: app.clock,
    ids: app.main.api.ids,
    jobs,
    machines,
  });
  /** The jobs that a sweep queues now for this webhook. */
  const swept = async (orgId: string = codonic.id) => {
    const { due } = await sweep.organization(orgId, app.clock.now());
    return due.filter(({ timer }) => timer === 'webhook_delivery_tries').flatMap(({ jobs: found }) => found);
  };
  address.answers(500);
  await deliveries.deliver(job(id, number));
  await app.clock.advance(60_000);
  expect(await swept()).toEqual([]);
  await app.clock.advance(60_000);
  expect(await swept(tidewater.id)).toEqual([]);
  expect(await swept()).toMatchObject([
    { key: `webhook:${id}:${number}`, payload: { webhook_id: id, event_number: number } },
  ]);
  await deliveries.deliver(job(id, number));
  await app.clock.advance(60_000);
  expect(await swept()).toEqual([]);
});

test('the signing secret is stored sealed, and only its own organization opens it', async () => {
  const { id, secret, secretId } = await webhook(['task.created']);
  const row = await app.find('connection_secrets', secretId);
  expect(row).toMatchObject({ used_for: 'webhook_signing', org_id: codonic.id });
  expect(row?.ciphertext.toString()).not.toContain(secret);
  const { secrets } = app.fakes.ports;
  expect(
    await inOrg(codonic.id, (call) => openSigningSecret(call, secrets, { id, secret_id: secretId })),
  ).toBe(secret);
  await expect(
    inOrg(tidewater.id, (call) => openSigningSecret(call, secrets, { id, secret_id: secretId })),
  ).rejects.toThrow('no signing secret');
});

test('an address must be on the public internet', () => {
  for (const good of ['https://hooks.example.com/a?b=c', 'https://8.8.8.8/', 'https://[2606:4700::1111]/']) {
    expect(webhookAddressProblem(good), good).toBeNull();
  }
  for (const bad of [
    'hooks.example.com',
    'http://hooks.example.com',
    'https://name:secret@example.com',
    'https://example.com/#part',
    'https://localhost/',
    'https://localhost./',
    'https://api/',
    'https://api.internal/',
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://10.1.2.3/',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/',
    'https://[::ffff:10.0.0.1]/',
    'https://[fd00::1]/',
    'https://[fe80::1]/',
  ]) {
    expect(webhookAddressProblem(bad), bad).not.toBeNull();
  }
  expect(['1.1.1.1', '2a00:1450:4001::1'].every(isPublicAddress)).toBe(true);
  expect(
    ['172.20.0.1', '100.64.0.1', '0.0.0.0', '2002:a00:1::', '64:ff9b::a00:1', 'name'].some(isPublicAddress),
  ).toBe(false);
});

test('the real sender: over TLS, no redirect, a time limit, and never to an inside address', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'webhook-'));
  let server: Server | null = null;
  try {
    const [keyFile, certFile] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
    execFileSync(
      'openssl',
      `req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout ${keyFile} -out ${certFile}`.split(
        ' ',
      ),
      { stdio: 'ignore' },
    );
    const ca = readFileSync(certFile, 'utf8');
    const got: string[] = [];
    server = createServer({ key: readFileSync(keyFile), cert: ca }, (request, response) => {
      let body = '';
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('end', () => {
        got.push(`${request.method} ${request.url} ${request.headers['webhook-id']} ${body}`);
        if (request.url === '/quiet') return;
        if (request.url === '/moved') response.writeHead(302, { location: '/other' }).end();
        else response.writeHead(202).end('x'.repeat(100_000));
      });
    });
    const listening = server;
    await new Promise<void>((resolve) => listening.listen(0, '127.0.0.1', resolve));
    const { port } = listening.address() as AddressInfo;
    const post = (path: string, host = 'localhost') => ({
      url: `https://${host}:${port}${path}`,
      headers: { 'webhook-id': 'msg_1', 'content-type': 'application/json' },
      body: '{"a":"é"}',
    });
    const near = createWebhookSender({ mayCall: (ip) => ip === '127.0.0.1', ca, answersWithinMs: 300 });
    expect(await near.post(post('/in'))).toEqual({ code: 202 });
    expect(got).toEqual(['POST /in msg_1 {"a":"é"}']);
    expect(await near.post(post('/moved'))).toEqual({ code: 302 });
    expect(got).toHaveLength(2);
    expect(await near.post(post('/quiet'))).toEqual({ code: null });
    // A certificate that nobody vouches for.
    expect(await createWebhookSender({ mayCall: () => true }).post(post('/in'))).toEqual({ code: null });
    const calls = got.length;
    const real = createWebhookSender({ ca });
    expect(await real.post(post('/in'))).toEqual({ code: null });
    expect(await real.post(post('/in', '127.0.0.1'))).toEqual({ code: null });
    expect(await real.post({ ...post('/in'), url: `http://localhost:${port}/in` })).toEqual({ code: null });
    expect(got).toHaveLength(calls);
  } finally {
    server?.closeAllConnections();
    server?.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
