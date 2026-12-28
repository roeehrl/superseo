/** The words of the frame, from `@superseo/i18n`, in the language of the page. */
import { createTranslator, type Locale, type Translator } from '@superseo/i18n';
import { useMemo } from 'react';
import { useEngine } from '../define/engine.ts';

export function useFrameWords(): { readonly t: Translator; readonly locale: Locale } {
  const { key } = useEngine().locale;
  const t = useMemo(() => createTranslator(key), [key]);
  return { t, locale: key };
}
