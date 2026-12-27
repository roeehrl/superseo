/** What Threads takes as a text. https://developers.facebook.com/documentation/threads/posts#limitations */

export const longestText = 500;
export const mostLinks = 5;

// The compiler's target does not know the flag `v` yet, and Node does.
const flags = 'gv';
const emoji = new RegExp('\\p{RGI_Emoji}', flags);

/** Characters, where an emoji counts as many as it has bytes. */
export function lengthOf(text: string): number {
  let length = 0;
  const rest = text.replace(emoji, (found) => {
    length += Buffer.byteLength(found);
    return '';
  });
  return length + [...rest].length;
}

const links = /(?:https?:\/\/|\bwww\.)[^\s]*[^\s.,;:!?'")\]}]/gi;
const plain = (link: string): string => link.replace(/^https?:\/\//i, '').replace(/\/$/, '');

/** The different addresses of a post, the one of its preview included. */
export const linksOf = (text: string, attached?: string | null): number =>
  new Set([...(text.match(links) ?? []), ...(attached == null ? [] : [attached])].map(plain)).size;
