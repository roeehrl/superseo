/**
 * What a person's address of a post or a comment names. LinkedIn cannot be listened to, so an address that
 * somebody pasted is all there is to answer to (chapter 13 section 5.10).
 */

export interface Target {
  /** What is answered: `urn:li:activity:71`. */
  readonly post: string;
  /** The comment that is answered, when the address is one of a comment. */
  readonly comment: string | null;
}

const kinds = 'activity|share|ugcPost';
/** `/feed/update/urn:li:activity:71/` */
const inUpdate = new RegExp(`/feed/update/urn:li:(${kinds}):(\\d+)`);
/** `/posts/jane-bloggs_the-words-of-it-activity-71-Ab3d` */
const inPosts = new RegExp(`/posts/[^/]*-(${kinds})-(\\d+)(?:-|/|$)`);
/** `urn:li:comment:(activity:71,72)`, and the same with the whole name of the post. */
const inComment = new RegExp(`^urn:li:comment:\\((?:urn:li:)?(${kinds}):(\\d+),(\\d+)\\)$`);

export const commentUrn = (post: string, id: string): string => `urn:li:comment:(${post},${id})`;

/** Null for an address that names no post, such as one of a profile, an article or a short link. */
export function readTarget(address: string): Target | null {
  let url: URL;
  let path: string;
  try {
    url = new URL(address.trim());
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (!/^(?:[a-z]{2,3}\.)?linkedin\.com$/.test(url.hostname)) return null;
  const [, kind, id] = inUpdate.exec(path) ?? inPosts.exec(path) ?? [];
  if (kind === undefined || id === undefined) return null;
  const [, of, on, comment] = inComment.exec(url.searchParams.get('commentUrn') ?? '') ?? [];
  if (of === undefined || on === undefined || comment === undefined) {
    return { post: `urn:li:${kind}:${id}`, comment: null };
  }
  // A comment belongs to the activity, whatever name the address has for the post.
  const post = `urn:li:${of}:${on}`;
  return { post, comment: commentUrn(post, comment) };
}

export const postAddress = (urn: string): string => `https://www.linkedin.com/feed/update/${urn}/`;

export function commentAddress(post: string, id: string): string {
  const short = `urn:li:comment:(${post.replace('urn:li:', '')},${id})`;
  return `${postAddress(post)}?commentUrn=${encodeURIComponent(short)}`;
}

/** As the API wants a name inside an address: the brackets and the commas of it count as letters. */
export const inPath = (urn: string): string =>
  encodeURIComponent(urn).replaceAll('(', '%28').replaceAll(')', '%29');
