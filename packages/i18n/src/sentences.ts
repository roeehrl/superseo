/**
 * The sentences that the registry and the screen lists hold: what an operation does, what a screen is for, and
 * what the agent bar says of it. They are written once, in the design's catalog and in the screen lists, and
 * this file is where the apps and the servers read them as words for a person.
 *
 * The sentence of an operation stays in English in every locale, as its name does (05 section 7, "MCP"). That
 * of a screen follows the person.
 */
import {
  type AdminOperationName,
  adminOperations,
  type MainOperationName,
  mainOperations,
} from '@superseo/api-contract/registry';
import {
  type AdminScreenName,
  adminScreenManifest,
  type MainScreenName,
  mainScreenManifest,
} from '@superseo/api-contract/screens';
import { type AnyLocale, type Locale, locales, pseudoLocale, sourceLocale } from './locales.ts';
import { pseudoText } from './pseudo.ts';

export interface OperationNames {
  main: MainOperationName;
  admin: AdminOperationName;
}
export interface ScreenNames {
  main: MainScreenName;
  admin: AdminScreenName;
}
type App = keyof OperationNames;

interface ScreenText {
  readonly sentence: string;
  /** What follows "is showing you". A place for a value is `<name>`. Null: no agent may show it. */
  readonly bar: string | null;
}
type ScreenTexts = { readonly [Of in App]: ReadonlyMap<string, ScreenText> };

const operations = {
  main: new Map<string, string>(mainOperations.map(({ name, sentence }) => [name, sentence])),
  admin: new Map<string, string>(adminOperations.map(({ name, sentence }) => [name, sentence])),
};

const english: ScreenTexts = {
  main: new Map(
    mainScreenManifest.screens.map(({ name, sentence, agent_bar }) => [name, { sentence, bar: agent_bar }]),
  ),
  admin: new Map(
    adminScreenManifest.screens.map(({ name, sentence, agent_bar }) => [name, { sentence, bar: agent_bar }]),
  ),
};

/** Translated screen manifests by locale; locales without a dedicated manifest fall back to English. */
const translatedScreens: Readonly<Partial<Record<Locale, ScreenTexts>>> = { en: english };

const screens: Readonly<Record<Locale, ScreenTexts>> = Object.fromEntries(
  locales.map(({ key }) => [key, translatedScreens[key] ?? english]),
) as Record<Locale, ScreenTexts>;

const screensFor = (locale: AnyLocale): ScreenTexts => screens[sourceLocale(locale)] ?? english;

const found = <Value>(value: Value | undefined, name: string): Value => {
  if (value === undefined) throw new Error(`No sentence for ${name}`);
  return value;
};

export const operationSentence = <Of extends App>(app: Of, name: OperationNames[Of]): string =>
  found(operations[app].get(name), name);

export function screenSentence<Of extends App>(locale: AnyLocale, app: Of, name: ScreenNames[Of]): string {
  const { sentence } = found(screensFor(locale)[app].get(name), name);
  return locale === pseudoLocale.key ? pseudoText(sentence) : sentence;
}

/**
 * What an agent shows on a screen: "the draft for <venue>", with the values the page knows. Null when it says a
 * thing that the page has no value for: the bar then names the screen.
 */
export function agentShows<Of extends App>(
  locale: AnyLocale,
  app: Of,
  name: ScreenNames[Of],
  values: Readonly<Record<string, string>> = {},
): string | null {
  const { bar } = found(screensFor(locale)[app].get(name), name);
  if (bar === null) return null;
  let known = true;
  const text = (locale === pseudoLocale.key ? pseudoText(bar) : bar).replace(
    /<(\w+)>|…/g,
    (_, place?: string) => {
      const value = values[place ?? 'record'];
      if (value === undefined) known = false;
      return value ?? '';
    },
  );
  return known ? text : null;
}
