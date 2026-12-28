/**
 * Restricts `X-Forwarded-For` trust to loopback and Caddy's edge network so peers on `browse` (broker) or
 * `search` (searxng) cannot spoof client IP addresses and bypass per-IP rate limits.
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os';
import type { Clock } from '@superseo/api-contract/primitives';

const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8, 'ipv4');
loopback.addAddress('::1', 'ipv6');

const uniqueLocal = new BlockList();
uniqueLocal.addSubnet('10.0.0.0', 8, 'ipv4');
uniqueLocal.addSubnet('172.16.0.0', 12, 'ipv4');
uniqueLocal.addSubnet('192.168.0.0', 16, 'ipv4');
uniqueLocal.addSubnet('fc00::', 7, 'ipv6');

const refreshIntervalMs = 2_000;
const refreshAttempts = 15;

export interface Subnet {
  readonly network: string;
  readonly prefix: number;
  readonly family: 'ipv4' | 'ipv6';
}

export interface TrustedProxyDeps {
  readonly clock?: Pick<Clock, 'wait'>;
  readonly resolve?: (host: string) => Promise<readonly string[]>;
  readonly interfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
}

export interface TrustedProxy {
  refresh(): Promise<boolean>;
  startBackgroundRefresh(): void;
  stop(): void;
  trustProxy(address: string, hop: number): boolean;
}

const normalizeIp = (address: string): string => address.replace(/^::ffff:(?=\d+\.)/i, '');

function familyOf(ip: string): 'ipv4' | 'ipv6' | null {
  const version = isIP(ip);
  if (version === 4) return 'ipv4';
  if (version === 6) return 'ipv6';
  return null;
}

/** Finds the non-internal local interface subnet containing `address`, or null when none matches. */
export function subnetForAddress(
  address: string,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): Subnet | null {
  const ip = normalizeIp(address);
  const family = familyOf(ip);
  if (family === null) return null;
  for (const entries of Object.values(interfaces)) {
    if (entries === undefined) continue;
    for (const entry of entries) {
      if (entry.internal || entry.cidr === null) continue;
      const slash = entry.cidr.lastIndexOf('/');
      if (slash <= 0) continue;
      const candidateIp = normalizeIp(entry.cidr.slice(0, slash));
      const candidateFamily = familyOf(candidateIp);
      const prefix = Number.parseInt(entry.cidr.slice(slash + 1), 10);
      if (candidateFamily !== family || !Number.isInteger(prefix)) continue;
      const list = new BlockList();
      list.addSubnet(candidateIp, prefix, family);
      if (list.check(ip, family)) {
        return { network: candidateIp, prefix, family };
      }
    }
  }
  return null;
}

async function defaultResolve(host: string): Promise<readonly string[]> {
  try {
    const found = await lookup(host, { all: true, verbatim: true });
    return found.map((entry) => entry.address);
  } catch {
    return [];
  }
}

function subnetKey(subnet: Subnet): string {
  const list = new BlockList();
  list.addSubnet(subnet.network, subnet.prefix, subnet.family);
  return `${subnet.family}/${subnet.prefix}/${subnet.network}`;
}

export function createTrustedProxy(deps: TrustedProxyDeps = {}): TrustedProxy {
  const clock = deps.clock;
  const resolve = deps.resolve ?? defaultResolve;
  const readInterfaces = deps.interfaces ?? networkInterfaces;
  const usesDefaultResolve = deps.resolve === undefined;

  let edgeList: BlockList | null = null;
  let blockedList = new BlockList();
  let hasBlocked = false;
  let refreshAbort: AbortController | null = null;

  async function refresh(): Promise<boolean> {
    const [caddyIps, brokerIps, searxngIps] = await Promise.all([
      resolve('caddy'),
      resolve('broker'),
      resolve('searxng'),
    ]);
    const ifaces = readInterfaces();
    const edgeSubnets: Subnet[] = [];
    const edgeKeys = new Set<string>();

    if (caddyIps.length > 0) {
      const nextEdge = new BlockList();
      for (const raw of caddyIps) {
        const ip = normalizeIp(raw);
        const family = familyOf(ip);
        if (family === null) continue;
        const subnet = subnetForAddress(ip, ifaces);
        if (subnet !== null) {
          nextEdge.addSubnet(subnet.network, subnet.prefix, subnet.family);
          edgeSubnets.push(subnet);
          edgeKeys.add(subnetKey(subnet));
        } else {
          nextEdge.addAddress(ip, family);
        }
      }
      edgeList = nextEdge;
    } else {
      edgeList = null;
    }

    const nextBlocked = new BlockList();
    let blockedAny = false;
    for (const raw of [...brokerIps, ...searxngIps]) {
      const ip = normalizeIp(raw);
      const family = familyOf(ip);
      if (family === null) continue;
      blockedAny = true;
      nextBlocked.addAddress(ip, family);
      const subnet = subnetForAddress(ip, ifaces);
      if (subnet === null) continue;
      const key = subnetKey(subnet);
      const overlapsEdge = edgeSubnets.some((edge) => {
        if (edge.family !== subnet.family) return false;
        const edgeCheck = new BlockList();
        edgeCheck.addSubnet(edge.network, edge.prefix, edge.family);
        return edgeCheck.check(ip, subnet.family);
      });
      if (!edgeKeys.has(key) && !overlapsEdge) {
        nextBlocked.addSubnet(subnet.network, subnet.prefix, subnet.family);
      }
    }
    blockedList = nextBlocked;
    hasBlocked = blockedAny;
    return edgeList !== null;
  }

  function trustProxy(address: string, hop: number): boolean {
    if (hop !== 0) return false;
    const ip = normalizeIp(address);
    const family = familyOf(ip);
    if (family === null) return false;
    if (loopback.check(ip, family)) return true;
    if (edgeList !== null) return edgeList.check(ip, family);
    if (hasBlocked && blockedList.check(ip, family)) return false;
    return uniqueLocal.check(ip, family);
  }

  function stop(): void {
    if (refreshAbort !== null) {
      refreshAbort.abort();
      refreshAbort = null;
    }
  }

  function hasPrivateInterface(): boolean {
    const ifaces = readInterfaces();
    return Object.values(ifaces).some((entries) =>
      entries?.some((entry) => {
        if (entry.internal) return false;
        const ip = normalizeIp(entry.address);
        const family = familyOf(ip);
        return family !== null && uniqueLocal.check(ip, family);
      }),
    );
  }

  function startBackgroundRefresh(): void {
    stop();
    if (clock === undefined || edgeList !== null) return;
    if (!hasBlocked && (!usesDefaultResolve || !hasPrivateInterface())) return;
    const controller = new AbortController();
    refreshAbort = controller;
    void (async () => {
      for (let attempt = 0; attempt < refreshAttempts && !controller.signal.aborted; attempt += 1) {
        try {
          await clock.wait(refreshIntervalMs, controller.signal);
        } catch {
          return;
        }
        if (controller.signal.aborted) return;
        if (await refresh()) return;
      }
    })().finally(() => {
      if (refreshAbort === controller) refreshAbort = null;
    });
  }

  return { refresh, startBackgroundRefresh, stop, trustProxy };
}
