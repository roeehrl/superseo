/** The page itself: what scrolls, and the marks that move with it. 18b section 4.6. */
import { type Box, Marks, type ShownMark, useAnchorRegistry } from '@superseo/ui';
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { type HostInstance, ScrollView, type ScrollViewInstance, View } from 'react-native';
import { onResize, onWindow } from '../shell/window.ts';
import { useFrameWords } from '../shell/words.ts';
import { useAgentPage, useAgentState } from './context.tsx';
import { drawnMark } from './marks.ts';

/** Kept free over a thing that the page is moved to. */
const above = 96;

type Measured = Pick<HostInstance, 'measureInWindow'>;
const measure = (ref: RefObject<Measured | null>) =>
  new Promise<Box | null>((done) => {
    if (ref.current === null) return done(null);
    ref.current.measureInWindow((x, y, width, height) =>
      done(width === 0 || height === 0 ? null : { x, y, width, height }),
    );
  });

export interface ScrolledPageProps {
  /** Of what is open. Another one begins at its top. */
  page: string;
  children: ReactNode;
}

export function ScrolledPage({ page: path, children }: ScrolledPageProps) {
  const agent = useAgentPage();
  const scroller = useRef<ScrollViewInstance>(null);
  const content = useRef<HostInstance>(null);
  const seen = useRef({ from: 0, height: 0 });

  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [path]);

  useEffect(() => {
    if (agent === null) return;
    agent.setHost({
      measure: () => measure(content),
      reveal({ y, height }) {
        const { from, height: window } = seen.current;
        if (window === 0 || (y >= from && y + height <= from + window)) return;
        scroller.current?.scrollTo({ y: Math.max(0, y - above), animated: true });
      },
    });
    return () => agent.setHost(null);
  }, [agent]);

  return (
    <ScrollView
      ref={scroller}
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={50}
      onLayout={({ nativeEvent }) => {
        seen.current.height = nativeEvent.layout.height;
      }}
      onScroll={({ nativeEvent }) => {
        seen.current.from = nativeEvent.contentOffset.y;
      }}
    >
      <View ref={content} style={{ flexGrow: 1 }}>
        {children}
        {agent === null ? null : <MarkLayer />}
      </View>
    </ScrollView>
  );
}

function MarkLayer() {
  const agent = useAgentPage();
  const { marks, link } = useAgentState();
  const anchors = useAnchorRegistry();
  const { t } = useFrameWords();
  const [drawn, setDrawn] = useState<{ marks: readonly ShownMark[]; width: number; height: number } | null>(
    null,
  );
  const turn = useRef(0);

  const place = useCallback(async () => {
    turn.current += 1;
    const mine = turn.current;
    const page = marks.length === 0 ? null : ((await agent?.host()?.measure()) ?? null);
    const shown = page === null ? [] : await Promise.all(marks.map((mark) => drawnMark(mark, page)));
    if (mine !== turn.current) return;
    setDrawn(
      page === null
        ? null
        : { marks: shown.filter((mark) => mark !== null), width: page.width, height: page.height },
    );
  }, [agent, marks]);

  // What they point at moves when the window does, when a part of the page scrolls by itself, and when
  // something above it comes or goes.
  useEffect(() => {
    void place();
    if (marks.length === 0) return;
    const again = () => void place();
    const ends = [onWindow('scroll', again, true), onResize(again), anchors?.subscribe(again)];
    return () => {
      turn.current += 1;
      for (const end of ends) end?.();
    };
  }, [place, marks, anchors]);

  if (drawn === null || marks.length === 0) return null;
  const { marks: shown, width, height } = drawn;
  return (
    <Marks
      marks={shown}
      width={width}
      height={height}
      label={t('shell.agent.shown_by', { name: link?.name ?? '' })}
    />
  );
}
