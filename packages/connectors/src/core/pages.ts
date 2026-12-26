/** Reads a list that comes in pages, for the adapters. */

export interface Page<Item, Next> {
  readonly items: readonly Item[];
  /** What the next page is asked for with, or null after the last one. */
  readonly next: Next | null;
}

export interface ReadPages<Item, Next> {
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
  const items: Item[] = [];
  let from: Next | null = options.from ?? null;
  for (let count = 0; count < options.most_pages; count += 1) {
    const { items: found, next } = await options.page(from);
    items.push(...found);
    if (next === null || options.enough?.(found) === true) return { items, next: null };
    if (JSON.stringify(next) === JSON.stringify(from))
      throw new Error('The provider gave the same page again');
    from = next;
  }
  return { items, next: from };
}
