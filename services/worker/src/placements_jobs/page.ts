/**
 * A post as a stranger sees it, on the page at its address. Chapter 13 section 5.9: "The check reads the page the
 * way a stranger would, with no sign-in." A page that shows nothing without one says nothing of the post.
 */
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { readPage } from '../reading/page.ts';
import { isLater } from '../reading/session.ts';
import type { Look, ToLookFor } from './look.ts';
import { linkIsIn, plainText, runsOf } from './text.ts';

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
    return { kind: 'unread', by: 'listener', note: 'Its address is that of a whole page and names no post' };
  }
  const page = await readPage(ctx, {
    org_id,
    url: asked.url,
    browser: { product_id: asked.product_id, venue_id: asked.venue_id, key: asked.key },
  });
  if (isLater(page)) return page;
  if (!page.ok) {
    return page.reason === 'not_found'
      ? { kind: 'missed', by: 'listener', note: page.detail }
      : { kind: 'unread', by: 'listener', note: page.detail };
  }
  const { text } = page.text;
  const shown = `${text}\n${page.markup ?? ''}`;
  const capture = { text, screenshot_key: page.screenshot_key };
  const seen = (live_text: string | null): Look => ({
    kind: 'seen',
    by: 'listener',
    url: page.url,
    text: live_text,
    is_whole: false,
    author: null,
    has_link: asked.link === null ? null : linkIsIn(asked.link, [shown]),
    numbers: {},
    capture,
  });
  if (asked.text !== null && plainText(text).includes(plainText(asked.text))) return seen(asked.text);
  const passage = asked.text === null ? null : passageLike(text, asked.text);
  if (passage !== null) return seen(passage);
  if (asked.link !== null && linkIsIn(asked.link, [shown])) return seen(null);
  const isNamed =
    asked.handle !== null && shown.toLowerCase().includes(asked.handle.replace(/^@/, '').toLowerCase());
  if (isNamed && !takenAway.test(text)) return seen(null);
  // With nothing to know the post by, a page that opens is all that can be seen of it.
  if (asked.handle === null && asked.text === null && asked.link === null && !takenAway.test(text)) {
    return seen(null);
  }
  return {
    kind: 'missed',
    by: 'listener',
    note: 'The page opens, and neither the account nor the text is on it',
    capture,
  };
}
