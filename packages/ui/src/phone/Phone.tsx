/** The frame of the phone's own screens (18a sections 1 and 5). */
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { IconButton } from '../button/Button.tsx';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { InColumn, InRow } from '../layout/across.tsx';
import { BarePress } from '../press/Press.tsx';
import { Hidden } from '../text/Hidden.tsx';
import { BareText, Heading, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { useInsets } from './insets.ts';

export interface PhoneHeadProps {
  title: string;
  sub?: string | undefined;
  /** To the screen before. Its label says which one that is. */
  back?: { readonly label: string; readonly href?: string; readonly onPress?: () => void };
  /** Before the title, such as the logo. */
  lead?: ReactNode;
  /** At the end: what waits, a menu. */
  trail?: ReactNode;
}

export function PhoneHead({ title, sub, back, lead, trail }: PhoneHeadProps) {
  const { colors } = useTheme();
  const insets = useInsets();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 56 + insets.top,
        paddingTop: 4 + insets.top,
        paddingBottom: 4,
        paddingStart: back === undefined ? 16 : 4,
        paddingEnd: 12,
        backgroundColor: colors.chart,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
    >
      <InRow>
        {back === undefined ? null : (
          <IconButton icon="left" kind="ghost" label={back.label} href={back.href} onPress={back.onPress} />
        )}
        {lead}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Heading level={1} size="heading" lines={2}>
            {title}
          </Heading>
          {sub === undefined ? null : (
            <Text size="small" tone="faint" lines={1}>
              {sub}
            </Text>
          )}
        </View>
        {trail}
      </InRow>
    </View>
  );
}

export interface PhoneBodyProps {
  children: ReactNode;
  /** Stands still under what scrolls: the one act of the screen, where a thumb is. */
  foot?: ReactNode;
  /** No tab bar under it, so it keeps clear of the end of the screen by itself. */
  last?: boolean;
}

export function PhoneBody({ children, foot, last = false }: PhoneBodyProps) {
  const { colors } = useTheme();
  const { bottom } = useInsets();
  const under = last ? bottom : 0;
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 16 + (foot === undefined ? under : 0) }}
      >
        <InColumn>{children}</InColumn>
      </ScrollView>
      {foot === undefined ? null : (
        <View
          style={{
            gap: 8,
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: 12 + under,
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderColor: colors.line,
          }}
        >
          <InColumn>{foot}</InColumn>
        </View>
      )}
    </View>
  );
}

export interface PhoneTab {
  readonly key: string;
  readonly label: string;
  readonly icon: IconName;
  readonly href: string;
  /** What waits there: a number, or a point that says it in words. */
  readonly count?: string | undefined;
  readonly countLabel?: string | undefined;
  readonly anchor?: string;
}

/** The four places of the phone. */
export function PhoneTabs({
  label,
  items,
  current,
}: {
  label: string;
  items: readonly PhoneTab[];
  current: string | null;
}) {
  const { colors, radius } = useTheme();
  const { bottom } = useInsets();
  return (
    <View
      role="navigation"
      aria-label={label}
      style={{
        flexDirection: 'row',
        backgroundColor: colors.chart,
        borderTopWidth: 1,
        borderColor: colors.line,
        paddingBottom: bottom,
      }}
    >
      {items.map((item) => {
        const on = item.key === current;
        return (
          <BarePress
            key={item.key}
            href={item.href}
            label={item.label}
            says
            anchor={item.anchor}
            more={{ 'aria-current': on ? 'page' : undefined }}
            style={() => ({
              flex: 1,
              minHeight: 56,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              outlineOffset: -3,
            })}
          >
            {() => (
              <>
                <View>
                  <Icon name={item.icon} size={20} tone={on ? 'magenta' : 'faint'} />
                  {item.count === undefined ? null : (
                    <View
                      aria-hidden={item.countLabel !== undefined}
                      style={{
                        position: 'absolute',
                        top: -5,
                        start: 13,
                        minWidth: 16,
                        alignItems: 'center',
                        paddingHorizontal: 4,
                        borderRadius: radius.round,
                        backgroundColor: colors.magenta,
                      }}
                    >
                      <BareText size="tiny" face="mono" weight={500} style={{ color: colors.onMagenta }}>
                        {item.count}
                      </BareText>
                    </View>
                  )}
                </View>
                <BareText size="tiny" weight={on ? 600 : 400} tone={on ? 'ink' : 'faint'} lines={1}>
                  {item.label}
                </BareText>
                {item.countLabel === undefined ? null : <Hidden>{item.countLabel}</Hidden>}
              </>
            )}
          </BarePress>
        );
      })}
    </View>
  );
}
