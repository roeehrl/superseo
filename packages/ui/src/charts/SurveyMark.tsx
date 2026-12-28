/**
 * The survey mark (17 section 2): a small diamond, then the source and the last day covered, under every number.
 * A gap is shown as a gap, with its reason. Nothing is estimated silently.
 */
import { View } from 'react-native';
import { useAnchor, useReadable } from '../anchor/index.ts';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { Link } from '../text/Link.tsx';
import { BareText, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/index.ts';
import { touchTarget } from '../tokens/index.ts';
import { Drawing } from './Drawing.tsx';
import { diamond } from './shapes.ts';

export interface Survey {
  /** Where the number comes from, and the last day it covers: "Search Console", "to 9 Jan". */
  source: string;
  date?: string | undefined;
}

export interface SurveyMarkProps extends PressProps {
  from: readonly Survey[];
  /** What the mark says beside the source, such as "sample of 56 prompts". */
  note?: string | undefined;
  /** What a press opens, for whoever does not see it: "Open where this number comes from". */
  opens?: string | undefined;
}

const joined = (parts: readonly (string | undefined)[]) =>
  parts.filter((part) => part !== undefined && part !== '').join(' · ');

export const surveyText = (from: readonly Survey[], note?: string): string =>
  joined([...from.map(({ source, date }) => joined([source, date])), note]);

const row = { flexDirection: 'row', alignItems: 'flex-start', gap: 6, minWidth: 0 } as const;

function Mark({ words, lit = false }: { words: string; lit?: boolean }) {
  return (
    <>
      <View style={{ paddingTop: 4 }}>
        <Drawing width={8} height={8} shapes={[diamond(4, 4, 3.2, { stroke: 'ink3', width: 1 })]} />
      </View>
      <BareText
        size="tiny"
        face="mono"
        tone={lit ? 'ink' : 'faint'}
        style={{ textDecorationLine: lit ? 'underline' : 'none' }}
      >
        {words}
      </BareText>
    </>
  );
}

function Still({ words, anchor }: { words: string; anchor: string | undefined }) {
  const { ref, testID } = useAnchor({ anchor, label: words, kind: 'part' });
  return (
    <View ref={ref} testID={testID} style={row}>
      <Mark words={words} />
    </View>
  );
}

/** With an address or an act it opens where the number comes from. */
export function SurveyMark({ from, note, opens, ...press }: SurveyMarkProps) {
  const { width } = useTheme();
  const words = surveyText(from, note);
  useReadable(() => ({ kind: 'text', testId: press.anchor ?? null, text: words }));
  if (press.href === undefined && press.onPress === undefined)
    return <Still words={words} anchor={press.anchor} />;
  return (
    <BarePress
      {...press}
      label={joined([words, opens])}
      style={() => [
        row,
        // The words stand in the middle of what a finger hits, which reaches into the space around them.
        width === 'phone'
          ? { alignItems: 'center', minHeight: touchTarget, minWidth: touchTarget, marginVertical: -12 }
          : { minHeight: 24 },
      ]}
    >
      {({ hovered, pressed }) => <Mark words={words} lit={hovered || pressed} />}
    </BarePress>
  );
}

export interface GapProps {
  /** What is missing: "Not connected", "Not reported", "Not in yet", "under 5". */
  says: string;
  why?: string | undefined;
  /** What closes it, where a person can: a link to `Connections`. */
  close?: (Omit<PressProps, 'disabled'> & { label: string }) | undefined;
  anchor?: string | undefined;
}

/** In the place of a number that is not there. Never a zero and never an estimate. */
export function Gap({ says, why, close, anchor }: GapProps) {
  const { colors, radius } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label: joined([says, why]), kind: 'part' });
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        alignSelf: 'flex-start',
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.line2,
        borderRadius: radius.control,
        paddingVertical: 8,
        paddingHorizontal: 12,
        gap: 2,
      }}
    >
      <Text size="control" weight={600} tone="dim">
        {says}
      </Text>
      {why === undefined ? null : (
        <Text size="small" tone="faint">
          {why}
        </Text>
      )}
      {close === undefined ? null : (
        <Link {...close} size="small">
          {close.label}
        </Link>
      )}
    </View>
  );
}
