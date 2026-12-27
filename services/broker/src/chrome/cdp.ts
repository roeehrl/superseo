/**
 * The browser's debugging channel, over two pipes that only this program holds. There is no port: nothing on
 * the machine, on the network or in a page can reach it (24 section 10, "The control channel").
 *
 * No error here repeats what a command carried, because a command may carry a secret as key presses.
 */
import type { Readable, Writable } from 'node:stream';
import type { Clock } from '@superseo/api-contract/primitives';
import type { ProtocolMapping } from 'devtools-protocol/types/protocol-mapping.js';

type Commands = ProtocolMapping.Commands;
export type CommandName = keyof Commands;
export type ParamsOf<Name extends CommandName> = Commands[Name]['paramsType'][0];
export type ResultOf<Name extends CommandName> = Commands[Name]['returnType'];
type Events = ProtocolMapping.Events;
export type CdpEvent = {
  [Name in keyof Events]: {
    readonly method: Name;
    readonly params: Events[Name][0];
    /** Null: the browser itself. */
    readonly sessionId: string | null;
  };
}[keyof Events];

/** The browser answered that it cannot. The page may have moved on, or the element is gone. */
export class CdpError extends Error {
  constructor(method: string, message: string) {
    super(`${method}: ${message}`);
    this.name = 'CdpError';
  }
}
/** No answer came. Nothing says whether it was done. */
export class NoPageAnswerError extends Error {
  constructor(method: string) {
    super(`The page did not answer ${method}`);
    this.name = 'NoPageAnswerError';
  }
}
export class BrowserGoneError extends Error {
  constructor() {
    super('The browser is gone');
    this.name = 'BrowserGoneError';
  }
}

export interface Cdp {
  /** `sessionId` null is the browser itself. Fails with `NoPageAnswerError` after `waits_ms`. */
  send<Name extends CommandName>(
    method: Name,
    params: ParamsOf<Name>,
    sessionId: string | null,
    waits_ms?: number,
  ): Promise<ResultOf<Name>>;
  on(listener: (event: CdpEvent) => void): void;
}

const answersWithinMs = 20_000;

interface Waiting {
  resolve(result: unknown): void;
  reject(error: Error): void;
}

export function createCdp(options: {
  readonly to: Writable;
  readonly from: Readable;
  /** The clock of the machine, which runs whatever the platform's clock does. */
  readonly pace: Clock;
}): Cdp {
  const { to, from, pace } = options;
  const waiting = new Map<number, Waiting>();
  const listeners: ((event: CdpEvent) => void)[] = [];
  let last = 0;
  let isGone = false;
  let held: Buffer[] = [];

  function receive(text: string): void {
    const message = JSON.parse(text) as {
      id?: number;
      result?: unknown;
      error?: { message: string };
      method?: string;
      params?: unknown;
      sessionId?: string;
    };
    if (message.id === undefined) {
      const event = { method: message.method, params: message.params, sessionId: message.sessionId ?? null };
      for (const listener of listeners) listener(event as CdpEvent);
      return;
    }
    const one = waiting.get(message.id);
    if (message.error !== undefined) one?.reject(new Error(message.error.message));
    else one?.resolve(message.result);
  }

  from.on('data', (piece: Buffer) => {
    let rest = piece;
    for (let end = rest.indexOf(0); end >= 0; end = rest.indexOf(0)) {
      const text = Buffer.concat([...held, rest.subarray(0, end)]).toString('utf8');
      held = [];
      rest = rest.subarray(end + 1);
      receive(text);
    }
    if (rest.length > 0) held.push(rest);
  });
  const gone = () => {
    isGone = true;
    for (const { reject } of [...waiting.values()]) reject(new BrowserGoneError());
  };
  from.on('close', gone);
  from.on('error', gone);
  // Writing to a browser that crashed. `gone` tells everyone who waits.
  to.on('error', gone);

  return {
    on: (listener) => void listeners.push(listener),
    async send(method, params, sessionId, waits_ms = answersWithinMs) {
      if (isGone) throw new BrowserGoneError();
      last += 1;
      const id = last;
      const over = new AbortController();
      try {
        return (await new Promise((resolve, reject) => {
          waiting.set(id, { resolve, reject });
          to.write(
            `${JSON.stringify({ id, method, params: params ?? {}, ...(sessionId === null ? {} : { sessionId }) })}\0`,
          );
          pace.wait(waits_ms, over.signal).then(
            () => reject(new NoPageAnswerError(method)),
            () => {},
          );
        })) as ResultOf<typeof method>;
      } catch (error) {
        if (error instanceof BrowserGoneError || error instanceof NoPageAnswerError) throw error;
        throw new CdpError(method, error instanceof Error ? error.message : 'failed');
      } finally {
        over.abort();
        waiting.delete(id);
      }
    },
  };
}
