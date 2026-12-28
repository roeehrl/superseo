import { overlaysOpen, useAnchorRegistry, useTheme } from '@superseo/ui';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import type { ScreenInfo } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { usePlace } from '../define/place.tsx';
import { createStore, useStore } from '../define/store.ts';
import { isWriting, onLeaving, onWindow } from '../shell/window.ts';
import { useFrameWords } from '../shell/words.ts';
import { type AgentPage, type AgentState, createAgentPage } from './page.ts';

const Context = createContext<AgentPage | null>(null);
const LinkedContext = createContext<AgentPage | null>(null);
/** Null where no agent takes part: outside the frame, and on a phone. */
export const useAgentPage = (): AgentPage | null => useContext(Context);
/** Kept for the linked bar so Stop showing and Disconnect stay reachable if a browser viewport narrows. */
export const useLinkedAgentPage = (): AgentPage | null => useContext(LinkedContext);

const alone = createStore<AgentState>({ link: null, stopped: false, waiting: null, marks: [] });
export const useAgentState = (): AgentState => useStore(useLinkedAgentPage() ?? alone);

/** How long after the last key a person still counts as typing, while they stay in the field. */
const typingFor = 10_000;

/** Holds the page while somebody types: it does not go away under their hands. */
function useTypingHold(): void {
  const { holds, clock } = useEngine();
  useEffect(() => {
    let release: (() => void) | null = null;
    let timer = new AbortController();
    const end = () => {
      timer.abort();
      release?.();
      release = null;
    };
    const ends = [
      onWindow(
        'input',
        ({ target }) => {
          if (!isWriting(target)) return;
          release ??= holds.hold('typing');
          timer.abort();
          timer = new AbortController();
          void clock.wait(typingFor, timer.signal).then(end, () => {});
        },
        true,
      ),
      onWindow('focusout', end, true),
    ];
    return () => {
      end();
      for (const one of ends) one();
    };
  }, [holds, clock]);
}

/** The one agent page of the tab, for everything inside. */
export function AgentProvider({ screen, children }: { screen: ScreenInfo | null; children: ReactNode }) {
  const engine = useEngine();
  const { platform } = engine;
  const anchors = useAnchorRegistry();
  const place = usePlace();
  const { width } = useTheme();
  const { t } = useFrameWords();
  const nowhere = t('shell.agent.nowhere');
  // No phone takes part, whether the app or a window as narrow as one (D36). The window may be wide again.
  const isBrowser = platform.signInWay.kind === 'browser';
  const isNarrow = width === 'phone';
  const [page] = useState(() =>
    anchors === null ? null : createAgentPage({ engine, anchors, overlaysOpen, nowhere }),
  );
  useTypingHold();
  useEffect(() => page?.start(), [page]);
  useEffect(() => page?.setNarrow(isNarrow), [page, isNarrow]);
  useEffect(() => page?.show(isBrowser ? screen : null, place), [page, isBrowser, screen, place]);
  useEffect(() => (page === null ? undefined : onWindow('visibilitychange', page.report)), [page]);
  useEffect(() => (page === null ? undefined : onLeaving(page.setLeaving)), [page]);
  useEffect(
    () =>
      page === null
        ? undefined
        : onWindow('keydown', (event) => {
            // A dialog takes its own Esc, and marks it as taken.
            if (event.key === 'Escape' && !event.defaultPrevented && !event.repeat) page.escape();
          }),
    [page],
  );
  return (
    <LinkedContext value={isBrowser ? page : null}>
      <Context value={isBrowser && !isNarrow ? page : null}>{children}</Context>
    </LinkedContext>
  );
}
