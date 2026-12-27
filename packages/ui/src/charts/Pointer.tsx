/** The values under the pointer, or under a finger. The table of a chart holds them all, so nothing depends on this. */
import { useState } from 'react';
import { View } from 'react-native';
import { useDirection } from '../theme/index.ts';
import { Drawing } from './Drawing.tsx';
import { type Frame, labelWidth, type Tone, tones, type Value } from './layers.ts';
import { clamp } from './scale.ts';
import { line, type Shapes } from './shapes.ts';

export interface PointerProps {
  frame: Pick<Frame, 'x' | 'top' | 'bottom' | 'right'>;
  width: number;
  height: number;
  /** The values of the axis that can be pointed at. The nearest one is read. */
  places: readonly number[];
  series: readonly { readonly label: string; readonly tone: Tone; readonly values: readonly Value[] }[];
  format: { x(value: number): string; y(value: number): string; gap: string };
}

/** The values at one place, in a box beside a line. */
function reading({ series, format, frame }: PointerProps, at: number): Shapes {
  const px = frame.x.at(at);
  const rows = series.map(({ label, tone, values }) => {
    const value = values.find((each) => each.x === at);
    return { label, tone, said: value?.y == null ? format.gap : format.y(value.y) };
  });
  const title = format.x(at);
  const w =
    Math.max(labelWidth(title), ...rows.map(({ label, said }) => labelWidth(`${label}  ${said}`) + 12)) + 20;
  const h = 26 + rows.length * 16;
  const left = clamp(px + 10 + w <= frame.right ? px + 10 : px - 10 - w, 0, Math.max(frame.right - w, 0));
  const top = frame.top + 4;
  const mono = { kind: 'text', size: 11, face: 'mono' } as const;
  return [
    line(
      [
        [px, frame.bottom],
        [px, frame.top],
      ],
      { stroke: 'ink3', width: 1 },
    ),
    { kind: 'rect', x: left, y: top, w, h, r: 6, fill: 'card', stroke: 'line2', width: 1 },
    { ...mono, x: left + 10, y: top + 17, text: title, fill: 'ink3' },
    ...rows.flatMap(({ label, tone, said }, index): Shapes => {
      const row = top + 33 + index * 16;
      return [
        { kind: 'circle', x: left + 13, y: row - 4, r: 3, fill: tones[tone].mark },
        { ...mono, x: left + 22, y: row, text: label, fill: 'ink2' },
        { ...mono, x: left + w - 10, y: row, text: said, fill: 'ink', anchor: 'end', strong: true },
      ];
    }),
  ];
}

/** Laid over a drawing of the same size. */
export function Pointer(props: PointerProps) {
  const { frame, width, height, places } = props;
  const direction = useDirection();
  const [pointed, setPointed] = useState<number>();
  const point = (pixels: number) => {
    const place = frame.x.back(direction === 'rtl' ? width - pixels : pixels);
    if (places.length === 0) return;
    setPointed(places.reduce((best, at) => (Math.abs(at - place) < Math.abs(best - place) ? at : best)));
  };
  const leave = () => setPointed(undefined);
  return (
    <View
      aria-hidden
      testID="chart-pointer"
      style={{ position: 'absolute', start: 0, top: 0, width, height }}
      onPointerMove={({ nativeEvent }) => point(nativeEvent.offsetX)}
      onPointerLeave={leave}
      onStartShouldSetResponder={() => true}
      onResponderGrant={({ nativeEvent }) => point(nativeEvent.locationX)}
      onResponderMove={({ nativeEvent }) => point(nativeEvent.locationX)}
      onResponderRelease={leave}
      onResponderTerminate={leave}
    >
      {pointed === undefined ? null : (
        <Drawing shapes={reading(props, pointed)} width={width} height={height} />
      )}
    </View>
  );
}
