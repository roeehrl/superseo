/**
 * A drawing as data. Every chart and diagram is worked out as a list of shapes, and one component draws them
 * with react-native-svg. So a drawing is tested without a screen, is mirrored for a language that is written
 * from right to left, and is saved as a picture, all from the same list.
 */
import type { Paint } from './paint.ts';
import type { Face } from './text.ts';

export type Step =
  | readonly ['M' | 'L', number, number]
  | readonly ['C', number, number, number, number, number, number]
  /** Radius, the long way round, clockwise, and the end. */
  | readonly ['A', number, 0 | 1, 0 | 1, number, number]
  | readonly ['Z'];

export interface Look {
  fill?: Paint;
  stroke?: Paint;
  width?: number;
  dash?: readonly number[];
  round?: boolean;
  opacity?: number;
}

export interface Run {
  text: string;
  fill?: Paint;
  face?: Face;
  size?: number;
  strong?: boolean;
  /** The space before it. */
  before?: number;
}

export type Anchor = 'start' | 'middle' | 'end';

export type Shape =
  | (Look & { kind: 'path'; steps: readonly Step[] })
  | (Look & { kind: 'rect'; x: number; y: number; w: number; h: number; r?: number })
  | (Look & { kind: 'circle'; x: number; y: number; r: number })
  | {
      kind: 'text';
      x: number;
      /** The baseline. */
      y: number;
      text: string | readonly Run[];
      size: number;
      face?: Face;
      strong?: boolean;
      fill?: Paint;
      anchor?: Anchor;
      spacing?: number;
      /** The ground behind the words, drawn as an outline, where they cross a line. */
      halo?: Paint;
    }
  | { kind: 'group'; id?: string; opacity?: number; shapes: readonly Shape[] };

export type Shapes = readonly Shape[];
export type Point = readonly [x: number, y: number];

export const line = (points: readonly Point[], look: Look): Shape => ({
  kind: 'path',
  steps: points.map(([x, y], index) => [index === 0 ? 'M' : 'L', x, y]),
  ...look,
});

/** Several separate strokes in one path, for the lines of a grid. */
export const strokes = (pairs: readonly (readonly [Point, Point])[], look: Look): Shape => ({
  kind: 'path',
  steps: pairs.flatMap(([a, b]): Step[] => [
    ['M', a[0], a[1]],
    ['L', b[0], b[1]],
  ]),
  ...look,
});

/** A line that breaks where there is no value. A gap is never bridged and never drawn as zero. */
export function brokenLine(points: readonly (Point | null)[], look: Look): Shape {
  const steps: Step[] = [];
  let open = false;
  for (const point of points) {
    if (point === null) {
      open = false;
      continue;
    }
    steps.push([open ? 'L' : 'M', point[0], point[1]]);
    open = true;
  }
  return { kind: 'path', steps, ...look };
}

/** The room between two lines, in one piece for each run of values. */
export function between(
  pairs: readonly (readonly [x: number, y0: number, y1: number] | null)[],
  look: Look,
): Shape {
  const steps: Step[] = [];
  let run: (readonly [number, number, number])[] = [];
  const close = () => {
    run.forEach(([x, , y1], index) => {
      steps.push([index === 0 ? 'M' : 'L', x, y1]);
    });
    for (const [x, y0] of run.slice().reverse()) steps.push(['L', x, y0]);
    if (run.length > 0) steps.push(['Z']);
    run = [];
  };
  for (const pair of pairs) {
    if (pair === null) close();
    else run.push(pair);
  }
  close();
  return { kind: 'path', steps, ...look };
}

/** The survey mark's small diamond, and a gate on a plan. */
export const diamond = (x: number, y: number, r: number, look: Look): Shape => ({
  kind: 'path',
  steps: [['M', x, y - r], ['L', x + r, y], ['L', x, y + r], ['L', x - r, y], ['Z']],
  ...look,
});

const opposite: Record<Anchor, Anchor> = { start: 'end', middle: 'middle', end: 'start' };

function mirrored(shape: Shape, width: number): Shape {
  const flip = (x: number) => width - x;
  const step = (each: Step): Step => {
    switch (each[0]) {
      case 'C':
        return ['C', flip(each[1]), each[2], flip(each[3]), each[4], flip(each[5]), each[6]];
      case 'A':
        return ['A', each[1], each[2], each[3] === 1 ? 0 : 1, flip(each[4]), each[5]];
      case 'Z':
        return each;
      default:
        return [each[0], flip(each[1]), each[2]];
    }
  };
  switch (shape.kind) {
    case 'path':
      return { ...shape, steps: shape.steps.map(step) };
    case 'rect':
      return { ...shape, x: flip(shape.x + shape.w) };
    case 'circle':
      return { ...shape, x: flip(shape.x) };
    case 'text':
      return { ...shape, x: flip(shape.x), anchor: opposite[shape.anchor ?? 'start'] };
    case 'group':
      return { ...shape, shapes: mirror(shape.shapes, width) };
  }
}

/** The same drawing read from the other side. Words keep their own direction and change only their place. */
export const mirror = (shapes: Shapes, width: number): Shapes =>
  shapes.map((shape) => mirrored(shape, width));

const short = (value: number) => Number(value.toFixed(2)).toString();

/** The steps as the `d` of an SVG path. */
export const pathData = (steps: readonly Step[]): string =>
  steps
    .map((step) => {
      switch (step[0]) {
        case 'Z':
          return 'Z';
        case 'A':
          return `A${short(step[1])} ${short(step[1])} 0 ${step[2]} ${step[3]} ${short(step[4])} ${short(step[5])}`;
        case 'C':
          return `C${step
            .slice(1)
            .map((value) => short(Number(value)))
            .join(' ')}`;
        default:
          return `${step[0]}${short(step[1])} ${short(step[2])}`;
      }
    })
    .join('');
