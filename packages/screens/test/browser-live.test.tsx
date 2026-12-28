/** Tests for `useBrowserLive(sessionId, options)` (`GET /v1/browser-sessions/:id/live`). */
import { fixedId } from '@superseo/testing/ids';
import { act, screen as page, waitFor } from '@testing-library/react';
import { useMemo } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineContext, useEngine } from '../src/define/engine.ts';
import { type BrowserLiveView, useBrowserLive } from '../src/live/index.ts';
import type { LiveSocket, OpenSocket } from '../src/platform/types.ts';
import { main, mainAnswers, pages } from './frames.tsx';

afterEach(() => {
  delete pages.BrowserSession;
});

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  readonly protocol: string | string[] | undefined;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  private listeners = new Map<string, Set<(event: { data?: unknown }) => void>>();

  constructor(url: string, protocol?: string | string[]) {
    this.url = url;
    this.protocol = protocol;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
    this.emit('close', {});
  }

  emit(type: string, event: { data?: unknown }): void {
    if (type === 'open') this.readyState = 1;
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

let latestView: BrowserLiveView | null = null;

function Probe({ sessionId, enabled }: { sessionId: string | null; enabled: boolean }) {
  const view = useBrowserLive(sessionId, { enabled });
  latestView = view;
  return (
    <>
      <span data-testid="state">{view.state}</span>
      <span data-testid="may-type">{String(view.mayType)}</span>
      <span data-testid="url">{view.frame?.url ?? ''}</span>
      <span data-testid="blank">{view.blankWhy ?? ''}</span>
      <span data-testid="ended">{view.endedWhy ?? ''}</span>
    </>
  );
}

function WithFetch({
  sessionId,
  enabled,
  fetchImpl,
  openSocket,
}: {
  sessionId: string | null;
  enabled: boolean;
  fetchImpl: typeof fetch;
  openSocket: OpenSocket | null;
}) {
  const engine = useEngine();
  const wrapped = useMemo(
    () => ({ ...engine, platform: { ...engine.platform, fetch: fetchImpl, openSocket } }),
    [engine, fetchImpl, openSocket],
  );
  return (
    <EngineContext value={wrapped}>
      <Probe sessionId={sessionId} enabled={enabled} />
    </EngineContext>
  );
}

describe('useBrowserLive', () => {
  it('requests a pass, opens the websocket with subprotocol, acks frames, sends input, and closes on ended', async () => {
    FakeWebSocket.instances = [];
    const openSocket: OpenSocket = (url, protocol) =>
      new FakeWebSocket(url, protocol) as unknown as LiveSocket;

    const sessionId = fixedId('session', 'live');
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const baseFetch = globalThis.fetch;
    const fetchImpl: typeof fetch = async (url, init) => {
      const target = String(url);
      if (target.includes(`/v1/browser-sessions/${sessionId}/live`)) {
        seen.push({ url: target, init });
        return new Response(
          JSON.stringify({
            pass: 'one-time-pass',
            expires_at: '2027-01-12T09:00:30.000Z',
            mode: 'watch',
            subprotocol: 'superseo.live.v1',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return baseFetch(url, init);
    };

    pages.BrowserSession = () => (
      <WithFetch sessionId={sessionId} enabled fetchImpl={fetchImpl} openSocket={openSocket} />
    );
    const drawn = await main.renderScreen('BrowserSession', {
      params: { session: sessionId },
      answers: mainAnswers,
    });
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));

    expect(seen[0]?.url).toContain(`/v1/browser-sessions/${sessionId}/live?mode=watch`);
    const ws = FakeWebSocket.instances[0];
    expect(ws?.url).toContain(`/v1/browser-sessions/${sessionId}/live?pass=one-time-pass`);
    expect(ws?.url.startsWith('wss://')).toBe(true);
    expect(ws?.protocol).toBe('superseo.live.v1');

    await act(async () => {
      ws?.emit('open', {});
      ws?.emit('message', {
        data: JSON.stringify({
          t: 'state',
          session_state: 'handoff',
          hands: 'person',
          may_type: true,
          handoff_id: null,
        }),
      });
      ws?.emit('message', {
        data: JSON.stringify({
          t: 'frame',
          n: 7,
          url: 'https://accounts.google.com',
          at: '2027-01-12T09:00:00.000Z',
          width: 1280,
          height: 720,
          content_type: 'image/png',
          base64: 'AAAA',
        }),
      });
    });

    await waitFor(() => expect(page.getByTestId('url').textContent).toBe('https://accounts.google.com'));
    expect(page.getByTestId('may-type').textContent).toBe('true');
    expect(ws?.sent.map((m) => JSON.parse(m))).toContainEqual({ t: 'shown', n: 7 });
    expect(latestView?.sendInput([{ kind: 'text', text: '123456' }])).toBe(true);
    expect(ws?.sent.map((m) => JSON.parse(m))).toContainEqual({
      t: 'input',
      events: [{ kind: 'text', text: '123456' }],
    });

    await act(async () => {
      ws?.emit('message', { data: JSON.stringify({ t: 'ended', why: 'session_over' }) });
    });
    expect(page.getByTestId('ended').textContent).toBe('session_over');
    expect(page.getByTestId('may-type').textContent).toBe('false');
    expect(ws?.closed).toBe(true);
    drawn.unmount();
  });

  it('falls back cleanly when pass GET fails', async () => {
    const openSocket: OpenSocket = (url, protocol) =>
      new FakeWebSocket(url, protocol) as unknown as LiveSocket;
    const sessionId = fixedId('session', 'unavailable');
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}', { status: 404 }));
    pages.BrowserSession = () => (
      <WithFetch sessionId={sessionId} enabled fetchImpl={fetchImpl} openSocket={openSocket} />
    );
    await main.renderScreen('BrowserSession', {
      params: { session: sessionId },
      answers: mainAnswers,
    });
    await waitFor(() => expect(page.getByTestId('state').textContent).toBe('unavailable'));
    expect(latestView?.sendInput([{ kind: 'text', text: '123456' }])).toBe(false);
  });
});
