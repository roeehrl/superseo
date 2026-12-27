/** `public/sw.js`, which is no part of the build: run as a browser runs it. Chapter 05 section 6. */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (event: object) => void;

const script = readFileSync(`${process.cwd()}/public/sw.js`, 'utf8');
const listeners = new Map<string, Listener>();
const windows: { focused: boolean; postMessage: () => void; focus: () => void }[] = [];
const scope = {
  location: { origin: 'https://app.superseo.test' },
  addEventListener: (name: string, listener: Listener) => void listeners.set(name, listener),
  skipWaiting: vi.fn(async () => {}),
  registration: { showNotification: vi.fn(async () => {}) },
  clients: {
    claim: vi.fn(async () => {}),
    matchAll: vi.fn(async () => windows),
    openWindow: vi.fn(async () => {}),
  },
};

/** What the browser does with an event: it keeps the worker until its work has ended. */
async function tell(name: string, event: object = {}): Promise<void> {
  const work: Promise<unknown>[] = [];
  listeners.get(name)?.({ ...event, waitUntil: (one: Promise<unknown>) => void work.push(one) });
  await Promise.all(work);
}
const windowOf = (focused: boolean) => ({ focused, postMessage: vi.fn(), focus: vi.fn(async () => {}) });

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  windows.length = 0;
  runInNewContext(script, { self: scope, URL });
});

it('is at work at once, and answers no request of the page', async () => {
  await tell('install');
  await tell('activate');
  expect(scope.skipWaiting).toHaveBeenCalledOnce();
  expect(scope.clients.claim).toHaveBeenCalledOnce();
  expect([...listeners.keys()].sort()).toEqual(['activate', 'install', 'notificationclick', 'push']);
});

describe('a push', () => {
  const { showNotification } = scope.registration;

  it('is shown with its words, and a second one about the same thing takes its place', async () => {
    const sent = {
      title: 'Bing Webmaster Tools lost its access',
      body: 'No numbers come in.',
      url: 'https://app.superseo.test/connections',
      tag: 'connection.lost:1',
      notification_id: 'n',
      event: 'connection.lost',
    };
    await tell('push', { data: { json: () => sent } });
    expect(showNotification).toHaveBeenCalledWith(sent.title, {
      body: sent.body,
      tag: sent.tag,
      renotify: true,
      data: { url: sent.url },
    });
  });

  it.each([
    ['nothing', undefined],
    ['no JSON', { json: () => JSON.parse('<') }],
    ['another shape', { json: () => null }],
  ])('is shown when it holds %s, as the browser demands', async (_, data) => {
    await tell('push', { data });
    expect(showNotification).toHaveBeenCalledWith('SuperSEO', { body: '', data: { url: '' } });
  });
});

describe('a notice that is pressed', () => {
  const press = async (url?: string) => {
    const close = vi.fn();
    await tell('notificationclick', { notification: { close, data: url === undefined ? null : { url } } });
    expect(close).toHaveBeenCalledOnce();
  };

  it('opens the app where there is no page of it', async () => {
    await press('https://app.superseo.test/connections');
    expect(scope.clients.openWindow).toHaveBeenCalledWith('https://app.superseo.test/connections');
  });

  it('tells the page that is in front, and leaves the going to it', async () => {
    const [behind, before] = [windowOf(false), windowOf(true)];
    windows.push(behind, before);
    await press('https://app.superseo.test/connections');
    expect(before.postMessage).toHaveBeenCalledWith({
      type: 'open',
      url: 'https://app.superseo.test/connections',
    });
    expect(before.focus).toHaveBeenCalledOnce();
    expect(behind.postMessage).not.toHaveBeenCalled();
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  it.each([undefined, 'https://evil.example/connections', 'javascript:alert(1)', '//evil.example'])(
    'opens the start for %s, and no other site',
    async (url) => {
      await press(url);
      expect(scope.clients.openWindow).toHaveBeenCalledWith('https://app.superseo.test/');
    },
  );
});
