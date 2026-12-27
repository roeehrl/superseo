import { createContext, useContext } from 'react';
import type { ScreenInfo } from './app.ts';

export interface PageContextValue {
  readonly screen: ScreenInfo | null;
  /** A phone keeps the last reading of the screens that are drawn for it (chapter 05 section 3). */
  readonly keep: boolean;
}

export const PageContext = createContext<PageContextValue>({ screen: null, keep: false });
/** The screen that a part stands on. The frame around it has none. */
export const usePageContext = (): PageContextValue => useContext(PageContext);
