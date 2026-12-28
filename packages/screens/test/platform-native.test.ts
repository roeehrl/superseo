/** The edges on a phone, over the modules of Expo as this test plays them. A real phone has to confirm them. */
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  secrets: new Map<string, string>(),
  options: [] as unknown[],
  files: new Map<string, string>(),
  lock: 3,
  opens: true,
  granted: true,
  canAskAgain: true,
  channels: [] as string[],
  last: null as unknown,
  listeners: new Set<(response: unknown) => void>(),
  back: { type: 'success', url: '' } as { type: string; url: string },
  asked: [] as string[],
  shared: [] as unknown[],
  os: 'android',
  calendars: [{ timeZone: 'Asia/Jerusalem' }] as { timeZone: string | null }[],
  project: 'project' as string | undefined,
  picked: null as null | { uri: string; name: string; mimeType?: string; size?: number },
  uploads: [] as unknown[],
  status: 200,
}));

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (name: string) => phone.secrets.get(name) ?? null,
  setItemAsync: async (name: string, value: string, options: unknown) => {
    phone.options.push(options);
    phone.secrets.set(name, value);
  },
  deleteItemAsync: async (name: string) => void phone.secrets.delete(name),
}));
vi.mock('expo-crypto', async () => {
  const { createHash: hash } = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomBytes: (count: number) => new Uint8Array(count).fill(251),
    digest: async (_: string, bytes: Uint8Array) =>
      new Uint8Array(hash('sha256').update(bytes).digest()).buffer,
    digestStringAsync: async (_: string, text: string) => hash('sha256').update(text).digest('hex'),
  };
});
vi.mock('expo-file-system', () => {
  const pathOf = (...parts: unknown[]) =>
    parts.map((part) => (typeof part === 'string' ? part : (part as { uri: string }).uri)).join('/');
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = pathOf(...parts);
    }
    get exists() {
      return [...phone.files.keys()].some((name) => name.startsWith(this.uri));
    }
    create() {}
    delete() {
      for (const name of [...phone.files.keys()]) if (name.startsWith(this.uri)) phone.files.delete(name);
    }
  }
  class File {
    uri: string;
    size = 3;
    constructor(...parts: unknown[]) {
      this.uri = pathOf(...parts);
    }
    get exists() {
      return phone.files.has(this.uri);
    }
    create() {
      phone.files.set(this.uri, '');
    }
    delete() {
      phone.files.delete(this.uri);
    }
    async move(to: File, { overwrite = false } = {}) {
      if (to.exists && !overwrite) throw new Error('The file is there');
      phone.files.set(to.uri, await this.text());
      phone.files.delete(this.uri);
    }
    write(text: string) {
      phone.files.set(this.uri, text);
    }
    async text() {
      return phone.files.get(this.uri) ?? '';
    }
    async upload(address: string, options: unknown) {
      phone.uploads.push([address, options]);
      return { status: phone.status };
    }
    static async downloadFileAsync(link: string, file: File) {
      phone.files.set(file.uri, link);
      return file;
    }
  }
  return { Directory, File, Paths: { cache: 'cache' } };
});
vi.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0 },
  getEnrolledLevelAsync: async () => phone.lock,
  authenticateAsync: async ({ promptMessage }: { promptMessage: string }) => {
    phone.asked.push(promptMessage);
    return { success: phone.opens };
  },
}));
vi.mock('expo-web-browser', () => ({
  openAuthSessionAsync: async (address: string, back: string) => {
    phone.asked.push(address, back);
    return phone.back;
  },
}));
vi.mock('expo-constants', () => ({
  default: {
    get expoConfig() {
      return { extra: { api_origin: 'https://api.superseo.test', eas: { projectId: phone.project } } };
    },
  },
}));
vi.mock('expo-device', () => ({ deviceName: null, modelName: 'Pixel 12' }));
vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-GB' }],
  getCalendars: () => phone.calendars,
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { MAX: 7, DEFAULT: 5 },
  setNotificationHandler: () => {},
  getPermissionsAsync: async () => ({ granted: phone.granted, canAskAgain: phone.canAskAgain }),
  requestPermissionsAsync: async () => ({ granted: phone.granted }),
  setNotificationChannelAsync: async (name: string) => void phone.channels.push(name),
  getExpoPushTokenAsync: async ({ projectId }: { projectId: string }) => ({
    data: `ExponentPushToken[${projectId}]`,
  }),
  getLastNotificationResponse: () => phone.last,
  clearLastNotificationResponse: () => {
    phone.last = null;
  },
  addNotificationResponseReceivedListener: (listen: (response: unknown) => void) => {
    phone.listeners.add(listen);
    return { remove: () => phone.listeners.delete(listen) };
  },
  unregisterForNotificationsAsync: async () => {},
}));
vi.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => ({ canceled: phone.picked === null, assets: phone.picked && [phone.picked] }),
}));
vi.mock('expo-sharing', () => ({ shareAsync: async (...given: unknown[]) => void phone.shared.push(given) }));
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return phone.os;
    },
  },
}));

const { base64url, signInWay } = await import('../src/platform/native/sign-in.ts');
const { keptStore, secretStore, tabStore } = await import('../src/platform/native/storage.ts');
const { unlocker } = await import('../src/platform/native/unlock.ts');
const { push } = await import('../src/platform/native/push.ts');
const { files } = await import('../src/platform/native/files.ts');
const { device } = await import('../src/platform/native/device.ts');
const { readConfig } = await import('../src/platform/native/config.ts');

beforeEach(() => {
  phone.asked = [];
  phone.files.clear();
  phone.secrets.clear();
  phone.calendars = [{ timeZone: 'Asia/Jerusalem' }];
});

describe('sign-in', () => {
  it('writes base64 for an address as Node does', () => {
    for (let length = 0; length < 40; length += 1) {
      const bytes = Uint8Array.from({ length }, (_, at) => (at * 97 + 250) % 256);
      expect(base64url(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
    }
  });
  it('sends the hash and keeps what it is of', async () => {
    phone.back = { type: 'success', url: 'superseo://sign-in?code=abc' };
    const answer = await signInWay.withGoogle('https://api.superseo.test');
    const verifier = Buffer.alloc(32, 251).toString('base64url');
    expect(answer).toEqual({ code: 'abc', verifier });
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    expect(phone.asked).toEqual([
      `https://api.superseo.test/auth/google/phone?challenge=${challenge}`,
      'superseo://sign-in',
    ]);
  });
  it('gives the reason of a refusal, and null when the person closed it', async () => {
    phone.back = { type: 'success', url: 'superseo://sign-in?error=no_invitation&detail=x' };
    expect(await signInWay.withGoogle('https://a.test')).toEqual({
      error: 'no_invitation',
      detail: 'x',
      retryAt: null,
    });
    phone.back = { type: 'cancel', url: '' };
    expect(await signInWay.withGoogle('https://a.test')).toBeNull();
  });
  it('returns google_refused on a malformed callback URL', async () => {
    phone.back = { type: 'success', url: 'not a valid url' };
    expect(await signInWay.withGoogle('https://a.test')).toEqual({
      error: 'google_refused',
      detail: null,
      retryAt: null,
    });
  });
});

describe('what is kept', () => {
  it('puts a secret into the store of the system, on this phone alone', async () => {
    await secretStore?.write('session', 'secret');
    expect(phone.options).toEqual([{ keychainAccessible: 6 }]);
    expect(await secretStore?.read('session')).toBe('secret');
    await secretStore?.clear('session');
    expect(await secretStore?.read('session')).toBeNull();
    expect(phone.files.size).toBe(0);
  });
  it('writes a reading under a name that tells nothing, and forgets all at once', async () => {
    await keptStore?.write('["main","org","lesson.list",{}]', '{"a":1}');
    expect([...phone.files.keys()].join()).toMatch(/^cache\/last-read\/[0-9a-f]{64}\.json$/);
    expect(await keptStore?.read('["main","org","lesson.list",{}]')).toBe('{"a":1}');
    expect(await keptStore?.read('other')).toBeNull();
    await keptStore?.remove('other');
    await keptStore?.write('other', '{}');
    await keptStore?.remove('other');
    expect(phone.files.size).toBe(1);
    await keptStore?.clear();
    expect(phone.files.size).toBe(0);
  });
  it('leaves the last reading whole when a write is cut short', async () => {
    await keptStore?.write('a', '{"a":1}');
    const { File } = await import('expo-file-system');
    const cut = vi.spyOn(File.prototype, 'write').mockImplementation(function (this: { uri: string }) {
      phone.files.set(this.uri, '{"a"');
      throw new Error('The disk is full');
    });
    await expect(keptStore?.write('a', '{"a":2}')).rejects.toThrow('full');
    cut.mockRestore();
    expect(await keptStore?.read('a')).toBe('{"a":1}');
  });
  it('holds the rest in memory', () => {
    tabStore.set('a', '1');
    expect(tabStore.get('a')).toBe('1');
    tabStore.remove('a');
    expect(tabStore.get('a')).toBeNull();
  });
});

it('proves who holds the phone, or says that it cannot', async () => {
  expect(await unlocker.unlock('Approve')).toBe('yes');
  expect(phone.asked).toEqual(['Approve']);
  phone.opens = false;
  expect(await unlocker.unlock('Approve')).toBe('no');
  phone.lock = 0;
  expect(await unlocker.unlock('Approve')).toBe('none');
});

describe('push', () => {
  const words = { stop: 'Stops', needs_you: 'Needs you' };
  const config = { apiOrigin: 'https://a.test', webPushKey: null, cancelUrl: null };
  const response = (url: unknown) => ({ notification: { request: { content: { data: { url } } } } });
  it('makes the two channels of Android first, and gives the token', async () => {
    expect(await push.register(config, words)).toEqual({
      kind: 'android',
      name: 'Pixel 12',
      push_address: 'ExponentPushToken[project]',
    });
    expect(phone.channels).toEqual(['stop', 'needs_you']);
    phone.os = 'ios';
    expect(await push.register(config, words)).toMatchObject({ kind: 'ios' });
    expect(phone.channels).toHaveLength(2);
  });
  it('fails in a build that names no project of Expo', async () => {
    phone.project = undefined;
    await expect(push.register(config, words)).rejects.toThrow('no project');
    phone.project = 'project';
  });
  it('says whether the person can still be asked', async () => {
    expect(await push.permission(config)).toBe('yes');
    phone.granted = false;
    expect(await push.permission(config)).toBe('not_asked');
    expect(await push.register(config, words)).toBeNull();
    phone.canAskAgain = false;
    expect(await push.permission(config)).toBe('no');
  });
  it('opens the notice that started the app once, and each one after it', () => {
    phone.last = response('https://app.superseo.test/today');
    const opened = vi.fn();
    const end = push.onOpened(opened);
    for (const listen of phone.listeners) listen(response('https://app.superseo.test/approvals'));
    for (const listen of phone.listeners) listen(response(undefined));
    expect(opened.mock.calls.flat()).toEqual([
      'https://app.superseo.test/today',
      'https://app.superseo.test/approvals',
    ]);
    end();
    push.onOpened(opened)();
    expect(opened).toHaveBeenCalledTimes(2);
  });
});

it('sends a file, and offers a downloaded one', async () => {
  expect(await files.pick([])).toBeNull();
  phone.picked = { uri: 'file:///a.csv', name: 'a.csv', mimeType: 'text/csv', size: 3 };
  const picked = await files.pick(['text/csv']);
  expect(picked).toMatchObject({ name: 'a.csv', contentType: 'text/csv', size: 3 });
  await picked?.send('https://files.example/1', { a: 'b' });
  expect(phone.uploads).toEqual([['https://files.example/1', { httpMethod: 'PUT', headers: { a: 'b' } }]]);
  phone.status = 403;
  await expect(picked?.send('https://files.example/1', {})).rejects.toThrow('403');
  await files.save({ name: 'b.csv', contentType: 'text/csv', link: 'https://files.example/2' });
  expect(phone.shared).toEqual([['cache/downloads/b.csv', { mimeType: 'text/csv', dialogTitle: 'b.csv' }]]);
  await files.save({ name: 'c.csv', contentType: 'text/csv', text: 'a,b' });
  expect(phone.shared.at(-1)).toEqual([
    'cache/downloads/c.csv',
    { mimeType: 'text/csv', dialogTitle: 'c.csv' },
  ]);
  // What the last one left is gone.
  expect([...phone.files]).toEqual([['cache/downloads/c.csv', 'a,b']]);
});

it('reads what the build and the phone say', async () => {
  expect(await readConfig()).toEqual({
    apiOrigin: 'https://api.superseo.test',
    webPushKey: null,
    cancelUrl: null,
  });
  expect([device.name, device.locales, device.timeZone]).toEqual(['Pixel 12', ['en-GB'], 'Asia/Jerusalem']);
  phone.calendars = [];
  expect(device.timeZone).toBe('UTC');
});
