/**
 * Fills a sentence of the catalog: a small part of ICU MessageFormat, which the catalogs are written in.
 *
 *   {name}   {until, date}   {at, datetime}   {at, time}
 *   {n, plural, =0 {none} one {# reply} other {# replies}}
 *   {trip, select, removed {a post was removed} other {it stopped}}
 */
export type Value = string | number | Date | null | undefined;
export type Values = Readonly<Record<string, Value>>;

export interface Reader {
  readonly locale: string;
  readonly zone: string;
}

/** The place after the brace that closes the one before `from`. */
function closing(text: string, from: number): number {
  let depth = 1;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '{') depth += 1;
    else if (text[at] === '}') depth -= 1;
    if (depth === 0) return at;
  }
  throw new Error(`A brace is not closed: ${text}`);
}

function choices(text: string): Map<string, string> {
  const found = new Map<string, string>();
  let at = 0;
  for (;;) {
    const open = text.indexOf('{', at);
    if (open === -1) return found;
    const close = closing(text, open + 1);
    found.set(text.slice(at, open).trim(), text.slice(open + 1, close));
    at = close + 1;
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();
export function when(at: Date, form: 'date' | 'time' | 'datetime', { locale, zone }: Reader): string {
  const key = `${locale} ${zone} ${form}`;
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, {
      timeZone: zone,
      ...(form === 'time' ? {} : { weekday: 'short', day: 'numeric', month: 'short' }),
      ...(form === 'date' ? {} : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    });
    formats.set(key, format);
  }
  const text = format.format(at);
  return locale === 'en' ? text.replace(/^(\w{3}),/, '$1').replace(/ at /, ', ') : text;
}

export function format(message: string, values: Values, reader: Reader): string {
  let made = '';
  let at = 0;
  while (at < message.length) {
    const open = message.indexOf('{', at);
    if (open === -1) return made + message.slice(at);
    made += message.slice(at, open);
    const close = closing(message, open + 1);
    made += slot(message.slice(open + 1, close), values, reader);
    at = close + 1;
  }
  return made;
}

function slot(text: string, values: Values, reader: Reader): string {
  const [name = '', kind, ...rest] = text.split(',');
  const value = values[name.trim()];
  switch (kind?.trim()) {
    case undefined:
      if (value === null || value === undefined) return '';
      if (value instanceof Date) return when(value, 'datetime', reader);
      return typeof value === 'number' ? new Intl.NumberFormat(reader.locale).format(value) : value;
    case 'date':
    case 'time':
    case 'datetime': {
      if (value === null || value === undefined) return '';
      const moment = value instanceof Date ? value : new Date(value);
      return Number.isNaN(moment.getTime()) ? '' : when(moment, kind.trim() as 'date', reader);
    }
    case 'plural': {
      const n = Number(value ?? 0);
      const forms = choices(rest.join(','));
      const chosen =
        forms.get(`=${n}`) ?? forms.get(new Intl.PluralRules(reader.locale).select(n)) ?? forms.get('other');
      const counted = new Intl.NumberFormat(reader.locale).format(n);
      return format((chosen ?? '').replaceAll('#', counted), values, reader);
    }
    case 'select': {
      const forms = choices(rest.join(','));
      const key = value === null || value === undefined || value === '' ? 'none' : String(value);
      return format(forms.get(key) ?? forms.get('other') ?? '', values, reader);
    }
    default:
      throw new Error(`Not a form of the catalog: ${text}`);
  }
}
