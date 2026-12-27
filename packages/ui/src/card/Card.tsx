import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useAnchor } from '../anchor/context.tsx';
import { InColumn, InRow } from '../layout/across.tsx';
import { BareText, Eyebrow, Heading, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { hairline } from '../tokens/space.ts';

export interface CardProps {
  title?: string;
  /** Of the title. A card in a card is one deeper. */
  level?: 2 | 3 | 4;
  /** After the title, small: a count or the time of the reading. */
  note?: string | undefined;
  /** At the end of the title's row. */
  actions?: ReactNode;
  footer?: ReactNode;
  /** `flush`: the content goes to the edges, as a table and a list do. */
  body?: 'normal' | 'tight' | 'flush';
  ground?: 'card' | 'chart' | 'none';
  /** The border says whose it is: `sea` while an agent works on it, `magenta` when a person is needed. */
  edge?: 'line' | 'sea' | 'magenta' | 'foul';
  /** Behind the content: the contour rings of the one hero of a screen. */
  behind?: ReactNode;
  children?: ReactNode;
  anchor?: string;
  /** What a mark's anchor is called, where there is no title. */
  label?: string;
}

/** Where content sits: white, with a hairline round it and no shadow. */
export function Card({
  title,
  level = 3,
  note,
  actions,
  footer,
  body = 'normal',
  ground = 'card',
  edge = 'line',
  behind,
  children,
  anchor,
  label,
}: CardProps) {
  const { colors, radius } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label: title ?? label ?? '', kind: 'part' });
  const edges = { line: colors.line, sea: colors.sea, magenta: colors.magenta, foul: colors.foul };
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        minWidth: 0,
        borderWidth: 1,
        borderColor: edges[edge],
        borderRadius: radius.control,
        backgroundColor: ground === 'none' ? 'transparent' : colors[ground],
        overflow: 'hidden',
      }}
    >
      {behind === undefined ? null : (
        <View aria-hidden style={[StyleSheet.absoluteFill, { pointerEvents: 'none', overflow: 'hidden' }]}>
          {behind}
        </View>
      )}
      {title === undefined && actions === undefined ? null : (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            alignContent: 'center',
            columnGap: 12,
            rowGap: 4,
            minHeight: 44,
            paddingVertical: 4,
            paddingHorizontal: 16,
            borderBottomWidth: 1,
            borderColor: colors.line,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'baseline',
              gap: 8,
              flexGrow: 1,
              flexShrink: 1,
              minWidth: 0,
            }}
          >
            {title === undefined ? null : (
              <Heading level={level} size="body">
                {title}
              </Heading>
            )}
            {note ? (
              <Text size="small" tone="faint">
                {note}
              </Text>
            ) : null}
          </View>
          <InRow>{actions}</InRow>
        </View>
      )}
      {children === undefined || children === null ? null : (
        <View
          style={
            body === 'flush'
              ? { minWidth: 0 }
              : {
                  minWidth: 0,
                  gap: 12,
                  paddingHorizontal: 16,
                  paddingVertical: body === 'tight' ? 12 : 16,
                }
          }
        >
          <InColumn>{children}</InColumn>
        </View>
      )}
      {footer === undefined ? null : (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 8,
            paddingHorizontal: 16,
            borderTopWidth: 1,
            borderColor: colors.line,
          }}
        >
          {typeof footer === 'string' ? (
            <Text size="small" tone="dim">
              {footer}
            </Text>
          ) : (
            <InRow>{footer}</InRow>
          )}
        </View>
      )}
    </View>
  );
}

export interface PanelProps {
  children: ReactNode;
  /** `panel` is a soft fill. `well` is chart paper with a line round it. */
  look?: 'panel' | 'well';
  gap?: 4 | 8 | 12;
  anchor?: string;
  label?: string;
}

/** A part inside a card. */
export function Panel({ children, look = 'panel', gap = 8, anchor, label = '' }: PanelProps) {
  const { colors, radius } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  const style: ViewStyle = {
    gap,
    minWidth: 0,
    borderRadius: radius.control,
    paddingVertical: 12,
    paddingHorizontal: 16,
    ...(look === 'well'
      ? { backgroundColor: colors.chart, borderWidth: 1, borderColor: colors.line }
      : { backgroundColor: colors.wash }),
  };
  return (
    <View ref={ref} testID={testID} style={style}>
      <InColumn>{children}</InColumn>
    </View>
  );
}

export interface SectionHeadProps {
  title: string;
  /** Its number, where the order matters. */
  index?: string;
  level?: 2 | 3;
  actions?: ReactNode;
}

/** The title of a part of a page, with a line to its end. */
export function SectionHead({ title, index, level = 2, actions }: SectionHeadProps) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
      {index === undefined ? null : (
        <BareText size="tiny" face="mono" tone="magenta">
          {index}
        </BareText>
      )}
      <Heading level={level}>{title}</Heading>
      <View aria-hidden style={{ flexGrow: 1, height: 1, backgroundColor: colors.line, minWidth: 16 }} />
      <InRow>{actions}</InRow>
    </View>
  );
}

export interface Kpi {
  readonly key: string;
  readonly label: string;
  /** The figure, written by the formatter. "Not in yet" where there is none: never 0 and never a guess. */
  readonly value: string;
  readonly unit?: string | undefined;
  /** What stands in place of the figure: a gap with its reason. */
  readonly gap?: string | undefined;
  /** Under the figure: a sounding, a spark, a change. */
  readonly drawing?: ReactNode;
  /** The survey mark: its source and its date. Or words, where the value is no measured number. */
  readonly source: ReactNode;
  readonly anchor?: string;
}

/** Key figures beside each other, in one card. */
export function Kpis({ items }: { items: readonly Kpi[] }) {
  const { colors, radius, width } = useTheme();
  return (
    <View
      style={{
        flexDirection: width === 'phone' ? 'column' : 'row',
        flexWrap: width === 'phone' ? 'nowrap' : 'wrap',
        backgroundColor: colors.line,
        gap: hairline,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.control,
        overflow: 'hidden',
      }}
    >
      {items.map(({ key, ...item }) => (
        <KpiCell key={key} {...item} />
      ))}
    </View>
  );
}

function KpiCell({ label, value, unit, gap, drawing, source, anchor }: Omit<Kpi, 'key'>) {
  const { colors, width } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        gap: 4,
        paddingVertical: 16,
        paddingHorizontal: 16,
        minWidth: 0,
        backgroundColor: colors.card,
        ...(width === 'phone' ? {} : { flexGrow: 1, flexShrink: 1, flexBasis: 180 }),
      }}
    >
      <Eyebrow>{label}</Eyebrow>
      {gap === undefined ? (
        <Text size="figure" face="title" weight={600}>
          {value}
          {unit ? (
            <Text size="large" face="text" weight={400} tone="faint">
              {` ${unit}`}
            </Text>
          ) : null}
        </Text>
      ) : (
        <Text size="large" tone="faint">
          {gap}
        </Text>
      )}
      <InColumn>
        {drawing}
        {typeof source === 'string' ? (
          <Text size="small" tone="dim">
            {source}
          </Text>
        ) : (
          source
        )}
      </InColumn>
    </View>
  );
}
