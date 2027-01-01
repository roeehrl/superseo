/** The edges in a browser. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../src/platform/web/config.ts';
import { browserName } from '../src/platform/web/device.ts';
import { files } from '../src/platform/web/files.ts';
import { life } from '../src/platform/web/life.ts';
import { outside } from '../src/platform/web/outside.ts';
import { push } from '../src/platform/web/push.ts';
import { deviceStore, keptStore, secretStore, tabStore, tabs } from '../src/platform/web/storage.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answering = (body: string) => vi.stubGlobal('fetch', async () => new Response(body));

describe('the configuration', () => {
  it('is what the host of the page says', async () => {
    answering(
      JSON.stringify({
        api_origin: 'https://api.superseo.test/',
        web_push_key: 'key',
        cancel_url: 'https://sandbox.checkout.codonic.dev/pay/cancel/superseo',
      }),
    );
    expect(await readConfig()).toEqual({
      apiOrigin: 'https://api.superseo.test',
      webPushKey: 'key',
      cancelUrl: 'https://sandbox.checkout.codonic.dev/pay/cancel/superseo',
    });
    answering(JSON.stringify({ api_origin: 'http://localhost:8080' }));
    expect(await readConfig()).toEqual({
      apiOrigin: 'http://localhost:8080',
      webPushKey: null,
      cancelUrl: null,
    });
  });
  it.each([
    '',
    'http://billing.test/cancel',
    'https://user:pass@billing.test/cancel',
    'https://user@billing.test/cancel',
    'javascript:x',
    'not-a-url',
  ])('ignores cancel_url %s that is not https or has userinfo', async (cancel_url) => {
    answering(JSON.stringify({ api_origin: 'https://api.superseo.test', cancel_url }));
    expect((await readConfig()).cancelUrl).toBeNull();
  });
  it.each(['<html>', 'null', '{}', '{"api_origin":"javascript:x"}'])('is refused as %s', async (body) => {
    answering(body);
    await expect(readConfig()).rejects.toThrow('address of the API');
  });
});

describe('storage', () => {
  it('lasts as long as the tab, and is not in the store of the device', () => {
    tabStore.set('one', '1');
    expect(tabStore.get('one')).toBe('1');
    expect(localStorage.length).toBe(0);
    tabStore.remove('one');
    expect(tabStore.get('one')).toBeNull();
    expect([keptStore, secretStore]).toEqual([null, null]);
  });
  it('of the device is there for the next tab, and goes at once with the person', () => {
    localStorage.setItem('of another', '1');
    deviceStore?.set('recent', '[]');
    deviceStore?.set('second', '2');
    expect(localStorage.getItem('superseo.device.recent')).toBe('[]');
    expect(sessionStorage.length).toBe(0);
    deviceStore?.clear();
    expect(deviceStore?.get('recent')).toBeNull();
    expect(Object.keys(localStorage)).toEqual(['of another']);
    localStorage.clear();
  });
  it('tells the other tabs of the browser that the session changed, and hears of it from them', async () => {
    const other = new BroadcastChannel('superseo.session');
    try {
      const heard = new Promise((resolve) => {
        other.onmessage = resolve;
      });
      tabs.tell();
      await heard;
      const told = new Promise<void>((resolve) => {
        const stop = tabs.onTold(() => {
          stop();
          resolve();
        });
      });
      other.postMessage('changed');
      await told;
    } finally {
      other.close();
    }
  });
  it('does without where the browser refuses it', () => {
    vi.stubGlobal('sessionStorage', {
      getItem() {
        throw new Error('refused');
      },
    });
    expect(tabStore.get('one')).toBeNull();
  });
});

it('names a browser as a person knows it', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)';
  expect(browserName(`${mac} Chrome/140.0.0.0 Safari/537.36`)).toBe('Chrome on macOS');
  expect(browserName(`${mac} Chrome/140.0.0.0 Safari/537.36 Edg/140.0`)).toBe('Edge on macOS');
  expect(browserName('something else')).toBe('Browser');
});

it('is back when it is seen again, and when the network is', () => {
  const back = vi.fn();
  const changed = vi.fn();
  const ends = [life.onBack(back), life.onChange(changed)];
  window.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('offline'));
  expect(back).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenCalledTimes(2);
  for (const end of ends) end();
  window.dispatchEvent(new Event('online'));
  expect(back).toHaveBeenCalledTimes(2);
});

describe('the page', () => {
  it('asks before it closes only while there are edits', () => {
    let dirty = false;
    const end = outside.beforeLeaving(() => dirty);
    const close = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(close()).toBe(false);
    dirty = true;
    expect(close()).toBe(true);
    end();
    expect(close()).toBe(false);
  });
  it('has the name of the screen, and gives the focus to its title', () => {
    outside.setTitle('Lessons');
    expect(document.title).toBe('Lessons · SuperSEO');
    document.body.innerHTML = '<h1>Menu</h1><div role="main"><h1 id="it">Lessons</h1></div>';
    outside.focusTitle();
    expect(document.activeElement?.id).toBe('it');
    document.body.innerHTML = '';
    outside.focusTitle();
  });
  it('navigates in the same tab for outside.go', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    await outside.go('https://sandbox.checkout.codonic.dev/pay/session-1');
    expect(assign).toHaveBeenCalledWith('https://sandbox.checkout.codonic.dev/pay/session-1');
  });
});

it('sends a chosen file as it is, without the cookie', async () => {
  const sent: RequestInit[] = [];
  let status = 200;
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    sent.push(init);
    return new Response(null, { status });
  });
  const file = new File(['a,b'], 'sites.csv', { type: 'text/csv' });
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
    expect(this.accept).toBe('text/csv');
    Object.defineProperty(this, 'files', { value: [file] });
    this.dispatchEvent(new Event('change'));
  });
  const picked = await files.pick(['text/csv']);
  expect(picked).toMatchObject({ name: 'sites.csv', contentType: 'text/csv', size: 3 });
  await picked?.send('https://files.example/1', { 'x-a': '1' });
  expect(sent).toMatchObject([{ method: 'PUT', body: file, credentials: 'omit', headers: { 'x-a': '1' } }]);
  status = 403;
  await expect(picked?.send('https://files.example/1', {})).rejects.toThrow('403');
});

it('saves a file from its link, and one that was made in the page', async () => {
  const clicked: { href: string; download: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });
  const made: Blob[] = [];
  const revoked = vi.fn();
  vi.useFakeTimers();
  const { createObjectURL, revokeObjectURL } = URL;
  Object.assign(URL, {
    createObjectURL: (blob: Blob) => `blob:made-${made.push(blob)}`,
    revokeObjectURL: revoked,
  });
  try {
    await files.save({ name: 'a.csv', contentType: 'text/csv', link: 'https://files.example/2' });
    await files.save({ name: 'b.csv', contentType: 'text/csv', text: 'é,b' });
    expect(clicked).toEqual([
      { href: 'https://files.example/2', download: 'a.csv' },
      { href: 'blob:made-1', download: 'b.csv' },
    ]);
    expect(made.map(({ type, size }) => [type, size])).toEqual([['text/csv', 4]]);
    expect(revoked).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(revoked.mock.calls).toEqual([['blob:made-1']]);
  } finally {
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    vi.useRealTimers();
  }
});

describe('push', () => {
  const browser = (permission: string) => {
    const listeners = new Set<(event: { data: unknown }) => void>();
    const subscribe = vi.fn(async () => ({
      toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }),
    }));
    const unsubscribe = vi.fn(async () => true);
    const pushManager = { subscribe, getSubscription: async () => ({ unsubscribe }) };
    const register = vi.fn(async (): Promise<object> => ({ pushManager, active: {}, installing: null }));
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission, requestPermission: async () => permission });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register,
        getRegistration: async () => ({ pushManager }),
        addEventListener: (_: string, listen: (event: { data: unknown }) => void) => listeners.add(listen),
        removeEventListener: (_: string, listen: (event: { data: unknown }) => void) =>
          listeners.delete(listen),
      },
    });
    return { subscribe, unsubscribe, listeners, register };
  };
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });
  const config = { apiOrigin: 'https://api.superseo.test', webPushKey: 'AQID_-8', cancelUrl: null };
  const words = { stop: 'Stops', needs_you: 'Needs you' };

  it('is impossible where the browser has none', async () => {
    expect(await push.permission(config)).toBe('impossible');
    expect(await push.register(config, words)).toBeNull();
    await push.forget();
  });
  it('gives the address of this browser once the person said yes', async () => {
    const { subscribe, unsubscribe } = browser('granted');
    expect(await push.permission(config)).toBe('yes');
    expect(await push.register({ ...config, webPushKey: null }, words)).toBeNull();
    expect(await push.register(config, words)).toMatchObject({
      kind: 'web',
      push_address: 'https://push.example/1',
      web_push_keys: { p256dh: 'p', auth: 'a' },
    });
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from([1, 2, 3, 255, 239]),
    });
    await push.forget();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it('is impossible where the installation has no key', async () => {
    browser('default');
    expect(await push.permission({ ...config, webPushKey: null })).toBe('impossible');
    expect(await push.permission(config)).toBe('not_asked');
  });
  it('fails when the build has no service worker, or the worker is thrown out', async () => {
    const { register, subscribe } = browser('granted');
    register.mockRejectedValueOnce(new TypeError('The script has an unsupported MIME type'));
    await expect(push.register(config, words)).rejects.toThrow('MIME type');
    const told: (() => void)[] = [];
    const installing = {
      state: 'installing',
      addEventListener: (_: string, tell: () => void) => told.push(tell),
    };
    register.mockResolvedValueOnce({ active: null, installing });
    const asked = push.register(config, words);
    await vi.waitFor(() => expect(told).toHaveLength(1));
    installing.state = 'redundant';
    told[0]?.();
    await expect(asked).rejects.toThrow('was not installed');
    expect(subscribe).not.toHaveBeenCalled();
  });
  it('takes a no', async () => {
    browser('denied');
    expect(await push.permission(config)).toBe('no');
    expect(await push.register(config, words)).toBeNull();
  });
  it('opens the link of a pressed notice, and nothing of another shape', () => {
    const { listeners } = browser('granted');
    const opened = vi.fn();
    const end = push.onOpened(opened);
    for (const data of [
      null,
      'x',
      { type: 'open' },
      { type: 'other', url: '/a' },
      { type: 'open', url: '/today' },
    ])
      for (const listen of listeners) listen({ data });
    expect(opened.mock.calls).toEqual([['/today']]);
    end();
    expect(listeners.size).toBe(0);
  });
});

it('measures a selected folder locally, returning only file counts and byte totals', async () => {
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
    expect(this.webkitdirectory).toBe(true);
    Object.defineProperty(this, 'files', {
      value: [new File(['abc'], 'private.txt'), new File(['é'], 'private2.txt')],
    });
    this.dispatchEvent(new Event('change'));
  });
  expect(await files.measureFolder?.()).toEqual({ files: 2, bytes: 5 });
  expect(send).not.toHaveBeenCalled();
});
