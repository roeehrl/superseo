import { createContext, type ReactNode, useContext } from 'react';
import type { Place, Router } from './router.ts';
import { useStore } from './store.ts';

/**
 * Where the page is, for what is drawn now. The store of the router says the same to whoever asks outside a drawing.
 */
export const PlaceContext = createContext<Place>({ pattern: '', raw: {}, address: '/' });
export const usePlace = (): Place => useContext(PlaceContext);

export function PlaceOf({ router, children }: { router: Router; children: ReactNode }) {
  return <PlaceContext value={useStore(router.place)}>{children}</PlaceContext>;
}
