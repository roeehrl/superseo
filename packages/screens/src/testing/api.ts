/** The API as a page meets it: `fetch`, with the session, the operations and the stream behind it. */

import { backgroundHeader, decodeQuery } from '@superseo/api-contract/ops/address';
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { type Answer, answerSchema, type Refusal } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { type AppDefinition, contractOf } from '../define/app.ts';
import type { Server } from '../define/types.ts';
import type { LiveEvent } from '../live/reader.ts';
import { organizationHeader, type Person } from '../session/session.ts';
import { type Answers, type CallMade, ok, type Reply, refused, type Script } from './answers.ts';

export const apiOrigin = 'https://api.superseo.test';

/** What `/auth` answers beside the session, by its path: `{ link: ok({...}) }`. */
export type AuthAnswers = Readonly<
  Record<string, Reply<unknown> | ((body: Record<string, unknown>) => Reply<unknown>)>
>;

export interface FakeApiOptions<Of extends Server> {
  readonly app: AppDefinition;
  readonly person: Person | null;
  readonly answers?: Answers<Of> | undefined;
  readonly auth?: AuthAnswers | undefined;
  readonly health?: FakeHealth | undefined;
}

/** What `/readyz` says. `down`: the API answers, and its database or its queue does not. `away`: nothing answers. */
export type FakeHealth = 'normal' | 'down' | 'away';

export interface FakeStream {
  readonly isOpen: boolean;
  /** How often it was opened, and with what. */
  readonly openings: readonly URLSearchParams[];
  /** `stream.event('lesson.retired', { kind: 'lessons', id })`. */
  event(name: string, record?: { kind: string; id: string } | null, more?: Partial<LiveEvent>): void;
  progress(record: { kind: string; id: string }): void;
  missed(): void;
  send(name: string, body: unknown, id?: string): void;
  /** The connection drops. While `refuses`, it does not come back. */
  drop(): void;
  refuses: boolean;
}

export interface FakeApi<Of extends Server> {
  readonly fetch: typeof fetch;
  readonly stream: FakeStream;
  /** Every call of an operation, in order. */
  readonly calls: readonly CallMade[];
  callsOf(operation: string): readonly CallMade[];
  /** What was sent to `/auth`. */
  readonly authCalls: readonly { path: string; body: unknown }[];
  /** Changes what is answered from now on. */
  answer(answers: Answers<Of>): void;
  /** Who is signed in from now on, as the server knows it. */
  setPerson(person: Person | null): void;
  /** What a request with these headers is told of its session instead, on every address. Null: as always. */
  setSession(answers: (headers: Headers) => Reply<unknown> | null): void;
  /** Whether a call is on its way. */
  readonly isBusy: boolean;
  /** Nothing gets through while it is true. */
  isAway: boolean;
  /** What the health route says from now on. `normal` where a test says nothing. */
  health: FakeHealth;
  /** What a test did wrong: an operation without an answer, or an answer that its contract does not allow. */
  readonly problems: readonly string[];
}

/** What the frame of every page asks, for a test that does not care. */
const always = (server: Server): Readonly<Record<string, Script<unknown, never>>> => ({
  'gui.prefs_get': ok({
    showing_level: 'checkpoints',
    ...(server === 'main' ? { mode: 'simple', theme: 'day' } : {}),
  }),
});

const expired: Refusal = {
  reason: 'expired',
  next: { text: 'Sign in to continue.', screen: 'SignIn' },
};

const elsewhere: Refusal = {
  reason: 'state',
  needs: 'organization',
  next: { text: 'You are in another organization now. Nothing was changed.' },
};

export function createFakeApi<Of extends Server>(options: FakeApiOptions<Of>): FakeApi<Of> {
  const { app } = options;
  let person = options.person;
  let scripts: Readonly<Record<string, Script<unknown, never> | undefined>> = {
    ...always(app.server),
    ...(options.answers as Readonly<Record<string, Script<unknown, never>>> | undefined),
  };
  const calls: CallMade[] = [];
  const authCalls: { path: string; body: unknown }[] = [];
  const problems: string[] = [];
  let ofSession: (headers: Headers) => Reply<unknown> | null = () => null;
  let onTheirWay = 0;
  const turns = new Map<string, number>();
  /** The calls that got `stuck`, until the test gives another answer. */
  const waiting = new Map<string, readonly (() => void)[]>();
  /** The final answer of each key: the same key again gets it back, and acts no second time. */
  const kept = new Map<string, { readonly input: string; readonly answer: Answer<unknown> }>();
  const byName = new Map(
    Object.entries(app.operations).map(([name, rule]) => [
      `/v1/${name.replace('.', '/')}`,
      { name, effect: rule[0] },
    ]),
  );

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        'content-type': 'application/json',
        'x-request-id': `request-${calls.length + authCalls.length}`,
      },
    });

  const wrong = (problem: string): Response => {
    problems.push(problem);
    return json({ problem }, 500);
  };

  /** An `away` rejects as `fetch` does, and a `broken` answers with no envelope. */
  function plain(reply: Reply<unknown>): Response | null {
    if ('away' in reply) throw new TypeError('Failed to fetch');
    return 'broken' in reply ? json({ error: 'Internal Server Error' }, 500) : null;
  }

  async function scripted(
    name: string,
    input: unknown,
    call: CallMade,
    signal: AbortSignal | null | undefined,
  ): Promise<Reply<unknown> | undefined> {
    const script = scripts[name];
    let reply = script as Reply<unknown> | undefined;
    if (typeof script === 'function') reply = await script(input as never, call as never);
    else if (Array.isArray(script)) {
      const turn = turns.get(name) ?? 0;
      turns.set(name, turn + 1);
      reply = (script as readonly Reply<unknown>[])[Math.min(turn, script.length - 1)];
    }
    if (reply === undefined || !('stuck' in reply)) return reply;
    // It is not on its way for a test that waits until the page is quiet.
    onTheirWay -= 1;
    await new Promise<void>((resolve, reject) => {
      waiting.set(name, [...(waiting.get(name) ?? []), resolve]);
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }).finally(() => {
      onTheirWay += 1;
    });
    return scripted(name, input, call, signal);
  }

  /** What the server refuses, where it compares the two: a page that believes it is in another organization. */
  function isElsewhere(init: RequestInit): boolean {
    if (person?.checks_organization !== true) return false;
    const said = new Headers(init.headers).get(organizationHeader);
    return said !== null && said !== person.org_id;
  }

  async function operate(url: URL, init: RequestInit): Promise<Response> {
    const found = byName.get(url.pathname);
    if (found === undefined) return wrong(`There is no operation at ${url.pathname}`);
    const { name, effect } = found;
    const isRead = (init.method ?? 'GET') === 'GET';
    if (isRead !== (effect === 'READ'))
      return wrong(`${name} is ${effect}, and was called with ${init.method}`);
    if (person === null) return json({ status: 'refused', refusal: expired }, 401);
    if (isElsewhere(init)) return json({ status: 'refused', refusal: elsewhere });

    const contract = await contractOf(app, name);
    const body = isRead
      ? null
      : (JSON.parse(String(init.body)) as { input: unknown; idempotency_key: string; confirm?: boolean });
    const query = Object.fromEntries(url.searchParams);
    const input =
      body === null ? (isBuiltContract(contract) ? decodeQuery(contract.input, query) : query) : body.input;
    if (isBuiltContract(contract)) {
      const checked = contract.input.safeParse(input);
      if (!checked.success)
        return wrong(
          `${name} was called with an input that its contract refuses: ${z.prettifyError(checked.error)}`,
        );
    }
    const call: CallMade = {
      operation: name,
      input,
      key: body?.idempotency_key ?? null,
      confirm: body?.confirm === true,
      background: new Headers(init.headers).has(backgroundHeader),
    };
    calls.push(call);

    const text = JSON.stringify(input);
    const before = call.key === null ? undefined : kept.get(`${name} ${call.key}`);
    if (before !== undefined) {
      if (before.input !== text) return wrong(`${name} used one key for two inputs`);
      return json({ ...before.answer, replayed: true });
    }

    const reply = await scripted(name, input, call, init.signal);
    if (reply === undefined) return wrong(`The test gives no answer for ${name}`);
    const failed = plain(reply);
    if (failed !== null) return failed;

    const answer = JSON.parse(JSON.stringify(reply)) as Answer<unknown>;
    const parsed = answerSchema(isBuiltContract(contract) ? contract.output : z.unknown()).safeParse(answer);
    if (!parsed.success)
      return wrong(
        `The test answers ${name} with what its contract refuses: ${z.prettifyError(parsed.error)}`,
      );
    if (call.key !== null && answer.status !== 'needs_confirm' && answer.status !== 'refused')
      kept.set(`${name} ${call.key}`, { input: text, answer });
    return json(answer);
  }

  async function auth(path: string, init: RequestInit): Promise<Response> {
    const body = init.body === undefined ? {} : (JSON.parse(String(init.body)) as Record<string, unknown>);
    if (path !== 'session') authCalls.push({ path, body });
    const given = options.auth?.[path];
    if (given !== undefined) {
      const reply = typeof given === 'function' ? given(body) : given;
      return plain(reply) ?? json(reply);
    }
    switch (path) {
      case 'session':
        return person === null ? json({ status: 'refused', refusal: expired }, 401) : json(ok(person));
      case 'organization': {
        const chosen = person?.organizations.find(({ org_id }) => org_id === body.org_id);
        if (person === null || chosen === undefined)
          return json(refused('not_found', 'You are not a member of this organization.'));
        person = { ...person, org_id: chosen.org_id, role: chosen.role };
        return json(ok({}));
      }
      // No other organization of the person has a record that this one lacks, unless a test says so.
      case 'organization/of':
        return json(ok({ org_id: null }));
      case 'sign-out':
        person = null;
        return json(ok({}));
      case 'view-as/screen':
        return json(ok({}));
      default:
        return wrong(`The test gives no answer for /auth/${path}`);
    }
  }

  /** The route of chapter 20 section 5. It is asked without a session, and answers with none. */
  function readyz(init: RequestInit): Response {
    if (init.credentials !== 'omit') return wrong('The health route was asked with a session');
    if (api.health === 'away') throw new TypeError('Failed to fetch');
    const isReady = api.health === 'normal';
    return json({ ok: isReady }, isReady ? 200 : 503);
  }

  /* The stream. */
  const encoder = new TextEncoder();
  const openings: URLSearchParams[] = [];
  let open: ReadableStreamDefaultController<Uint8Array> | null = null;
  let number = 100;
  const send = (name: string, body: unknown, id?: string) => {
    if (open === null) throw new Error('No stream is open');
    open.enqueue(
      encoder.encode(
        `${id === undefined ? '' : `id: ${id}\n`}event: ${name}\ndata: ${JSON.stringify(body)}\n\n`,
      ),
    );
  };
  const stream: FakeStream = {
    get isOpen() {
      return open !== null;
    },
    openings,
    refuses: false,
    send,
    event(name, record = null, more = {}) {
      number += 1;
      const event: LiveEvent = {
        number,
        at: '2027-01-12T09:00:00.000Z',
        name,
        record,
        product_id: null,
        state_before: null,
        state_after: null,
        by: null,
        operation: null,
        params: null,
        placeholder: null,
        ...more,
      };
      send('event', event, String(number));
    },
    progress: (record) => send('progress', record),
    missed: () => send('missed', {}),
    drop() {
      open?.close();
      open = null;
    },
  };

  function openStream(url: URL, init: RequestInit): Response {
    if (person === null) return json({ status: 'refused', refusal: expired }, 401);
    if (isElsewhere(init)) return json({ status: 'refused', refusal: elsewhere }, 409);
    openings.push(url.searchParams);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        open = controller;
        // As the server begins: the number that a tab goes on from if this drops at once.
        const cursor = url.searchParams.get('after') ?? String(number);
        controller.enqueue(
          encoder.encode(`id: ${cursor}\nevent: start\ndata: ${JSON.stringify({ cursor })}\n\n`),
        );
      },
      cancel() {
        open = null;
      },
    });
    init.signal?.addEventListener('abort', () => {
      open = null;
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }

  const api: FakeApi<Of> = {
    stream,
    calls,
    authCalls,
    problems,
    isAway: false,
    health: options.health ?? 'normal',
    get isBusy() {
      return onTheirWay > 0;
    },
    callsOf: (operation) => calls.filter((call) => call.operation === operation),
    answer(more) {
      scripts = { ...scripts, ...(more as Readonly<Record<string, Script<unknown, never>>>) };
      for (const name of Object.keys(more)) {
        turns.delete(name);
        for (const go of waiting.get(name) ?? []) go();
        waiting.delete(name);
      }
    },
    setPerson(now) {
      person = now;
    },
    setSession(answers) {
      ofSession = answers;
    },
    fetch: async (target, init = {}) => {
      const url = new URL(String(target));
      init.signal?.throwIfAborted();
      if (api.isAway) throw new TypeError('Failed to fetch');
      if (url.origin !== apiOrigin) return wrong(`The page called ${url.origin}`);
      if (url.pathname === '/readyz') return readyz(init);
      const other = url.pathname === '/auth/sign-out' ? null : ofSession(new Headers(init.headers));
      if (other !== null) return plain(other) ?? json(other, 401);
      if (url.pathname === '/v1/stream') {
        if (stream.refuses) throw new TypeError('Failed to fetch');
        return openStream(url, init);
      }
      if (/^\/v1\/browser-sessions\/[^/]+\/live$/.test(url.pathname)) {
        return json(refused('not_found', 'Live view is not configured in this test.'), 404);
      }
      if (/^\/v1\/chat-runs\/[^/]+\/stream$/.test(url.pathname)) {
        return json(refused('not_found', 'Chat stream is not configured in this test.'), 404);
      }
      const isAuth = url.pathname.startsWith('/auth/');
      onTheirWay += 1;
      try {
        return await (isAuth ? auth(url.pathname.slice('/auth/'.length), init) : operate(url, init));
      } finally {
        onTheirWay -= 1;
      }
    },
  };
  return api;
}
