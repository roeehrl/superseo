/**
 * An answer as it stands in the accessibility tree of a page. Chapter 10 sections 4.2 and 4.3.
 *
 * The broker writes one line for each thing: `  link e12 "The title" -> https://example.com/`, `  heading 2 "Words"`,
 * `  listitem`, and the words themselves with nothing before them.
 */
import type { Source } from '../sampling/engine.ts';

export interface PageLine {
  readonly depth: number;
  /** `text` for words that stand by themselves. */
  readonly role: string;
  readonly level: number | null;
  /** `e12`, for what can be used. */
  readonly ref: string | null;
  readonly name: string;
  readonly url: string | null;
  /** What stands behind the name: `collapsed`, `pressed`, `disabled`. */
  readonly states: string;
}

const bareRoles =
  /^(?:list|listitem|table|row|rowgroup|cell|gridcell|columnheader|rowheader|group|figure|separator|status|region|article|main|navigation|complementary|banner|contentinfo|form|dialog|alert|log|image|blockquote|code|frame|tablist|tabpanel|toolbar|menu|DescriptionList\w*)$/;

function nameIn(quoted: string | undefined): string {
  if (quoted === undefined) return '';
  try {
    return String(JSON.parse(quoted));
  } catch {
    return quoted.slice(1, -1);
  }
}

export function linesOf(page: string): PageLine[] {
  return page.split('\n').flatMap((line): PageLine[] => {
    const [, indent = '', rest = ''] = /^( *)(.*)$/.exec(line) ?? [];
    if (rest.trim() === '') return [];
    const depth = indent.length;
    const used =
      /^([A-Za-z]+)(?: (e\d+))?(?: (\d))?(?: ("(?:[^"\\]|\\.)*"))?(?: -> (\S+))?((?: [a-z]+(?:="?[^"]*"?)?)*)$/.exec(
        rest,
      );
    const [, role = '', ref, level, quoted, url, states = ''] = used ?? [];
    const isThing =
      used !== null &&
      (ref !== undefined ||
        (role === 'heading' && level !== undefined) ||
        (quoted !== undefined && states === '') ||
        (quoted === undefined && level === undefined && states === '' && bareRoles.test(role)));
    if (!isThing) return [{ depth, role: 'text', level: null, ref: null, name: rest, url: null, states: '' }];
    return [
      {
        depth,
        role,
        level: level === undefined ? null : Number(level),
        ref: ref ?? null,
        name: nameIn(quoted),
        url: url ?? null,
        states: states.trim(),
      },
    ];
  });
}

const letters = (text: string): string => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '');

/** The address that a source is known by: without the mark of who sent the visitor, and without a place in the page. */
export function sourceAddress(given: string): URL | null {
  const url = URL.parse(given);
  if (url === null || !/^https?:$/.test(url.protocol)) return null;
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (name.startsWith('utm_') || name === 'srsltid') url.searchParams.delete(name);
  }
  return url;
}

/** `Reuters +2`, `[3]` or `example.com` behind a sentence: the mark of a source, and no word of the answer. */
function isMark(line: PageLine, before: string, after: PageLine | undefined): boolean {
  if (/^\W*\d{1,3}\W*$/.test(line.name)) return true;
  const host = letters(sourceAddress(line.url ?? '')?.hostname.replace(/^www\./, '') ?? '');
  const name = letters(line.name.replace(/\s*\+\s*\d+$/, ''));
  const isSite = name !== '' && (host.includes(name) || name.includes(host));
  const isBehind = /[.!?:;…”"')\]]$/.test(before.trim());
  // A sentence that goes on with a small letter or a comma has the link as one of its words.
  const goesOn = after?.role === 'text' && /^[\p{Ll},;:–—-]/u.test(after.name);
  return isBehind && !goesOn && (isSite || /\+\s*\d+$/.test(line.name));
}

/** The words of an answer as a reader sees them, without its buttons, its pictures and the marks of its sources. */
export function textOfAnswer(lines: readonly PageLine[], aside: RegExp | null = null): string {
  const parts: string[] = [];
  let isNew = true;
  let isItem = false;
  for (const [at, line] of lines.entries()) {
    if (line.role === 'listitem' || line.role === 'row' || line.role === 'blockquote') {
      isNew = true;
      isItem = line.role === 'listitem';
      continue;
    }
    const isWords = line.role === 'text' || line.role === 'link' || line.role === 'heading';
    const name = line.name.trim();
    if (!isWords || name === '' || (line.role === 'text' && aside?.test(name))) continue;
    const before = isNew ? '' : (parts.at(-1) ?? '');
    if (line.role === 'link' && isMark(line, before, lines[at + 1])) continue;
    const starts = isNew || line.role === 'heading' || /[.!?…]$/.test(before);
    if (starts) parts.push(`${isItem && isNew ? '- ' : ''}${name}`);
    else parts[parts.length - 1] = `${before} ${name}`;
    isNew = line.role === 'heading';
    isItem = false;
  }
  return parts.join('\n').replaceAll(/ +([,.;:!?)\]])/g, '$1');
}

export interface Linked {
  readonly url: string;
  readonly title: string;
  readonly cited: boolean;
}

/** Each address once, in the order of its first place. The longest name that a link gives it is its title. */
export function sourcesOf(links: readonly Linked[]): Source[] {
  const found = new Map<string, { url: string; title: string; cited: boolean }>();
  for (const { url: given, title, cited } of links) {
    const url = sourceAddress(given)?.href;
    if (url === undefined) continue;
    const known = found.get(url);
    const isTitle = !/^\W*\d{0,3}\W*$/.test(title);
    found.set(url, {
      url,
      title: isTitle && title.length > (known?.title.length ?? 0) ? title : (known?.title ?? ''),
      cited: cited || (known?.cited ?? false),
    });
  }
  return [...found.values()].map((one, at) => ({ ...one, position: at + 1 }));
}

/** The links of these lines that lead away from the sites of the engine itself. */
export const linksIn = (lines: readonly PageLine[], own: RegExp, cited: boolean): Linked[] =>
  lines.flatMap(({ role, url, name }) => {
    const host = url === null ? undefined : URL.parse(url)?.hostname;
    return role !== 'link' || url === null || host === undefined || own.test(host)
      ? []
      : [{ url, title: name, cited }];
  });
