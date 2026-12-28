/**
 * Chooses the interface that the worker's `/metrics` HTTP listener binds to.
 *
 * In Compose the worker sits on `data` (shared with postgres, redis, and Prometheus), `out` (shared with the
 * broker), and `search` (shared with SearXNG). Binding `/metrics` to the local IPv4/IPv6 address on the same
 * subnet as the database keeps metrics reachable on `data` alone and closed to `out` and `search`.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os';

export interface BindOptions {
  /** Explicit `METRICS_BIND` value, when configured. */
  readonly configured?: string | undefined;
  /** `DATABASE_URL` string whose host identifies the private `data` network peer. */
  readonly databaseUrl: string;
  readonly lookup?: (host: string) => Promise<{ readonly address: string; readonly family: number }>;
  readonly interfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
}

const loopback = '127.0.0.1';

function ipv4ToInt(address: string): number {
  return address.split('.').reduce((acc, octet) => ((acc << 8) | Number(octet)) >>> 0, 0);
}

function sameIpv4Subnet(peer: string, local: string, netmask: string): boolean {
  const mask = ipv4ToInt(netmask);
  return (ipv4ToInt(peer) & mask) === (ipv4ToInt(local) & mask);
}

function ipv6ToBigInt(address: string): bigint | null {
  const stripped = address.split('%')[0] ?? address;
  const halves = stripped.split('::');
  if (halves.length > 2) return null;
  const expand = (part: string): string[] => (part === '' ? [] : part.split(':'));
  const left = expand(halves[0] ?? '');
  const right = halves.length === 2 ? expand(halves[1] ?? '') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...left, ...new Array<string>(missing).fill('0'), ...right];
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

function sameIpv6Subnet(peer: string, local: string, netmask: string): boolean {
  const p = ipv6ToBigInt(peer);
  const l = ipv6ToBigInt(local);
  const m = ipv6ToBigInt(netmask);
  if (p === null || l === null || m === null) return false;
  return (p & m) === (l & m);
}

export function matchInterfaceForPeer(
  peerAddress: string,
  all: NodeJS.Dict<NetworkInterfaceInfo[]>,
): string | null {
  const peerFamily = isIP(peerAddress);
  if (peerFamily === 0) return null;
  const list = Object.values(all).flatMap((entries) => entries ?? []);
  for (const entry of list) {
    const family = entry.family === 'IPv4' ? 4 : entry.family === 'IPv6' ? 6 : 0;
    if (family !== peerFamily) continue;
    if (peerFamily === 4 && sameIpv4Subnet(peerAddress, entry.address, entry.netmask)) {
      return entry.address;
    }
    if (peerFamily === 6 && sameIpv6Subnet(peerAddress, entry.address, entry.netmask)) {
      return entry.address;
    }
  }
  return null;
}

export interface ResolvedMetricsBind {
  readonly host: string;
  /** True when `/metrics` shares the loopback health listener instead of opening a second socket. */
  readonly sharedWithHealth: boolean;
  /** Reason when the bind fell back to loopback rather than a non-loopback `data` interface. */
  readonly fallbackReason: string | null;
}

export const isLoopbackHost = (host: string): boolean =>
  host === '127.0.0.1' || host === '::1' || host === 'localhost';

export async function resolveMetricsBind(options: BindOptions): Promise<ResolvedMetricsBind> {
  const configured = options.configured?.trim();
  if (configured !== undefined && configured !== '' && configured !== 'auto') {
    return {
      host: configured,
      sharedWithHealth: isLoopbackHost(configured),
      fallbackReason: null,
    };
  }
  let host: string;
  try {
    host = new URL(options.databaseUrl).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return { host: loopback, sharedWithHealth: true, fallbackReason: 'invalid_database_url' };
  }
  if (isLoopbackHost(host)) {
    return { host: loopback, sharedWithHealth: true, fallbackReason: null };
  }
  const lookup = options.lookup ?? ((name: string) => dnsLookup(name, { verbatim: true }));
  const interfaces = options.interfaces ?? networkInterfaces;
  try {
    const resolved = await lookup(host);
    if (isLoopbackHost(resolved.address)) {
      return { host: loopback, sharedWithHealth: true, fallbackReason: null };
    }
    const matched = matchInterfaceForPeer(resolved.address, interfaces());
    if (matched !== null) {
      return { host: matched, sharedWithHealth: isLoopbackHost(matched), fallbackReason: null };
    }
    return { host: loopback, sharedWithHealth: true, fallbackReason: 'no_matching_interface' };
  } catch {
    return { host: loopback, sharedWithHealth: true, fallbackReason: 'database_dns_failed' };
  }
}
