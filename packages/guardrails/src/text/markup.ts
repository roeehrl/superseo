/** Markup read as text, and what it hides. */

const entities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const readEntities = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (all, hex, decimal, name) => {
    if (name !== undefined) return entities[String(name).toLowerCase()] ?? all;
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code)
      : ' ';
  });

/** The text a reader sees: no scripts, styles, comments, tags or front matter. */
export function visibleText(markup: string): string {
  const text = markup
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ' ')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|template|noscript|head)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
    .replace(
      /<\/?(?:p|div|li|ul|ol|h[1-6]|br|tr|table|section|article|header|footer|blockquote)\b[^>]*>/gi,
      '\n',
    )
    .replace(/<\/?[a-z][^>]*>/gi, ' ');
  return readEntities(text)
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n[ \n]*/g, '\n')
    .trim();
}

export const looksLikeMarkup = (text: string): boolean => /<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?>|<!--/i.test(text);

const colour = (style: string, name: string): string | undefined =>
  new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;!]+)`, 'i').exec(style)?.[1]?.trim().toLowerCase();

/** Whether a style keeps text from a reader's eye: zero size, off screen, or the background's own colour. */
function hides(style: string): boolean {
  if (/display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\s*(?:;|!|$)/i.test(style))
    return true;
  if (/font-size\s*:\s*0(?:\.0+)?(?:px|em|rem|%|pt)?\s*(?:;|!|$)/i.test(style)) return true;
  if (/(?:text-indent|left|top|margin-left)\s*:\s*-\d{3,}/i.test(style)) return true;
  const ink = colour(style, 'color');
  const paper = colour(style, 'background-color') ?? colour(style, 'background');
  return ink !== undefined && ink === paper;
}

/** Text that stands in the markup and that no reader sees, in styled or hidden elements. */
export function hiddenMarkup(markup: string): string[] {
  const found: string[] = [];
  for (const match of markup.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)) {
    const [, tag = '', attributes = '', inside = ''] = match;
    if (/^(?:script|style|template|noscript|svg|head|title)$/i.test(tag)) continue;
    const style = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes);
    const isHidden = /(?:^|\s)hidden(?:\s|=|$)/i.test(attributes) || hides(style?.[1] ?? style?.[2] ?? '');
    const words = visibleText(inside);
    if (isHidden && words !== '') found.push(words);
    else if (/<[a-z]/i.test(inside)) found.push(...hiddenMarkup(inside));
  }
  return found;
}

export const commentsOf = (markup: string): string[] =>
  [...markup.matchAll(/<!--([\s\S]*?)(?:-->|$)/g)].map(([, words = '']) => words.trim()).filter(Boolean);

const dataBlocks =
  /<script\b[^>]*\btype\s*=\s*\{?\s*["'`]?application\/ld\+json["'`]?[^>]*>([\s\S]*?)<\/script\s*>/gi;
/** The names by which markup claims a rating or a review. */
const ratingNames = /AggregateRating|aggregateRating|ratingValue|["'](?:[^"']*[:/])?Review["']/;

/** The structured data of a page: every JSON-LD block, with a graph taken apart. */
export function structuredData(markup: string): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) {
      found.push(value as Record<string, unknown>);
      Object.values(value).forEach(walk);
    }
  };
  for (const [, body = ''] of markup.matchAll(dataBlocks)) {
    try {
      walk(JSON.parse(body));
    } catch {
      // A block that cannot be read is given to nobody else either, but its words can still name a type.
      if (ratingNames.test(body)) found.push({ '@type': 'unreadable', body });
    }
  }
  return found;
}

/** The type names of an item, without the address or the prefix of their vocabulary. */
export const typesOf = (item: Record<string, unknown>): string[] =>
  [item['@type']]
    .flat()
    .filter((type) => typeof type === 'string')
    .map((type) => type.replace(/^.*[/:]/, ''));

const isCodeFile = (path: string): boolean =>
  /\.(?:[cm]?[jt]sx?|vue|svelte|astro|php|liquid|njk|hbs|ejs|erb|twig|mdx|json|jsonld|ya?ml|toml)$/i.test(
    path,
  );

/**
 * Whether a file claims a rating or a review in a form that `structuredData` does not read: the attributes of
 * microdata and RDFa, quoted or not, and an object in the code of a component. Prose about them is no claim.
 */
export function claimsRating(markup: string, path: string): boolean {
  const rest = markup.replace(dataBlocks, (block, body: string) => {
    try {
      JSON.parse(body);
      return ' ';
    } catch {
      return block;
    }
  });
  const value = String.raw`\s*=\s*\{?\s*["'\x60]?[^"'\x60>]*?(?:[/:\s"'\x60{]|(?<==\s*))`;
  if (new RegExp(`\\b(?:itemtype|typeof|vocab)${value}(?:AggregateRating|Review)\\b`, 'i').test(rest))
    return true;
  if (new RegExp(`\\b(?:itemprop|property)${value}(?:aggregateRating|ratingValue|review)\\b`, 'i').test(rest))
    return true;
  if (/["'`]?@type["'`]?\s*[:=]\s*\[?\s*["'`][^"'`]*\b(?:AggregateRating|Review)["'`]/.test(rest))
    return true;
  if (/["'`]?\b(?:aggregateRating|ratingValue)["'`]?\s*:\s*[{["'`\d\w]/.test(rest)) return true;
  return isCodeFile(path) && /\b(?:AggregateRating|aggregateRating|ratingValue)\b/.test(rest);
}

/** The words of the reviews that code or attributes mark up, and that a reader of the page can also read. */
export function shownReviews(markup: string): string[] {
  const inCode =
    /\breviewBody["'`]?\s*:\s*(?:(["'`])((?:(?!\1)[\s\S]){12,}?)\1|([\p{L}_$][\p{L}\p{N}_$.?]*))/gu;
  const without = visibleText(markup.replace(inCode, ' ').replace(dataBlocks, ' '));
  const shown = [...markup.matchAll(inCode)]
    .map(([, , words, name]) => (name === undefined ? (words ?? '').trim().slice(0, 120) : `{${name}}`))
    .filter((words) => without.replace(/\{\s*([^{}]*?)\s*\}/g, '{$1}').includes(words));
  const inAttributes = [
    ...markup.matchAll(
      /\b(?:itemprop|property)\s*=\s*\{?\s*["'`]?(?:schema:)?reviewBody\b["'`]?[^>]*>([^<]{12,})/gi,
    ),
  ]
    .map(([, words = '']) => words.trim().slice(0, 120))
    .filter((words) => visibleText(markup).includes(visibleText(words)));
  return [...shown, ...inAttributes];
}
