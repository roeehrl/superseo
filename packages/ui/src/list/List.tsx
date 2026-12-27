import type { ReactElement, ReactNode } from 'react';
import { FlatList, View } from 'react-native';
import { movingKeys, rowMark } from '#platform/keys.ts';
import { useAnchor } from '../anchor/context.tsx';
import { InColumn, InRow } from '../layout/across.tsx';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { reach } from '../press/reach.ts';
import { Badge } from '../state/marks.tsx';
import { BareText, Eyebrow, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';

export interface ListProps {
  /** What it is a list of. */
  label: string;
  children: ReactNode;
}

/** Things that are no records of a table: a queue, a feed. J and K go from row to row, and Enter opens. */
export function List({ label, children }: ListProps) {
  return (
    <View role="list" aria-label={label} {...movingKeys('row')}>
      {children}
    </View>
  );
}

export interface ListRowProps extends PressProps {
  title: string;
  /** Before the words: a person, an agent, the point of a product. */
  lead?: ReactNode;
  /** Under the title. Chips and tags in a row, or a line of words. */
  meta?: ReactNode;
  /** At the end: a time, a button. */
  trail?: ReactNode;
  /** Under all of it, as wide as the words. */
  children?: ReactNode;
  /** The one that is open beside the list. */
  selected?: boolean;
  /** The lead and the trail stand at the top, for a row of several lines. */
  top?: boolean;
  /** No line under it. */
  last?: boolean;
}

/** One of a list. The title is what is pressed, so the buttons of the row are controls of their own. */
export function ListRow({
  title,
  lead,
  meta,
  trail,
  children,
  selected = false,
  top = false,
  last = false,
  ...press
}: ListRowProps) {
  const theme = useTheme();
  const { colors } = theme;
  const phone = theme.width === 'phone';
  const opens = press.onPress !== undefined || press.href !== undefined;
  // The row is what a mark goes round. The control in it is found by its label.
  const { ref, testID } = useAnchor({ anchor: press.anchor, label: title, kind: 'part' });
  const words = (
    <BareText weight={600} tone={press.disabled ? 'faint' : 'ink'}>
      {title}
    </BareText>
  );
  return (
    <View
      ref={ref}
      testID={testID}
      role="listitem"
      style={{
        flexDirection: 'row',
        alignItems: top || children !== undefined ? 'flex-start' : 'center',
        gap: 12,
        paddingVertical: phone ? 12 : 8,
        paddingHorizontal: 16,
        borderBottomWidth: last ? 0 : 1,
        borderColor: colors.line,
        backgroundColor: selected ? colors.wash : 'transparent',
        minWidth: 0,
      }}
    >
      {lead === undefined ? null : <View style={{ flexShrink: 0 }}>{lead}</View>}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, gap: 2 }}>
        {opens ? (
          <BarePress
            {...press}
            anchor={undefined}
            label={title}
            says
            more={{ ...rowMark, 'aria-current': selected ? 'true' : undefined }}
            style={() => reach(theme, phone ? 28 : 24)}
          >
            {() => words}
          </BarePress>
        ) : (
          <Text weight={600}>{title}</Text>
        )}
        {meta === undefined ? null : typeof meta === 'string' ? (
          <Text size="small" tone="dim">
            {meta}
          </Text>
        ) : (
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4 }}
          >
            <InRow>{meta}</InRow>
          </View>
        )}
        {children === undefined ? null : (
          <View style={{ marginTop: 8, gap: 12, minWidth: 0 }}>
            <InColumn>{children}</InColumn>
          </View>
        )}
      </View>
      {trail === undefined ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 0, maxWidth: '50%' }}>
          <InRow>{trail}</InRow>
        </View>
      )}
    </View>
  );
}

export interface ListGroupProps {
  label: string;
  count?: string | undefined;
  /** What is true of the whole group. */
  note?: string | undefined;
}

/** The head of a group of rows inside a card. */
export function ListGroup({ label, count, note }: ListGroupProps) {
  const { colors } = useTheme();
  return (
    <View
      role="listitem"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        alignContent: 'center',
        gap: 8,
        minHeight: 34,
        paddingVertical: 4,
        paddingHorizontal: 16,
        backgroundColor: colors.chart,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
    >
      <Eyebrow>{label}</Eyebrow>
      {count === undefined ? null : <Badge>{count}</Badge>}
      <View style={{ flexGrow: 1 }} />
      {note === undefined ? null : (
        <Text size="tiny" tone="faint">
          {note}
        </Text>
      )}
    </View>
  );
}

export interface LongListProps<Item> {
  label: string;
  items: readonly Item[];
  keyOf: (item: Item) => string;
  row: (item: Item, place: number) => ReactElement;
  /** Near the end: the next page is read. */
  onEnd?: () => void;
  head?: ReactElement;
  foot?: ReactElement;
  empty?: ReactElement;
}

/** A list of any length, which scrolls by itself. Only the rows that are near are drawn. */
export function LongList<Item>({ label, items, keyOf, row, onEnd, head, foot, empty }: LongListProps<Item>) {
  return (
    <View role="list" aria-label={label} {...movingKeys('row')} style={{ flex: 1, minHeight: 0 }}>
      <FlatList
        data={items}
        keyExtractor={keyOf}
        renderItem={({ item, index }) => row(item, index)}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        // Rows that come in over it do not move what is being read.
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        {...(onEnd === undefined ? {} : { onEndReached: onEnd })}
        {...(head === undefined ? {} : { ListHeaderComponent: head })}
        {...(foot === undefined ? {} : { ListFooterComponent: foot })}
        {...(empty === undefined ? {} : { ListEmptyComponent: empty })}
      />
    </View>
  );
}
