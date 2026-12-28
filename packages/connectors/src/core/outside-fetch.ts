/**
 * The `fetch` of every connector. A person types the server of some providers, so a name must not lead into
 * our own network: the connection goes to the very address that was checked. Chapter 24 section 10.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { type LookupAddress, lookup as resolve } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';

const reserved = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  reserved.addSubnet(net, bits, 'ipv4');
}
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const reserved6 = new BlockList();
for (const [net, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  reserved6.addSubnet(net, bits, 'ipv6');
}

/** Whether an IP address is one of the public internet. */
export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !reserved.check(address, 'ipv4');
  return version === 6 && global6.check(address, 'ipv6') && !reserved6.check(address, 'ipv6');
}

export class BlockedAddress extends Error {
  readonly code = 'BLOCKED_ADDRESS';

  constructor(host: string) {
    super(`${host} is not on the public internet`);
    this.name = 'BlockedAddress';
  }
}

export interface OutsideFetchOptions {
  /** Which addresses may be called. Only a test, whose server is on its own machine, changes it. */
  readonly mayCall?: (address: string) => boolean;
  /** Certificate authorities besides those of the system. */
  readonly ca?: string;
  /** Optional pinned IP address(es) by hostname, avoiding a second DNS lookup after prior validation. */
  readonly resolvePinned?: (host: string) => string | readonly string[] | null | undefined;
}

/**
 * The `fetch` for a service that the platform runs itself, such as its search. It calls the origin of `address` and
 * nothing else, wherever that lies, and no other connector is given it: theirs still reaches public addresses alone.
 */
export function createInstanceFetch(address: string): typeof fetch {
  const { origin } = new URL(address);
  const dispatcher = new Agent({ connect: { timeout: 10_000 } });
  return (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.origin !== origin) throw new BlockedAddress(url.host);
    return undiciFetch(url, { ...(init as object), redirect: 'manual', dispatcher });
  }) as unknown as typeof fetch;
}

/** Follows no redirect and keeps no cookie: src/core/http.ts decides about the first. */
export function createOutsideFetch(options: OutsideFetchOptions = {}): typeof fetch {
  const { mayCall = isPublicIp, ca, resolvePinned } = options;
  const pinnedStore = new AsyncLocalStorage<{
    readonly host: string;
    readonly address: string;
    readonly family: 4 | 6;
  }>();
  const lookup: LookupFunction = (host, given, answer) => {
    const reqPinned = pinnedStore.getStore();
    if (reqPinned !== undefined && reqPinned.host.toLowerCase() === host.toLowerCase()) {
      if (!mayCall(reqPinned.address)) return answer(new BlockedAddress(host), '', 0);
      return given.all === true
        ? answer(null, [{ address: reqPinned.address, family: reqPinned.family }])
        : answer(null, reqPinned.address, reqPinned.family);
    }
    const pinned = resolvePinned?.(host);
    if (pinned != null) {
      const addresses = (Array.isArray(pinned) ? pinned : [pinned]).map(
        (address): LookupAddress => ({ address, family: isIP(address) }),
      );
      const [first] = addresses;
      if (first === undefined || addresses.some(({ address, family }) => family === 0 || !mayCall(address))) {
        return answer(new BlockedAddress(host), '', 0);
      }
      return given.all === true ? answer(null, addresses) : answer(null, first.address, first.family);
    }
    resolve(host, { ...given, all: true }, (error, found) => {
      if (error) return answer(error, '', 0);
      const addresses = found as LookupAddress[];
      const [first] = addresses;
      if (first === undefined || addresses.some(({ address }) => !mayCall(address))) {
        return answer(new BlockedAddress(host), '', 0);
      }
      return given.all === true ? answer(null, addresses) : answer(null, first.address, first.family);
    });
  };
  const dispatcher = new Agent({
    connect: { lookup, timeout: 10_000, ...(ca === undefined ? {} : { ca }) },
  });
  return (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // A bare IP address is never looked up, so it is checked here.
    if (isIP(host) !== 0 && !mayCall(host)) throw new BlockedAddress(host);
    const { pinned, ...restInit } = init as RequestInit & {
      pinned?: { readonly host: string; readonly address: string; readonly family: 4 | 6 };
    };
    return pinned !== undefined
      ? pinnedStore.run(pinned, () =>
          undiciFetch(url, { ...(restInit as object), redirect: 'manual', dispatcher }),
        )
      : undiciFetch(url, { ...(restInit as object), redirect: 'manual', dispatcher });
  }) as unknown as typeof fetch;
}
