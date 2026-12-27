/** dev.to answers a comment as HTML only. This gives the text as it is read, and where its links lead. */

const names: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const decode = (text: string): string =>
  text.replace(
    /&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi,
    (all, hex?: string, number?: string, name?: string) => {
      if (name !== undefined) return names[name.toLowerCase()] ?? all;
      const code = hex === undefined ? Number(number) : Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    },
  );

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
  return decode(parts.join(''))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The names of people lead to a page of dev.to itself, and are no links of the text. */
export const linksInHtml = (html: string): string[] => [
  ...new Set(
    [...html.matchAll(/<a\s[^>]*?href="([^"]+)"[^>]*>/gi)].flatMap(([all, href = '']) =>
      /comment-mentioned-user/.test(all) || !/^https?:/i.test(href) ? [] : [decode(href)],
    ),
  ),
];

export const linksInMarkdown = (text: string): string[] => [
  ...new Set((text.match(/https?:\/\/[^\s<>"'`)\]]+/g) ?? []).map((link) => link.replace(/[.,;:!?]+$/, ''))),
];
