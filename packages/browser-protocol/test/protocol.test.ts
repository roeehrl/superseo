import { describe, expect, test } from 'vitest';
import {
  type ApiAsks,
  apiAsks,
  type BrokerAsks,
  brokerAsks,
  challengeSchema,
  closeCodes,
  createMachineLink,
  createPeer,
  FaultError,
  type Handlers,
  isClosedAddress,
  LinkLostError,
  type LinkState,
  NoAnswerError,
  newIdentityKey,
  newSealingKey,
  openBox,
  packSignIn,
  protocolVersion,
  readDialIn,
  readSignIn,
  runnerMessageSchema,
  type SocketEvents,
  sealBox,
  timing,
  trustPassKeys,
  updateResultSchema,
  vouchFor,
  type Welcome,
  welcomeSchema,
} from '../src/index.ts';
import { createClock } from './clock.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const refuses = async () => {
  throw new FaultError('no_session', 'There is no such session');
};
const all = <Set extends object>(names: Set) =>
  Object.fromEntries(Object.keys(names).map((name) => [name, refuses]));
const brokerHandlers = (some: Partial<Handlers<BrokerAsks>> = {}) =>
  ({ ...all(brokerAsks), ...some }) as Handlers<BrokerAsks>;
const apiHandlers = (some: Partial<Handlers<ApiAsks>> = {}) =>
  ({ ...all(apiAsks), ...some }) as Handlers<ApiAsks>;

function counter() {
  let n = 0;
  return () => {
    n += 1;
    return `ask-${n}`;
  };
}

describe('the keys', () => {
  test('a box opens with its key, for what it was sealed for, and for nothing else', () => {
    const [mine, before, other] = [newSealingKey(), newSealingKey(), newSealingKey()];
    const what = { purpose: 'profile_key', id: id(1) } as const;
    const box = sealBox(before.public_key, Buffer.from('a key'), what);
    // The key of before still opens while the new one is known already.
    expect(openBox([mine.private_key, before.private_key], box, what).toString()).toBe('a key');
    expect(() => openBox([other.private_key], box, what)).toThrow('does not open');
    expect(() => openBox([before.private_key], box, { ...what, id: id(2) })).toThrow('does not open');
    expect(() => openBox([before.private_key], box, { ...what, purpose: 'mailed_code' })).toThrow();
    expect(box).not.toContain(Buffer.from('a key').toString('base64'));
  });
});

describe('the keys of the passes', () => {
  const keyOf = (name: string) => {
    const { public_key, private_key } = newIdentityKey();
    return { id: name, public_key: Buffer.from(public_key).toString('base64'), private_key };
  };
  const plain = ({ id: name, public_key }: { id: string; public_key: string }) => ({ id: name, public_key });
  const [first, second, stranger] = [keyOf('first'), keyOf('second'), keyOf('stranger')];
  const offer = (key: typeof first, ...others: (typeof first)[]) => ({
    ...plain(key),
    vouched_by: vouchFor(key.public_key, others),
  });

  test('a key that nobody known vouches for is not trusted, whoever offers it', () => {
    const pinned = [plain(first)];
    expect(trustPassKeys(pinned, [offer(first)])).toEqual({ trusted: pinned, unknown: [] });
    // With its own signature, with one that is for another key, and with none.
    const forged = { ...plain(stranger), vouched_by: vouchFor(second.public_key, [first]) };
    for (const bad of [offer(stranger, stranger), forged, offer(stranger)]) {
      expect(trustPassKeys(pinned, [bad])).toEqual({ trusted: pinned, unknown: [plain(stranger)] });
    }
    expect(trustPassKeys([], [offer(first)])).toEqual({ trusted: [], unknown: [plain(first)] });
  });

  test('a new key comes in by the one before it, which goes when the platform drops it', () => {
    const during = trustPassKeys([plain(first)], [offer(second, first), offer(first, second)]);
    expect(during).toEqual({ trusted: [plain(second), plain(first)], unknown: [] });
    const after = trustPassKeys(during.trusted, [offer(second)]);
    expect(after.trusted).toEqual([plain(second)]);
    expect(trustPassKeys(after.trusted, [offer(first)]).unknown).toEqual([plain(first)]);
  });

  test('a platform and an updater that say nothing of it are read', () => {
    const key = welcomeSchema.shape.pass_keys.parse([plain(first)]);
    expect(key).toEqual([{ ...plain(first), vouched_by: [] }]);
    const said = { version: '1.1.0', at: '2027-01-12T09:00:00.000Z', stayed: true, took_seconds: 1 };
    expect(updateResultSchema.parse({ ...said, back_to: null }).reason).toBeNull();
  });
});

test('no message carries a profile, runs a command, reads a file or opens a shell', () => {
  // The whole list, so that a new message is a decision and not an accident (24 section 11).
  expect(Object.keys(brokerAsks)).toEqual([
    'beat',
    'session_room',
    'session_open',
    'read',
    'act',
    'frame',
    'session_hands',
    'sign_in_look',
    'session_close',
    'live_start',
    'live_stop',
    'live_input',
    'recording_read',
    'vault_set',
    'vault_remove',
    'profile_reset',
    'recording_delete',
    'update',
    'revoked',
  ]);
  const told = { kind: 'vault_remove', vault_entry_id: id(1) } as const;
  expect(runnerMessageSchema.parse(told)).toEqual(told);
  expect(runnerMessageSchema.safeParse({ kind: 'run', command: 'ls' }).success).toBe(false);
});

/** Two peers with a line between them that a test can cut. */
function pair(some: Partial<Handlers<BrokerAsks>>) {
  const clock = createClock();
  const errors: unknown[] = [];
  const base = { clock, newId: counter(), onError: (error: unknown) => errors.push(error) };
  const server = createPeer({ ...base, asks: brokerAsks, answers: apiAsks, handlers: apiHandlers() });
  const machine = createPeer({ ...base, asks: apiAsks, answers: brokerAsks, handlers: brokerHandlers(some) });
  const sent: string[] = [];
  const join = (losesAnswers = false) => {
    server.attach((text) => {
      sent.push(text);
      queueMicrotask(() => machine.receive(text));
    });
    machine.attach((text) => {
      if (!losesAnswers) queueMicrotask(() => server.receive(text));
    });
  };
  return { clock, errors, server, machine, sent, join };
}

describe('questions and answers', () => {
  const frame = { session_id: id(1), bytes_most: 1000 };
  const picture = {
    url: 'https://forum.example/',
    at: '2027-01-12T09:00:00.000Z',
    width: 1,
    height: 1,
    content_type: 'image/png' as const,
    base64: 'AAAA',
  };

  test('an answer comes back, and a fault as what it is', async () => {
    const { server, join } = pair({ frame: () => picture });
    join();
    expect(await server.ask('frame', frame)).toEqual(picture);
    await expect(server.ask('live_stop', { live_id: id(2), session_id: id(1) })).rejects.toMatchObject({
      fault: { code: 'no_session' },
    });
  });

  test('a question whose answer was lost is asked again and done once', async () => {
    let done = 0;
    const { server, machine, join, clock } = pair({
      frame: () => {
        done += 1;
        return picture;
      },
    });
    join(true);
    const answer = server.ask('frame', frame);
    await clock.settle();
    expect(done).toBe(1);
    server.detach();
    machine.detach();
    join();
    expect(await answer).toEqual(picture);
    expect(done).toBe(1);
  });

  test('one that is asked again after the wait was over is done once too', async () => {
    let done = 0;
    const { server, join, clock } = pair({
      frame: () => {
        done += 1;
        return picture;
      },
    });
    join(true);
    const first = server.ask('frame', frame, { id: 'the same', waits_ms: 1000 });
    const failed = expect(first).rejects.toThrow(NoAnswerError);
    await clock.settle();
    await clock.advance(1000);
    await failed;
    expect(done).toBe(1);
  });

  test('what is thrown and is no fault stays on its side', async () => {
    const { server, join, errors } = pair({
      frame: () => {
        throw new Error('a secret path');
      },
    });
    join();
    await expect(server.ask('frame', frame)).rejects.toMatchObject({
      fault: { code: 'failed', message: 'frame failed' },
    });
    expect(errors).toHaveLength(1);
  });

  test('an unknown question and a wrong one are faults, and no message at all is an error', async () => {
    const { machine } = pair({});
    const said: string[] = [];
    machine.attach((text) => said.push(text));
    machine.receive(JSON.stringify({ t: 'ask', id: 'a', name: 'shell', args: {} }));
    machine.receive(JSON.stringify({ t: 'ask', id: 'b', name: 'frame', args: { bytes_most: 1 } }));
    await new Promise((resolve) => setImmediate(resolve));
    expect(said.map((text) => JSON.parse(text).fault.code)).toEqual(['invalid', 'invalid']);
    expect(() => machine.receive('hello')).toThrow('no message');
  });

  test('closing fails what is open', async () => {
    const { server } = pair({});
    const answer = server.ask('frame', frame);
    server.close();
    await expect(answer).rejects.toThrow(LinkLostError);
    await expect(server.ask('frame', frame)).rejects.toThrow(LinkLostError);
  });
});

describe('dialling in', () => {
  const welcome = (now: Date): Welcome => ({
    t: 'welcome',
    v: protocolVersion,
    runner: { id: id(9), org_id: id(8), label: 'Studio' },
    pass_keys: [],
    forget: { profile_ids: [], vault_entry_ids: [], recording_ids: [] },
    close_sessions: [],
    update: null,
    now: now.toISOString(),
  });

  function machine(enroll_code?: string) {
    const clock = createClock();
    const sockets: { url: string; events: SocketEvents; sent: string[]; closed: number | null }[] = [];
    const states: LinkState[] = [];
    const identity = newIdentityKey();
    const link = createMachineLink({
      dialer: 'runner',
      origin: 'https://runner.example',
      open(url, _protocol, events) {
        const socket = { url, events, sent: [] as string[], closed: null as number | null };
        sockets.push(socket);
        return {
          send: (text) => socket.sent.push(text),
          close(code) {
            socket.closed = code;
          },
        };
      },
      identity,
      sealing_key: newSealingKey().public_key,
      about: () => ({
        image_kind: 'container',
        version: '1.0.0',
        release_digest: null,
        release_key_id: null,
        signature_ok: null,
        installed_at: null,
        last_update: null,
        health: {},
        sessions_most: 2,
        is_draining: false,
      }),
      sessions: () => [],
      holds: () => ({ profile_ids: [], vault_entry_ids: [], recording_ids: [] }),
      enroll_code,
      handlers: brokerHandlers({ beat: () => ({ health: {}, sessions: [] }) }),
      clock,
      newId: counter(),
      random: () => 0.5,
      onState: (state) => states.push(state),
      onError: () => {},
    });
    const last = () => {
      const socket = sockets.at(-1);
      if (socket === undefined) throw new Error('Nothing was opened');
      return socket;
    };
    const challenge = (nonce: string) =>
      last().events.message(
        JSON.stringify(challengeSchema.parse({ t: 'challenge', v: 1, nonce, at: clock.now().toISOString() })),
      );
    return { clock, sockets, states, link, last, challenge, identity };
  }

  test('it signs the challenge, for its own path, and what it says cannot be changed', () => {
    const { link, last, challenge } = machine();
    const over = link.run();
    expect(last().url).toBe('wss://runner.example/runner');
    challenge('n'.repeat(32));
    const text = last().sent[0] ?? '';
    expect(readDialIn('runner', 'n'.repeat(32), text)).toMatchObject({ ok: true, body: { kind: 'hello' } });
    expect(readDialIn('runner', 'm'.repeat(32), text)).toMatchObject({ ok: false, reason: 'bad_proof' });
    expect(readDialIn('broker', 'n'.repeat(32), text)).toMatchObject({ ok: false, reason: 'bad_proof' });
    const message = JSON.parse(text) as { body: string };
    const changed = JSON.stringify({ ...message, body: message.body.replace('1.0.0', '9.0.0') });
    expect(readDialIn('runner', 'n'.repeat(32), changed)).toMatchObject({ reason: 'bad_proof' });
    const newer = JSON.stringify({ ...message, body: message.body.replace('"v":1', '"v":2') });
    expect(readDialIn('runner', 'n'.repeat(32), newer)).toMatchObject({ reason: 'version' });
    expect(readDialIn('runner', 'n'.repeat(32), '{}')).toMatchObject({ reason: 'malformed' });
    link.stop();
    return over;
  });

  test('it enrols once and says hello after a drop', async () => {
    const { clock, sockets, link, last, challenge } = machine('ABCD-EFGH-JKMN');
    const over = link.run();
    challenge('n'.repeat(32));
    expect(JSON.parse(JSON.parse(last().sent[0] ?? '').body)).toMatchObject({ kind: 'enroll' });
    last().events.message(JSON.stringify(welcome(clock.now())));
    last().events.closed(1006);
    await clock.advance(600);
    expect(sockets).toHaveLength(2);
    challenge('o'.repeat(32));
    expect(JSON.parse(JSON.parse(last().sent[0] ?? '').body)).toMatchObject({ kind: 'hello' });
    link.stop();
    expect(await over).toEqual({ is: 'ended', why: 'stopped' });
  });

  test('a lost welcome is no second enrolment, and the code is used after all when none arrived', async () => {
    const { clock, link, last, challenge } = machine('ABCD-EFGH-JKMN');
    const over = link.run();
    challenge('n'.repeat(32));
    last().events.closed(1006);
    await clock.advance(2000);
    challenge('o'.repeat(32));
    expect(JSON.parse(JSON.parse(last().sent[0] ?? '').body).kind).toBe('hello');
    last().events.message(JSON.stringify({ t: 'refused', reason: 'unknown_key', detail: '' }));
    await clock.advance(5000);
    challenge('p'.repeat(32));
    expect(JSON.parse(JSON.parse(last().sent[0] ?? '').body).kind).toBe('enroll');
    link.stop();
    await over;
  });

  test.each([
    ['revoked', closeCodes.revoked],
    ['replaced', closeCodes.replaced],
  ])('it does not come back when it was %s', async (why, code) => {
    const { clock, sockets, link, last, challenge } = machine();
    const over = link.run();
    challenge('n'.repeat(32));
    last().events.message(JSON.stringify(welcome(clock.now())));
    last().events.closed(code);
    expect(await over).toEqual({ is: 'ended', why });
    await clock.advance(60_000);
    expect(sockets).toHaveLength(1);
  });

  test('a refusal ends it', async () => {
    const { link, last, challenge } = machine('ABCD-EFGH-JKMN');
    const over = link.run();
    challenge('n'.repeat(32));
    last().events.message(JSON.stringify({ t: 'refused', reason: 'code_expired', detail: 'Too late' }));
    expect(await over).toEqual({ is: 'ended', why: 'code_expired' });
  });

  test('a silent line is dead after 30 seconds, and a report waits for the next one', async () => {
    const { clock, sockets, link, last, challenge } = machine();
    const over = link.run();
    challenge('n'.repeat(32));
    last().events.message(JSON.stringify(welcome(clock.now())));
    const report = link.report('session_running', { session_id: id(1) });
    const asked = last().sent.at(-1) ?? '';
    await clock.advance(timing.silence_ms + 1000);
    expect(sockets[0]?.closed).toBe(closeCodes.too_slow);
    expect(sockets).toHaveLength(2);
    challenge('o'.repeat(32));
    last().events.message(JSON.stringify(welcome(clock.now())));
    expect(last().sent.at(-1)).toBe(asked);
    last().events.message(JSON.stringify({ t: 'answer', id: JSON.parse(asked).id, ok: true, data: {} }));
    expect(await report).toEqual({});
    link.stop();
    await over;
  });
});

describe('what both sides read alike', () => {
  test('an address that no read opens, however it is written', () => {
    const closed = ['/logout*', '/*?action=delete*', 'https://forum.example/account/*'];
    const at = (path: string) => isClosedAddress(`https://forum.example${path}`, closed);
    expect(['/logout', '/logout/', '/LogOut?next=/', '/%6Cogout', '//logout'].every(at)).toBe(true);
    expect(at('/post/7?action=delete&id=7')).toBe(true);
    expect(at('/account/email')).toBe(true);
    expect(isClosedAddress('https://other.example/account/email', closed)).toBe(false);
    expect(['/', '/post/logout-is-broken', '/post/7?action=show'].some(at)).toBe(false);
    // The signs of a pattern are letters like any other, but for the star.
    expect(isClosedAddress('https://forum.example/axb', ['/a.b'])).toBe(false);
  });

  test('a sign-in has its name beside its password, and an entry of before has the password alone', () => {
    const packed = packSignIn({ name: ' ravi@codonic.example ', password: 'a "b" ü' });
    expect(readSignIn(packed)).toEqual({ name: 'ravi@codonic.example', password: 'a "b" ü' });
    expect(readSignIn(packSignIn({ name: '', password: 'x' }))).toEqual({ name: null, password: 'x' });
    expect(readSignIn('correct horse')).toEqual({ name: null, password: 'correct horse' });
    expect(() => readSignIn('superseo-sign-in:{"password":"secret-one"}')).toThrow(/^(?!.*secret-one)/);
  });

  test('a machine says how many sessions it takes, and one that says nothing has said nothing', () => {
    const beat = brokerAsks.beat.answer;
    expect(beat.parse({ health: {}, sessions: [] })).toMatchObject({
      sessions_most: null,
      is_draining: false,
    });
    expect(beat.parse({ health: {}, sessions: [], sessions_most: 3, is_draining: true })).toMatchObject({
      sessions_most: 3,
      is_draining: true,
    });
  });
});

test('a look says that it is a still only where it is one, so that an older machine takes every other', () => {
  const read = (step: object) =>
    brokerAsks.read.args.parse({
      session_id: '00000000-0000-4000-8000-000000000001',
      step,
      rules: { hosts: [], platform_hosts: [], search_fields: [], reads_per_hour_most: null },
    }).step;
  expect(read({ kind: 'look' })).toEqual({ kind: 'look' });
  expect(read({ kind: 'look', still: true })).toEqual({ kind: 'look', still: true });
  expect(read({ kind: 'scroll', to: 'down' })).toEqual({ kind: 'scroll', to: 'down' });
  expect(() => read({ kind: 'scroll', to: 'down', still: true })).toThrow();
});
