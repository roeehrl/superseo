/** People are round, agents are square (17 section 5), and a product is a small square of its colour. */
import { useEffect, useRef } from 'react';
import { Animated, Platform, View } from 'react-native';
import { BareText } from '../text/Text.tsx';
import { useStill, useTheme } from '../theme/ThemeProvider.tsx';
import { onProduct, type ProductColor } from '../tokens/colors.ts';
import { letterSizes } from '../tokens/type.ts';

export type BadgeSize = 'small' | 'medium' | 'large';
const sides = { small: 18, medium: 24, large: 36 } as const;
const letters = {
  small: letterSizes[18],
  medium: letterSizes[24],
  large: letterSizes[36],
} as const;

/** The first letters of the first and the last word of a name, for a person. */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '');
  const first = words[0]?.at(0) ?? '';
  const last = words.length > 1 ? (words.at(-1)?.at(0) ?? '') : '';
  return `${first}${last}`.toLocaleUpperCase();
}

const named = (name: string, beside: boolean) =>
  beside ? ({ 'aria-hidden': true } as const) : ({ role: 'img', 'aria-label': name } as const);

export interface AvatarProps {
  name: string;
  size?: BadgeSize;
  /** The name stands beside it in words, so a screen reader need not hear it twice. */
  beside?: boolean;
}

export function Avatar({ name, size = 'medium', beside = false }: AvatarProps) {
  const { colors } = useTheme();
  const side = sides[size];
  return (
    <View
      {...named(name, beside)}
      style={{
        width: side,
        height: side,
        borderRadius: side / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.wash2,
        flexShrink: 0,
      }}
    >
      <BareText weight={600} style={{ fontSize: letters[size], lineHeight: side }}>
        {initialsOf(name)}
      </BareText>
    </View>
  );
}

export interface AgentBadgeProps extends AvatarProps {
  /** Two letters. The first two of the name without them. */
  short?: string;
  /** It is working now: a ring that pulses. */
  live?: boolean;
  /** Filled: a coding agent that is linked to this page. */
  linked?: boolean;
}

export function AgentBadge({
  name,
  short,
  size = 'medium',
  live = false,
  linked = false,
  beside = false,
}: AgentBadgeProps) {
  const { colors } = useTheme();
  const side = sides[size];
  const round = size === 'large' ? 9 : size === 'medium' ? 6 : 4;
  return (
    <View {...named(name, beside)} style={{ width: side, height: side, flexShrink: 0 }}>
      {live ? <LiveRing round={round} /> : null}
      <View
        style={{
          flex: 1,
          borderRadius: round,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: linked ? colors.sea : colors.seaWash,
        }}
      >
        <BareText
          face="mono"
          weight={500}
          style={{ fontSize: letters[size], lineHeight: side, color: linked ? colors.onSea : colors.seaInk }}
        >
          {short ?? name.trim().slice(0, 2)}
        </BareText>
      </View>
    </View>
  );
}

function LiveRing({ round }: { round: number }) {
  const { colors } = useTheme();
  const opacity = usePulse();
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: -4,
        bottom: -4,
        start: -4,
        end: -4,
        borderWidth: 1.5,
        borderColor: colors.sea,
        borderRadius: round + 4,
        opacity,
      }}
    />
  );
}

/** One slow beat, over and over, while an agent works. It stands still where nothing may move. */
export function usePulse(): Animated.Value {
  const { motion } = useTheme();
  const still = useStill();
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (still) {
      opacity.setValue(1);
      return;
    }
    const half = (toValue: number) =>
      Animated.timing(opacity, {
        toValue,
        duration: motion.pulse / 2,
        useNativeDriver: Platform.OS !== 'web',
      });
    const beat = Animated.loop(Animated.sequence([half(0.35), half(1)]));
    beat.start();
    return () => beat.stop();
  }, [still, motion, opacity]);
  return opacity;
}

/** A product's colour before its name. */
export function ProductDot({ color }: { color: ProductColor }) {
  const { colors } = useTheme();
  return (
    <View
      aria-hidden
      style={{
        width: 8,
        height: 8,
        borderRadius: 2,
        backgroundColor: color,
        borderWidth: 1,
        borderColor: colors.productEdge,
        flexShrink: 0,
      }}
    />
  );
}

/** A product's letter on its colour, at the head of its pages. The name stands beside it. */
export function ProductMark({
  name,
  color,
  size = 40,
}: {
  name: string;
  color: ProductColor;
  size?: 24 | 40;
}) {
  const { colors } = useTheme();
  return (
    <View
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: size === 40 ? 9 : 6,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color,
        borderWidth: 1,
        borderColor: colors.productEdge,
        flexShrink: 0,
      }}
    >
      <BareText
        face="title"
        weight={600}
        style={{ fontSize: letterSizes[size], lineHeight: size - 2, color: onProduct(color) }}
      >
        {name.trim().slice(0, 1)}
      </BareText>
    </View>
  );
}
