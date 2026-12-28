/**
 * A sample, drawn as a sounding (17 section 2): a dot on a ticked line with a band for its range, and the value
 * as "22% 15–30". Never a bare number and never a gauge. When a new sample arrives the dot settles in its new
 * place, and does not move under reduced motion.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { useAnchor, useReadable } from '../anchor/index.ts';
import { BareText } from '../text/Text.tsx';
import { useProgress, useTheme } from '../theme/index.ts';
import { Drawing, useWidth } from './Drawing.tsx';
import { type Tone, tones } from './layers.ts';
import { linearScale } from './scale.ts';
import { line, type Shapes, strokes } from './shapes.ts';

export interface SoundingProps {
  /** From 0 to `most`: a share is 0.22 of 1. */
  value: number;
  /** The range. Left out for a set too small to have one, whose value then reads as a count: "3 of 8". */
  low?: number | undefined;
  high?: number | undefined;
  most?: number;
  /** The value as it reads: "22%" and "15–30". */
  says: string;
  range?: string | undefined;
  /** All of it in a sentence: "MrFix is named in 22% of 1,792 answers, range 15 to 30". */
  label: string;
  /** Ours is magenta, another's is grey, and an agent's figure is blue. */
  tone?: Extract<Tone, 'ours' | 'quiet' | 'agent'>;
  anchor?: string | undefined;
}

const height = 14;

export function soundingShapes(
  {
    value,
    low,
    high,
    most = 1,
    tone = 'ours',
  }: Pick<SoundingProps, 'value' | 'low' | 'high' | 'most' | 'tone'>,
  width: number,
): Shapes {
  const x = linearScale([0, most], [6, width - 6]);
  const { mark, wash } = tones[tone];
  const middle = height / 2;
  const tick = (at: number) => [[x.at(at), middle - 3] as const, [x.at(at), middle + 3] as const] as const;
  return [
    strokes(
      Array.from({ length: 11 }, (_, index) => tick((index / 10) * most)),
      { stroke: 'line2', width: 1 },
    ),
    line(
      [
        [x.at(0), middle],
        [x.at(most), middle],
      ],
      { stroke: 'line2', width: 1 },
    ),
    ...(low === undefined || high === undefined
      ? []
      : ([
          {
            kind: 'rect',
            x: x.at(low),
            y: middle - 3,
            w: Math.max(x.at(high) - x.at(low), 2),
            h: 6,
            fill: wash,
          },
          strokes(
            [low, high].map((at) => [
              [x.at(at), middle - 3],
              [x.at(at), middle + 3],
            ]),
            { stroke: mark, width: 1.5 },
          ),
        ] as const)),
    { kind: 'circle', x: x.at(value), y: middle, r: 6, fill: 'card' },
    { kind: 'circle', x: x.at(value), y: middle, r: 5, fill: mark },
  ];
}

type Drawn = Pick<SoundingProps, 'value' | 'low' | 'high' | 'most' | 'tone'> & { width: number };

function Settling({ from, value, width, ...rest }: Drawn & { from: number }) {
  const { motion } = useTheme();
  const part = useProgress(motion.settle);
  const at = from + (value - from) * part;
  return <Drawing shapes={soundingShapes({ ...rest, value: at }, width)} width={width} height={height} />;
}

export function Sounding({
  value,
  low,
  high,
  most = 1,
  says,
  range,
  label,
  tone = 'ours',
  anchor,
}: SoundingProps) {
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  useReadable(() => ({ kind: 'text', testId: anchor ?? null, text: label }));
  const [width, onLayout] = useWidth(120);
  // Where the dot comes from: the last sample's place, or its own when this is the first.
  const [seen, setSeen] = useState({ from: value, to: value });
  if (seen.to !== value) setSeen({ from: seen.to, to: value });
  return (
    <View
      ref={ref}
      role="img"
      aria-label={label}
      accessible
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 }}
    >
      <View style={{ flex: 1, minWidth: 60, height, overflow: 'hidden' }} onLayout={onLayout}>
        <Settling key={value} from={seen.from} {...{ value, low, high, most, tone, width }} />
      </View>
      <BareText size="small" face="mono" align="end" lines={1} style={{ minWidth: 74, flexShrink: 0 }}>
        {says}
        {range === undefined ? null : (
          <BareText size="tiny" tone="faint">
            {` ${range}`}
          </BareText>
        )}
      </BareText>
    </View>
  );
}
