/**
 * A post as a stranger sees it, on the page at its address. Chapter 13 section 5.9: "The check reads the page the
 * way a stranger would, with no sign-in." A page that shows nothing without one says nothing of the post.
 */
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { readPage } from '../reading/page.ts';
import { isLater } from '../reading/session.ts';
import type { Look, ToLookFor } from './look.ts';
import { holds, linkIsIn, names, runsOf, tellingFields } from './text.ts';

/** What stands where a post was. The name of its author can stay beside it. */
const takenAway =
  /^\W*(?:removed|deleted|this (?:post|comment|topic|message|thread) (?:was|has been) (?:removed|deleted|hidden)\b.*|\[(?:removed|deleted)[^\]]*\])\W*$/im;
const wordsInRow = 5;
const passageMost = 8_000;

/** The lines of a page from the first that shares words with the text of ours to the last. */
function passageLike(page: string, text: string): string | null {
  const wanted = runsOf(text, wordsInRow);
  const lines = page.split('\n');
  const shares = lines.map((line) => [...runsOf(line, wordsInRow)].some((run) => wanted.has(run)));
  const first = shares.indexOf(true);
  if (first === -1) return null;
  return lines
    .slice(first, shares.lastIndexOf(true) + 1)
    .join('\n')
    .slice(0, passageMost);
}

export async function lookAtPage(
  ctx: JobContext,
  org_id: string,
  asked: ToLookFor & { readonly key: string },
): Promise<Look | Later> {
  if (asked.is_shared_url) {
    const note = 'Its address is that of a whole page and names no post';
    return { kind: 'unread', by: 'listener', note, is_closed: true };
  }
  const page = await readPage(ctx, {
    org_id,
    url: asked.url,
    browser: { product_id: asked.product_id, venue_id: asked.venue_id, key: asked.key },
  });
  if (isLater(page)) return page;
  if (!page.ok) {
    const { reason, detail: note } = page;
    if (reason === 'not_found') return { kind: 'missed', by: 'listener', note };
    const isDown = reason === 'timeout' || reason === 'unreachable';
    return { kind: 'unread', by: 'listener', note, ...(isDown ? {} : { is_closed: true }) };
  }
  const { text } = page.text;
  const shown = `${text}\n${page.markup ?? ''}`;
  const capture = { text, screenshot_key: page.screenshot_key };
  const seen = (live_text: string | null, is_as_said: boolean | null): Look => ({
    kind: 'seen',
    by: 'listener',
    url: page.url,
    text: live_text,
    is_cut_out: is_as_said !== true,
    is_as_said,
    author: null,
    has_link: asked.link === null ? null : linkIsIn(asked.link, [shown]),
    numbers: {},
    capture,
  });
  const { said, link, handle } = asked;
  if (said !== null) {
    if (holds(text, said.text)) return seen(said.text, true);
    // A directory shows each answer at its own place.
    const wanted = tellingFields(said);
    const there = wanted.filter((field) => holds(text, field));
    if (there.length > 0) return seen(there.join('\n'), there.length === wanted.length);
  }
  const passage =
    (said === null ? null : passageLike(text, said.text)) ??
    (asked.seen_as === null ? null : passageLike(text, asked.seen_as));
  if (passage !== null) return seen(passage, said === null ? null : false);
  if (link !== null && linkIsIn(link, [shown])) return seen(null, said === null ? null : false);
  const miss = (note: string): Look => ({ kind: 'missed', by: 'listener', note, capture });
  if (takenAway.test(text))
    return miss('The page says that something was taken away, and the post is not on it');
  const isNamed = handle !== null && names(text, handle);
  if (said === null && link === null && asked.seen_as === null) {
    // With nothing else to know the post by, the name of its author is all that can be seen of it.
    if (handle === null || isNamed) return seen(null, null);
  } else if (isNamed && asked.may_differ) {
    // Somebody else can have written the name. It is no proof, and the person may have posted other words.
    const note =
      'The page names the account, and shows neither the text nor the link that is known of the post';
    return { kind: 'unread', by: 'listener', note };
  }
  return miss(
    isNamed
      ? 'The page opens and names the account, and the post is not on it'
      : 'The page opens, and neither the account nor the text is on it',
  );
}
