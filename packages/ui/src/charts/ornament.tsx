/** The graticule and the contours: with the rose, the only ornament there is (17 section 2). */
import { type ReactNode, useState } from 'react';
import { type LayoutChangeEvent, type StyleProp, View, type ViewStyle } from 'react-native';
import { Drawing, useWidth } from './Drawing.tsx';
import { usePainter } from './paint.ts';
import { type Shapes, strokes } from './shapes.ts';

const small = 8;
const large = 80;
const rule = 9;

export function graticuleShapes(width: number, inset: number): Shapes {
  const from = (step: number, top: number) =>
    Array.from({ length: Math.max(0, Math.ceil((width - inset) / step)) }, (_, index) => {
      const x = inset + index * step + 0.5;
      return [[x, top] as const, [x, rule] as const] as const;
    });
  return [
    strokes(from(small, rule - 3), { stroke: 'line2', width: 1 }),
    strokes(from(large, rule - 7), { stroke: 'ink3', width: 1 }),
  ];
}

/** A ticked rule under the top bar. `inset` is where the page's content begins. */
export function Graticule({ inset = 24 }: { inset?: number }) {
  const { paint } = usePainter();
  const [width, onLayout] = useWidth(1200);
  return (
    <View
      aria-hidden
      testID="graticule"
      onLayout={onLayout}
      style={{
        height: rule + 1,
        overflow: 'hidden',
        backgroundColor: paint('chart'),
        borderBottomWidth: 1,
        borderColor: paint('line'),
      }}
    >
      <Drawing shapes={graticuleShapes(width, inset)} width={width} height={rule} />
    </View>
  );
}

const ring = 32;

/** Rings around a point over the end of the block, each fainter than the one inside it, until none is left. */
export function contourShapes(width: number, height: number): Shapes {
  const x = width * 0.96;
  const y = height * -0.4;
  const reach = width * 0.66;
  const rings: Shapes[number][] = [];
  for (let r = ring; r < reach + height * 0.4; r += ring) {
    // No ring of which nothing would be seen: the first ones may lie wholly over the block.
    const opacity = Math.min(1, 1.15 * (1 - r / (reach + height * 0.4)));
    if (r > -y)
      rings.push({ kind: 'circle', x, y, r, stroke: 'line', width: 1, opacity: Number(opacity.toFixed(2)) });
  }
  return rings;
}

/** Contour rings behind one hero block. A screen has one at most. */
export function Contours({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { paint } = usePainter();
  const [{ width, height }, setSize] = useState({ width: 720, height: 160 });
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    if (layout.width > 0) setSize({ width: Math.floor(layout.width), height: Math.ceil(layout.height) });
  };
  return (
    <View style={[{ backgroundColor: paint('card'), overflow: 'hidden' }, style]}>
      <View
        aria-hidden
        testID="contours"
        onLayout={measure}
        style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }}
      >
        <Drawing shapes={contourShapes(width, height)} width={width} height={height} />
      </View>
      {children}
    </View>
  );
}
