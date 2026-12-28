import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Cols as PlatformCols } from '#platform/Cols.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import type { Space } from '../tokens/space.ts';

export interface ColsProps {
  children: ReactNode;
  /** The least width of one. There are as many beside each other as fit, all as wide as each other. */
  min?: 160 | 200 | 240 | 280 | 340 | 420;
  gap?: Space;
}

/** Equal cards beside each other, and under each other where there is no room. */
export const Cols = ({ children, min = 280, gap = 16 }: ColsProps) => (
  <PlatformCols min={min} gap={gap}>
    {children}
  </PlatformCols>
);

const asideWidths = { narrow: 264, normal: 320, wide: 400 } as const;

export interface MainAsideProps {
  children: ReactNode;
  aside: ReactNode;
  width?: keyof typeof asideWidths;
  /** `start` for a menu of what is on the page. In a narrower window it goes under the content like any other. */
  side?: 'start' | 'end';
}

/** The content with an aside beside it. Under 1200 the aside goes under it (18a section 5). */
export function MainAside({ children, aside, width = 'normal', side = 'end' }: MainAsideProps) {
  const beside = useTheme().width === 'wide';
  const content = (
    <View
      key="content"
      style={{ gap: 16, minWidth: 0, ...(beside ? { flexGrow: 1, flexShrink: 1, flexBasis: 0 } : {}) }}
    >
      {children}
    </View>
  );
  const next = (
    <View
      key="aside"
      style={{ gap: 16, minWidth: 0, ...(beside ? { width: asideWidths[width], flexShrink: 0 } : {}) }}
    >
      {aside}
    </View>
  );
  return (
    <View
      style={{
        flexDirection: beside ? 'row' : 'column',
        gap: 16,
        alignItems: beside ? 'flex-start' : 'stretch',
      }}
    >
      {/* In the order that they are read in and Tab goes through. */}
      {beside && side === 'start' ? [next, content] : [content, next]}
    </View>
  );
}
