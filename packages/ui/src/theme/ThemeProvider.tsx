import type { Direction } from '@superseo/i18n';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, useColorScheme, useWindowDimensions } from 'react-native';
import { Root } from '#platform/Root.tsx';
import { type Width, widthOf } from '../tokens/space.ts';
import { type Scheme, type Theme, themeOf } from './theme.ts';

interface Setting {
  readonly theme: Theme;
  readonly direction: Direction;
  /** The language tag of the page. */
  readonly language: string | undefined;
  readonly still: boolean;
}

const Context = createContext<Setting | null>(null);

function useSetting(): Setting {
  const setting = useContext(Context);
  if (setting === null) throw new Error('A piece of @superseo/ui is drawn outside ThemeProvider');
  return setting;
}

export interface ThemeProviderProps {
  /** The person's choice (17 section 3). `system` follows the device. The admin app gives `night`. */
  scheme?: Scheme | 'system';
  direction?: Direction;
  /** The language tag of the page, such as `en-GB`. */
  language?: string;
  /** Instead of the window's own class: a gallery, or a part that is drawn as on a phone. */
  width?: Width;
  /** Draws every motion as finished, whatever the system says. */
  still?: boolean;
  children: ReactNode;
}

/**
 * Around every page. It lays out nothing itself. A second one inside the first changes what it names and keeps
 * the rest.
 */
export function ThemeProvider({ scheme, direction, language, width, still, children }: ThemeProviderProps) {
  const outer = useContext(Context);
  const system: Scheme = useColorScheme() === 'dark' ? 'night' : 'day';
  const { width: points } = useWindowDimensions();
  const reduced = useSystemReducedMotion();

  const chosen = scheme === 'system' ? system : (scheme ?? outer?.theme.scheme ?? system);
  const theme = themeOf(chosen, width ?? widthOf(points));
  const way = direction ?? outer?.direction ?? 'ltr';
  const tag = language ?? outer?.language;
  const rest = still ?? outer?.still ?? reduced;
  const setting = useMemo<Setting>(
    () => ({ theme, direction: way, language: tag, still: rest }),
    [theme, way, tag, rest],
  );
  return (
    <Context value={setting}>
      <Root theme={theme} direction={way} language={tag}>
        {children}
      </Root>
    </Context>
  );
}

/** What stands outside the tree of the page, such as a dialog, is given the same setting again. */
export function ThemeAgain({ children }: { children: ReactNode }) {
  const { theme, direction, language } = useSetting();
  return (
    <Root theme={theme} direction={direction} language={language}>
      {children}
    </Root>
  );
}

function useSystemReducedMotion(): boolean {
  // Until the system has answered, nothing moves.
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (current) setReduced(value);
    });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      current = false;
      listener?.remove();
    };
  }, []);
  return reduced;
}

export const useTheme = (): Theme => useSetting().theme;
export const useDirection = (): Direction => useSetting().direction;
/** Whether nothing may move. */
export const useStill = (): boolean => useSetting().still;
