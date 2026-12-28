/**
 * What Hermes lacks and the shared packages use. React Native brings fetch, TextDecoder and timers, and Expo
 * brings URL, structuredClone, the streams and a fetch whose answer can be read as it arrives. Left are:
 *
 * - `Intl.PluralRules` and `Intl.ListFormat`, which Hermes has on no platform. @superseo/i18n picks a plural
 *   form with the first and joins a list with the second. A new locale adds its two lines of data here. Both
 *   ask `Intl.Locale`, which Hermes lacks too, so that comes first.
 * - `toSorted` of an array. Hermes has `toReversed`, `toSpliced` and `with`, and not this one.
 * - `crypto.randomUUID` and `crypto.getRandomValues`, from the phone's own generator. `crypto.subtle` stays
 *   away: nothing half made stands in its place, and @superseo/sealing brings what it needs.
 *
 * Lacking and left so, because nothing uses them: `Array.fromAsync`, `RegExp.escape`, `Intl.RelativeTimeFormat`,
 * `Intl.DisplayNames` and `Intl.Segmenter`. Not to be used, because the iPhone's Hermes has none of it and the
 * Android one has: `formatToParts`, `signDisplay` and compact notation of `Intl.NumberFormat`.
 */
import '@formatjs/intl-locale/polyfill.js';
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import '@formatjs/intl-listformat/polyfill.js';
import '@formatjs/intl-listformat/locale-data/en.js';
import '@formatjs/intl-listformat/locale-data/en-GB.js';
import { getRandomValues, randomUUID } from 'expo-crypto';

if (!('toSorted' in Array.prototype)) {
  Object.defineProperty(Array.prototype, 'toSorted', {
    value: function toSorted<Item>(this: ArrayLike<Item>, compare?: (one: Item, other: Item) => number) {
      return Array.from(this).sort(compare);
    },
    configurable: true,
    writable: true,
  });
}

const provided = { getRandomValues, randomUUID };
const missing = Object.entries(provided).filter(([name]) => !(name in (globalThis.crypto ?? {})));

if (missing.length > 0) {
  const target: object = globalThis.crypto ?? {};
  for (const [name, value] of missing) {
    Object.defineProperty(target, name, { value, configurable: true, writable: true });
  }
  if (globalThis.crypto === undefined) {
    Object.defineProperty(globalThis, 'crypto', { value: target, configurable: true, writable: true });
  }
}

/** What this module had to add, for the test that runs it in Hermes. */
export const added: readonly string[] = missing.map(([name]) => `crypto.${name}`);
