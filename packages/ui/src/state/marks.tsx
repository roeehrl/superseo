/** The marks of state (17 sections 2, 3 and 6). Each says its state in a word: none is a colour alone. */
import { View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { useAnchor } from '../anchor/context.tsx';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { useOwnWidth } from '../layout/across.tsx';
import { BareText, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { type State, stateColors } from '../theme/tone.ts';

interface Worded {
  /** The word, from the catalog. */
  children: string;
  anchor?: string;
}

const useMark = ({ children, anchor }: Worded) => useAnchor({ anchor, label: children, kind: 'part' });

export interface ChipProps extends Worded {
  /** `magenta`: a person is needed. `sea`: an agent is acting. */
  state?: State;
  /** Without the point before the word. */
  plain?: boolean;
  /** An outline on the ground it stands on. */
  outline?: boolean;
}

/** A status. */
export function Chip({ state = 'plain', plain = false, outline = false, ...rest }: ChipProps) {
  const { colors, radius } = useTheme();
  const own = useOwnWidth();
  const { ref, testID } = useMark(rest);
  const { ground, ink } = stateColors(colors, state);
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        ...own,
        gap: 6,
        minHeight: 22,
        paddingHorizontal: 8,
        borderRadius: radius.round,
        flexShrink: 1,
        maxWidth: '100%',
        ...(outline ? { borderWidth: 1, borderColor: colors.line2 } : { backgroundColor: ground }),
      }}
    >
      {plain ? null : (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ink, flexShrink: 0 }} />
      )}
      <BareText size="small" weight={500} lines={1} style={{ color: ink }}>
        {rest.children}
      </BareText>
    </View>
  );
}

export type Urgency = 'stop' | 'needs_you' | 'fyi';

export interface UrgencyChipProps extends Worded {
  urgency: Urgency;
  /** "Left by Dana Reyes until Thu 14 Jan". The chip is greyed and this stands beside it. */
  left?: string | undefined;
}

/** One of the three urgencies. Every notice and every row that waits for a person carries one. */
export function UrgencyChip({ urgency, left, ...rest }: UrgencyChipProps) {
  const { colors, radius } = useTheme();
  const { ref, testID } = useMark(rest);
  const grey = left !== undefined;
  const look = grey
    ? { ground: colors.wash, border: colors.line, ink: colors.ink3 }
    : urgency === 'stop'
      ? { ground: colors.magenta, border: colors.magenta, ink: colors.onMagenta }
      : urgency === 'needs_you'
        ? { ground: 'transparent', border: colors.magenta, ink: colors.magentaInk }
        : { ground: colors.wash, border: colors.wash, ink: colors.ink2 };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      <View
        ref={ref}
        testID={testID}
        style={{
          minHeight: 22,
          paddingHorizontal: 8,
          justifyContent: 'center',
          borderWidth: 1,
          borderRadius: radius.round,
          borderColor: look.border,
          backgroundColor: look.ground,
        }}
      >
        <BareText size="small" weight={500} lines={1} style={{ color: look.ink }}>
          {rest.children}
        </BareText>
      </View>
      {grey ? (
        <Text size="small" tone="faint">
          {left}
        </Text>
      ) : null}
    </View>
  );
}

export interface TagProps extends Worded {
  look?: 'plain' | 'land' | 'shallows' | 'ink';
  icon?: IconName;
}

/** A category or a code. */
export function Tag({ look = 'plain', icon, ...rest }: TagProps) {
  const { colors, radius } = useTheme();
  const own = useOwnWidth();
  const { ref, testID } = useMark(rest);
  const [ground, border, ink] =
    look === 'ink'
      ? [colors.ink, colors.ink, colors.paper]
      : look === 'land'
        ? [colors.land, colors.land, colors.ink]
        : look === 'shallows'
          ? [colors.shallows, colors.shallows, colors.ink]
          : [colors.card, colors.line2, colors.ink2];
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        ...own,
        gap: 6,
        minHeight: 20,
        paddingHorizontal: 6,
        borderWidth: 1,
        borderRadius: radius.tag,
        borderColor: border,
        backgroundColor: ground,
        flexShrink: 0,
        maxWidth: '100%',
      }}
    >
      {icon ? <Icon name={icon} size={12} color={ink} /> : null}
      <BareText size="tiny" face="mono" lines={1} style={{ color: ink }}>
        {rest.children}
      </BareText>
    </View>
  );
}

export type TextTier = 'brief_only' | 'assisted_draft' | 'draft_ok';

/** How much the platform may write for a place: black, buff and pale blue, always with the word. */
export function TierTag({ tier, ...rest }: Worded & { tier: TextTier }) {
  return (
    <Tag {...rest} look={tier === 'brief_only' ? 'ink' : tier === 'assisted_draft' ? 'land' : 'shallows'} />
  );
}

/** `none`: nothing is posted there. */
export type Route = 'api' | 'browser' | 'by_hand' | 'pull_request' | 'none';

export interface RouteChipProps extends Worded {
  route: Route;
  /** "Posts as you", where an admin switched that on for a by-hand place. Its line is then the browser's. */
  postsAsYou?: string | undefined;
}

/** How a post leaves, by its line as on a chart's legend: solid, dashed, dotted magenta or double. */
export function RouteChip({ route, postsAsYou, ...rest }: RouteChipProps) {
  const { colors, radius } = useTheme();
  const own = useOwnWidth();
  const { ref, testID } = useMark(rest);
  const drawn = postsAsYou === undefined ? route : 'browser';
  const lines = drawn === 'none' ? [] : drawn === 'pull_request' ? [3.5, 6.5] : [5];
  const dash =
    drawn === 'browser' ? { strokeDasharray: '4 2' } : drawn === 'by_hand' ? { strokeDasharray: '2 2' } : {};
  const chip = (
    <View
      ref={ref}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        ...own,
        gap: 6,
        minHeight: 20,
        paddingStart: 6,
        paddingEnd: 6,
        borderWidth: 1,
        borderRadius: radius.tag,
        borderColor: colors.line2,
        backgroundColor: colors.card,
        flexShrink: 0,
      }}
    >
      {lines.length === 0 ? null : (
        <Svg width={16} height={10} viewBox="0 0 16 10" aria-hidden>
          {lines.map((y) => (
            <Line
              key={y}
              x1={0}
              x2={16}
              y1={y}
              y2={y}
              stroke={drawn === 'by_hand' ? colors.magenta : colors.ink}
              strokeWidth={lines.length === 2 ? 1.3 : 2}
              {...dash}
            />
          ))}
        </Svg>
      )}
      <BareText size="tiny" face="mono" lines={1} tone={drawn === 'none' ? 'faint' : 'ink'}>
        {rest.children}
      </BareText>
    </View>
  );
  if (postsAsYou === undefined) return chip;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      {chip}
      <Text size="small" tone="dim">
        {postsAsYou}
      </Text>
    </View>
  );
}

export interface DotProps {
  state?: State;
  /** Hollow: not reached yet, or idle. */
  ring?: boolean;
  /** What it says to a screen reader, where no word stands beside it. */
  label?: string;
}

/** A small light. A word stands beside it, or it has a label. */
export function Dot({ state = 'plain', ring = false, label }: DotProps) {
  const { colors } = useTheme();
  const { mark } = stateColors(colors, state);
  return (
    <View
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      style={{
        width: 8,
        height: 8,
        borderRadius: 4,
        flexShrink: 0,
        ...(ring ? { borderWidth: 2, borderColor: mark } : { backgroundColor: mark }),
      }}
    />
  );
}

/** A count. `hot` is magenta: a person's yes is asked. */
export function Badge({ children, hot = false, label }: { children: string; hot?: boolean; label?: string }) {
  const { colors, radius } = useTheme();
  return (
    <View
      {...(label === undefined ? {} : { role: 'img', 'aria-label': label })}
      style={{
        paddingHorizontal: 6,
        borderRadius: radius.round,
        alignSelf: 'center',
        flexShrink: 0,
        backgroundColor: hot ? colors.magenta : colors.wash2,
      }}
    >
      <BareText
        size="tiny"
        face="mono"
        weight={hot ? 500 : 400}
        style={{ color: hot ? colors.onMagenta : colors.ink2 }}
      >
        {children}
      </BareText>
    </View>
  );
}

/** A change, with its sign in the words. `good` says which way is the better one: a fall can be good. */
export function Delta({ children, good }: { children: string; good: boolean | null }) {
  return (
    <Text size="small" face="mono" lines={1} tone={good === null ? 'faint' : good ? 'fair' : 'foul'}>
      {children}
    </Text>
  );
}

/** A key of the keyboard. */
export function Kbd({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: 4,
        borderWidth: 1,
        borderBottomWidth: 2,
        borderColor: colors.line2,
        borderRadius: 4,
        backgroundColor: colors.card,
        flexShrink: 0,
      }}
    >
      <BareText size="tiny" face="mono" tone="dim">
        {children}
      </BareText>
    </View>
  );
}
