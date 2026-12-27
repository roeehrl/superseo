import { createContext, type ReactNode, useContext } from 'react';

const Context = createContext(0);

/** How high the bar of a linked agent is. No dialog covers it, so Stop stays in reach. */
export function OverlayInset({ top, children }: { top: number; children: ReactNode }) {
  return <Context value={top}>{children}</Context>;
}
export const useOverlayInset = (): number => useContext(Context);
