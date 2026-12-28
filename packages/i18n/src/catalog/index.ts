/**
 * One catalog for each locale. The type makes a locale that lacks a key, or has one too many, not compile.
 *
 * The words that every screen can need are here and are loaded with the app. The words of one screen are a file
 * of their own, loaded with that screen (../screen-files.ts): a person who opens Today does not wait for the
 * words of eighty others, nor for those of a language they do not read.
 */
import type { Locale } from '../locales.ts';
import type { Message } from '../message.ts';
import { areas } from './areas.generated.ts';
import type { ScreenCatalog } from './keys.generated.ts';

type AreaCatalog = (typeof areas)['en'];
/** The keys that are always there. */
export type MessageKey = keyof AreaCatalog;
/** The keys of the screens, which are there once the screen is loaded. */
export type ScreenKey = keyof ScreenCatalog;
export type WordKey = MessageKey | ScreenKey;

export type Catalog = { readonly [Key in MessageKey]: Message };

export const catalogs: { readonly [Key in Locale]: Catalog } = areas;
/** The first catalog, whose texts say which values each message takes. */
export interface EnglishCatalog extends AreaCatalog, ScreenCatalog {}
