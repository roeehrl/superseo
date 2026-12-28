/** Trusted proxy resolution: only loopback and Caddy's edge network may supply X-Forwarded-For. */
import type { NetworkInterfaceInfo } from 'node:os';
import fastify from 'fastify';
import { describe, expect, test } from 'vitest';
import { createTrustedProxy } from '../../src/server/proxy.ts';

function iface(address: string, netmask: string, cidr: string): NetworkInterfaceInfo {
  return {
    address,
    netmask,
    family: 'IPv4',
    mac: '00:00:00:00:00:00',
    internal: false,
    cidr,
  };
}

const composeInterfaces = (): NodeJS.Dict<NetworkInterfaceInfo[]> => ({
  eth0: [iface('172.18.0.2', '255.255.0.0', '172.18.0.2/16')],
  eth1: [iface('172.19.0.2', '255.255.0.0', '172.19.0.2/16')],
  eth2: [iface('172.20.0.2', '255.255.0.0', '172.20.0.2/16')],
  eth3: [iface('172.21.0.2', '255.255.0.0', '172.21.0.2/16')],
});

const resolverFor = (map: Readonly<Record<string, readonly string[]>>) => (host: string) =>
  Promise.resolve(map[host] ?? []);

describe('createTrustedProxy', () => {
  test('falls back to loopback and private addresses when no compose peers resolve', async () => {
    const proxy = createTrustedProxy({
      resolve: resolverFor({}),
      interfaces: () => ({}),
    });
    expect(await proxy.refresh()).toBe(false);
    expect(proxy.trustProxy('127.0.0.1', 0)).toBe(true);
    expect(proxy.trustProxy('::ffff:127.0.0.1', 0)).toBe(true);
    expect(proxy.trustProxy('10.0.0.4', 0)).toBe(true);
    expect(proxy.trustProxy('::ffff:10.0.0.4', 0)).toBe(true);
    expect(proxy.trustProxy('8.8.8.8', 0)).toBe(false);
    expect(proxy.trustProxy('10.0.0.4', 1)).toBe(false);
  });

  test('trusts Caddy edge subnet and ignores X-Forwarded-For from broker, data, and search peers', async () => {
    const proxy = createTrustedProxy({
      resolve: resolverFor({
        caddy: ['172.18.0.5'],
        broker: ['172.20.0.4'],
        searxng: ['172.21.0.3'],
      }),
      interfaces: composeInterfaces,
    });
    expect(await proxy.refresh()).toBe(true);

    const app = fastify({ trustProxy: proxy.trustProxy });
    app.get('/ip', async (request) => ({ ip: request.ip }));
    try {
      const fromCaddy = await app.inject({
        method: 'GET',
        url: '/ip',
        remoteAddress: '172.18.0.9',
        headers: { 'x-forwarded-for': '198.51.100.7' },
      });
      expect(fromCaddy.json()).toEqual({ ip: '198.51.100.7' });

      for (const peer of ['172.20.0.4', '172.19.0.3', '172.21.0.3']) {
        const spoofed = await app.inject({
          method: 'GET',
          url: '/ip',
          remoteAddress: peer,
          headers: { 'x-forwarded-for': '198.51.100.7' },
        });
        expect(spoofed.json(), peer).toEqual({ ip: peer });
      }

      const multiHop = await app.inject({
        method: 'GET',
        url: '/ip',
        remoteAddress: '172.18.0.5',
        headers: { 'x-forwarded-for': '203.0.113.9, 198.51.100.7' },
      });
      expect(multiHop.json()).toEqual({ ip: '198.51.100.7' });
    } finally {
      await app.close();
    }
  });

  test('still refuses broker and searxng subnets if caddy has not resolved yet', async () => {
    const proxy = createTrustedProxy({
      resolve: resolverFor({
        broker: ['172.20.0.4'],
        searxng: ['172.21.0.3'],
      }),
      interfaces: composeInterfaces,
    });
    expect(await proxy.refresh()).toBe(false);
    expect(proxy.trustProxy('127.0.0.1', 0)).toBe(true);
    expect(proxy.trustProxy('172.20.0.4', 0)).toBe(false);
    expect(proxy.trustProxy('172.20.0.99', 0)).toBe(false);
    expect(proxy.trustProxy('172.21.0.3', 0)).toBe(false);
    expect(proxy.trustProxy('172.21.0.50', 0)).toBe(false);
    expect(proxy.trustProxy('172.18.0.5', 0)).toBe(true);
  });
});
