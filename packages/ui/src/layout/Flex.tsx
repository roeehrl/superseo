import type { ReactNode } from 'react';
import { ScrollView, View, type ViewStyle } from 'react-native';
import { useAnchor } from '../anchor/context.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { hairline, type Space, space } from '../tokens/space.ts';
import { InColumn, InRow, useIsInRow } from './across.tsx';

const across = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  baseline: 'baseline',
  stretch: 'stretch',
} as const;
const along = { start: 'flex-start', center: 'center', end: 'flex-end', spread: 'space-between' } as const;

export interface FlexProps {
  children?: ReactNode;
  gap?: Space;
  /** Across the line. */
  align?: keyof typeof across;
  /** Along the line. */
  justify?: keyof typeof along;
  /** Takes the room that is left, and gives way when there is none. */
  grow?: boolean;
  wrap?: boolean;
  pad?: Space;
  padX?: Space;
  padY?: Space;
  anchor?: string;
  /** What a mark's anchor is called. For a part with an `anchor`. */
  label?: string;
}

function Flex({ children, row, ...props }: FlexProps & { row: boolean }) {
  const { ref, testID } = useAnchor({ anchor: props.anchor, label: props.label ?? '', kind: 'part' });
  const isInRow = useIsInRow();
  const style: ViewStyle = {
    flexDirection: row ? 'row' : 'column',
    gap: space[props.gap ?? 8],
    alignItems: across[props.align ?? (row ? 'center' : 'stretch')],
    justifyContent: along[props.justify ?? 'start'],
    minWidth: 0,
    // A column in a row is as wide as its longest line, which is not wider than the row: its words wrap there.
    ...(row ? { flexShrink: 1 } : isInRow ? { maxWidth: '100%' } : {}),
    ...(props.wrap ? { flexWrap: 'wrap' } : {}),
    ...(props.grow ? { flexGrow: 1, flexShrink: 1, flexBasis: 0 } : {}),
    ...(props.pad === undefined ? {} : { padding: space[props.pad] }),
    ...(props.padX === undefined ? {} : { paddingHorizontal: space[props.padX] }),
    ...(props.padY === undefined ? {} : { paddingVertical: space[props.padY] }),
  };
  return (
    <View ref={ref} testID={testID} style={style}>
      {row ? <InRow>{children}</InRow> : <InColumn>{children}</InColumn>}
    </View>
  );
}

/** Side by side, in the middle of the line. */
export const Row = (props: FlexProps) => <Flex {...props} row />;
/** One under the other. */
export const Col = (props: FlexProps) => <Flex {...props} row={false} />;
/** The parts of a page, one under the other. */
export const Stack = (props: FlexProps) => <Flex gap={16} {...props} row={false} />;

/** Pushes what follows it to the end of a row. */
export const Grow = () => <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />;

/** A hairline. */
export function Rule() {
  const { colors } = useTheme();
  return <View style={{ height: hairline, backgroundColor: colors.line, alignSelf: 'stretch' }} />;
}

/** What is wider than its place scrolls inside it, also by keyboard. */
export function ScrollX({
  children,
  label,
  minWidth,
}: {
  children: ReactNode;
  label: string;
  /** As wide as its place, and never narrower than this. Without it what is inside says how wide it is. */
  minWidth?: number;
}) {
  return (
    <ScrollView
      horizontal
      role="region"
      aria-label={label}
      tabIndex={0}
      style={{ flexGrow: 0, maxWidth: '100%' }}
      contentContainerStyle={minWidth === undefined ? { flexGrow: 1 } : { width: '100%', minWidth }}
    >
      {/* In a row a child is as wide as its longest line, so it is told to take the width that there is. */}
      {minWidth === undefined ? children : <View style={{ flex: 1, minWidth: 0 }}>{children}</View>}
    </ScrollView>
  );
}
