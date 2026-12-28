import type { ReactNode } from 'react';
import { View } from 'react-native';
import { InRow } from '../layout/across.tsx';
import { Eyebrow, Heading, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';

export interface PageHeadProps {
  /** A sentence with the answer in it, and never a label or a count of chores (17 section 4). */
  title: string;
  /** What it belongs to, or the day. */
  eyebrow?: string | undefined;
  /** Beside the eyebrow: the point of a product, a chip. */
  lead?: ReactNode;
  /** One line under the title. */
  sub?: ReactNode;
  /** One of them is the main act at most. */
  actions?: ReactNode;
}

/** The head of a page, with the one heading of level 1. Focus goes to it when the page opens. */
export function PageHead({ title, eyebrow, lead, sub, actions }: PageHeadProps) {
  const { width } = useTheme();
  const phone = width === 'phone';
  return (
    <View
      style={{
        flexDirection: phone ? 'column' : 'row',
        flexWrap: phone ? 'nowrap' : 'wrap',
        alignItems: phone ? 'stretch' : 'flex-end',
        justifyContent: 'space-between',
        gap: phone ? 12 : 16,
      }}
    >
      <View style={{ gap: 4, minWidth: 0, flexShrink: 1, ...(phone ? {} : { flexGrow: 1, flexBasis: 320 }) }}>
        {eyebrow === undefined && lead === undefined ? null : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <InRow>{lead}</InRow>
            {eyebrow === undefined ? null : <Eyebrow>{eyebrow}</Eyebrow>}
          </View>
        )}
        <Heading level={1}>{title}</Heading>
        {sub === undefined ? null : typeof sub === 'string' ? (
          <View style={{ maxWidth: 640 }}>
            <Text tone="dim">{sub}</Text>
          </View>
        ) : (
          sub
        )}
      </View>
      {actions === undefined ? null : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <InRow>{actions}</InRow>
        </View>
      )}
    </View>
  );
}
