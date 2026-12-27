/** The three pages share the words of `SignIn`, and the host of a page loads those of its own name alone. */
import { Waiting } from '@superseo/ui';
import { type ReactNode, useEffect, useState } from 'react';
import { useEngine } from '../../define/engine.ts';

export function Worded({ children }: { children: ReactNode }) {
  const { app, locale, words } = useEngine();
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    let isHere = true;
    void app.words.load(locale.key, 'SignIn').then(() => {
      if (isHere) setLoaded(locale.key);
    });
    return () => {
      isHere = false;
    };
  }, [app, locale.key]);
  return loaded === locale.key ? children : <Waiting label={words('page.opening')} />;
}
