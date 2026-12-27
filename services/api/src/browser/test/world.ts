/**
 * The app with the real browser port and its three addresses, on a socket of its own, and brokers that dial in
 * to it. The broker and the runner are tested against the same: a test of theirs dials `origin`.
 */
import type { AddressInfo } from 'node:net';
import type { Transition } from '@superseo/api-contract/ports';
import { type KeyPair, newIdentityKey, newSealingKey } from '@superseo/browser-protocol';
import { buildBrowserProfile } from '@superseo/testing/builders/connections_browser';
import { createFakeBroker, type FakeBroker } from '@superseo/testing/fakes/browser-broker';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { createBrowserPort, type WholeBrowserPort } from '../../domain/browser/port.ts';
import { codonic, createTestApp, type TestApp, type TestAppOptions } from '../../testing.ts';
import type { Parts } from '../../wiring/define.ts';
import { inOrg } from '../parts.ts';
import { createBrowserPlugin } from '../plugin.ts';
import type { MachineEvent } from '../security.ts';

const org_id = codonic.id;
const job = { kind: 'job', app: 'app' } as const;

/** The clock of a test moves on, and what the machines are about needs a sign-in of the last ten minutes. */
export const signInAgain = ({ app }: LiveApp) =>
  app.owner.transaction(job, (trx) =>
    trx.updateTable('sessions').set({ signed_in_at: app.clock.now() }).execute(),
  );

/** What a handler works with, for a function of the domain that no operation calls by itself. */
export const asHandler = <Result>(
  { app, port }: LiveApp,
  work: (ctx: WriteContext) => Promise<Result>,
): Promise<Result> => {
  const { api } = app.main;
  return inOrg({ api }, org_id, (call) =>
    work({
      port: call,
      trx: call.trx,
      orgId: org_id,
      now: call.clock.now(),
      ids: call.ids,
      emit: call.emit,
      hard: {},
      browser: port,
      files: api.ports.files,
      secrets: api.ports.secrets,
      transition: (change: Transition) => api.ports.machines.transition(call, change),
      inScope: () => {},
      record: () => {},
      trip: async () => {},
    } as unknown as WriteContext),
  );
};

/** What the security list says about a runner, or about the platform's own broker. */
export const noted = ({ app }: LiveApp, runnerId: string | null, kind: MachineEvent) =>
  app.owner.transaction(job, (trx) => {
    const events = trx.selectFrom('security_events').selectAll().where('kind', '=', kind);
    return (
      runnerId === null ? events.where('org_id', 'is', null) : events.where('record_id', '=', runnerId)
    ).execute();
  });

/** The closed list of the kinds is the database's. A test of what is noted does not wait for a new word there. */
export const takeAnyKind = ({ app }: LiveApp) =>
  app.owner.transaction(job, (trx) =>
    sql`alter table security_events drop constraint if exists security_events_kind_check`.execute(trx),
  );

/** A machine that is enrolled and connected. */
export async function runnerOf(live: LiveApp, label: string, by = live.app.as.admin) {
  await signInAgain(live);
  const { runner, code } = await by.ok('runner.enroll_start', { label });
  const machine = live.broker({ dialer: 'runner', enroll_code: code as string });
  void machine.run();
  await live.until(() => machine.isUp, 'The runner did not come up');
  return { id: runner.id, machine };
}
export async function cloudOf(live: LiveApp) {
  const machine = live.broker();
  void machine.run();
  await live.until(() => machine.isUp, 'The cloud broker did not come up');
  return machine;
}

/** The account is signed in there. The key of a file in the cloud is one that opens. */
export async function signedInAt(live: LiveApp, account_id: string, runner_id: string | null) {
  const { app } = live;
  const profile = await buildBrowserProfile(app.build, {
    org_id,
    account_id,
    state: 'ready',
    revision: 1,
    signed_in_origins: ['https://forum.example'],
    ...(runner_id === null ? {} : { place: 'runner', runner_id }),
  });
  if (runner_id === null) {
    const { api } = app.main;
    await inOrg({ api }, org_id, async (call) => {
      const at = { table: 'browser_profiles', id: profile.id } as const;
      const wrapped_key = await api.ports.secrets.seal(call, at, new Uint8Array(32).fill(3));
      await call.trx
        .updateTable('browser_profiles')
        .set({ wrapped_key })
        .where('id', '=', profile.id)
        .execute();
    });
  }
  return profile;
}

/** Ends what a test left, so that the next one counts the places of the cloud for itself. */
export const endAll = (live: LiveApp) =>
  live.app.owner.transaction(job, async (trx) => {
    await trx
      .updateTable('handoffs')
      .set({ state: 'cancelled', ended_at: live.app.clock.now(), next_reminder_at: null })
      .where('state', 'in', ['open', 'taken'])
      .execute();
    await trx
      .updateTable('browser_sessions')
      .set({
        state: 'stopped',
        ended_at: live.app.clock.now(),
        end_reason: 'person_stopped',
        waits_for: null,
      })
      .where('state', 'in', ['queued', 'starting', 'running', 'handoff', 'closing'])
      .execute();
  });

export interface LiveApp {
  readonly app: TestApp;
  /** `http://127.0.0.1:<port>`: what a machine has as RUNNER_ORIGIN. */
  readonly origin: string;
  readonly port: WholeBrowserPort;
  /** The keys of the cloud broker, as the platform is configured. */
  readonly cloud: { readonly identity: KeyPair; readonly sealing: KeyPair };
  /** A broker that is not connected yet. It is stopped with the app. */
  broker(options?: Partial<Parameters<typeof createFakeBroker>[0]>): FakeBroker;
  /** Waits for something that comes over a socket. The clock stands still. */
  until(what: () => unknown, says?: string): Promise<void>;
  /** Moves the clock in small steps, and lets the sockets answer after each. */
  pass(ms: number): Promise<void>;
  /** Moves the clock until something holds, for `most` ms of it. */
  passUntil(what: () => unknown, most?: number): Promise<void>;
  stopBrokers(): Promise<void>;
  close(): Promise<void>;
}

export async function createLiveApp(options: TestAppOptions = {}): Promise<LiveApp> {
  const cloud = { identity: newIdentityKey(), sealing: newSealingKey() };
  const brokerKeys = [{ identity: cloud.identity.public_key, sealing: cloud.sealing.public_key }];
  let made: WholeBrowserPort | null = null;
  // The app wants the port before it has the parts that the port is made of.
  const browser = new Proxy({} as WholeBrowserPort, {
    get: (_, name) => (made === null ? undefined : Reflect.get(made, name)),
  });
  /** What the server had to say, for a test that fails. */
  const said: string[] = [];
  const note = (fields: Readonly<Record<string, unknown>>, message: string) => {
    said.push(`${message} ${fields.error ?? ''}`);
  };
  const app = await createTestApp({
    log: { debug() {}, info() {}, warn: note, error: note },
    ...options,
    ports: { ...options.ports, browser },
    plugins: [createBrowserPlugin({ brokerKeys }), ...(options.plugins ?? [])],
  });
  made = createBrowserPort(app.main.api as unknown as Parts, { brokerKeys });
  await app.main.http.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.main.http.server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  const brokers: FakeBroker[] = [];

  /** A socket, Redis and the database have answered whatever was asked before this. */
  async function settle(rounds: number): Promise<void> {
    for (let round = 0; round < rounds; round += 1) {
      await app.main.api.redis.ping();
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  const isDialling = ({ states }: FakeBroker) => states.at(-1)?.is === 'dialling';
  async function until(what: () => unknown, says = 'It did not come'): Promise<void> {
    for (let turn = 0; turn < 1_500; turn += 1) {
      if (await what()) return;
      await settle(3);
    }
    throw new Error(
      `${says}: ${what}\n${JSON.stringify(brokers.map(({ states, faults }) => ({ states: states.map(({ is }) => is), faults: faults.map(String) })))}\n${said.join('\n')}`,
    );
  }
  async function pass(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 1_000) {
      await app.clock.advance(Math.min(left, 1_000));
      await settle(25);
      // On a slow machine the clock does not run past a dial-in that is under way.
      for (let turn = 0; turn < 300 && brokers.some(isDialling); turn += 1) await settle(3);
    }
  }
  const stopBrokers = async () => {
    await Promise.all(brokers.splice(0).map((broker) => broker.stop()));
  };
  return {
    app,
    origin,
    port: made,
    cloud,
    broker(given = {}) {
      const isCloud = (given.dialer ?? 'broker') === 'broker';
      const broker = createFakeBroker({
        dialer: 'broker',
        origin,
        clock: app.clock,
        newId: () => crypto.randomUUID(),
        ...(isCloud ? { identity: cloud.identity, sealing: cloud.sealing } : {}),
        ...given,
      });
      brokers.push(broker);
      return broker;
    },
    until,
    pass,
    async passUntil(what, most = 60_000) {
      for (let gone = 0; gone < most; gone += 1_000) {
        if (await what()) return;
        await pass(1_000);
      }
      await until(what);
    },
    stopBrokers,
    async close() {
      await stopBrokers();
      await app.close();
    },
  };
}
