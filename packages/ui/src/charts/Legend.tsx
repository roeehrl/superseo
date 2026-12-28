/** The legend, beside every chart. Each entry shows the line or mark as it is drawn. */
import { View } from 'react-native';
import { BareText } from '../text/Text.tsx';
import { Drawing } from './Drawing.tsx';
import { type Tone, tones } from './layers.ts';
import { diamond, line, type Shapes } from './shapes.ts';

export type LegendMark =
  | 'line'
  | 'dashed'
  | 'dotted'
  | 'band'
  | 'dashed-band'
  | 'bar'
  | 'open-bar'
  | 'dot'
  | 'ring'
  | 'diamond'
  | 'square';

export interface LegendEntry {
  label: string;
  tone: Tone;
  mark?: LegendMark;
}

function sample(mark: LegendMark, tone: Tone): Shapes {
  const { mark: colour, wash } = tones[tone];
  const across = (dash?: readonly number[]) =>
    line(
      [
        [0, 6],
        [16, 6],
      ],
      { stroke: colour, width: 2, ...(dash ? { dash } : {}) },
    );
  switch (mark) {
    case 'line':
      return [across()];
    case 'dashed':
      return [across([4, 3])];
    case 'dotted':
      return [across([2, 2])];
    case 'band':
      return [{ kind: 'rect', x: 0, y: 1, w: 16, h: 10, fill: wash }, across()];
    case 'dashed-band':
      return [{ kind: 'rect', x: 0, y: 1, w: 16, h: 10, fill: wash }, across([4, 3])];
    case 'open-bar':
      return [
        {
          kind: 'rect',
          x: 3,
          y: 1,
          w: 10,
          h: 10,
          r: 1,
          fill: 'card',
          stroke: colour,
          width: 1,
          dash: [3, 2],
        },
      ];
    case 'bar':
      return [{ kind: 'rect', x: 3, y: 1, w: 10, h: 10, r: 1, fill: colour }];
    case 'dot':
      return [{ kind: 'circle', x: 8, y: 6, r: 4, fill: colour }];
    case 'ring':
      return [{ kind: 'circle', x: 8, y: 6, r: 3.5, fill: 'card', stroke: colour, width: 2 }];
    case 'diamond':
      return [diamond(8, 6, 4.5, { fill: colour })];
    case 'square':
      return [{ kind: 'rect', x: 4, y: 2, w: 8, h: 8, fill: colour }];
  }
}

export function Legend({ entries }: { entries: readonly LegendEntry[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 }}>
      {entries.map(({ label, tone, mark = 'line' }) => (
        <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Drawing width={16} height={12} shapes={sample(mark, tone)} />
          <BareText size="small" tone="dim">
            {label}
          </BareText>
        </View>
      ))}
    </View>
  );
}
