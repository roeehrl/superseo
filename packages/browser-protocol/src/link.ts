/**
 * The machine's side of the connection: it dials in, proves who it is, and dials again after a drop. The cloud
 * broker, a runner and the fake broker of the tests all use this one, so there is one code path. Which library
 * opens the socket is the caller's: `open` gives the four things that are needed of it.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import { closeCodes, type Dialer, dialPaths, subprotocol, timing } from './constants.ts';
import {
  challengeSchema,
  type DialRefused,
  dialIn,
  type HeldSession,
  type Holds,
  type MachineAbout,
  refusedSchema,
  type Welcome,
  welcomeSchema,
} from './dial.ts';
import type { KeyPair } from './keys.ts';
import { BadMessageError, createPeer, type Handlers, type Peer } from './peer.ts';
import { type ApiAsks, apiAsks } from './to-api.ts';
import { type BrokerAsks, brokerAsks } from './to-broker.ts';

export interface MachineSocket {
  send(text: string): void;
  close(code: number, reason: string): void;
}
export interface SocketEvents {
  message(text: string): void;
  /** Once, also when it never opened: then with 1006. */
  closed(code: number): void;
}
/** Opens a WebSocket with this subprotocol, `messageBytesMost` as its largest message. */
export type OpenSocket = (url: string, protocol: string, events: SocketEvents) => MachineSocket;

/** The address to dial, from the origin of the runners' host. */
export const dialUrl = (origin: string, dialer: Dialer): string =>
  `${origin.replace(/^http/, 'ws')}${dialPaths[dialer]}`;

export type LinkState =
  | { readonly is: 'dialling' }
  | { readonly is: 'up'; readonly welcome: Welcome }
  /** It dials again by itself. */
  | { readonly is: 'down'; readonly code: number }
  /** It is over: refused, revoked, replaced or stopped. */
  | { readonly is: 'ended'; readonly why: DialRefused['reason'] | 'revoked' | 'replaced' | 'stopped' };

export interface LinkOptions {
  readonly dialer: Dialer;
  /** RUNNER_ORIGIN of the server, such as https://runner.example.com. */
  readonly origin: string;
  readonly open: OpenSocket;
  /** The Ed25519 pair, made on the machine at its first start and kept there. */
  readonly identity: KeyPair;
  /** The public half of the X25519 pair, in base64 in the dial-in. */
  readonly sealing_key: Uint8Array;
  /** Read at each dial-in. */
  readonly about: () => MachineAbout;
  readonly sessions: () => readonly HeldSession[];
  readonly holds: () => Holds;
  /** The one-time code that the person typed, until the machine is enrolled. */
  readonly enroll_code?: string | undefined;
  readonly handlers: Handlers<BrokerAsks>;
  readonly clock: Clock;
  readonly newId: () => string;
  /** From 0 to 1, so that many machines do not come back at the same moment. */
  readonly random?: () => number;
  readonly onState: (state: LinkState) => void;
  readonly onError: (error: unknown, where: string) => void;
}

export interface MachineLink {
  /** Asks the platform. Fails when no answer comes in time. For `code_source`, `secret_use`, `live_frame`. */
  readonly ask: Peer<ApiAsks>['ask'];
  /** Reports what happened. It is sent again after each drop until the platform has it. */
  readonly report: Peer<ApiAsks>['ask'];
  /** Dials in and stays connected until it is stopped or refused for good. */
  run(): Promise<LinkState>;
  /** Closes the socket. `run` ends. */
  stop(): void;
}

export function createMachineLink(options: LinkOptions): MachineLink {
  const { dialer, identity, clock, onState, onError, random = Math.random } = options;
  const peer = createPeer({
    asks: apiAsks,
    answers: brokerAsks,
    handlers: options.handlers,
    clock,
    newId: options.newId,
    onError,
  });
  const stopped = new AbortController();
  let code = options.enroll_code;
  /** The welcome of an enrolment may have been lost: then the machine is known already. */
  let mayBeKnown = false;

  const body = (enrolling: boolean) => {
    const same = {
      v: 1 as const,
      public_key: Buffer.from(identity.public_key).toString('base64'),
      sealing_key: Buffer.from(options.sealing_key).toString('base64'),
      about: options.about(),
    };
    return enrolling && code !== undefined
      ? { kind: 'enroll' as const, ...same, code }
      : { kind: 'hello' as const, ...same, sessions: [...options.sessions()], holds: options.holds() };
  };

  /** One socket, from its opening to its end. */
  function once(): Promise<{ code: number; refused: DialRefused | null; wasUp: boolean }> {
    onState({ is: 'dialling' });
    const enrolling = code !== undefined && !mayBeKnown;
    return new Promise((resolve) => {
      let phase: 'challenge' | 'answer' | 'up' = 'challenge';
      let refused: DialRefused | null = null;
      let isOver = false;
      const isUp = () => phase === 'up';
      let heardAt = clock.now().getTime();
      const over = new AbortController();
      const end = (closeCode: number) => {
        if (isOver) return;
        isOver = true;
        over.abort();
        stopped.signal.removeEventListener('abort', leave);
        if (isUp()) peer.detach();
        resolve({ code: closeCode, refused, wasUp: isUp() });
      };
      const giveUp = (closeCode: number, reason: string) => {
        socket.close(closeCode, reason);
        // A dead network never says that the socket is closed.
        end(closeCode);
      };
      const leave = () => giveUp(1000, 'stopped');
      const read = (text: string) => {
        heardAt = clock.now().getTime();
        if (phase === 'up') {
          peer.receive(text);
          return;
        }
        const said: unknown = JSON.parse(text);
        if (phase === 'challenge') {
          const { nonce } = challengeSchema.parse(said);
          phase = 'answer';
          if (enrolling) mayBeKnown = true;
          socket.send(dialIn(dialer, nonce, identity, body(enrolling)));
          return;
        }
        const refusal = refusedSchema.safeParse(said);
        if (refusal.success) {
          refused = refusal.data;
          giveUp(closeCodes.refused, 'refused');
          return;
        }
        const welcome = welcomeSchema.parse(said);
        phase = 'up';
        code = undefined;
        onState({ is: 'up', welcome });
        peer.attach((message) => socket.send(message));
      };
      const socket = options.open(dialUrl(options.origin, dialer), subprotocol, {
        message(text) {
          if (isOver) return;
          try {
            read(text);
          } catch (error) {
            onError(
              error instanceof BadMessageError ? error : new BadMessageError('Not this protocol'),
              'link',
            );
            giveUp(closeCodes.bad_message, 'bad message');
          }
        },
        closed: end,
      });
      stopped.signal.addEventListener('abort', leave, { once: true });
      if (stopped.signal.aborted) leave();
      void (async () => {
        await clock.wait(timing.dial_in_ms, over.signal);
        if (!isUp()) giveUp(closeCodes.too_slow, 'no welcome');
        // The server asks for a beat every 10 seconds. Without one the line is dead, whatever it looks like.
        for (;;) {
          const left = heardAt + timing.silence_ms - clock.now().getTime();
          if (left <= 0) return giveUp(closeCodes.too_slow, 'silence');
          await clock.wait(left, over.signal);
        }
      })().catch(() => {});
    });
  }

  return {
    ask: (name, args, given) => peer.ask(name, args, given),
    report: (name, args, given) => peer.ask(name, args, { waits_ms: null, ...given }),
    stop: () => stopped.abort(),
    async run() {
      let tries = 0;
      const ended = (why: Extract<LinkState, { is: 'ended' }>['why']): LinkState => {
        peer.close();
        const state = { is: 'ended', why } as const;
        onState(state);
        return state;
      };
      for (;;) {
        if (stopped.signal.aborted) return ended('stopped');
        const { code: closed, refused, wasUp } = await once();
        if (stopped.signal.aborted) return ended('stopped');
        if (refused?.reason === 'unknown_key' && code !== undefined && mayBeKnown) {
          // The enrolment had not arrived after all.
          mayBeKnown = false;
        } else if (refused !== null && refused.reason !== 'not_configured') return ended(refused.reason);
        if (closed === closeCodes.revoked) return ended('revoked');
        if (closed === closeCodes.replaced) return ended('replaced');
        if (closed === closeCodes.bad_message) return ended('malformed');
        onState({ is: 'down', code: closed });
        tries = wasUp ? 0 : tries + 1;
        const waits = timing.reconnect_ms[Math.min(tries, timing.reconnect_ms.length - 1)] ?? 15_000;
        try {
          await clock.wait(Math.round(waits * (0.67 + 0.66 * random())), stopped.signal);
        } catch {
          return ended('stopped');
        }
      }
    },
  };
}
