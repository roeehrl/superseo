/** The ways through the app: the items of a menu, tabs and crumbs. */
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { movingKeys } from '#platform/keys.ts';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { ProductDot } from '../people/people.tsx';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { Badge, Dot } from '../state/marks.tsx';
import { Hidden } from '../text/Hidden.tsx';
import { BareText } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import type { ProductColor } from '../tokens/colors.ts';
import { touchTarget } from '../tokens/space.ts';

export interface NavItemProps extends PressProps {
  label: string;
  icon?: IconName;
  /** A product's item has its colour instead of an icon. */
  color?: ProductColor;
  current?: boolean;
  count?: string | undefined;
  /** The count is magenta: a person's yes is asked. */
  hot?: boolean;
  /** What the count means, for a screen reader: "4 wait for a yes". */
  countLabel?: string | undefined;
  /** A point instead of a count. */
  dot?: string | undefined;
  /** The icon alone, in the menu of a window of middle width. */
  narrow?: boolean;
}

/** An item of the side menu. */
export function NavItem({
  label,
  icon,
  color,
  current = false,
  count,
  hot = false,
  countLabel,
  dot,
  narrow = false,
  ...press
}: NavItemProps) {
  const { colors, radius, width } = useTheme();
  const more = countLabel ?? dot;
  return (
    <BarePress
      {...press}
      label={label}
      says
      tip={narrow ? label : undefined}
      more={{ 'aria-current': current ? 'page' : undefined }}
      style={({ hovered }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: narrow ? 'center' : 'flex-start',
        gap: 12,
        minHeight: width === 'phone' ? touchTarget : narrow ? 40 : 30,
        paddingHorizontal: narrow ? 0 : 8,
        borderRadius: radius.control,
        backgroundColor: current ? colors.wash : hovered ? colors.card : 'transparent',
      })}
    >
      {() => (
        <>
          {current ? (
            <View
              style={{
                position: 'absolute',
                start: -8,
                top: 7,
                bottom: 7,
                width: 3,
                backgroundColor: colors.magenta,
                borderTopEndRadius: 2,
                borderBottomEndRadius: 2,
              }}
            />
          ) : null}
          {color === undefined ? null : (
            <View style={{ width: 16, alignItems: 'center' }}>
              <ProductDot color={color} />
            </View>
          )}
          {icon ? <Icon name={icon} tone={current ? 'ink' : 'faint'} /> : null}
          {narrow ? (
            <Hidden>{label}</Hidden>
          ) : (
            <BareText
              grow
              lines={1}
              weight={current ? 600 : 400}
              tone={current ? 'ink' : 'dim'}
              size="control"
            >
              {label}
            </BareText>
          )}
          {count === undefined || narrow ? null : (
            // Its words are said in its place.
            <View aria-hidden={more !== undefined}>
              {hot ? (
                <Badge hot>{count}</Badge>
              ) : (
                <BareText size="tiny" face="mono" tone="faint">
                  {count}
                </BareText>
              )}
            </View>
          )}
          {(dot !== undefined && !narrow) || (narrow && hot) ? <Dot state={hot ? 'magenta' : 'sea'} /> : null}
          {more === undefined ? null : <Hidden>{more}</Hidden>}
        </>
      )}
    </BarePress>
  );
}

export interface TabItem extends PressProps {
  readonly key: string;
  readonly label: string;
  readonly count?: string | undefined;
  readonly icon?: IconName;
}

export interface TabsProps {
  /** What they are tabs of. */
  label: string;
  /** With an address each is a page of its own and they are links. Without one they change what is under them. */
  items: readonly TabItem[];
  current: string;
  onChange?: (key: string) => void;
  /** Without the ground and the space of the head of a page. */
  flat?: boolean;
}

/** The parts of a record. They scroll sideways where there is no room. */
export function Tabs({ label, items, current, onChange, flat = false }: TabsProps) {
  const theme = useTheme();
  const { colors } = theme;
  const links = items.every((item) => item.href !== undefined);
  const row = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ flexDirection: 'row', gap: 2, paddingHorizontal: flat ? 0 : 16 }}
      {...(links ? {} : { role: 'tablist' as const, 'aria-label': label, ...movingKeys('tab') })}
    >
      {items.map(({ key, count, icon, ...item }) => {
        const on = key === current;
        return (
          <BarePress
            key={key}
            {...item}
            says
            role={links ? 'link' : 'tab'}
            kind="tab"
            {...(links
              ? { more: { 'aria-current': on ? ('page' as const) : undefined } }
              : {
                  selected: on,
                  tabIndex: on ? (0 as const) : (-1 as const),
                  onPress: () => (item.onPress ?? (() => onChange?.(key)))(),
                })}
            style={({ hovered }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              minHeight: theme.width === 'phone' ? touchTarget : 36,
              minWidth: theme.width === 'phone' ? touchTarget : 0,
              justifyContent: 'center',
              paddingHorizontal: 12,
              borderBottomWidth: 2,
              borderColor: on ? colors.magenta : hovered ? colors.line2 : 'transparent',
              outlineOffset: -2,
            })}
          >
            {() => (
              <>
                {icon ? <Icon name={icon} size={14} tone={on ? 'ink' : 'dim'} /> : null}
                <BareText lines={1} weight={on ? 600 : 400} tone={on ? 'ink' : 'dim'} size="control">
                  {item.label}
                </BareText>
                {count === undefined ? null : (
                  <BareText size="tiny" face="mono" tone="faint">
                    {count}
                  </BareText>
                )}
              </>
            )}
          </BarePress>
        );
      })}
    </ScrollView>
  );
  return (
    <View
      {...(links ? { role: 'navigation' as const, 'aria-label': label } : {})}
      style={{
        borderBottomWidth: 1,
        borderColor: colors.line,
        ...(flat ? {} : { backgroundColor: colors.chart, paddingTop: 12 }),
      }}
    >
      {row}
    </View>
  );
}

export interface Crumb {
  readonly label: string;
  readonly href?: string | undefined;
}

/** The way to this page. The last is the page itself. */
export function Crumbs({ label, items }: { label: string; items: readonly Crumb[] }) {
  const { colors, width } = useTheme();
  const least = width === 'phone' ? touchTarget : 24;
  return (
    <View
      role="navigation"
      aria-label={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minWidth: 0,
        flexShrink: 1,
        overflow: 'hidden',
      }}
    >
      {items.map((crumb, place) => {
        const last = place === items.length - 1;
        const words: ReactNode = (
          <BareText
            size="label"
            face="mono"
            lines={1}
            weight={last ? 500 : 400}
            tone={last ? 'ink' : 'faint'}
          >
            {crumb.label}
          </BareText>
        );
        return (
          <View
            key={place}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              minWidth: 0,
              flexShrink: last ? 1 : 0,
            }}
          >
            {place === 0 ? null : (
              <View
                aria-hidden
                style={{
                  width: 1,
                  height: 12,
                  backgroundColor: colors.line2,
                  transform: [{ rotate: '20deg' }],
                }}
              />
            )}
            {crumb.href === undefined || last ? (
              words
            ) : (
              <BarePress
                label={crumb.label}
                says
                href={crumb.href}
                style={() => ({ minHeight: least, minWidth: least, justifyContent: 'center' })}
              >
                {() => words}
              </BarePress>
            )}
          </View>
        );
      })}
    </View>
  );
}
