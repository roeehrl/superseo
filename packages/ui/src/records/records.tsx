/** What a record says of itself: its facts, what happened to it, and how far it is. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useAnchor } from '../anchor/context.tsx';
import { Icon } from '../icons/Icon.tsx';
import { Hidden } from '../text/Hidden.tsx';
import { BareText, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { type State, stateColors } from '../theme/tone.ts';
import { web } from '../web.ts';

export interface Fact {
  readonly key: string;
  readonly term: string;
  /** A string is set as text. */
  readonly value: ReactNode;
  readonly anchor?: string;
}

/** Pairs of a word and what it is. */
export function Facts({ items, termWidth = 128 }: { items: readonly Fact[]; termWidth?: number }) {
  return (
    <View {...web({ role: 'list' })} style={{ gap: 8 }}>
      {items.map(({ key, ...item }) => (
        <FactRow key={key} {...item} termWidth={termWidth} />
      ))}
    </View>
  );
}

function FactRow({ term, value, anchor, termWidth }: Omit<Fact, 'key'> & { termWidth: number }) {
  const { ref, testID } = useAnchor({ anchor, label: term, kind: 'part' });
  return (
    <View
      ref={ref}
      testID={testID}
      role="listitem"
      style={{ flexDirection: 'row', gap: 16, alignItems: 'baseline' }}
    >
      <View style={{ width: termWidth, flexShrink: 0 }}>
        <Text size="control" tone="faint">
          {term}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof value === 'string' ? <Text size="control">{value}</Text> : value}
      </View>
    </View>
  );
}

/** `plain` is a thing that only happened. Any other state says itself in a word, which is printed. */
type Stated =
  | { readonly state?: 'plain'; readonly stateLabel?: undefined }
  | { readonly state: Exclude<State, 'plain'>; readonly stateLabel: string };

export type TimelineItem = Stated & {
  readonly key: string;
  /** Formatted by whoever has the time zone. */
  readonly when: string;
  readonly title: string;
  /** Who did it, or a line more. */
  readonly detail?: ReactNode;
  readonly anchor?: string;
};

/** What happened, one under the other. */
export function Timeline({ label, items }: { label: string; items: readonly TimelineItem[] }) {
  return (
    <View role="list" aria-label={label}>
      {items.map(({ key, ...item }, place) => (
        <TimelineRow key={key} {...item} last={place === items.length - 1} />
      ))}
    </View>
  );
}

function TimelineRow({
  when,
  title,
  detail,
  state = 'plain',
  stateLabel,
  anchor,
  last,
}: Stated & Omit<TimelineItem, 'key' | keyof Stated> & { last: boolean }) {
  const { colors } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label: title, kind: 'part' });
  const { mark, ink } = stateColors(colors, state);
  return (
    <View
      ref={ref}
      testID={testID}
      role="listitem"
      style={{ paddingStart: 24, paddingBottom: last ? 0 : 16 }}
    >
      {last ? null : (
        <View
          aria-hidden
          style={{
            position: 'absolute',
            start: 5,
            top: 14,
            bottom: -4,
            width: 1,
            backgroundColor: colors.line2,
          }}
        />
      )}
      <View
        aria-hidden
        style={{
          position: 'absolute',
          start: 1,
          top: 5,
          width: 9,
          height: 9,
          borderRadius: 5,
          borderWidth: 1.5,
          borderColor: mark,
          backgroundColor: state === 'plain' ? colors.card : mark,
        }}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 }}>
        <Text size="tiny" face="mono" tone="faint">
          {when}
        </Text>
        {stateLabel === undefined ? null : (
          <BareText size="tiny" weight={600} style={{ color: ink }}>
            {stateLabel}
          </BareText>
        )}
      </View>
      <Text>{title}</Text>
      {detail === undefined ? null : typeof detail === 'string' ? (
        <Text size="small" tone="dim">
          {detail}
        </Text>
      ) : (
        detail
      )}
    </View>
  );
}

export interface WayStep {
  readonly key: string;
  readonly label: string;
  /** Under it: a time, a person, what it waits for. */
  readonly note?: string | undefined;
  readonly state: 'done' | 'now' | 'ahead' | 'failed';
  readonly anchor?: string;
}

export interface WayProps {
  label: string;
  steps: readonly WayStep[];
  /** What each state is called, for whoever does not see the points. */
  words: Readonly<Record<WayStep['state'], string>>;
  /** Standing up, also where there is room. */
  tall?: boolean;
}

/** The steps of one thing from its beginning to its end, with the one where it is now. */
export function Way({ label, steps, words, tall = false }: WayProps) {
  const { width } = useTheme();
  const up = tall || width === 'phone';
  return (
    <View
      role="list"
      aria-label={label}
      style={{ flexDirection: up ? 'column' : 'row', alignItems: 'stretch' }}
    >
      {steps.map(({ key, ...step }, place) => (
        <Step key={key} {...step} said={words[step.state]} up={up} last={place === steps.length - 1} />
      ))}
    </View>
  );
}

/** Told apart by its shape and not by its colour alone: a check, a point in a ring, an empty ring and a cross. */
function Point({ state }: Pick<WayStep, 'state'>) {
  const { colors } = useTheme();
  const ground = { done: colors.ink, now: colors.magentaWash, ahead: colors.card, failed: colors.foul }[
    state
  ];
  return (
    <View
      aria-hidden
      style={{
        position: 'absolute',
        start: 0,
        top: 1,
        width: 16,
        height: 16,
        borderRadius: 8,
        borderWidth: state === 'ahead' || state === 'now' ? 1.5 : 0,
        borderColor: state === 'now' ? colors.magenta : colors.line2,
        backgroundColor: ground,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {state === 'done' ? <Icon name="check" size={12} color={colors.paper} /> : null}
      {state === 'failed' ? <Icon name="x" size={12} color={colors.card} /> : null}
      {state === 'now' ? (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.magenta }} />
      ) : null}
    </View>
  );
}

function Step({
  label,
  note,
  state,
  anchor,
  said,
  up,
  last,
}: Omit<WayStep, 'key'> & { said: string; up: boolean; last: boolean }) {
  const { colors } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  const line = state === 'done' ? colors.ink : colors.line2;
  return (
    <View
      ref={ref}
      testID={testID}
      role="listitem"
      {...web({ 'aria-current': state === 'now' ? 'step' : undefined })}
      style={
        up
          ? { paddingStart: 24, paddingBottom: last ? 0 : 16, minWidth: 0 }
          : { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, paddingTop: 24, paddingEnd: 8 }
      }
    >
      {last ? null : (
        <View
          aria-hidden
          style={{
            position: 'absolute',
            backgroundColor: line,
            // From the end of this point to the beginning of the next one.
            ...(up ? { start: 8, top: 20, bottom: 2, width: 1 } : { start: 20, end: 4, top: 9, height: 1 }),
          }}
        />
      )}
      <Point state={state} />
      <BareText
        size="control"
        weight={state === 'now' ? 600 : 500}
        tone={state === 'ahead' ? 'dim' : state === 'failed' ? 'foul' : 'ink'}
      >
        {label}
      </BareText>
      <Hidden>{said}</Hidden>
      {note === undefined ? null : (
        <Text size="small" tone="dim">
          {note}
        </Text>
      )}
    </View>
  );
}

export interface HBarProps {
  label: string;
  /** From 0 to 1. */
  share: number;
  /** The figure, formatted. */
  value: string;
  state?: State;
  anchor?: string;
}

/** A word, a bar and a figure. */
export function HBar({ label, share, value, state, anchor }: HBarProps) {
  const { colors } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  return (
    <View
      ref={ref}
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}
    >
      <View style={{ width: '34%', maxWidth: 180, minWidth: 90 }}>
        <Text size="control">{label}</Text>
      </View>
      <View
        aria-hidden
        style={{ flex: 1, height: 8, borderRadius: 2, backgroundColor: colors.wash, overflow: 'hidden' }}
      >
        <View
          style={{
            width: `${100 * clamp(share)}%`,
            height: '100%',
            backgroundColor: state === undefined ? colors.ink : stateColors(colors, state).mark,
          }}
        />
      </View>
      <Text size="small" face="mono" align="end">
        {value}
      </Text>
    </View>
  );
}

const clamp = (share: number) => Math.max(0, Math.min(1, share));

export interface ProgressProps {
  label: string;
  /** From 0 to 1. */
  share: number;
  /** "3 of 12" */
  value: string;
  state?: State;
}

/** How far something is. The figure stands beside it wherever it is drawn. */
export function Progress({ label, share, value, state }: ProgressProps) {
  const { colors } = useTheme();
  const part = Math.round(100 * clamp(share));
  return (
    <View
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={part}
      aria-valuetext={value}
      style={{
        height: 6,
        borderRadius: 3,
        backgroundColor: colors.wash2,
        overflow: 'hidden',
        alignSelf: 'stretch',
      }}
    >
      <View
        style={{
          width: `${part}%`,
          height: '100%',
          backgroundColor: state === undefined ? colors.ink : stateColors(colors, state).mark,
        }}
      />
    </View>
  );
}
