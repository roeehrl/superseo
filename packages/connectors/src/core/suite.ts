/**
 * The suite that every adapter passes, against recordings of its provider. Chapter 26 sections 2 and 10.
 *
 *   describeConnector(connector, { credential, check, reads, writes, connect })
 *
 * An adapter's test file gives one case for each read and each write, and this file asks of all of them the
 * same: the answer is read right, a field that is gone fails loudly and names itself, every kind of failure
 * is told apart, a pause is waited for, nothing is sent twice, and no credential is seen anywhere.
 */
import { createTestClock, createTestIds, type TestClock } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import {
  type ConnectionFacts,
  type Connector,
  type Credential,
  connectorProblems,
  type Grant,
  type ReadOperation,
  type Renewal,
  type WriteOperation,
} from './adapter.ts';
import { type ContextOf, createContext, createMintCache, type MadeContext, secretsIn } from './context.ts';
import { ConnectorError } from './errors.ts';
import type { Exchange } from './exchange.ts';
import { cleanExchange, type Recording, type Replay, recordingSchema, replay } from './recording.ts';

export interface ReadCase {
  readonly args: unknown;
  readonly recording: Recording;
  /** The whole answer. */
  readonly answer: unknown;
  /**
   * The fields of the last answer of the recording without which the read means nothing, such as
   * `rows.0.clicks`. Each is taken out once, and the read has to fail with its name.
   */
  readonly needs: readonly string[];
  /** Its answer opens something to whoever has it, so no raw file may hold it. */
  readonly is_unkept?: true;
}

export interface WriteCase {
  readonly args: unknown;
  readonly recording: Recording;
  readonly answer: unknown;
  /** For the repeat `find`: the provider asked when it has it, and when it does not. */
  readonly found?: Recording;
  readonly not_found?: Recording;
}

export interface ConnectorCases {
  /** Made up. The suite looks for its values in everything that comes out. */
  readonly credential: Credential | null;
  readonly app?: Credential;
  /** The address of the platform's own instance, for an adapter with `own_instance`. */
  readonly instance?: string;
  readonly connection?: Partial<ConnectionFacts>;
  /** The moment of the recordings. */
  readonly now?: string;
  readonly check: {
    readonly recording: Recording;
    /** The capabilities that the check finds to work. */
    readonly works: readonly string[];
  };
  readonly reads: Readonly<Record<string, ReadCase>>;
  readonly writes: Readonly<Record<string, WriteCase>>;
  /** Left out for a public source. */
  readonly connect?: {
    /** What the provider's page sends back, or what the person entered. */
    readonly given: Readonly<Record<string, string>>;
    /** For a consent: what `start` keeps is replaced by this, so that the recording fits. */
    readonly keep?: Credential;
    readonly recording: Recording;
    readonly grant: Partial<Grant>;
  };
  /** Needed when the adapter renews. */
  readonly renew?: { readonly recording: Recording; readonly renewal: Partial<Renewal> };
}

const redirectUri = 'https://app.superseo.example/connections/callback';

/** What takes real time in a test, such as a query to its database: no clock of the test moves it. */
export interface RealWork {
  /** Counts it until it has settled, and gives it back. */
  track<Result>(work: Promise<Result>): Promise<Result>;
  readonly busy: boolean;
  /** Resolves when nothing that was tracked is running. */
  idle(): Promise<void>;
}

export function createRealWork(): RealWork {
  const running = new Set<Promise<unknown>>();
  return {
    track(work) {
      running.add(work);
      const over = () => running.delete(work);
      work.then(over, over);
      return work;
    },
    get busy() {
      return running.size > 0;
    },
    async idle() {
      while (running.size > 0) await Promise.allSettled(running);
    },
  };
}

/**
 * Lets `work` run while the clock moves on whenever everything waits for it. While `real` is busy the clock
 * stands still, so that a slow machine does not reach the deadline of a call. An answer that a test makes in
 * memory needs no counting: it is there within a turn. One that never comes is what a deadline is for.
 */
export async function drive<Result>(
  clock: TestClock,
  work: Promise<Result>,
  real: Pick<RealWork, 'busy' | 'idle'> = createRealWork(),
): Promise<Result> {
  let isOver = false;
  const over = () => {
    isOver = true;
  };
  work.then(over, over);
  for (let round = 0; !isOver && round < 5_000; round += 1) {
    await real.idle();
    for (let turn = 0; turn < 5 && !isOver; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    if (!isOver && !real.busy && clock.waiting > 0) await clock.advance(250);
  }
  if (!isOver) throw new Error('The adapter waits for something that is no answer and no clock');
  return work;
}

const answering = (...answers: (() => Response | Promise<Response>)[]) => {
  let count = 0;
  const fetch = (async () => {
    const answer = answers[Math.min(count, answers.length - 1)];
    count += 1;
    if (answer === undefined) throw new Error('No answer was given');
    return answer();
  }) as unknown as typeof globalThis.fetch;
  return { fetch, count: () => count };
};

/** The recording without one field of its last answer. */
function without(recording: Recording, path: string): Recording {
  const copy = structuredClone(recording);
  const names = path.split('.');
  const last = names.pop() ?? '';
  let at: unknown = copy.exchanges.at(-1)?.response.json;
  for (const name of names) at = (at as Record<string, unknown> | undefined)?.[name];
  if (typeof at !== 'object' || at === null || !Object.hasOwn(at, last)) {
    throw new Error(`The recording "${recording.name}" has no ${path} in its last answer`);
  }
  delete (at as Record<string, unknown>)[last];
  return copy;
}

const caught = async (work: Promise<unknown>): Promise<ConnectorError> => {
  const error = await work.then(
    () => new Error('It did not fail'),
    (reason: unknown) => reason,
  );
  if (error instanceof ConnectorError) return error;
  throw error;
};

export function describeConnector(connector: Connector, cases: ConnectorCases): void {
  const { credential, app = null, instance } = cases;
  /** Nobody but the platform can mend what its own instance refuses. */
  const ours = (kind: 'credential_refused' | 'forbidden') =>
    connector.own_instance === true ? 'app_refused' : kind;
  const connection: ConnectionFacts = {
    id: 'a0000000-0000-4000-8000-000000000001',
    host: '',
    external_id: 'account-1',
    external_name: 'The account',
    scopes: [],
    can_write: true,
    granted_resources: [],
    selected_resources: [],
    ...cases.connection,
  };
  const secrets = [
    ...secretsIn(credential, connector.public_fields),
    ...secretsIn(app, connector.public_fields),
    ...(instance === undefined ? [] : [new URL(instance).host]),
  ];
  const expectNoSecret = (value: unknown) => {
    const text = value instanceof Error ? `${value.stack} ${JSON.stringify(value)}` : JSON.stringify(value);
    for (const secret of secrets.filter(({ length }) => length >= 6)) expect(text).not.toContain(secret);
  };

  function setUp(fetch: typeof globalThis.fetch, of: Partial<ContextOf> = {}) {
    const clock = createTestClock(cases.now);
    const kept: Exchange[] = [];
    const made = createContext(
      {
        fetch,
        ...(instance === undefined
          ? {}
          : { instances: { [connector.provider]: { address: instance, fetch } } }),
        rates: { take: async () => ({ ok: true }) },
        clock,
        ids: createTestIds(),
        mints: createMintCache(),
      },
      connector,
      {
        orgId: 'a0000000-0000-4000-8000-000000000000',
        connection,
        credential,
        app,
        capture: {
          keep: async (exchange) => {
            kept.push(exchange);
          },
          finish: async () => null,
        },
        ...of,
      },
    );
    const run = <Result>(work: (made: MadeContext) => Promise<Result>) => drive(clock, work(made));
    return { made, run, kept };
  }
  const play = (recording: Recording, of?: Partial<ContextOf>) => {
    const played: Replay = replay(recording);
    return { ...setUp(played.fetch, of), played };
  };

  describe(`the connector ${connector.provider}`, () => {
    test('agrees with the manifest and has a case for everything it does', () => {
      expect(connectorProblems(connector)).toEqual([]);
      expect(Object.keys(cases.reads).sort()).toEqual(Object.keys(connector.reads).sort());
      expect(Object.keys(cases.writes).sort()).toEqual(Object.keys(connector.writes).sort());
      expect(cases.connect === undefined).toBe(connector.connect.kind === 'none');
      expect(cases.renew === undefined).toBe(connector.renew === undefined);
    });

    const recordings = [
      cases.check.recording,
      ...Object.values(cases.reads).map(({ recording }) => recording),
      ...Object.values(cases.writes).flatMap(({ recording, found, not_found }) => [
        recording,
        found,
        not_found,
      ]),
      cases.connect?.recording,
      cases.renew?.recording,
    ].filter((recording) => recording !== undefined);
    test('its recordings are whole, say where they come from, and are clean', () => {
      for (const recording of recordings) {
        recordingSchema.parse(recording);
        expect(recording.provider).toBe(connector.provider);
        for (const exchange of recording.exchanges) expect(cleanExchange(exchange)).toEqual(exchange);
      }
    });

    test('its check says what works', async () => {
      const { run, played } = play(cases.check.recording);
      const result = await run(({ context }) => connector.check(context));
      const works = Object.entries(result.capabilities).filter(([, { state }]) => state === 'works');
      expect(works.map(([name]) => name).sort()).toEqual([...cases.check.works].sort());
      expect(connector.capabilities).toEqual(expect.arrayContaining(Object.keys(result.capabilities)));
      expect(played.left()).toEqual([]);
      expectNoSecret(result);
    });

    if (credential !== null || app !== null) {
      test('its check tells a credential that is refused from a provider that is down', async () => {
        const refused = setUp(answering(() => Response.json({}, { status: 401 })).fetch);
        const no = await caught(refused.run(({ context }) => connector.check(context)));
        expect(no.kind).toBe('credential_refused');
        const down = setUp(answering(() => new Response('', { status: 503 })).fetch);
        expect((await caught(down.run(({ context }) => connector.check(context)))).kind).toBe('unavailable');
      });
    }

    for (const [name, operation] of Object.entries(connector.reads)) {
      const given = cases.reads[name];
      if (given !== undefined) describeRead(name, operation, given);
    }
    for (const [name, operation] of Object.entries(connector.writes)) {
      const given = cases.writes[name];
      if (given !== undefined) describeWrite(name, operation, given);
    }
    describeConnecting();
  });

  function describeRead(name: string, operation: ReadOperation, given: ReadCase): void {
    const args = () => operation.args.parse(given.args);
    const start = (fetch: typeof globalThis.fetch, of?: Partial<ContextOf>) => {
      const set = setUp(fetch, of);
      return { ...set, answer: () => set.run(({ context }) => operation.run(context, args())) };
    };

    describe(`the read ${name}`, () => {
      test('reads the recording, and keeps what the provider said', async () => {
        const played = replay(given.recording);
        const { answer, kept } = start(played.fetch);
        const result = await answer();
        expect(result).toEqual(given.answer);
        expect(played.left()).toEqual([]);
        expect(kept.length > 0).toBe(given.is_unkept !== true);
        expectNoSecret([result, kept]);
      });

      test.each(given.needs)('fails and says so when %s is gone', async (path) => {
        const error = await caught(start(replay(without(given.recording, path)).fetch).answer());
        expect(error.kind).toBe('unexpected_answer');
        expect(error.message).toContain(path.split('.').at(-1));
      });

      test('names at least one field that it needs', () => {
        expect(given.needs.length).toBeGreaterThan(0);
      });

      test.each([
        [ours('credential_refused'), () => Response.json({}, { status: 401 })],
        [ours('forbidden'), () => Response.json({}, { status: 403 })],
        ['unavailable', () => new Response('<html>Bad gateway</html>', { status: 502 })],
        ['unexpected_answer', () => new Response('<html>Sign in</html>', { status: 200 })],
        ['timeout', () => new Promise<Response>(() => {})],
        ['unavailable', () => Promise.reject(new TypeError('fetch failed'))],
      ] as const)('tells %s', async (kind, respond) => {
        const error = await caught(start(answering(respond).fetch).answer());
        expect(error.kind).toBe(kind);
        expectNoSecret(error);
      });

      test('waits as long as the provider asks, and no longer than a job may stand still', async () => {
        const played = replay(given.recording);
        const slow = (seconds: string) =>
          Response.json({}, { status: 429, headers: { 'retry-after': seconds } });
        let first = true;
        const { answer } = start((async (...request: Parameters<typeof globalThis.fetch>) => {
          if (!first) return played.fetch(...request);
          first = false;
          return slow('3');
        }) as typeof globalThis.fetch);
        expect(await answer()).toEqual(given.answer);

        const asked = answering(() => slow('3600'));
        const error = await caught(start(asked.fetch).answer());
        expect(error.kind).toBe('rate_limited');
        expect(error.retry_at).not.toBeNull();
        expect(asked.count()).toBe(1);
      });

      test('stops when it is cancelled', async () => {
        const stop = new AbortController();
        const waiting = answering(() => new Promise<Response>(() => {}));
        const { answer } = start(waiting.fetch, { signal: stop.signal });
        const result = caught(answer());
        stop.abort();
        expect((await result).kind).toBe('cancelled');
      });
    });
  }

  function describeWrite(name: string, operation: WriteOperation, given: WriteCase): void {
    const args = () => operation.args.parse(given.args);
    const write = { key: 'placement-1' };

    describe(`the write ${name}`, () => {
      test('writes once and answers what is kept', async () => {
        const { run, played, made, kept } = play(given.recording);
        const answer = await run(({ context }) => operation.run(context, args(), write));
        expect(operation.answer.parse(JSON.parse(JSON.stringify(answer)))).toEqual(given.answer);
        expect(played.left()).toEqual([]);
        expectNoSecret([answer, kept]);
        // A write that calls itself safe is one: every request of it can be sent again.
        if (operation.repeat !== 'safe') expect(made.arrived()).toBeGreaterThan(0);
      });

      test('is not sent again when nobody knows whether it arrived', async () => {
        const played = replay(given.recording);
        let sent = 0;
        const broken = (async (...request: Parameters<typeof globalThis.fetch>) => {
          const { method = 'GET' } = request[1] ?? {};
          if (method === 'GET') return played.fetch(...request);
          sent += 1;
          throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
        }) as typeof globalThis.fetch;
        const { run } = setUp(broken);
        const error = await caught(run(({ context }) => operation.run(context, args(), write)));
        expect(error.kind).toBe('unavailable');
        expect(sent).toBe(operation.repeat === 'safe' ? 3 : 1);
        if (operation.repeat !== 'safe') expect(error.happened).toBe('unknown');
      });

      if (operation.repeat === 'safe') {
        test('sends the very same when it is asked for again', async () => {
          const send = async () => {
            const { run, played } = play(given.recording);
            await run(({ context }) => operation.run(context, args(), write));
            return played.asked.map(({ request, headers }) => ({ request, headers: [...headers] }));
          };
          expect(await send()).toEqual(await send());
        });
      }

      if (operation.repeat === 'find') {
        test('finds what it wrote, and tells when it is not there', async () => {
          const { found, not_found } = given;
          if (found === undefined || not_found === undefined) {
            throw new Error(`The write ${name} needs the recordings found and not_found`);
          }
          const find = (recording: Recording) =>
            play(recording).run(async ({ context }) =>
              operation.find?.(context, args(), { ...write, since: context.clock.now() }),
            );
          expect(await find(found)).toEqual(given.answer);
          expect(await find(not_found)).toBeNull();
        });
      }

      test('is refused with its kind', async () => {
        const { run } = setUp(answering(() => Response.json({}, { status: 403 })).fetch);
        const error = await caught(run(({ context }) => operation.run(context, args(), write)));
        expect(error).toMatchObject({ kind: 'forbidden', happened: 'no' });
        expectNoSecret(error);
      });
    });
  }

  function describeConnecting(): void {
    const { connect, renew } = cases;
    if (connect !== undefined) {
      test('is connected, and says what it was given', async () => {
        const { connect: how } = connector;
        const keep = connect.keep ?? {};
        const { run, played } = play(connect.recording, {
          connection: null,
          host: connection.host,
          credential: how.kind === 'key' ? connect.given : keep,
        });
        const grant = await run(async ({ context }) => {
          if (how.kind === 'key') return how.accept(context, { values: connect.given, can_write: false });
          if (how.kind === 'none') throw new Error('A public source is not connected');
          const state = 'the-state-of-this-consent';
          const started = await how.start(context, { redirect_uri: redirectUri, state, can_write: false });
          const url = new URL(started.url);
          expect(url.protocol).toBe('https:');
          expect(started.url).toContain(state);
          for (const secret of secretsIn(app, connector.public_fields))
            expect(started.url).not.toContain(secret);
          return how.finish(context, { params: connect.given, redirect_uri: redirectUri });
        });
        expect(grant).toMatchObject(connect.grant);
        expect(grant.external_id).not.toBe('');
        expect(played.left()).toEqual([]);
      });
    }
    if (renew !== undefined) {
      test('renews its credential', async () => {
        const { run, played } = play(renew.recording);
        const renewal = await run(async ({ context }) => connector.renew?.(context, { ends_at: null }));
        expect(renewal).toMatchObject(renew.renewal);
        expect(played.left()).toEqual([]);
        const refused = setUp(
          answering(() => Response.json({ error: 'invalid_grant' }, { status: 400 })).fetch,
        );
        const error = await caught(
          refused.run(async ({ context }) => connector.renew?.(context, { ends_at: null })),
        );
        expect(error.kind).toBe('credential_refused');
        expectNoSecret(error);
      });
    }
  }
}
