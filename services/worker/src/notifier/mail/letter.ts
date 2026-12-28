/**
 * The form that the three emails share, as HTML and as plain text that say the same: EmailStop, EmailNeedsYou
 * and EmailDigest of the mockups, chapter 18b sections 3.7 to 3.9. Mail programs read tables and styles on
 * the element, and few of them anything else. Every link opens a page of the app and nothing else is a link.
 */
import { directionOfTag } from '../../../../../packages/i18n/src/index.ts';
import { day as color, radius } from '../../../../../packages/ui/src/tokens/index.ts';

export type Part =
  | { readonly kind: 'text'; readonly text: string; readonly strong?: string }
  /** What was written here, whole and with its line breaks. */
  | { readonly kind: 'exact'; readonly text: string }
  /** A text from outside, in its own voice. */
  | { readonly kind: 'outside'; readonly from: string; readonly text: string }
  | { readonly kind: 'fields'; readonly rows: readonly (readonly [string, string])[] }
  | { readonly kind: 'rows'; readonly rows: readonly Line[] };

export interface Line {
  readonly title: string;
  readonly detail?: string;
  readonly side?: string;
  readonly url?: string;
}

export interface Section {
  readonly heading: string;
  /** At the right of the heading, such as a count. */
  readonly side?: string;
  readonly parts: readonly Part[];
}

export interface Link {
  readonly label: string;
  readonly url: string;
}

export interface Letter {
  readonly locale: string;
  readonly subject: string;
  readonly chip: string;
  readonly chipKind?: 'stop' | 'needs_you' | 'plain';
  /** Above everything in a nudge: how long it has waited, or by when. */
  readonly top: string | null;
  /** Which product, place and account it is about. */
  readonly about: string | null;
  readonly title: string;
  readonly lead: readonly string[];
  readonly sections: readonly Section[];
  readonly button: Link;
  readonly links: readonly Link[];
  readonly footer: readonly string[];
  /** The one line of the footer that has to be seen. */
  readonly promise: string;
  readonly settings: Link;
}

const face = "'IBM Plex Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
const titleFace = "'Bricolage Grotesque','Avenir Next','Segoe UI',system-ui,sans-serif";
const monoFace = "'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace";
const voiceFace = "Newsreader,'Iowan Old Style','Palatino Linotype',Georgia,serif";
const localeDirection = (locale: string): 'ltr' | 'rtl' =>
  locale.toLowerCase().split(/[-_]/)[0] === 'pseudo' ? 'rtl' : directionOfTag(locale);

export const safe = (text: string): string => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
const lines = (text: string): string => safe(text).replace(/\r?\n/g, '<br>');

/**
 * A text from outside with its addresses broken, since a mail program makes a link of whatever looks like
 * one (24 section 9.1): `example[.]com`.
 */
export const unlinked = (text: string): string =>
  text.replace(/\b[a-z][a-z0-9+.-]*:\/\//gi, '').replace(/(?<=[\p{L}\p{N}_-])\.(?=\p{L}{2,})/gu, '[.]');

const style = (size: number, height: number, more = '', family = face): string =>
  `margin:0;font-family:${family};font-size:${size}px;line-height:${height}px;${more}`;
const paragraph = (html: string, more = `color:${color.ink2};`): string =>
  `<p style="${style(15, 23, more)}">${html}</p>`;
const gap = (px: number): string =>
  `<div style="height:${px}px;line-height:${px}px;font-size:1px">&nbsp;</div>`;
const well = (html: string): string =>
  `<div style="background:${color.chart};border:1px solid ${color.line};border-radius:${radius.control}px;padding:14px 16px">${html}</div>`;
const anchor = ({ label, url }: Link, more = ''): string =>
  `<a href="${safe(url)}" style="color:${color.seaInk};text-decoration:underline;${more}">${safe(label)}</a>`;

function partHtml(part: Part): string {
  switch (part.kind) {
    case 'text': {
      const strong =
        part.strong === undefined ? '' : `<b style="color:${color.ink}">${safe(part.strong)}</b> `;
      return paragraph(strong + lines(part.text));
    }
    case 'exact':
      return well(`<div style="${style(14, 22, `color:${color.ink};`)}">${lines(part.text)}</div>`);
    case 'outside':
      return `<div style="border:1px dashed ${color.line2};border-radius:${radius.control}px;padding:12px 14px;background:${color.card}">
<p style="${style(12, 17, `color:${color.ink3};`)}">${safe(part.from)}</p>
<p style="${style(16, 24, `color:${color.ink};font-style:italic;`, voiceFace)}">${lines(part.text)}</p></div>`;
    case 'fields':
      return well(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${part.rows
          .map(
            ([label, value]) =>
              `<tr><td style="${style(13, 20, `color:${color.ink3};padding-block:2px;padding-inline-start:0;padding-inline-end:14px;vertical-align:top;white-space:nowrap;`)}">${safe(label)}</td><td style="${style(14, 20, `color:${color.ink};padding-block:2px;padding-inline:0;`)}">${lines(value)}</td></tr>`,
          )
          .join('')}</table>`,
      );
    case 'rows':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${part.rows
        .map((row) => {
          const title =
            row.url === undefined
              ? safe(row.title)
              : anchor({ label: row.title, url: row.url }, `color:${color.ink};text-decoration:none;`);
          const detail =
            row.detail === undefined
              ? ''
              : `<div style="${style(13, 18, `color:${color.ink3};`)}">${safe(row.detail)}</div>`;
          const cell = `border-top:1px solid ${color.line};vertical-align:top;`;
          return `<tr><td style="${cell}padding-block:10px;padding-inline-start:0;padding-inline-end:12px"><div style="${style(15, 21, `color:${color.ink};`)}">${title}</div>${detail}</td><td style="${cell}${style(13, 21, `color:${color.ink3};padding-block:10px;padding-inline:0;white-space:nowrap;text-align:end;`)}">${safe(row.side ?? '')}</td></tr>`;
        })
        .join('')}</table>`;
  }
}

const eyebrow = (text: string): string =>
  `<span style="${style(11, 16, `color:${color.ink3};font-weight:500;letter-spacing:0.08em;text-transform:uppercase;`, monoFace)}">${safe(text)}</span>`;

const headerChip = (text: string, kind: NonNullable<Letter['chipKind']>): string => {
  if (kind === 'stop') {
    return `<span style="${style(12, 18, `display:inline-block;padding:3px 10px;border-radius:${radius.round}px;background:${color.magenta};color:${color.onMagenta};font-weight:600;`)}">${safe(text)}</span>`;
  }
  if (kind === 'needs_you') {
    return `<span style="${style(12, 18, `display:inline-block;padding:2px 10px;border-radius:${radius.round}px;background:${color.card};color:${color.magentaInk};border:1px solid ${color.magenta};font-weight:600;`)}">${safe(text)}</span>`;
  }
  return `<span style="${style(12, 18, `display:inline-block;padding:3px 10px;border-radius:${radius.round}px;background:${color.wash};color:${color.ink2};font-weight:500;`)}">${safe(text)}</span>`;
};

// Mail clients vary in logical-property support, so text-align:end and padding-inline-* are paired with dir on <html>.
const sectionHtml = ({ heading, side, parts }: Section): string =>
  `<tr><td style="padding:0 32px 26px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:0 0 8px">${eyebrow(heading)}</td><td style="${style(13, 17, `color:${color.ink3};padding:0 0 8px;text-align:end;`)}">${safe(side ?? '')}</td></tr></table>${parts.map(partHtml).join(gap(10))}</td></tr>`;

export function letterHtml(letter: Letter): string {
  const {
    subject,
    chip,
    chipKind = 'needs_you',
    top,
    about,
    title,
    lead,
    sections,
    button,
    links,
    footer,
    promise,
  } = letter;
  const small = style(12, 18, `color:${color.ink3};`);
  return `<!doctype html>
<html lang="${safe(letter.locale)}" dir="${localeDirection(letter.locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<title>${safe(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${color.paper}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${color.paper}"><tr><td align="center" style="padding:28px 12px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:616px;background:${color.card};border:1px solid ${color.line};border-radius:${radius.dialog}px;border-collapse:separate">
<tr><td style="padding:14px 32px;border-bottom:1px solid ${color.line}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="${style(16, 24, `color:${color.ink};font-weight:600;`, titleFace)}">Super<b style="color:${color.magenta}">SEO</b></td><td style="text-align:end">${headerChip(chip, chipKind)}</td></tr></table></td></tr>
<tr><td style="padding:28px 32px 26px">${
    top === null
      ? ''
      : `<p style="${style(14, 20, `color:${color.magentaInk};font-weight:600;`)}">${safe(top)}</p>${gap(12)}`
  }${about === null ? '' : `<p style="${style(13, 18, `color:${color.ink3};`)}">${safe(about)}</p>${gap(8)}`}<h1 style="${style(27, 33, `color:${color.ink};font-weight:600;letter-spacing:-0.01em;`, titleFace)}">${safe(title)}</h1>${lead.map((text) => gap(10) + paragraph(lines(text))).join('')}</td></tr>
${sections.map(sectionHtml).join('\n')}
<tr><td style="padding:0 32px 32px"><a href="${safe(button.url)}" style="${style(15, 44, `display:inline-block;padding:0 22px;border-radius:${radius.control}px;background:${color.magenta};color:${color.onMagenta};font-weight:600;text-decoration:none;`)}">${safe(button.label)}</a>${links.map((link) => `${gap(12)}<div style="${style(13, 20)}">${anchor(link)}</div>`).join('')}</td></tr>
<tr><td style="padding:16px 32px 20px;background:${color.chart};border-top:1px solid ${color.line};border-radius:0 0 ${radius.dialog}px ${radius.dialog}px"><p style="${small}"><b style="color:${color.ink2}">${safe(promise)}</b></p>${footer.map((text) => `${gap(6)}<p style="${small}">${safe(text)}</p>`).join('')}${gap(6)}<p style="${small}">${anchor(letter.settings)}</p></td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}

function partText(part: Part): string {
  switch (part.kind) {
    case 'text':
      return part.strong === undefined ? part.text : `${part.strong} ${part.text}`;
    case 'exact':
      return part.text;
    case 'outside':
      return [`${part.from}:`, ...part.text.split(/\r?\n/)].map((line) => `> ${line}`).join('\n');
    case 'fields':
      return part.rows.map(([label, value]) => `${label}: ${value}`).join('\n');
    case 'rows':
      return part.rows
        .map((row) =>
          [
            `- ${row.title}${row.side === undefined || row.side === '' ? '' : ` (${row.side})`}`,
            ...(row.detail === undefined ? [] : [`  ${row.detail}`]),
            ...(row.url === undefined ? [] : [`  ${row.url}`]),
          ].join('\n'),
        )
        .join('\n');
  }
}

export function letterText(letter: Letter): string {
  const { top, about, title, lead, sections, button, links, footer, promise, settings } = letter;
  const link = ({ label, url }: Link) => `${label}:\n${url}`;
  const parts = [
    ...(top === null ? [] : [top]),
    ...(about === null ? [] : [about]),
    title,
    ...lead,
    ...sections.map(
      ({ heading, side, parts: inside }) =>
        `${heading.toUpperCase()}${side === undefined ? '' : `  ${side}`}\n${inside.map(partText).join('\n\n')}`,
    ),
    link(button),
    ...links.map(link),
    '--',
    promise,
    ...footer,
    link(settings),
  ];
  return `${parts.join('\n\n')}\n`;
}
