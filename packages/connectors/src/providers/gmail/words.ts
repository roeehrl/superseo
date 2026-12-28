/** The words of a mail: encoded headers, addresses, character sets and HTML. RFC 2047, 5322 and 2045. */

/** One character for each byte, which is how the bytes inside an encoded word are written. */
const bytesOfText = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0) & 0xff);

/** Null for a set that nobody here knows, and with `fatal` for bytes that are not in it. */
function decodeAs(charset: string, bytes: Uint8Array, fatal = false): string | null {
  try {
    return new TextDecoder(charset, { fatal }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * UTF-8 wherever the bytes are it, whatever the mail says of itself, and else what it says. A set that changes
 * its letters with an escape, such as ISO-2022-JP (RFC 1468), is made of bytes that are UTF-8 as well: there the
 * mail's own word comes first.
 */
export function decodeBytes(bytes: Uint8Array, charset: string | null): string {
  const said = charset ?? 'windows-1252';
  return (
    (/^(?:cs)?iso-?2022/i.test(said) && bytes.includes(0x1b) ? decodeAs(said, bytes) : null) ??
    decodeAs('utf-8', bytes, true) ??
    decodeAs(said, bytes) ??
    new TextDecoder('windows-1252').decode(bytes)
  );
}

const hex = (text: string) => text.replace(/=([0-9a-f]{2})/gi, (_, code: string) => fromCode(code, 16));
const fromCode = (code: string, base: number) => {
  const at = Number.parseInt(code, base);
  return at > 0 && at <= 0x10ffff ? String.fromCodePoint(at) : '';
};

/** `=?UTF-8?Q?Hall=C3=A5?=` as the words it stands for. The spaces between two encoded words are none. */
export function decodeHeader(value: string): string {
  return value
    .replace(/\r?\n[ \t]+/g, ' ')
    .replace(/\?=[ \t]+=\?/g, '?==?')
    .replace(
      /=\?([\w-]+)(?:\*[\w-]+)?\?([bq])\?([^?\s]*)\?=/gi,
      (_, charset: string, how: string, text: string) =>
        decodeBytes(
          how.toLowerCase() === 'b'
            ? new Uint8Array(Buffer.from(text, 'base64'))
            : bytesOfText(hex(text.replaceAll('_', ' '))),
          charset,
        ),
    )
    .trim();
}

export interface MailAddress {
  readonly name: string;
  readonly address: string;
}

const oneAddress = /^(?:("(?:[^"\\]|\\.)*"|[^<>",]*)\s*<([^<>\s@]+@[^<>\s@]+)>|([^<>\s@",]+@[^<>\s@",]+))$/;

/**
 * The one address of a header, or null when it holds none or more than one. A name that looks like an
 * address stays a name: `"codes@example.com" <someone@else.example>` is from someone else.
 */
export function readAddress(value: string | null): MailAddress | null {
  const [, name = '', inside, bare] =
    oneAddress.exec(
      (value ?? '')
        .slice(0, 1_000)
        .replace(/\r?\n[ \t]+/g, ' ')
        .trim(),
    ) ?? [];
  const address = inside ?? bare;
  if (address === undefined) return null;
  const plain = name.trim().replace(/^"([\s\S]*)"$/, (_, text: string) => text.replace(/\\(.)/g, '$1'));
  return { name: decodeHeader(plain), address: address.toLowerCase() };
}

/** Splits at the commas that stand between addresses, and not at those inside a quoted name. */
export const readAddresses = (value: string | null): MailAddress[] =>
  ((value ?? '').slice(0, 10_000).match(/(?:"(?:[^"\\]|\\.)*"|[^",])+/g) ?? []).flatMap(
    (part) => readAddress(part) ?? [],
  );

const named: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  zwnj: '',
  shy: '',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
};
const readEntities = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (all, hexes, digits, name) =>
    hexes !== undefined
      ? fromCode(hexes, 16)
      : digits !== undefined
        ? fromCode(digits, 10)
        : (named[String(name).toLowerCase()] ?? all),
  );

/** Tags that end a line. */
const breaks = new Set('br p div tr table li ul ol h1 h2 h3 h4 h5 h6 blockquote hr section'.split(' '));
const hiddenTags = new Set(['script', 'style', 'head', 'title', 'template']);

/** The text a person reads in an HTML mail. It goes over the mail once, however broken that is. */
export function textOfHtml(html: string): string {
  const [first = '', ...parts] = html.replace(/\s+/g, ' ').split('<');
  let text = first;
  let inside: string | null = null;
  for (const part of parts) {
    const end = part.indexOf('>');
    const [, closes, name = ''] = /^(\/?)([a-z][a-z0-9]*)/i.exec(part) ?? [];
    const tag = name.toLowerCase();
    if (inside !== null) {
      if (closes !== '/' || tag !== inside) continue;
      inside = null;
    } else if (closes === '' && hiddenTags.has(tag)) {
      inside = tag;
      continue;
    }
    // A comment, or a sign that opens nothing.
    if (tag === '') text += /^[!?/]/.test(part) ? part.slice(end + 1) : `<${part}`;
    else text += `${breaks.has(tag) ? '\n' : ''}${end < 0 ? '' : part.slice(end + 1)}`;
  }
  return tidy(readEntities(text));
}

/** Lines without spaces at their ends, and never more than one empty line. */
export const tidy = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replaceAll('\u00a0', ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** The same words, whatever became of the spaces and line ends between them on the way. */
export const sameWords = (a: string, b: string) =>
  a.split(/\s+/).join(' ').trim() === b.split(/\s+/).join(' ').trim();
