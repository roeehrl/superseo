/** The words of a page, in the language and the time zone of the person. */
import { createTranslator, type Formatter, type Locale, type Translator } from '@superseo/i18n';
import { useMemo } from 'react';
import { useEngine } from './engine.ts';

export interface PageWords {
  /** `t('lessons.title', { count })`. A key is written out: the scan of the catalog finds no key that is built. */
  readonly t: Translator;
  /** Numbers, money, days and lengths of time. */
  readonly format: Formatter;
  /** For the words of a value: `stateWord(locale, 'lessons', state)`. */
  readonly locale: Locale;
}

export function useWords(): PageWords {
  const { locale, words } = useEngine();
  const t = useMemo(() => createTranslator(locale.key), [locale.key]);
  return { t, format: words.format, locale: locale.key };
}
