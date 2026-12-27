import { AnchorProvider, type AnchorRegistry, isAsking, useTheme } from '@superseo/ui';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import type { ScreenInfo } from '../define/app.ts';
import { usePlace } from '../define/place.tsx';
import { isCommand, onWindow } from '../shell/window.ts';
import { Palette } from './palette.tsx';

const Context = createContext<(() => void) | null>(null);
/** Opens the command box. Null where there is none: on a phone, and on a page with nothing around it. */
export const useOpenPalette = () => useContext(Context);

export interface PaletteProviderProps {
  screen: ScreenInfo | null;
  /** False on the pages before a session. */
  isOn: boolean;
  chrome: AnchorRegistry;
  children: ReactNode;
}

export function PaletteProvider({ screen, isOn, chrome, children }: PaletteProviderProps) {
  const { width } = useTheme();
  const [isOpen, setOpen] = useState(false);
  // Back, or a link of the panel over it, leads away from the page that it was opened on.
  const { address } = usePlace();
  useEffect(() => setOpen(false), [address]);
  const has = isOn && width !== 'phone';
  useEffect(() => {
    if (!has) return;
    return onWindow('keydown', (event) => {
      if (event.key.toLowerCase() !== 'k' || !isCommand(event) || event.altKey || event.shiftKey) return;
      // The browser has a box of its own on this key.
      event.preventDefault();
      // A question of ours is answered first: it must not be left standing under the box.
      if (!isAsking()) setOpen(true);
    });
  }, [has]);
  return (
    <Context value={has ? () => setOpen(true) : null}>
      {children}
      {has && isOpen ? (
        <AnchorProvider registry={chrome}>
          <Palette screen={screen} onClose={() => setOpen(false)} />
        </AnchorProvider>
      ) : null}
    </Context>
  );
}
