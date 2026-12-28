/** The words of one screen, which are loaded with the screen and not with the app. */
import type { AdminScreenName, MainScreenName } from '@superseo/api-contract/screens';
import { type AnyLocale, type Locale, sourceLocale } from './locales.ts';
import type { Message } from './message.ts';

/** The two pages with no line in a screen list, which both apps have. */
export type WordedScreen = MainScreenName | AdminScreenName | 'SignIn' | 'OAuthApprove';

type Words = Readonly<Record<string, Message>>;

/** What stands before the dot in every key of a screen: `lessons` for `Lessons`. */
export type PrefixOf<Name extends string> = Uncapitalize<Name>;
export const prefixOf = <Name extends string>(name: Name): PrefixOf<Name> =>
  `${name.charAt(0).toLowerCase()}${name.slice(1)}` as PrefixOf<Name>;

export type PrefixedWords<Name extends string, Entries extends Words> = {
  readonly [Key in keyof Entries & string as `${PrefixOf<Name>}.${Key}`]: Entries[Key];
};

/**
 * The words of a screen: the default export of `src/catalog/<locale>/screens/<app>/<Name>.ts`.
 *
 *   export default screenWords('Lessons', {
 *     title: '{count} lessons from your own work',
 *     'state.applied': 'Applied',
 *   });
 *
 * The keys are then `lessons.title` and `lessons.state.applied`.
 */
export function screenWords<const Name extends WordedScreen, const Entries extends Words>(
  name: Name,
  entries: Entries,
): PrefixedWords<Name, Entries> {
  const prefix = prefixOf(name);
  return Object.fromEntries(
    Object.entries(entries).map(([key, message]) => [`${prefix}.${key}`, message]),
  ) as PrefixedWords<Name, Entries>;
}

/** What the generator writes for an app: the files of its screens, each read when it is asked for. */
export type ScreenFiles = Readonly<
  Record<Locale, Readonly<Record<string, () => Promise<{ readonly default: Words }>>>>
>;

/** The words of the screens that were loaded. They are data of the build, so they are kept once for a process. */
const loaded = new Map<Locale, Map<string, Message>>();

export const loadedMessage = (locale: Locale, key: string): Message | undefined =>
  loaded.get(locale)?.get(key);

export interface WordLoader {
  /** Before a screen is drawn. A second time costs nothing, and a screen with no words of its own has none. */
  load(locale: AnyLocale, screen: string): Promise<void>;
  /** All screens of the app: for a test, and for a page that shows several. */
  loadAll(locale: AnyLocale): Promise<void>;
  /** The screens that have words of their own. */
  readonly screens: readonly string[];
}

export function createWordLoader(files: ScreenFiles): WordLoader {
  async function load(locale: AnyLocale, screen: string): Promise<void> {
    const source = sourceLocale(locale);
    const words = await files[source][screen]?.();
    if (words === undefined) return;
    const there = loaded.get(source) ?? new Map<string, Message>();
    for (const [key, message] of Object.entries(words.default)) there.set(key, message);
    loaded.set(source, there);
  }
  return {
    load,
    async loadAll(locale) {
      await Promise.all(Object.keys(files[sourceLocale(locale)]).map((screen) => load(locale, screen)));
    },
    screens: Object.keys(files.en),
  };
}
