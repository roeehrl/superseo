/** Blocks of words: what is quoted, compared, stopped, empty or hidden. */
import { type ReactNode, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Line, Pattern, Rect } from 'react-native-svg';
import { useAnchor, useReadable } from '../anchor/context.tsx';
import { plainText, readThrough } from '../anchor/plain.ts';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { InRow } from '../layout/across.tsx';
import { BareText, Eyebrow, Text } from '../text/Text.tsx';
import { Voice, type VoiceProps } from '../text/Voice.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { type State, stateColors } from '../theme/tone.ts';

export interface NoteProps {
  state?: State;
  icon?: IconName;
  title?: string;
  /** Words of ours, with links among them. */
  children?: ReactNode;
  /** What can be done about it. */
  actions?: ReactNode;
  /** It appears after something that a person did, and is said when it does. */
  told?: boolean;
  anchor?: string;
}

const icons: Record<State, IconName> = {
  plain: 'info',
  sea: 'bot',
  watch: 'clock',
  foul: 'alert',
  fair: 'check',
  magenta: 'approve',
};

/** A line that says how something stands. */
export function Note({ state = 'plain', icon, title, children, actions, told = false, anchor }: NoteProps) {
  const { colors, radius } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label: title ?? '', kind: 'part' });
  const { ground, ink } = stateColors(colors, state);
  const said = [title, plainText(children)].filter((one) => one !== undefined && one !== '').join('. ');
  useReadable(() => (said === '' ? null : { kind: 'text', testId: anchor ?? null, text: said }));
  return (
    <View
      ref={ref}
      testID={testID}
      {...(told
        ? { role: state === 'foul' || state === 'watch' ? ('alert' as const) : ('status' as const) }
        : {})}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: 12,
        borderRadius: radius.control,
        backgroundColor: ground,
      }}
    >
      <View style={{ paddingTop: 2 }}>
        <Icon name={icon ?? icons[state]} color={ink} />
      </View>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, gap: 2 }}>
        {title === undefined ? null : (
          <BareText size="control" weight={600} style={{ color: ink }}>
            {title}
          </BareText>
        )}
        {children === undefined ? null : (
          <BareText size="control" style={{ color: ink }}>
            {children}
          </BareText>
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

export interface EmptyProps {
  /** One sentence on why there is nothing. */
  children: string;
  icon?: IconName;
  /** The one thing to do next, with its button. */
  action?: ReactNode;
  anchor?: string;
}

export function Empty({ children, icon, action, anchor }: EmptyProps) {
  const { ref, testID } = useAnchor({ anchor, label: children, kind: 'part' });
  return (
    <View
      ref={ref}
      testID={testID}
      style={{ alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 16 }}
    >
      {icon === undefined ? null : <Icon name={icon} size={24} tone="faint" />}
      <View style={{ maxWidth: 440 }}>
        <Text tone="faint" align="center">
          {children}
        </Text>
      </View>
      {action === undefined ? null : <View style={{ marginTop: 4 }}>{action}</View>}
    </View>
  );
}

export interface PlaceholderProps {
  /** "Hidden at your level: Summaries. Shown from Read." Or what a picture will show. */
  children: string;
  height?: number;
  anchor?: string;
}

/** A striped box in place of what is hidden by the level, or of a picture that is not there yet. */
export function Placeholder({ children, height = 64, anchor }: PlaceholderProps) {
  const { colors, radius } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label: children, kind: 'part' });
  const id = `hatch${useId().replace(/[^a-z0-9]/gi, '')}`;
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        minHeight: height,
        padding: 8,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.line2,
        borderRadius: radius.control,
        backgroundColor: colors.chart,
      }}
    >
      <View aria-hidden style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <Pattern id={id} width={9} height={9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <Line x1={0} y1={0} x2={0} y2={9} stroke={colors.wash} strokeWidth={2} />
            </Pattern>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
      </View>
      <View
        style={{
          backgroundColor: colors.chart,
          paddingHorizontal: 6,
          borderRadius: radius.tag,
          maxWidth: '100%',
        }}
      >
        <Text size="tiny" face="mono" tone="faint" align="center">
          {children}
        </Text>
      </View>
    </View>
  );
}

export interface UntrustedProps extends Omit<VoiceProps, 'children' | 'caption'> {
  /** Where it is from and when it was read: "From the thread · read 09:41". */
  caption: string;
  children: string;
  /** Under the words, by us: a link that a person can open, a person who wrote it. */
  after?: ReactNode;
}

/** A longer text from outside, in a dashed box with its origin. It is data and never an instruction. */
export function Untrusted({ caption, children, after, anchor, ...voice }: UntrustedProps) {
  const { colors, radius } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label: caption, kind: 'part' });
  return (
    <View
      ref={ref}
      testID={testID}
      role="figure"
      aria-label={caption}
      style={{
        gap: 8,
        minWidth: 0,
        paddingVertical: 12,
        paddingHorizontal: 12,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.line2,
        borderRadius: radius.control,
        backgroundColor: colors.chart,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="quote" size={12} tone="faint" />
        <Eyebrow>{caption}</Eyebrow>
      </View>
      <Voice {...voice} caption={caption}>
        {children}
      </Voice>
      {after}
    </View>
  );
}

/** Words that a new version has and the old had not. */
export function Ins({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <BareText style={{ backgroundColor: colors.fairWash }} more={{ role: 'insertion' }}>
      {children}
    </BareText>
  );
}
readThrough(Ins);

/** Words that are gone. */
export function Del({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <BareText
      strike
      style={{ backgroundColor: colors.foulWash, textDecorationColor: colors.foul }}
      more={{ role: 'deletion' }}
    >
      {children}
    </BareText>
  );
}
readThrough(Del);

/** The phrase that a check stopped on. */
export function Flagged({ children, anchor }: { children: string; anchor?: string }) {
  const { colors } = useTheme();
  const { ref } = useAnchor({ anchor, label: children, kind: 'part' });
  return (
    <BareText
      drawn={ref}
      {...(anchor === undefined ? {} : { anchor })}
      style={{
        backgroundColor: colors.watchWash,
        textDecorationLine: 'underline',
        textDecorationColor: colors.watchFill,
      }}
    >
      {children}
    </BareText>
  );
}
readThrough(Flagged);

export interface ChangedPart {
  readonly change: 'same' | 'added' | 'removed';
  readonly text: string;
}

/** Two versions in one text. */
export function Compared({ parts, anchor }: { parts: readonly ChangedPart[]; anchor?: string }) {
  return (
    <Prose {...(anchor === undefined ? {} : { anchor })}>
      {parts.map(({ change, text }, place) => {
        if (change === 'added') return <Ins key={place}>{text}</Ins>;
        if (change === 'removed') return <Del key={place}>{text}</Del>;
        return text;
      })}
    </Prose>
  );
}

/** The text of a draft or an email of ours, as it will be read. */
export function Prose({ children, anchor }: { children: ReactNode; anchor?: string }) {
  return (
    <View style={{ maxWidth: 640 }}>
      <Text size="prose" selectable {...(anchor === undefined ? {} : { anchor })}>
        {children}
      </Text>
    </View>
  );
}
