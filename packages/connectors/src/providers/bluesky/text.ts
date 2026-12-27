/**
 * The text of a Bluesky post. A post is plain text, and what in it is a link, a mention or a tag is said
 * beside it by the places of its bytes in UTF-8. The text itself is sent as it was approved.
 * https://docs.bsky.app/docs/advanced-guides/post-richtext
 */
export const longestText = 300;
const longestBytes = 3_000;
const longestTag = 64;

const segments = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** What a person counts as one character, which is how Bluesky counts. */
export const lengthOf = (text: string): number => [...segments.segment(text)].length;

export const fits = (text: string): boolean =>
  lengthOf(text) <= longestText && Buffer.byteLength(text) <= longestBytes;

type Feature =
  | { $type: 'app.bsky.richtext.facet#link'; uri: string }
  | { $type: 'app.bsky.richtext.facet#mention'; did: string }
  | { $type: 'app.bsky.richtext.facet#tag'; tag: string };
export interface Facet {
  readonly index: { readonly byteStart: number; readonly byteEnd: number };
  readonly features: readonly Feature[];
}

const closing = /[.,;:!?'"”’»]+$/;

/** An address without the point of the sentence and the bracket around it. */
function trimmedLink(found: string): string {
  let link = found.replace(closing, '');
  while (link.endsWith(')') && link.split(')').length > link.split('(').length) {
    link = link.slice(0, -1).replace(closing, '');
  }
  return link;
}

/** Those that begin with http alone: a domain without it cannot be told from a word such as `node.js`. */
const links = /(?<=^|[\s(])https?:\/\/\S+/gi;
const mentions = /(?<=^|[\s(])@((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9])/gi;
/**
 * As Bluesky's own app finds them: with either sign, not where the sign is part of an emoji, and only up to
 * a character that nobody sees (U+00AD, U+200A to U+200D, U+2060) or that encloses the one before it.
 */
const tags = /(?<=^|\s)([#＃])(?!\ufe0f)((?:(?!\u00ad|[\u200a-\u200d]|\u2060|[\u20e2\u20e3])[^\s#＃])+)/gu;

export async function facetsOf(
  text: string,
  /** The id of the account with this handle, or null when there is none. */
  resolve: (handle: string) => Promise<string | null>,
): Promise<Facet[]> {
  const found: { at: number; facet: Facet }[] = [];
  const add = (at: number, part: string, feature: Feature) => {
    const byteStart = Buffer.byteLength(text.slice(0, at));
    const index = { byteStart, byteEnd: byteStart + Buffer.byteLength(part) };
    found.push({ at, facet: { index, features: [feature] } });
  };
  for (const { 0: whole, index } of text.matchAll(links)) {
    const uri = trimmedLink(whole);
    if (URL.canParse(uri)) add(index, uri, { $type: 'app.bsky.richtext.facet#link', uri });
  }
  for (const { 0: whole, 1: handle = '', index } of text.matchAll(mentions)) {
    const did = await resolve(handle.toLowerCase());
    // A handle that leads to nobody stays text, as in Bluesky's own app.
    if (did !== null) add(index, whole, { $type: 'app.bsky.richtext.facet#mention', did });
  }
  for (const { 1: sign = '', 2: word = '', index } of text.matchAll(tags)) {
    const tag = word.replace(/\p{P}+$/u, '');
    // `#1` is a number and no tag, and so is `#1.2`.
    if (!/[^\d\p{P}]/u.test(tag) || lengthOf(tag) > longestTag) continue;
    // The sign as it was typed: the wide one has three bytes.
    add(index, `${sign}${tag}`, { $type: 'app.bsky.richtext.facet#tag', tag });
  }
  return found.sort((a, b) => a.at - b.at).map(({ facet }) => facet);
}
