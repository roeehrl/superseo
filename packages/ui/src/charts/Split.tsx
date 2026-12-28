/** A split as bars (17 section 7): one row for each part, with its name, its bar and its value. Never a pie. */
import { View } from 'react-native';
import { useAnchor } from '../anchor/index.ts';
import { Text } from '../text/Text.tsx';
import { Drawing, useWidth } from './Drawing.tsx';
import { type Tone, tones } from './layers.ts';
import type { Shapes } from './shapes.ts';

export interface Part {
  id: string;
  label: string;
  value: number;
  /** The value as it reads: "$1.84", "44%". */
  says: string;
  tone?: Tone;
}

export interface SplitProps {
  /** What the bars show, in a sentence. */
  label: string;
  parts: readonly Part[];
  /** The value of a full bar. Left out, it is the largest part. */
  most?: number;
  /** Where the names of the parts begin to wrap. */
  nameWidth?: number;
  anchor?: string | undefined;
}

const height = 8;

export const barShapes = (value: number, most: number, tone: Tone, width: number): Shapes => {
  const share = most > 0 ? Math.min(Math.max(value, 0) / most, 1) : 0;
  return [
    { kind: 'rect', x: 0, y: 0, w: width, h: height, r: 2, fill: 'wash' },
    // A part that is there is seen, however small.
    ...(share > 0
      ? [
          {
            kind: 'rect',
            x: 0,
            y: 0,
            w: Math.max(width * share, 2),
            h: height,
            r: 2,
            fill: tones[tone].mark,
          } as const,
        ]
      : []),
  ];
};

function Bar({ value, most, tone }: { value: number; most: number; tone: Tone }) {
  const [width, onLayout] = useWidth(200);
  return (
    <View style={{ flex: 1, minWidth: 40, height, overflow: 'hidden' }} onLayout={onLayout}>
      <Drawing shapes={barShapes(value, most, tone, width)} width={width} height={height} />
    </View>
  );
}

/** It is a list of its values already, so it needs no table beside it. */
export function Split({ label, parts, most, nameWidth = 150, anchor }: SplitProps) {
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  const full = most ?? Math.max(0, ...parts.map(({ value }) => value));
  return (
    <View ref={ref} role="list" aria-label={label} testID={testID}>
      {parts.map(({ id, label: name, value, says, tone = 'ink' }) => (
        <View
          key={id}
          role="listitem"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}
        >
          <View style={{ width: nameWidth }}>
            <Text size="control">{name}</Text>
          </View>
          <Bar value={value} most={full} tone={tone} />
          <Text size="small" face="mono" align="end">
            {says}
          </Text>
        </View>
      ))}
    </View>
  );
}

export interface DotsProps {
  /** "23 stars: 17 a week ago and 6 new". */
  label: string;
  /** How many of each, from the start. */
  parts: readonly { count: number; tone: Tone }[];
}

/** A small count, one dot each, so that nobody reads a rate into it (15 section 11). */
export function Dots({ label, parts }: DotsProps) {
  const [width, onLayout] = useWidth(330);
  const each = 14;
  const across = Math.max(1, Math.floor(width / each));
  const dots = parts.flatMap(({ count, tone }) =>
    Array.from({ length: Math.max(0, Math.floor(count)) }, () => tone),
  );
  const shapes: Shapes = dots.map((tone, index) => ({
    kind: 'circle',
    x: (index % across) * each + 6,
    y: Math.floor(index / across) * each + 7,
    r: 4.5,
    fill: tones[tone].mark,
  }));
  return (
    <View onLayout={onLayout}>
      <Drawing
        shapes={shapes}
        width={width}
        height={Math.max(1, Math.ceil(dots.length / across)) * each}
        label={label}
      />
    </View>
  );
}
