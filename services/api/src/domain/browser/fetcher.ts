/**
 * Fetching a public address without a browser: `browser.fetch`. Chapter 23 section 14, chapter 24 sections
 * 10 and 14. It carries no cookie, no sign-in and no script, and says the same about itself everywhere.
 *
 * `fetch` follows no redirect, and connects only to an address of the public internet that it looked up
 * itself, so a name that points elsewhere a moment after the check still reaches nothing of ours.
 */
import { isIP } from 'node:net';
import { refuse } from '@superseo/api-contract/ops';
import type { RatePort } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import { fetchLimits, mayFetch, mayKeepAnswer } from '@superseo/guardrails/browser';

export interface FetchedPage {
  /** Where the redirects ended. */
  readonly url: string;
  readonly status: number;
  readonly content_type: string;
  readonly bytes: number;
  readonly redirects: number;
  /** As it came, with its markup. */
  readonly text: string;
}

export type PageFetcher = (asked: { readonly org_id: string; readonly url: string }) => Promise<FetchedPage>;

export interface PinnedAddress {
  readonly host: string;
  readonly address: string;
  readonly family: 4 | 6;
}

export type PinnedFetch = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1] & { readonly pinned?: PinnedAddress },
) => ReturnType<typeof fetch>;

export interface PageFetcherParts {
  /** `createOutsideFetch()` of @superseo/connectors. */
  readonly fetch: PinnedFetch;
  /** Every address that a name has now. */
  readonly resolve: (host: string) => Promise<readonly string[]>;
  readonly clock: Clock;
  readonly rates: RatePort;
  readonly platform_hosts: readonly string[];
}

/** 24 section 14: search and fetch of one organization, and the pause between two requests to one host. */
const perOrganization = { name: 'browser.fetch', amount: 60, per_ms: 60_000 } as const;
const perHost = {
  name: 'browser.fetch.host',
  amount: 1,
  per_ms: fetchLimits.milliseconds_between_requests_to_host,
} as const;

const agentName = 'Mozilla/5.0 (compatible; SuperSEO-Fetcher/1.0)';
const redirects = new Set([301, 302, 303, 307, 308]);

const tooLong = () => refuse.limit(`The page took longer than ${fetchLimits.seconds_most} seconds.`);
const notAllowed = (reason: string) => refuse.guardrail('fetch', `${reason}.`);

/** Reads until the end, or until there is more than is kept. */
async function bytesOf(response: Response): Promise<Buffer> {
  const announced = Number(response.headers.get('content-length') ?? 0);
  const parts: Uint8Array[] = [];
  let size = 0;
  if (announced <= fetchLimits.bytes_most && response.body !== null) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(parts);
      size += value.byteLength;
      if (size > fetchLimits.bytes_most) {
        await reader.cancel();
        break;
      }
      parts.push(value);
    }
  } else if (response.body === null) return Buffer.alloc(0);
  else await response.body.cancel();
  throw refuse.limit('The page is larger than 10 MB.');
}

function decoded(bytes: Buffer, contentType: string): string {
  const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export function createPageFetcher(parts: PageFetcherParts): PageFetcher {
  const { clock, rates, platform_hosts } = parts;

  /** Waits for the host's turn. Many calls at once take their turns one after the other. */
  async function turnAt(host: string, signal: AbortSignal): Promise<void> {
    for (;;) {
      const taken = await rates.take(perHost, `host:${host}`);
      if (taken.ok) return;
      await clock.wait(Math.max(1, taken.retry_at.getTime() - clock.now().getTime()), signal);
    }
  }

  async function walk(asked: string, signal: AbortSignal): Promise<FetchedPage> {
    let address = asked;
    for (let hop = 0; ; hop += 1) {
      const rules = { hosts: 'any', platform_hosts, hop } as const;
      // What is closed by its name alone is refused before the name is looked up.
      const byName = mayFetch(address, { ...rules, resolved: ['1.1.1.1'] });
      if (!byName.ok) throw notAllowed(byName.reason);
      const url = new URL(address);
      const host = url.hostname.replace(/^\[|\]$/g, '');
      const resolved = await parts.resolve(host);
      const byAddress = mayFetch(address, { ...rules, resolved });
      if (!byAddress.ok) throw notAllowed(byAddress.reason);
      const firstAddress = resolved[0];
      const family = firstAddress === undefined ? 0 : isIP(firstAddress);
      if (firstAddress === undefined || (family !== 4 && family !== 6)) {
        throw notAllowed('The name did not resolve to a valid public address');
      }
      await turnAt(host, signal);
      const response = await parts.fetch(address, {
        redirect: 'manual',
        signal,
        headers: { 'user-agent': agentName, accept: 'text/html,application/xhtml+xml,text/*,application/*' },
        pinned: { host, address: firstAddress, family },
      });
      const next = response.headers.get('location');
      if (redirects.has(response.status) && next !== null) {
        await response.body?.cancel();
        const target = URL.parse(next, address);
        if (target === null) throw notAllowed('The redirect names no address');
        address = target.href;
        continue;
      }
      const contentType = response.headers.get('content-type') ?? '';
      const kept = mayKeepAnswer({ content_type: contentType, bytes: 0, seconds: 0 });
      if (!kept.ok) {
        await response.body?.cancel();
        // A page that is not there says so by its status, often with nothing else.
        if (response.status < 400 && response.status !== 204) throw refuse.invalid('url', `${kept.reason}.`);
        return page(response, { address, contentType, hop, bytes: Buffer.alloc(0) });
      }
      return page(response, { address, contentType, hop, bytes: await bytesOf(response) });
    }
  }

  const page = (
    response: Response,
    got: { address: string; contentType: string; hop: number; bytes: Buffer },
  ): FetchedPage => ({
    url: got.address,
    status: response.status,
    content_type: got.contentType,
    bytes: got.bytes.byteLength,
    redirects: got.hop,
    text: decoded(got.bytes, got.contentType),
  });

  return async ({ org_id, url }) => {
    const taken = await rates.take(perOrganization, `org:${org_id}`);
    if (!taken.ok) {
      throw refuse.limit('This organization fetches at most 60 pages a minute.', taken.retry_at);
    }
    const ends = new AbortController();
    const over = new AbortController();
    // Ends the call at 20 seconds, whatever the site is doing then.
    const late = clock.wait(fetchLimits.seconds_most * 1000, over.signal).then(
      () => {
        ends.abort(new Error('late'));
        throw tooLong();
      },
      () => new Promise<never>(() => {}),
    );
    try {
      return await Promise.race([walk(url, ends.signal), late]);
    } catch (error) {
      if (error instanceof Error && 'refusal' in error) throw error;
      if (ends.signal.aborted) throw tooLong();
      if (error instanceof Error && 'code' in error && error.code === 'BLOCKED_ADDRESS') {
        throw notAllowed('This name points into a private or local network');
      }
      throw refuse.state('out of reach', 'The site did not answer. Try again later, or check the address.');
    } finally {
      over.abort();
    }
  };
}
