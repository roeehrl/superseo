/**
 * From an address to the parameters of a screen, and back. Chapter 18a section 4: an unknown parameter is dropped,
 * and a wrong value opens the default and says so.
 */
import type { ScreenManifestParam } from '@superseo/api-contract/screens';
import type { ScreenInfo } from './app.ts';

export type RawParams = Readonly<Record<string, string | readonly string[] | undefined>>;
export type ParamValue = string | number | boolean | null;

export interface ReadParams {
  readonly params: Readonly<Record<string, ParamValue>>;
  /** Those whose value was wrong. The default stands in their place, and the page says so. */
  readonly wrong: readonly string[];
}

function isDay(text: string): boolean {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (parts === null) return false;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** The server takes anything that is no digit between the days, and so does a link that a person typed. */
const twoDays = /^(\d{4}-\d{2}-\d{2})\D+(\d{4}-\d{2}-\d{2})$/;

export interface Window {
  readonly from: string;
  readonly to: string;
}

/** The two days of a window that is not one of the listed ones. */
export function daysOfWindow(value: string): Window | null {
  const [, from = '', to = ''] = twoDays.exec(value) ?? [];
  return isDay(from) && isDay(to) && from <= to ? { from, to } : null;
}

/**
 * A step of a run has an id, and a step of a recording only its number. The server takes both for `step`
 * (`isId` in `services/api/src/domain/gui/screens.ts`), so a link that it gives out opens here.
 */
const isId = (name: string, text: string): boolean =>
  uuid.test(text) || (name === 'step' && /^\d+$/.test(text));
/** The id of a record, which no other organization has. */
export const isRecordId = (text: string): boolean => uuid.test(text);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The value, or undefined where the text is none. */
function typedValue(param: ScreenManifestParam, text: string): ParamValue | undefined {
  switch (param.type) {
    case 'number':
      return text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : undefined;
    case 'boolean':
      return text === 'true' || text === '1' ? true : text === 'false' || text === '0' ? false : undefined;
    case 'date':
      return isDay(text) ? text : undefined;
    case 'id':
      return isId(param.name, text) ? text : undefined;
    default: {
      if (param.values === undefined || param.values.includes(text)) return text;
      const days = param.two_dates === true ? daysOfWindow(text) : null;
      return days === null ? undefined : `${days.from}..${days.to}`;
    }
  }
}

const defaultOf = (param: ScreenManifestParam): ParamValue =>
  param.default === undefined ? null : (typedValue(param, param.default) ?? param.default);

export function readParams(screen: Pick<ScreenInfo, 'params'>, raw: RawParams): ReadParams {
  const params: Record<string, ParamValue> = {};
  const wrong: string[] = [];
  for (const param of screen.params) {
    const given = raw[param.name];
    const text = typeof given === 'object' ? given[0] : given;
    if (text === undefined || text === '') {
      params[param.name] = defaultOf(param);
      continue;
    }
    const value = typedValue(param, text);
    if (value !== undefined) params[param.name] = value;
    else if (param.required === true || param.in === 'path') {
      // The record of a wrong address is asked for as it stands, and the server answers that there is none.
      params[param.name] = text;
    } else {
      params[param.name] = defaultOf(param);
      wrong.push(param.name);
    }
  }
  return { params, wrong };
}

const partsOf = (pattern: string) => pattern.split('/').filter((part) => part !== '');
const nameIn = (part: string) => /^\[(.+)\]$/.exec(part)?.[1];

/** The address that opens a screen with these parameters. One that has its default is left out. */
export function addressOf(
  screen: ScreenInfo,
  given: Readonly<Record<string, ParamValue | undefined>> = {},
): string {
  const has = (name: string) => given[name] !== undefined && given[name] !== null && given[name] !== '';
  // The list with one record open has one part more than the list, and is meant where that record is given.
  const pattern = screen.addresses
    .filter((address) =>
      partsOf(address).every((part) => has(nameIn(part) ?? '') || nameIn(part) === undefined),
    )
    .toSorted((one, other) => partsOf(other).length - partsOf(one).length)[0];
  if (pattern === undefined) throw new Error(`${screen.name} needs a parameter that its link does not give`);

  const inPath = new Set<string>();
  const path = partsOf(pattern).map((part) => {
    const name = nameIn(part);
    if (name === undefined) return part;
    inPath.add(name);
    return encodeURIComponent(String(given[name]));
  });
  const query = new URLSearchParams();
  for (const param of screen.params) {
    const value = given[param.name];
    if (inPath.has(param.name) || !has(param.name) || String(value) === param.default) continue;
    query.set(param.name, String(value));
  }
  return `/${path.join('/')}${query.size === 0 ? '' : `?${query}`}`;
}

export interface Match {
  readonly pattern: string;
  readonly raw: RawParams;
}

/** The pattern that a path fits, as the router finds it: a word before a parameter. */
export function matchAddress(screens: readonly ScreenInfo[], address: string): Match | null {
  const url = new URL(address, 'https://app.invalid');
  const path = partsOf(url.pathname);
  const patterns = [...new Set(screens.flatMap(({ addresses }) => addresses))];
  let best: { pattern: string; raw: Record<string, string>; words: number } | null = null;
  for (const pattern of patterns) {
    const parts = partsOf(pattern);
    if (parts.length !== path.length) continue;
    const raw: Record<string, string> = {};
    let words = 0;
    const fits = parts.every((part, at) => {
      const name = nameIn(part);
      const text = path[at] ?? '';
      if (name === undefined) {
        words += 1;
        return part === text;
      }
      raw[name] = decodeURIComponent(text);
      return true;
    });
    if (fits && (best === null || words > best.words)) best = { pattern, raw, words };
  }
  if (best === null) return null;
  // What stands in the path is the record that is meant, whatever the query says beside it.
  return { pattern: best.pattern, raw: { ...Object.fromEntries(url.searchParams), ...best.raw } };
}

/** The screens at a pattern: at most one for a wide window and one for a phone. */
export function screensAt(screens: readonly ScreenInfo[], pattern: string) {
  const at = (shell: ScreenInfo['shell']) =>
    screens.find((screen) => screen.shell === shell && screen.addresses.includes(pattern));
  return { wide: at('desktop'), phone: at('phone') };
}
