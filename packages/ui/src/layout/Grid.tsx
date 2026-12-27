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
}

/** The content with an aside beside it. Under 1200 the aside goes under it (18a section 5). */
export function MainAside({ children, aside, width = 'normal' }: MainAsideProps) {
  const beside = useTheme().width === 'wide';
  return (
    <View
      style={{
        flexDirection: beside ? 'row' : 'column',
        gap: 16,
        alignItems: beside ? 'flex-start' : 'stretch',
      }}
    >
      <View style={{ gap: 16, minWidth: 0, ...(beside ? { flexGrow: 1, flexShrink: 1, flexBasis: 0 } : {}) }}>
        {children}
      </View>
      <View style={{ gap: 16, minWidth: 0, ...(beside ? { width: asideWidths[width], flexShrink: 0 } : {}) }}>
        {aside}
      </View>
    </View>
  );
}
