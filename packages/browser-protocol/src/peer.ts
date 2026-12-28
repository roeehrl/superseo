/**
 * Questions and answers over one socket, the same for both sides. Every message after the welcome is one of:
 *
 *   { t: 'ask', id, name, args }     a question, by its name in `brokerAsks` or `apiAsks`
 *   { t: 'answer', id, ok, ... }     its answer, or its fault
 *   { t: 'got', id }                 the asker has the answer: the other side forgets it
 *
 * A question that comes twice with one id is done once. The second gets the answer of the first, also over a
 * later socket: a peer lives longer than its socket. That is how a drop does nothing twice (26 section 9).
 */
import type { Clock } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { timing } from './constants.ts';
import { type Asks, type Fault, FaultError, faultSchema } from './shared.ts';

const idText = z.string().min(1).max(100);
const envelopeSchema = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('ask'), id: idText, name: z.string(), args: z.unknown() }),
  z.strictObject({ t: z.literal('answer'), id: idText, ok: z.literal(true), data: z.unknown() }),
  z.strictObject({ t: z.literal('fault'), id: idText, fault: faultSchema }),
  z.strictObject({ t: z.literal('got'), id: idText }),
]);
type Envelope = z.input<typeof envelopeSchema>;

export type ArgsOf<Set extends Asks, Name extends keyof Set> = z.output<Set[Name]['args']>;
export type ArgsTo<Set extends Asks, Name extends keyof Set> = z.input<Set[Name]['args']>;
export type AnswerOf<Set extends Asks, Name extends keyof Set> = z.output<Set[Name]['answer']>;
export type Handlers<Set extends Asks> = {
  readonly [Name in keyof Set]: (
    args: ArgsOf<Set, Name>,
    id: string,
  ) => Promise<z.input<Set[Name]['answer']>> | z.input<Set[Name]['answer']>;
};

/** The socket is gone, and nothing says whether the question was heard. Ask again with the same id. */
export class LinkLostError extends Error {
  constructor() {
    super('The connection was lost before the answer came');
    this.name = 'LinkLostError';
  }
}
export class NoAnswerError extends Error {
  constructor(name: string) {
    super(`${name} was not answered in time`);
    this.name = 'NoAnswerError';
  }
}
/** The other side does not speak the protocol. Close the socket with `closeCodes.bad_message`. */
export class BadMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadMessageError';
  }
}

export interface AskOptions {
  /** To ask again what may have been heard. Left out: a new one. */
  readonly id?: string;
  /** How long to wait. `null`: until there is an answer, over any number of sockets. */
  readonly waits_ms?: number | null;
}

export interface Peer<Mine extends Asks> {
  ask<Name extends keyof Mine & string>(
    name: Name,
    args: ArgsTo<Mine, Name>,
    options?: AskOptions,
  ): Promise<AnswerOf<Mine, Name>>;
  /** A socket is there. What has no answer yet is asked again, in its order. */
  attach(send: (text: string) => void): void;
  /** The socket is gone, and another one may come. */
  detach(): void;
  /** Throws `BadMessageError`. */
  receive(text: string): void;
  /** No socket comes any more: every open question fails with `LinkLostError`. */
  close(): void;
}

interface Waiting {
  readonly text: string;
  settle(envelope: z.output<typeof envelopeSchema>): void;
  fail(error: Error): void;
}

/** So many answers are kept for an asker that never said that it has them. */
const answersKept = 1000;

export interface PeerOptions<Mine extends Asks, Theirs extends Asks> {
  /** What this side asks, and what it is asked. */
  readonly asks: Mine;
  readonly answers: Theirs;
  readonly handlers: Handlers<Theirs>;
  readonly clock: Clock;
  readonly newId: () => string;
  /** A handler threw something that is no `FaultError`. The other side learns only that it failed. */
  readonly onError: (error: unknown, name: string) => void;
}

export function createPeer<Mine extends Asks, Theirs extends Asks>(
  options: PeerOptions<Mine, Theirs>,
): Peer<Mine> {
  const { asks, answers, handlers, clock, newId, onError } = options;
  const waiting = new Map<string, Waiting>();
  /** What was answered, by the id of the question. Null: it is being done. */
  const answered = new Map<string, string | null>();
  let send: ((text: string) => void) | null = null;
  let isClosed = false;

  const say = (envelope: Envelope) => send?.(JSON.stringify(envelope));

  async function answer(id: string, name: string, given: unknown): Promise<void> {
    if (answered.has(id)) {
      const text = answered.get(id);
      if (typeof text === 'string') send?.(text);
      return;
    }
    answered.set(id, null);
    let reply: Envelope;
    try {
      const ask = Object.hasOwn(answers, name) ? answers[name] : undefined;
      if (ask === undefined) throw new FaultError('invalid', `There is no question ${name.slice(0, 50)}`);
      const args = ask.args.safeParse(given);
      if (!args.success) {
        const at = args.error.issues[0]?.path.join('.') ?? '';
        throw new FaultError('invalid', `${name} is wrong at ${at || 'its beginning'}`);
      }
      const data = await handlers[name as keyof Theirs](args.data as never, id);
      reply = { t: 'answer', id, ok: true, data: ask.answer.parse(data) };
    } catch (error) {
      if (!(error instanceof FaultError)) onError(error, name);
      const fault: Fault =
        error instanceof FaultError
          ? error.fault
          : { code: 'failed', message: `${name} failed`, retry_at: null };
      reply = { t: 'fault', id, fault };
    }
    const text = JSON.stringify(reply);
    answered.set(id, text);
    for (const [old, kept] of answered) {
      if (answered.size <= answersKept) break;
      if (kept !== null) answered.delete(old);
    }
    send?.(text);
  }

  return {
    async ask(name, args, { id = newId(), waits_ms } = {}) {
      const ask = asks[name];
      if (ask === undefined) throw new Error(`There is no question ${name}`);
      if (isClosed) throw new LinkLostError();
      const text = JSON.stringify({ t: 'ask', id, name, args: ask.args.parse(args) } satisfies Envelope);
      const over = new AbortController();
      const lasts = waits_ms === undefined ? (ask.waits_ms ?? timing.answer_ms) : waits_ms;
      try {
        const envelope = await new Promise<z.output<typeof envelopeSchema>>((resolve, reject) => {
          waiting.set(id, { text, settle: resolve, fail: reject });
          send?.(text);
          if (lasts === null) return;
          clock.wait(lasts, over.signal).then(
            () => reject(new NoAnswerError(name)),
            () => {},
          );
        });
        if (envelope.t === 'fault') {
          const { code, message, retry_at } = envelope.fault;
          throw new FaultError(code, message, retry_at === null ? null : new Date(retry_at));
        }
        if (envelope.t !== 'answer') throw new BadMessageError(`${name} got no answer`);
        const data = ask.answer.safeParse(envelope.data);
        if (!data.success) throw new BadMessageError(`The answer to ${name} has another shape`);
        return data.data as never;
      } finally {
        over.abort();
        waiting.delete(id);
        say({ t: 'got', id });
      }
    },

    attach(next) {
      send = next;
      for (const { text } of waiting.values()) next(text);
    },
    detach() {
      send = null;
    },

    receive(text) {
      let envelope: z.output<typeof envelopeSchema>;
      try {
        envelope = envelopeSchema.parse(JSON.parse(text));
      } catch {
        throw new BadMessageError('This is no message of the protocol');
      }
      if (envelope.t === 'ask') void answer(envelope.id, envelope.name, envelope.args);
      else if (envelope.t === 'got') {
        if (typeof answered.get(envelope.id) === 'string') answered.delete(envelope.id);
      } else waiting.get(envelope.id)?.settle(envelope);
    },

    close() {
      isClosed = true;
      send = null;
      for (const { fail } of [...waiting.values()]) fail(new LinkLostError());
    },
  };
}
