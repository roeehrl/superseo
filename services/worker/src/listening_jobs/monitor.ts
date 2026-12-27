/**
 * What an Operator is asked to read of Reddit's own keyword monitor, and what of its answer is believed. Chapter 13
 * section 4.2: the session is that of one member, it may open the pages of Reddit alone, and it only reads.
 */

import { readAddress } from '@superseo/api/domain/venues/conversation';
import type { FoundConversation } from '@superseo/api/listening';
import { RefusedError } from '@superseo/api-contract/ops';
import { z } from 'zod';

const matchesMost = 25;

export function goalOf(query: string, community: string | null): string {
  return [
    'Open https://www.reddit.com/ and from there Reddit Pro, and in it Trends, the list of posts and comments that match a keyword.',
    `Read the newest matches of the keyword ${JSON.stringify(query)}${community === null ? '' : ` in ${community}`}, at most ${matchesMost}.`,
    'Only read. Change no keyword and no setting, and never vote, join, follow, reply or send a message.',
    'If the keyword is not set there, or the page shows no matches, the list is empty and the goal is met.',
    'Give as the value only JSON of this form, with the words as they stand on the page:',
    '{"matches":[{"url":"the address of the post or comment","title":"","text":"","author":"the user name or null","posted_at":"ISO 8601 or null"}]}',
  ].join('\n');
}

const matchesShape = z.object({
  matches: z
    .array(
      z.object({
        url: z.string(),
        title: z.string().nullish(),
        text: z.string().nullish(),
        author: z.string().nullish(),
        posted_at: z.string().nullish(),
      }),
    )
    .max(200),
});

/** Only addresses of conversations on Reddit are taken, and a day that lies ahead is none. */
export function understand(
  value: string | null,
  now: Date,
): FoundConversation[] | { readonly wrong: string } {
  let given: unknown;
  try {
    // A model writes it, and may put it into a block of code.
    given = JSON.parse((value ?? '').replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
  } catch {
    return { wrong: 'What was read of the monitor is no list of matches' };
  }
  const read = matchesShape.safeParse(given);
  if (!read.success) return { wrong: 'What was read of the monitor has another form than was asked for' };
  return read.data.matches.flatMap(({ url, title, text, author, posted_at }): FoundConversation[] => {
    const at = URL.parse(url, 'https://www.reddit.com/');
    if (at === null) return [];
    try {
      if (readAddress(at.href).network !== 'reddit') return [];
    } catch (error) {
      if (error instanceof RefusedError) return [];
      throw error;
    }
    const time = posted_at == null ? Number.NaN : Date.parse(posted_at);
    return [
      {
        url: at.href,
        title: title ?? '',
        text: text ?? '',
        author: author == null || author === '' ? [] : [author],
        posted_at: Number.isNaN(time) || time > now.getTime() ? null : new Date(time),
        language: null,
        is_closed: false,
      },
    ];
  });
}
