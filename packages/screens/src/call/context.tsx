import { AnchorProvider, type AnchorRegistry, useAnchorRegistry, useTheme } from '@superseo/ui';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useEngine } from '../define/engine.ts';
import { usePlace } from '../define/place.tsx';
import { usePreferences } from '../session/use-session.ts';
import { onWindow } from '../shell/window.ts';
import { CallPanel } from './panel.tsx';

/** What the panel shows: the operation behind a control, or the address that a control without one opens. */
export type Shown =
  | {
      readonly kind: 'operation';
      /** The control in words. Null: it is the main reading of the page. */
      readonly control: string | null;
      readonly operation: string;
      readonly input: unknown;
      /** What the page read with this very call. */
      readonly data?: unknown;
    }
  | { readonly kind: 'address'; readonly control: string; readonly address: string | null };

const Context = createContext<((shown: Shown) => void) | null>(null);
/** Opens the panel. Null where there is none: on a phone. */
export const useShowCall = () => useContext(Context);

/** Whether ⌥ and a click shows the call: in Power mode, and always in the admin app (18b section 4.7). */
export function useCanShowCalls(): boolean {
  const { app } = useEngine();
  const { mode } = usePreferences();
  return app.server === 'admin' || mode === 'power';
}

/** The control that was drawn into this element, or around it. */
function controlAt(registries: readonly AnchorRegistry[], target: EventTarget | null) {
  const pieces = registries
    .flatMap((one) => one.all())
    .filter(({ kind }) => kind !== 'part' && kind !== 'heading');
  for (
    let element = target instanceof Element ? target : null;
    element !== null;
    element = element.parentElement
  ) {
    const piece = pieces.find((one) => one.isAt(element));
    if (piece !== undefined) return { piece, element };
  }
  return null;
}

export interface CallProviderProps {
  /** The controls of the frame, which are not those of the page. */
  chrome: AnchorRegistry;
  children: ReactNode;
}

export function CallProvider({ chrome, children }: CallProviderProps) {
  const page = useAnchorRegistry();
  const { width } = useTheme();
  const [shown, setShown] = useState<Shown | null>(null);
  const canShow = useCanShowCalls() && width !== 'phone';
  const registries = useMemo(() => [chrome, ...(page === null ? [] : [page])], [chrome, page]);
  // The control is gone with its page.
  const { address } = usePlace();
  useEffect(() => setShown(null), [address]);
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = shown !== null;
  });

  useEffect(() => {
    if (!canShow) return;
    const open = (event: Event): boolean => {
      const found = controlAt(registries, event.target);
      if (found === null) return false;
      event.preventDefault();
      event.stopPropagation();
      const { label: control, call } = found.piece;
      if (call !== undefined) setShown({ kind: 'operation', control, ...call });
      else
        setShown({
          kind: 'address',
          control,
          address: found.element.closest('a')?.getAttribute('href') ?? null,
        });
      return true;
    };
    // With the press and not with the click: a control that is off has no click, and its call is worth reading.
    let isTaken = false;
    const ends = [
      onWindow(
        'pointerdown',
        (event) => {
          isTaken = event.altKey && event.button === 0 && !isOpen.current && open(event);
        },
        true,
      ),
      onWindow(
        'click',
        (event) => {
          if (!isTaken || !event.altKey) return;
          isTaken = false;
          event.preventDefault();
          event.stopPropagation();
        },
        true,
      ),
      onWindow(
        'keydown',
        (event) => {
          if (event.key === 'Enter' && event.altKey && !isOpen.current) open(event);
        },
        true,
      ),
    ];
    return () => {
      for (const end of ends) end();
    };
  }, [canShow, registries]);

  return (
    <Context value={width === 'phone' ? null : setShown}>
      {children}
      {shown === null ? null : (
        <AnchorProvider registry={chrome}>
          <CallPanel shown={shown} onClose={() => setShown(null)} />
        </AnchorProvider>
      )}
    </Context>
  );
}
