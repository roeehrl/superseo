/**
 * The page of an app that its store makes with scripts, or shows to a browser alone: Microsoft's two stores and KVR
 * Audio. Chapter 11 section 4.1. It is read in a session of the open web as the accessibility tree, which has the
 * words of a page and not the addresses of its pictures.
 */
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later } from '../define.ts';
import { isLater, withSession } from '../reading/index.ts';
import { type PublicPage, publicAddress } from './public-page.ts';
import { type AnyListing, type AnyStore, placeOf } from './source.ts';

const shownStores = ['edge_addons', 'microsoft_store', 'kvr_audio'] as const;
export type ShownStore = (typeof shownStores)[number];
export const isShownOnly = (store: AnyStore): store is ShownStore =>
  (shownStores as readonly string[]).includes(store);

/** A line of the tree that is an element and no text of the page. */
const element =
  /^(?:(?:link|button|tab|combobox|searchbox|textbox|checkbox|option|menuitem|summary) e\d+\b|heading \d|(?:image|group|list|listitem|tablist|tabpanel|search|separator|table|row|cell|navigation|region|figure|article|banner|main|complementary|contentinfo|document|frame)(?: "|$))/;
/** Shorter than this a line beside the name is a label of the page. */
const paragraph = 80;

/** Where the words of the description stand, after the line with the name. */
const descriptions: Readonly<Record<ShownStore, (lines: readonly string[]) => string | undefined>> = {
  edge_addons: (lines) => lines[lines.indexOf('heading 2 "Description"') + 1],
  // It has no title of its own. The first button under it copies the address of the page.
  microsoft_store: (lines) => lines[lines.findIndex((line) => /^button e\d+ "Copy link"/.test(line)) - 1],
  kvr_audio: (lines) => lines.find((line) => line.length >= paragraph && !element.test(line)),
};
const locales: Readonly<Record<ShownStore, string>> = {
  edge_addons: 'en-US',
  microsoft_store: 'en-US',
  kvr_audio: 'en',
};

const nameIn = (line: string): string => {
  try {
    return String(JSON.parse(line.slice('heading 1 '.length))).trim();
  } catch {
    return '';
  }
};

/** `text` is the title of the page and its tree, as a session gives them. */
export function readShownPage(store: ShownStore, text: string): PublicPage {
  const lines = text.split('\n').map((line) => line.trim());
  const main = lines.indexOf('main');
  const at = lines.findIndex((line, index) => index > main && line.startsWith('heading 1 "'));
  const name = at === -1 ? '' : nameIn(lines[at] ?? '');
  if (name === '') throw new UnreadableError('The page of the store does not describe an app');
  const description = descriptions[store](lines.slice(at + 1));
  if (description === undefined || description === '' || element.test(description))
    throw new UnreadableError('The page of the store shows no description');
  return { locale: locales[store], fields: { name, description } };
}

export async function openShownPage(
  ctx: JobContext,
  org_id: string,
  listing: AnyListing & { readonly store: ShownStore },
  day: string,
): Promise<PublicPage | Later> {
  const { id, product_id, store } = listing;
  const venue_id = await placeOf(ctx, org_id, store);
  if (venue_id === null) throw new GiveUpError(`The rulebook has no place ${store}`);
  const address = publicAddress(listing, listing.storefront ?? 'us');
  const read = await withSession(
    ctx,
    {
      org_id,
      product_id,
      account_id: null,
      venue_id,
      goal: `Read the listing at ${address}`.slice(0, 500),
      key: `collect.store_listing:${id}:${day}`,
    },
    (session) => session.read({ kind: 'open', address }),
  );
  if (isLater(read)) return read;
  if ('ended' in read) {
    const { reason, detail } = read.ended;
    // The rulebook closes the page, or nobody answered its question. No later try of today changes that.
    if (reason === 'not_allowed' || reason === 'nobody_came') throw new GiveUpError(detail);
    throw new Error(detail);
  }
  const { wall, text } = read.done;
  if (wall !== null) {
    throw new GiveUpError(
      wall === 'captcha'
        ? 'The store asks whether a person is there'
        : 'The store asks for a sign-in or a consent first',
    );
  }
  return readShownPage(store, text);
}
