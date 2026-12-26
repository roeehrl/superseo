import { createServer, request as httpRequest, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isPublicIp as isPublicAddress } from '@superseo/connectors';
import { afterEach, describe, expect, test } from 'vitest';
import { createDocumentReader, isDocumentAddress } from '../document.ts';

describe('the address of a document', () => {
  test('is HTTPS, with a path, on the usual port, at a name', () => {
    expect(isDocumentAddress('https://agent.example/client.json')).toBe(true);
    for (const bad of [
      'http://agent.example/client.json',
      'https://agent.example',
      'https://agent.example/',
      'https://agent.example:8443/client.json',
      'https://user@agent.example/client.json',
      'https://agent.example/a/../client.json',
      'https://agent.example/client.json#x',
      'https://169.254.169.254/latest',
      'https://2130706433/x',
      'https://[::1]/x',
      'https://localhost/x',
      'https://redis.internal/x',
    ]) {
      expect(isDocumentAddress(bad), bad).toBe(false);
    }
  });

  test('leads to the open internet alone', () => {
    for (const good of ['93.184.215.14', '1.1.1.1', '2606:4700::1111']) {
      expect(isPublicAddress(good), good).toBe(true);
    }
    for (const bad of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      '::ffff:127.0.0.1',
      'fe80::1',
      'fd00::1',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
      '2001:db8::1',
      'agent.example',
    ]) {
      expect(isPublicAddress(bad), bad).toBe(false);
    }
  });
});

describe('reading', () => {
  const closes: (() => void)[] = [];
  afterEach(() => {
    for (const close of closes.splice(0)) close();
  });

  /** The reader with its own checks, and a plain server of this machine where the connection would go. */
  async function served(listener: RequestListener) {
    const server = createServer(listener);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    closes.push(() => server.close());
    const { port } = server.address() as AddressInfo;
    const request = ((_url: string, options: object, done: never) =>
      httpRequest({ ...options, lookup: undefined, host: '127.0.0.1', port }, done)) as never;
    return createDocumentReader({ request });
  }

  test('answers the text and how long it is good for', async () => {
    const read = await served((_request, response) =>
      response.setHeader('cache-control', 'max-age=60').end('{"a":1}'),
    );
    expect(await read('https://agent.example/client.json')).toEqual({
      status: 200,
      cacheControl: 'max-age=60',
      body: '{"a":1}',
    });
  });

  test('follows no redirect', async () => {
    const read = await served((_request, response) =>
      response.writeHead(302, { location: 'http://169.254.169.254/' }).end(),
    );
    expect((await read('https://agent.example/client.json')).status).toBe(302);
  });

  test('stops at 64 KB', async () => {
    const read = await served((_request, response) => response.end('x'.repeat(70 * 1024)));
    await expect(read('https://agent.example/client.json')).rejects.toThrow('64 KB');
  });

  test('refuses a name that leads inside, also when only one of its addresses does', async () => {
    for (const addresses of [
      [{ address: '10.0.0.5', family: 4 }],
      [
        { address: '93.184.215.14', family: 4 },
        { address: '::1', family: 6 },
      ],
      [],
    ]) {
      const read = createDocumentReader({ resolve: async () => addresses });
      await expect(read('https://agent.example/client.json')).rejects.toThrow('open internet');
    }
  });

  test('refuses an address that is not one of a document before it looks the name up', async () => {
    let asked = 0;
    const read = createDocumentReader({
      resolve: async () => {
        asked += 1;
        return [];
      },
    });
    await expect(read('https://127.0.0.1/client.json')).rejects.toThrow();
    expect(asked).toBe(0);
  });
});
