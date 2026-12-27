/** Reads a list that comes in pages, for the adapters. */
import { ConnectorError } from './errors.ts';

export interface Page<Item, Next> {
  readonly items: readonly Item[];
  /** What the next page is asked for with, or null after the last one. */
  readonly next: Next | null;
  /** True: the read ends here and goes on at `next` another time, as when a quota is used up. */
  readonly pause?: boolean;
}

export interface ReadPages<Item, Next> {
  readonly provider: string;
  /** Where to begin: null for the first page, or what an earlier read stopped at. */
  readonly from?: Next | null;
  readonly page: (from: Next | null) => Promise<Page<Item, Next>>;
  /** True after a page that is far enough back: the rest is known already. */
  readonly enough?: (items: readonly Item[]) => boolean;
  /** The most pages in one read. A provider that never says "last" is stopped by it. */
  readonly most_pages: number;
}

/** `next` is null when everything was read, and otherwise where the next read goes on. */
export async function readPages<Item, Next>(
  options: ReadPages<Item, Next>,
): Promise<{ items: Item[]; next: Next | null }> {
  const { provider, most_pages, enough } = options;
  const items: Item[] = [];
  let from: Next | null = options.from ?? null;
  for (let count = 0; count < most_pages; count += 1) {
    const { items: found, next, pause = false } = await options.page(from);
    items.push(...found);
    if (next === null || enough?.(found) === true) return { items, next: null };
    if (JSON.stringify(next) === JSON.stringify(from)) {
      throw new ConnectorError('unexpected_answer', 'The provider gave the same page again', { provider });
    }
    from = next;
    if (pause) break;
  }
  return { items, next: from };
}
