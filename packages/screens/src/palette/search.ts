/** What the command box finds by itself: the lines of the registry and the screens. Chapter 18b section 4.5. */

import type { ScreenManifestEntry } from '@superseo/api-contract/screens';
import { type Locale, menuGroupName, screenName } from '@superseo/i18n';
import type { OperationLine } from '../call/print.ts';
import { addressOf } from '../define/address.ts';
import { type AppDefinition, type ScreenInfo, screenOf } from '../define/app.ts';
import type { DeviceStore } from '../platform/types.ts';

export type ManifestEntry = Pick<ScreenManifestEntry, 'name' | 'sentence' | 'menu_path' | 'operations'>;

const plain = (text: string) => text.toLowerCase().trim();

/** Every word that was typed stands in the name or in the sentence. */
export function matches(words: string, ...texts: readonly string[]): boolean {
  const all = plain(texts.join(' '));
  return plain(words)
    .split(/\s+/)
    .every((word) => all.includes(word));
}

/** A name in parts, with those that were typed told apart. A word of an operation is typed with a space or without. */
export function inParts(
  name: string,
  typed: string,
): readonly { readonly text: string; readonly isTyped: boolean }[] {
  const words = plain(typed)
    .split(/\s+/)
    .filter((word) => word !== '')
    .map((word) => word.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (words.length === 0) return [{ text: name, isTyped: false }];
  return name
    .split(new RegExp(`(${words.join('|')})`, 'i'))
    .map((text, place) => ({ text, isTyped: place % 2 === 1 }))
    .filter(({ text }) => text !== '');
}

/** A name that begins with the words goes first, then one that has them, then a sentence that does. */
function rankOf(words: string, name: string, asSnake = true): number {
  const [typed, held] = [asSnake ? plain(words).replaceAll(' ', '_') : plain(words), plain(name)];
  if (held === typed) return 0;
  if (held.startsWith(typed) || (asSnake && held.split('.')[1]?.startsWith(typed))) return 1;
  return held.includes(typed) ? 2 : 3;
}

export const findOperations = (lines: readonly OperationLine[], words: string): readonly OperationLine[] =>
  lines
    .filter(({ name, sentence }) => matches(words, name.replaceAll('_', ' '), name, sentence))
    .map((line, place) => ({ line, place, rank: rankOf(words, line.name) }))
    .toSorted((one, other) => one.rank - other.rank || one.place - other.place)
    .map(({ line }) => line);

export interface FoundScreen {
  readonly screen: ScreenInfo;
  readonly title: string;
  readonly sentence: string;
  /** "Reach / Sequences": where the menu has it. */
  readonly path: string;
  readonly address: string;
  /** True when the screen needs a product that was not named yet, so `address` opens the product list. */
  readonly needsProduct?: boolean;
}

/** The menu in words. The manifest holds the names of the groups and of the screens in English. */
export function pathInWords(app: AppDefinition, locale: Locale, path: readonly string[]): string {
  return path
    .map((part, place) => {
      if (place === 0) return groups.has(part) ? menuGroupName(locale, groups.get(part) as never) : part;
      return screenOf(app, part) === undefined ? part : screenName(locale, part as never);
    })
    .join(' / ');
}
const groups = new Map(
  ['work', 'products', 'reach', 'measure', 'agents', 'setup', 'platform', 'intelligence', 'plumbing'].map(
    (key) => [`${key.charAt(0).toUpperCase()}${key.slice(1)}`, key],
  ),
);

/** The address of a screen with what the page knows, or null for a record that nobody named. */
export function addressWith(screen: ScreenInfo, known: Readonly<Record<string, string>>): string | null {
  const required = screen.params.filter((one) => one.required === true || one.in === 'path');
  const given = Object.fromEntries(
    required.flatMap(({ name }) => (known[name] === undefined ? [] : [[name, known[name]] as const])),
  );
  try {
    return addressOf(screen, given);
  } catch {
    return null;
  }
}

/**
 * Where a person finds a screen: its own address, or that of what it is part of where it needs a record that nobody
 * named. Null for a name that is no screen of this app, such as the page's own half of an agent that shows.
 */
export function addressNear(
  app: AppDefinition,
  name: string,
  known: Readonly<Record<string, string>>,
): { readonly name: string; readonly address: string } | null {
  const seen = new Set<string>();
  for (let next: string | null = name; next !== null && !seen.has(next); ) {
    seen.add(next);
    const screen = screenOf(app, next);
    if (screen === undefined) return null;
    const address = addressWith(screen, known);
    if (address !== null) return { name: next, address };
    next = screen.parent;
  }
  return null;
}

export function findScreens(options: {
  readonly app: AppDefinition;
  readonly manifest: readonly ManifestEntry[];
  readonly locale: Locale;
  readonly words: string;
  /** The parameters that the open page has, such as its product. */
  readonly known: Readonly<Record<string, string>>;
}): readonly FoundScreen[] {
  const { app, manifest, locale, words, known } = options;
  return app.screens
    .filter(({ shell, frame }) => shell === 'desktop' && frame !== 'bare')
    .flatMap((screen) => {
      const entry = manifest.find(({ name }) => name === screen.name);
      const title = screenName(locale, screen.name as never);
      const sentence = entry?.sentence ?? '';
      const path = pathInWords(app, locale, entry?.menu_path ?? []);
      if (!matches(words, title, sentence, screen.name)) return [];
      const direct = addressWith(screen, known);
      if (direct !== null) return [{ screen, title, sentence, path, address: direct }];
      const missing = screen.params.filter((one) => one.required === true && known[one.name] === undefined);
      const isProductScoped = missing.length === 1 && missing[0]?.name === 'product';
      const fallback = isProductScoped
        ? (addressNear(app, screen.name, known)?.address ??
          addressNear(app, 'Products', known)?.address ??
          null)
        : null;
      return fallback === null
        ? []
        : [{ screen, title, sentence, path, address: fallback, needsProduct: true }];
    })
    .toSorted((one, other) => rankOf(words, one.title, false) - rankOf(words, other.title, false));
}

/* Recent. */

export interface RecentEntry {
  readonly kind: 'operation' | 'address';
  /** The name of the operation, or the address. */
  readonly key: string;
  readonly label: string;
  readonly at: string;
}

const recentKept = 6;

/**
 * What this person opened and ran from the box, kept on this device: another tab has it too, until they sign out. No
 * input is kept: it may hold anything.
 */
export function createRecent(device: DeviceStore | null, owner: string) {
  const name = `palette.recent.${owner}`;
  const read = (): readonly RecentEntry[] => {
    try {
      const held: unknown = JSON.parse(device?.get(name) ?? '[]');
      return Array.isArray(held) ? (held as readonly RecentEntry[]) : [];
    } catch {
      return [];
    }
  };
  return {
    read,
    add(entry: RecentEntry) {
      const others = read().filter(({ kind, key }) => kind !== entry.kind || key !== entry.key);
      device?.set(name, JSON.stringify([entry, ...others].slice(0, recentKept)));
    },
  };
}
