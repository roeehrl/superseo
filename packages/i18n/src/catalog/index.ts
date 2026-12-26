/** One catalog for each locale. The type makes a locale that lacks a key, or has one too many, not compile. */
import type { Locale } from '../locales.ts';
import type { Message } from '../message.ts';
import { en } from './en/index.ts';

export type MessageKey = keyof typeof en;
export type Catalog = { readonly [Key in MessageKey]: Message };

export const catalogs: { readonly [Key in Locale]: Catalog } = { en };
export type EnglishCatalog = typeof en;
