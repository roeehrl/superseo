/**
 * Live view socket for one browser session: `GET /v1/browser-sessions/:id/live`.
 *
 * Step 1 fetches a single-use pass (good for 30s) with the caller's session headers.
 * Step 2 opens a WebSocket with `?pass=` and the returned subprotocol.
 * Nothing shown or sent here is stored, cached, or logged.
 */
import type { Refusal } from '@superseo/api-contract/primitives';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEngine } from '../define/engine.ts';
import type { LiveSocket } from '../platform/types.ts';
import { organizationHeader } from '../session/session.ts';
import { streamHeaders } from './reader.ts';

export type BrowserLiveMode = 'watch' | 'replay';
export type BrowserLiveState = 'idle' | 'connecting' | 'live' | 'ended' | 'unavailable';
export type BrowserLiveHands = 'agent' | 'nobody' | 'person';
export type BrowserLiveBlankReason = 'person_types' | 'away' | 'secret';
export type BrowserLiveEndReason =
  'session_over' | 'not_allowed' | 'time_over' | 'not_kept' | 'away' | 'server_restarts';

export interface BrowserLiveFrame {
  readonly n: number;
  readonly url: string;
  readonly at: string;
  readonly width: number;
  readonly height: number;
  readonly content_type: string;
  readonly base64: string;
}

export type BrowserLiveInput =
  | { readonly kind: 'move'; readonly x: number; readonly y: number }
  | {
      readonly kind: 'button';
      readonly is_down: boolean;
      readonly button: 'left' | 'middle' | 'right';
      readonly clicks?: number;
      readonly x: number;
      readonly y: number;
      readonly held?: readonly ('alt' | 'control' | 'meta' | 'shift')[];
    }
  | {
      readonly kind: 'wheel';
      readonly x: number;
      readonly y: number;
      readonly dx: number;
      readonly dy: number;
    }
  | {
      readonly kind: 'key';
      readonly is_down: boolean;
      readonly key: string;
      readonly held?: readonly ('alt' | 'control' | 'meta' | 'shift')[];
    }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'go'; readonly to: 'back' | 'forward' | 'reload' }
  | { readonly kind: 'tab'; readonly tab: number };

export interface BrowserLiveView {
  readonly state: BrowserLiveState;
  readonly sessionState: string | null;
  readonly hands: BrowserLiveHands | null;
  readonly mayType: boolean;
  readonly handoffId: string | null;
  readonly frame: BrowserLiveFrame | null;
  readonly blankWhy: BrowserLiveBlankReason | null;
  readonly notTakenWhy: string | null;
  readonly endedWhy: BrowserLiveEndReason | null;
  readonly refusal: Refusal | null;
  /** Sends input events directly over the open live socket when `mayType` is true. Never stores or logs them. */
  sendInput(events: readonly BrowserLiveInput[]): boolean;
}

interface PassAnswer {
  readonly pass: string;
  readonly expires_at: string;
  readonly mode: BrowserLiveMode;
  readonly subprotocol: string;
}

interface Snapshot {
  readonly state: BrowserLiveState;
  readonly sessionState: string | null;
  readonly hands: BrowserLiveHands | null;
  readonly mayType: boolean;
  readonly handoffId: string | null;
  readonly frame: BrowserLiveFrame | null;
  readonly blankWhy: BrowserLiveBlankReason | null;
  readonly notTakenWhy: string | null;
  readonly endedWhy: BrowserLiveEndReason | null;
  readonly refusal: Refusal | null;
}

const idleSnapshot: Snapshot = {
  state: 'idle',
  sessionState: null,
  hands: null,
  mayType: false,
  handoffId: null,
  frame: null,
  blankWhy: null,
  notTakenWhy: null,
  endedWhy: null,
  refusal: null,
};

const wsOriginOf = (apiOrigin: string): string => {
  const url = new URL(apiOrigin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.origin;
};

const isPassAnswer = (value: unknown): value is PassAnswer =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as PassAnswer).pass === 'string' &&
  typeof (value as PassAnswer).subprotocol === 'string' &&
  (value as PassAnswer).pass !== '' &&
  (value as PassAnswer).subprotocol !== '';

const isFrame = (value: Record<string, unknown>): value is BrowserLiveFrame & Record<string, unknown> =>
  typeof value.n === 'number' &&
  typeof value.url === 'string' &&
  typeof value.at === 'string' &&
  typeof value.width === 'number' &&
  typeof value.height === 'number' &&
  typeof value.content_type === 'string' &&
  typeof value.base64 === 'string';

export interface UseBrowserLiveOptions {
  readonly enabled?: boolean | undefined;
  readonly mode?: BrowserLiveMode | undefined;
}

export function useBrowserLive(
  sessionId: string | null,
  options: UseBrowserLiveOptions = {},
): BrowserLiveView {
  const { enabled = true, mode = 'watch' } = options;
  const { config, platform, session } = useEngine();
  const [snap, setSnap] = useState<Snapshot>(idleSnapshot);
  const socketRef = useRef<LiveSocket | null>(null);
  const mayTypeRef = useRef(false);

  const active = enabled && sessionId !== null;

  useEffect(() => {
    mayTypeRef.current = false;
    if (!active || sessionId === null) {
      setSnap(idleSnapshot);
      return;
    }

    const openSocket = platform.openSocket;
    if (openSocket === null) {
      setSnap({ ...idleSnapshot, state: 'unavailable' });
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    let socket: LiveSocket | null = null;
    let endedByMessage = false;

    setSnap({ ...idleSnapshot, state: 'connecting' });

    const closeSocket = () => {
      if (socketRef.current === socket) socketRef.current = null;
      mayTypeRef.current = false;
      const current = socket;
      socket = null;
      if (current !== null && current.readyState <= 1) {
        try {
          current.close();
        } catch {
          // Closing an already-closed socket needs no handling.
        }
      }
    };

    async function connect(id: string, open: NonNullable<typeof platform.openSocket>): Promise<void> {
      const now = session.get();
      const org = now.state === 'signed_in' && now.person.checks_organization ? now.person.org_id : null;
      const headers = streamHeaders({
        bearer: session.bearer,
        supportSession: session.viewAs.get,
      });
      headers.accept = 'application/json';
      if (org !== null) headers[organizationHeader] = org;

      const passUrl = `${config.apiOrigin}/v1/browser-sessions/${encodeURIComponent(id)}/live?mode=${encodeURIComponent(mode)}`;
      const response = await platform.fetch(passUrl, {
        method: 'GET',
        headers,
        signal,
        cache: 'no-store',
        credentials: session.bearer === undefined ? 'include' : 'omit',
      });
      if (signal.aborted) return;
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { refusal?: Refusal } | null;
        if (!signal.aborted) {
          setSnap({ ...idleSnapshot, state: 'unavailable', refusal: body?.refusal ?? null });
        }
        return;
      }
      const passBody: unknown = await response.json().catch(() => null);
      if (signal.aborted) return;
      if (!isPassAnswer(passBody)) {
        setSnap({ ...idleSnapshot, state: 'unavailable' });
        return;
      }

      const wsUrl = `${wsOriginOf(config.apiOrigin)}/v1/browser-sessions/${encodeURIComponent(id)}/live?pass=${encodeURIComponent(passBody.pass)}`;
      const ws = open(wsUrl, passBody.subprotocol);
      socket = ws;
      socketRef.current = ws;

      ws.addEventListener('open', () => {
        if (signal.aborted || socket !== ws) return;
        setSnap((prev) => ({ ...prev, state: 'live' }));
      });

      ws.addEventListener('message', (event) => {
        if (signal.aborted || socket !== ws || typeof event.data !== 'string') return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          return;
        }
        if (typeof parsed !== 'object' || parsed === null) return;
        const msg = parsed as Record<string, unknown>;
        switch (msg.t) {
          case 'state': {
            const mayType = msg.may_type === true;
            mayTypeRef.current = mayType;
            const hands =
              msg.hands === 'agent' || msg.hands === 'nobody' || msg.hands === 'person' ? msg.hands : null;
            setSnap((prev) => ({
              ...prev,
              state: 'live',
              sessionState: typeof msg.session_state === 'string' ? msg.session_state : prev.sessionState,
              hands,
              mayType,
              handoffId: typeof msg.handoff_id === 'string' ? msg.handoff_id : null,
              notTakenWhy: null,
            }));
            break;
          }
          case 'frame': {
            if (!isFrame(msg)) return;
            const frame: BrowserLiveFrame = {
              n: msg.n,
              url: msg.url,
              at: msg.at,
              width: msg.width,
              height: msg.height,
              content_type: msg.content_type,
              base64: msg.base64,
            };
            setSnap((prev) => ({ ...prev, state: 'live', frame, blankWhy: null }));
            if (ws.readyState === 1) {
              try {
                ws.send(JSON.stringify({ t: 'shown', n: frame.n }));
              } catch {
                // Socket may close between frame arrival and ack.
              }
            }
            break;
          }
          case 'blank': {
            const blankWhy =
              msg.why === 'person_types' || msg.why === 'away' || msg.why === 'secret' ? msg.why : 'away';
            setSnap((prev) => ({ ...prev, frame: null, blankWhy }));
            break;
          }
          case 'not_taken': {
            setSnap((prev) => ({
              ...prev,
              notTakenWhy: typeof msg.why === 'string' ? msg.why : null,
            }));
            break;
          }
          case 'ended': {
            endedByMessage = true;
            mayTypeRef.current = false;
            const endedWhy =
              msg.why === 'session_over' ||
              msg.why === 'not_allowed' ||
              msg.why === 'time_over' ||
              msg.why === 'not_kept' ||
              msg.why === 'away' ||
              msg.why === 'server_restarts'
                ? msg.why
                : 'away';
            setSnap((prev) => ({ ...prev, state: 'ended', frame: null, mayType: false, endedWhy }));
            closeSocket();
            break;
          }
        }
      });

      ws.addEventListener('error', () => {
        if (signal.aborted || socket !== ws || endedByMessage) return;
        mayTypeRef.current = false;
        setSnap((prev) =>
          prev.state === 'ended' ? prev : { ...prev, state: 'unavailable', frame: null, mayType: false },
        );
      });

      ws.addEventListener('close', () => {
        if (socketRef.current === ws) socketRef.current = null;
        if (signal.aborted || socket !== ws || endedByMessage) return;
        socket = null;
        mayTypeRef.current = false;
        setSnap((prev) =>
          prev.state === 'ended' ? prev : { ...prev, state: 'unavailable', frame: null, mayType: false },
        );
      });
    }

    connect(sessionId, openSocket).catch(() => {
      if (!signal.aborted) {
        setSnap({ ...idleSnapshot, state: 'unavailable' });
      }
    });

    return () => {
      controller.abort();
      closeSocket();
    };
  }, [active, sessionId, mode, config.apiOrigin, platform, session]);

  const sendInput = useCallback((events: readonly BrowserLiveInput[]): boolean => {
    const ws = socketRef.current;
    if (!mayTypeRef.current || ws === null || ws.readyState !== 1 || events.length === 0) return false;
    try {
      ws.send(JSON.stringify({ t: 'input', events }));
      return true;
    } catch {
      return false;
    }
  }, []);

  return { ...snap, sendInput };
}
