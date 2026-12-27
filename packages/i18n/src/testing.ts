/** What a test of a screen needs beside the package itself. */
import { adminWords } from './admin.ts';
import { adminFiles } from './catalog/admin.generated.ts';
import { catalogs } from './catalog/index.ts';
import { mainFiles } from './catalog/main.generated.ts';
import type { AnyLocale, Locale } from './locales.ts';
import { mainWords } from './main.ts';
import type { Message } from './message.ts';

export { pseudoText, untranslated } from './pseudo.ts';

/** Every word of both apps, once for a test file: `beforeAll(() => loadEveryWord())`. */
export async function loadEveryWord(locale: AnyLocale = 'en'): Promise<void> {
  await Promise.all([mainWords.loadAll(locale), adminWords.loadAll(locale)]);
}

/** Every word of a locale by its key, with those of the screens of both apps. */
export async function everyWordOf(locale: Locale): Promise<Record<string, Message>> {
  const files = [...Object.values(mainFiles[locale]), ...Object.values(adminFiles[locale])];
  const screens = await Promise.all(files.map((load) => load()));
  return Object.assign({ ...catalogs[locale] }, ...screens.map((screen) => screen.default));
}
