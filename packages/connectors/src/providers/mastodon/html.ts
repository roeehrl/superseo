/** Mastodon answers the text of a post as HTML of its own few elements. This gives the text as it is read. */

import { decodeWords } from '../../core/entities.ts';

/** The parts of a link that are hidden on the screen stay, so that a link is whole. */
export function textOf(html: string): string {
  const lines = html
    .replace(/\s*\n\s*/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|blockquote|pre|ul|ol|h[1-6])>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return decodeWords(lines)
    .replace(/[^\S\n]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Where its links lead, without those of a mention or a hashtag. */
export function linksOf(html: string): string[] {
  const links = [...html.matchAll(/<a\s([^>]*)>/gi)].flatMap(([, attributes = '']) => {
    const read = (name: string) => new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(attributes)?.[1];
    const classes = (read('class') ?? '').split(/\s+/);
    const href = read('href');
    return href === undefined || classes.includes('mention') || classes.includes('hashtag')
      ? []
      : [decodeWords(href)];
  });
  return [...new Set(links)];
}
