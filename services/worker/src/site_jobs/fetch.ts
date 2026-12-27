/**
 * One address of the product's own site, fetched for the crawl. Chapter 09 section 4.
 *
 * `readPage` of src/reading says what a stranger can read. An inventory needs what a site answers besides: the status
 * of a page that is gone, how many redirects led to it, and the first HTML of a page that is nothing without a
 * browser. Both go through the one fetcher, which keeps one request a second for a host and 60 a minute for an
 * organization, and says who it is.
 */
import type { FetchedPage, PageFetcher } from '@superseo/api/domain/browser/fetcher';
import { RefusedError } from '@superseo/api-contract/ops';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';

/** The site gave no page. `not_allowed`: it is no text, is too large, or the address may not be opened. */
export interface NoAnswer {
  readonly fault: 'unreachable' | 'timeout' | 'not_allowed';
  readonly detail: string;
}

export async function fetchPlain(
  { ports }: JobContext,
  org_id: string,
  url: string,
): Promise<FetchedPage | NoAnswer | Later> {
  const { fetch } = ports.browser as Partial<{ fetch: PageFetcher }>;
  if (fetch === undefined) throw new Error('The port browser has no fetcher');
  try {
    return await fetch({ org_id, url });
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    const { reason, next } = error.refusal;
    if (next?.retry_at !== undefined) return later(new Date(next.retry_at), error.message);
    if (reason === 'state') return { fault: 'unreachable', detail: error.message };
    const isLarge = error.message.includes('larger than');
    return { fault: reason === 'limit' && !isLarge ? 'timeout' : 'not_allowed', detail: error.message };
  }
}
