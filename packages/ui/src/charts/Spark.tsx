/** A small trend beside a number. It has no axis, so it never stands alone: the number is there in words. */
import { Drawing } from './Drawing.tsx';
import { type Tone, tones } from './layers.ts';
import { linearScale } from './scale.ts';
import { brokenLine, type Point, type Shapes } from './shapes.ts';

export interface SparkProps {
  /** Null is a gap, and breaks the line. */
  values: readonly (number | null)[];
  /** The colour of its last point. The line is ink. */
  tone?: Tone;
  /** Only where the number beside it does not already say how it moved. */
  label?: string | undefined;
  width?: number;
  height?: number;
}

export function sparkShapes(
  values: readonly (number | null)[],
  tone: Tone,
  width: number,
  height: number,
): Shapes {
  const known = values.filter((value) => value !== null);
  if (known.length === 0) return [];
  const x = linearScale([0, Math.max(values.length - 1, 1)], [2, width - 4]);
  const y = linearScale([Math.min(...known), Math.max(...known)], [height - 4, 4]);
  const points = values.map((value, index): Point | null =>
    value === null ? null : [x.at(index), y.at(value)],
  );
  const last = points.findLast((point) => point !== null);
  const strokeWidth = values.length > 16 ? 1.1 : 1.35;
  return [
    brokenLine(points, { stroke: 'ink2', width: strokeWidth, round: true }),
    ...(last ? [{ kind: 'circle', x: last[0], y: last[1], r: 2, fill: tones[tone].mark } as const] : []),
  ];
}

export function Spark({ values, tone = 'ours', label, width = 80, height = 22 }: SparkProps) {
  return (
    <Drawing shapes={sparkShapes(values, tone, width, height)} width={width} height={height} label={label} />
  );
}
