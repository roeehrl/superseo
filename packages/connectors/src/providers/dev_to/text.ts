/** dev.to answers a comment as HTML only. This gives the text as it is read, and where its links lead. */

import { decodeWords } from '../../core/entities.ts';

const isCode = /^<pre\b/i;

const withoutTags = (html: string): string =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|blockquote|ul|ol|h[1-6]|table)>/gi, '\n\n')
    .replace(/<\/(?:li|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '');

export function textOf(html: string): string {
  const parts = html.split(/(<pre\b[\s\S]*?<\/pre>)/i).map((part) =>
    // Only inside code are the lines and the spaces of the source those on the screen.
    isCode.test(part)
      ? `\n\n${withoutTags(part)}\n\n`
      : withoutTags(part.replace(/\s+/g, ' ')).replace(/ *\n */g, '\n'),
  );
  return decodeWords(parts.join(''))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The names of people lead to a page of dev.to itself, and are no links of the text. */
export const linksInHtml = (html: string): string[] => [
  ...new Set(
    [...html.matchAll(/<a\s[^>]*?href="([^"]+)"[^>]*>/gi)].flatMap(([all, href = '']) =>
      /comment-mentioned-user/.test(all) || !/^https?:/i.test(href) ? [] : [decodeWords(href)],
    ),
  ),
];

export const linksInMarkdown = (text: string): string[] => [
  ...new Set((text.match(/https?:\/\/[^\s<>"'`)\]]+/g) ?? []).map((link) => link.replace(/[.,;:!?]+$/, ''))),
];
