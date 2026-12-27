/** The host with a database, and stand-ins for the parts of the server that it is given. */
import { connectionMachine } from '@superseo/api-contract/manifest/machines/connection';
import type { ApiCaller, JobToQueue, MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { createTestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds } from '@superseo/testing';
import { createFakeFiles } from '@superseo/testing/fakes/files';
import { codonic, people, seedWorld } from '@superseo/testing/world';
import type { Connector } from '../src/core/adapter.ts';
import type { ConnectorSecrets, PlatformAppRow } from '../src/core/engine.ts';
import type { LostConnection } from '../src/core/health.ts';
import { createConnectorHost } from '../src/core/host.ts';
import { createRealWork, drive } from '../src/core/suite.ts';
import { consentConnector, keyConnector } from './sample.ts';

/** Bound to its place like the real one, and hidden enough that a test finds a value that leaked. */
const fakeSeal = {
  seal: async (_: unknown, place: object, value: string | Uint8Array) =>
    Buffer.from(JSON.stringify([place, Buffer.from(value).toString('hex')])),
  async open(_: unknown, place: object, ciphertext: Uint8Array) {
    const [at, value] = JSON.parse(Buffer.from(ciphertext).toString()) as [object, string];
    if (JSON.stringify(at) !== JSON.stringify(place)) throw new Error('It belongs to another place');
    return Buffer.from(value, 'hex');
  },
};

/** The rows of the manifest's machine, with the columns that the database asks of each state. */
const machines: MachinePort<Trx> = {
  async transition(call, { id, to, set = {} }) {
    const held = await call.trx
      .selectFrom('connections')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const actor = call.caller.kind === 'job' ? ['job'] : ['person_only', 'member', 'admin'];
    const row = connectionMachine.transitions.find(
      (one) =>
        (one.from as readonly string[]).includes(held.state) &&
        (one.to as readonly string[]).includes(to) &&
        one.who.some((who) => actor.includes(who)) &&
        (call.caller.kind === 'job' || (one.operations as readonly string[]).includes(call.operation)),
    );
    if (row === undefined) throw new Error(`${call.operation} may not make ${held.state} into ${to}`);
    const now = call.clock.now();
    await call.trx
      .updateTable('connections')
      .set({
        state: to,
        state_at: now,
        state_reason: null,
        ...(held.state === 'connecting' ? { consent_expires_at: null, consent_state_hash: null } : {}),
        ...(to === 'healthy' ? { connected_at: held.connected_at ?? now } : {}),
        ...(to === 'removed' ? { removed_at: now } : {}),
        ...set,
      })
      .where('id', '=', id)
      .execute();
    return {
      from: held.state,
      to,
      row: {},
      event: await call.emit({
        name: row.events[0] ?? 'connection.healthy',
        record: { kind: 'connection', id },
      }),
    };
  },
  created: (call, { id }) => call.emit({ name: 'connection.started', record: { kind: 'connection', id } }),
};

export type Respond = (request: { method: string; url: string; body: string; token: string }) => unknown;

export async function createSetting(connectors: readonly Connector[] = [keyConnector, consentConnector]) {
  const clock = createTestClock();
  const ids = createTestIds(8);
  const database = await createTestDatabase({ clock });
  await seedWorld(database.owner, clock);
  const files = createFakeFiles({ clock });
  const real = createRealWork();
  const queued: JobToQueue[] = [];
  const events: string[] = [];
  const lost: LostConnection[] = [];
  const faults: string[] = [];
  const asked: { method: string; url: string; body: string; token: string }[] = [];
  const apps = new Map<string, PlatformAppRow>();
  let respond: Respond = () => {
    throw new Error('The test did not say what the provider answers');
  };

  const run = <Result>(
    caller: ApiCaller,
    operation: string,
    orgId: string | null,
    work: (call: PortCall<Trx>) => Promise<Result>,
  ) =>
    real.track(
      database.api.transaction(
        caller.kind === 'job'
          ? { kind: 'job', app: 'app', orgId: orgId ?? undefined }
          : {
              kind: 'person',
              app: 'app',
              orgId: orgId ?? undefined,
              identityId: people.omar.identityId,
              role: 'admin',
            },
        (trx) =>
          work({
            trx,
            caller,
            operation,
            orgId,
            clock,
            ids,
            emit: async ({ name }) => events.push(name),
            enqueue: async (job) => {
              queued.push(job);
            },
          }),
      ),
    );
  const job = { kind: 'job', server: 'main', channel: null, orgId: codonic.id, jobKind: 'a test' } as const;
  const omar = {
    kind: 'person',
    server: 'main',
    channel: 'page',
    orgId: codonic.id,
    identityId: people.omar.identityId,
    membershipId: people.omar.membershipId,
    name: 'Omar',
    role: 'admin',
    sessionId: ids.next(),
  } as unknown as ApiCaller;
  const inOrg = <Result>(orgId: string | null, work: (call: PortCall<Trx>) => Promise<Result>) =>
    run(job, 'a job', orgId, work);

  const secrets: ConnectorSecrets = {
    ...fakeSeal,
    openPlatformApp: async (_, { provider, host = '' }) => apps.get(`${provider}@${host}`) ?? null,
    async addPlatformAppHost(_, { provider, host }, credential) {
      if (apps.has(`${provider}@${host}`)) return false;
      apps.set(`${provider}@${host}`, app(credential));
      return true;
    },
  };
  const outside = (async (url: string, init: RequestInit) => {
    const request = {
      method: init.method ?? 'GET',
      url,
      body: String(init.body ?? ''),
      token: new Headers(init.headers).get('authorization')?.replace('Bearer ', '') ?? '',
    };
    asked.push(request);
    const answer = await respond(request);
    return answer instanceof Response ? answer : Response.json(answer);
  }) as unknown as typeof fetch;
  const host = createConnectorHost({
    connectors,
    inOrg,
    secrets,
    machines,
    files: files.files,
    rates: { take: async () => ({ ok: true }) },
    fetch: outside,
    instances: { web_search: { address: 'http://searxng:8080', fetch: outside } },
    clock,
    ids,
    deployment: 'development',
    log: { error: (_, text) => faults.push(text) },
    whenLost: async (_, connection) => {
      lost.push(connection);
    },
  });

  return {
    clock,
    ids,
    database,
    files: files.files,
    host,
    queued,
    events,
    lost,
    faults,
    asked,
    apps,
    inOrg: <Result>(work: (call: PortCall<Trx>) => Promise<Result>) => inOrg(codonic.id, work),
    /** Omar, an admin, calling an operation. */
    asOmar: <Result>(operation: string, work: (call: PortCall<Trx>) => Promise<Result>) =>
      run(omar, operation, codonic.id, work),
    provider(answers: Respond) {
      respond = answers;
      asked.length = 0;
    },
    drive: <Result>(work: Promise<Result>) => drive(clock, work, real),
    row: (id: string) =>
      inOrg(codonic.id, ({ trx }) =>
        trx.selectFrom('connections').selectAll().where('id', '=', id).executeTakeFirstOrThrow(),
      ),
  };
}
export type Setting = Awaited<ReturnType<typeof createSetting>>;

export const app = (credential: string, more: Partial<PlatformAppRow> = {}): PlatformAppRow => ({
  is_enabled: true,
  credential,
  previous: null,
  quota_shares: {},
  ...more,
});
export const status = (code: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  Response.json(body, { status: code, headers });
