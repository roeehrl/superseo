/** What a plot is made of. A layer is given the frame, with its two scales, and answers its shapes. */
import type { Paint } from './paint.ts';
import { clamp, type Scale } from './scale.ts';
import { between, brokenLine, line, type Point, type Shape, type Shapes, strokes } from './shapes.ts';
import { fitText, textWidth, wrapText } from './text.ts';

export interface Frame {
  x: Scale;
  y: Scale;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export type Layer = (frame: Frame) => Shapes;

/**
 * Who a series is about, which decides its colour (17 section 7). One series of a chart is `ours`. The others are
 * ink or grey, dashed where two would be confused. An agent's work is `agent`.
 */
export type Tone = 'ours' | 'ink' | 'quiet' | 'mute' | 'agent' | 'fair' | 'watch' | 'foul';

export const tones: Readonly<Record<Tone, { mark: Paint; wash: Paint; text: Paint }>> = {
  ours: { mark: 'magenta', wash: 'magentaWash', text: 'magentaInk' },
  ink: { mark: 'ink', wash: 'wash2', text: 'ink' },
  quiet: { mark: 'ink3', wash: 'wash2', text: 'ink3' },
  mute: { mark: 'line2', wash: 'wash', text: 'ink3' },
  agent: { mark: 'sea', wash: 'seaWash', text: 'seaInk' },
  fair: { mark: 'fair', wash: 'fairWash', text: 'fair' },
  watch: { mark: 'watchFill', wash: 'watchWash', text: 'watch' },
  foul: { mark: 'foul', wash: 'foulWash', text: 'foul' },
};

export const labelSize = 11;
export const labelWidth = (text: string, size = labelSize) => textWidth(text, { size, face: 'mono' });

/** A small label in the mono face, as every axis has. */
export const label = (
  text: string,
  x: number,
  y: number,
  more: Partial<Extract<Shape, { kind: 'text' }>> = {},
): Shape => ({ kind: 'text', text, x, y, size: labelSize, face: 'mono', fill: 'ink3', ...more });

export interface Tick {
  at: number;
  label: string;
}

/** The lines of the grid with their values at the start. The line of zero is the axis. */
export const grid =
  (ticks: readonly Tick[]): Layer =>
  ({ y, left, right, bottom }) => [
    strokes(
      ticks
        .filter(({ at }) => y.at(at) < bottom - 0.5)
        .map(({ at }) => [
          [left, y.at(at)],
          [right, y.at(at)],
        ]),
      { stroke: 'line', width: 1 },
    ),
    line(
      [
        [left, bottom],
        [right, bottom],
      ],
      { stroke: 'line2', width: 1 },
    ),
    ...ticks.map(({ at, label: text }) => label(text, left - 8, y.at(at) + 4, { anchor: 'end' })),
  ];

/** The labels under the axis. One near an edge leans inwards, so that it is not cut. */
export const axis =
  (ticks: readonly Tick[], options: { title?: string | undefined; stubs?: boolean } = {}): Layer =>
  ({ x, left, right, bottom }) => [
    ...(options.stubs
      ? [
          strokes(
            ticks.map(({ at }) => [
              [x.at(at), bottom],
              [x.at(at), bottom + 5],
            ]),
            { stroke: 'line2', width: 1 },
          ),
        ]
      : []),
    ...ticks.map(({ at, label: text }) => {
      const half = labelWidth(text) / 2;
      const place = clamp(x.at(at), half, Math.max(right - half + 4, half));
      return label(text, place, bottom + 18, { anchor: 'middle' });
    }),
    ...(options.title ? [label(options.title, (left + right) / 2, bottom + 36, { anchor: 'middle' })] : []),
  ];

export interface Value {
  x: number;
  /** Null is a gap: not connected, not reported, or not in yet. It is never drawn as zero. */
  y: number | null;
  low?: number;
  high?: number;
  /** A value that is still being revised, or too small to read. It is drawn hollow. */
  hollow?: boolean;
}

const place = ({ x, y }: Frame, value: Value): Point | null =>
  value.y === null ? null : [x.at(value.x), y.at(value.y)];

export const lineOf =
  (
    values: readonly Value[],
    tone: Tone,
    options: { dashed?: boolean | undefined; thin?: boolean | undefined } = {},
  ): Layer =>
  (frame) => [
    brokenLine(
      values.map((value) => place(frame, value)),
      {
        stroke: tones[tone].mark,
        width: options.thin ? 1.25 : 1.75,
        round: true,
        ...(options.dashed ? { dash: [4, 4] } : {}),
      },
    ),
  ];

/** The band of a sample: how sure we are, from the low end to the high end. */
export const rangeOf =
  (values: readonly Value[], tone: Tone): Layer =>
  ({ x, y }) => [
    between(
      values.map((value) =>
        value.y === null || value.low === undefined || value.high === undefined
          ? null
          : [x.at(value.x), y.at(value.low), y.at(value.high)],
      ),
      { fill: tones[tone].wash },
    ),
  ];

export const areaOf =
  (values: readonly Value[], tone: Tone): Layer =>
  ({ x, y, bottom }) => [
    between(
      values.map((value) => (value.y === null ? null : [x.at(value.x), bottom, y.at(value.y)])),
      { fill: tones[tone].wash },
    ),
  ];

export const pointsOf =
  (
    values: readonly Value[],
    tone: Tone,
    options: { only?: 'last' | 'hollow' | undefined; r?: number } = {},
  ): Layer =>
  (frame) => {
    const known = values.filter(({ y }) => y !== null);
    const last = known.at(-1);
    return known.flatMap((value) => {
      const at = place(frame, value);
      // One that is not final is always seen to be so.
      const left =
        options.only !== undefined && !value.hollow && (options.only === 'hollow' || value !== last);
      if (at === null || left) return [];
      // A ring is a value that is still being revised. The last value is larger, because it is the news.
      return [
        {
          kind: 'circle',
          x: at[0],
          y: at[1],
          r: (options.r ?? 2.5) + (value === last ? 1.5 : 0),
          fill: value.hollow ? 'card' : tones[tone].mark,
          stroke: tones[tone].mark,
          width: 1.75,
        },
      ] satisfies Shapes;
    });
  };

export interface Stack {
  tone: Tone;
  values: readonly Value[];
}

/** Bars from zero, one on the other where there are several series. A thin line of the ground keeps them apart. */
export const barsOf =
  (stacks: readonly Stack[], width: number): Layer =>
  ({ x, y, bottom }) => {
    const reached = new Map<number, number>();
    return stacks.flatMap(({ tone, values }) =>
      values.flatMap((value): Shapes => {
        if (value.y === null || value.y <= 0) return [];
        const from = reached.get(value.x) ?? 0;
        reached.set(value.x, from + value.y);
        const top = y.at(from + value.y);
        const foot = from === 0 ? bottom : y.at(from) - 1;
        return [
          {
            kind: 'rect',
            x: x.at(value.x) - width / 2,
            y: top,
            w: width,
            h: Math.max(foot - top, 1),
            fill: value.hollow ? 'card' : tones[tone].mark,
            ...(value.hollow ? { stroke: tones[tone].mark, width: 1, dash: [3, 2] } : {}),
          },
        ];
      }),
    );
  };

export interface Rule {
  at: number;
  label: string;
  tone?: Tone;
}

/** A line that a value is read against, such as a cap or a budget. */
export const rulesOf =
  (rules: readonly Rule[]): Layer =>
  ({ y, left, right }) =>
    rules.flatMap(({ at, label: text, tone = 'quiet' }) => {
      const py = y.at(at);
      const labelY = py < 16 ? py + 13 : py - 6;
      return [
        line(
          [
            [left, py],
            [right, py],
          ],
          { stroke: tones[tone].mark, width: 1, dash: [5, 4] },
        ),
        label(fitText(text, right - left, { size: labelSize, face: 'mono' }), right, labelY, {
          anchor: 'end',
          fill: tones[tone].text,
          halo: 'card',
        }),
      ];
    });

export interface Mark {
  id: string;
  at: number;
  label: string;
  tone?: Tone;
}

interface Placed {
  mark: Mark;
  x: number;
  row: number;
  anchor: 'start' | 'end';
  text: string;
}

export const markRow = 15;

/** Gives each mark's words a row of their own where two would touch, and turns them inwards at the end. */
export function placeMarks(marks: readonly Mark[], x: Scale, left: number, right: number): Placed[] {
  const rows: [number, number][][] = [];
  return marks
    .toSorted((a, b) => a.at - b.at)
    .map((mark) => {
      const at = x.at(mark.at);
      const wide = labelWidth(mark.label);
      const anchor = at + 6 + wide <= right || at - left < right - at ? 'start' : 'end';
      const room = anchor === 'start' ? right - at - 6 : at - left - 6;
      const text = fitText(mark.label, room, { size: labelSize, face: 'mono' });
      const own = labelWidth(text);
      const span: [number, number] = anchor === 'start' ? [at, at + 6 + own] : [at - 6 - own, at];
      let row = rows.findIndex((taken) =>
        taken.every(([from, to]) => span[1] + 8 < from || span[0] - 8 > to),
      );
      if (row < 0) row = rows.push([]) - 1;
      rows[row]?.push(span);
      return { mark, x: at, row, anchor, text };
    });
}

/** What went out, on the axis of time, so that cause can be read against effect (17 section 7). */
export const marksOf =
  (placed: readonly Placed[]): Layer =>
  ({ top, bottom }) => {
    const rows = Math.max(0, ...placed.map(({ row }) => row + 1));
    return placed.map(({ mark, x, row, anchor, text }): Shape => {
      const y = top - (rows - row) * markRow + 4;
      return {
        kind: 'group',
        id: `mark-${mark.id}`,
        shapes: [
          line(
            [
              [x, bottom],
              [x, y - 4],
            ],
            { stroke: mark.tone ? tones[mark.tone].mark : 'ink3', width: 1, dash: [2, 3] },
          ),
          label(text, anchor === 'start' ? x + 6 : x - 6, y, {
            anchor,
            fill: mark.tone ? tones[mark.tone].text : 'ink2',
          }),
        ],
      };
    });
  };

export interface Span {
  from: number;
  to: number;
  label?: string;
  /** `gap` is a time with no data, `aside` one to be read with care, such as holidays. */
  kind: 'gap' | 'aside' | 'good';
}

export const spansOf =
  (spans: readonly Span[]): Layer =>
  ({ x, left, right, top, bottom }) =>
    spans.flatMap((span): Shapes => {
      const from = clamp(x.at(span.from), left, right);
      const to = clamp(x.at(span.to), left, right);
      if (to <= from) return [];
      const wrapped = span.label
        ? wrapText(span.label, Math.max(to - from - 4, 30), { size: labelSize, face: 'mono' }, 3)
        : [];
      // A word that would be cut says nothing. It is in the table.
      const lines = wrapped.some((text) => text.endsWith('…')) ? [] : wrapped;
      const fill = { gap: 'wash', aside: 'land', good: 'shallows' } as const;
      return [
        { kind: 'rect', x: from, y: top, w: to - from, h: bottom - top, fill: fill[span.kind], opacity: 0.7 },
        ...(span.kind === 'gap'
          ? [
              line(
                [
                  [from, top],
                  [from, bottom],
                ],
                { stroke: 'line2', width: 1, dash: [2, 4] },
              ),
            ]
          : []),
        ...lines.map((text, index) =>
          label(
            text,
            (from + to) / 2,
            (span.kind === 'gap' ? bottom - 12 * lines.length : top + 8) + index * 12 + 3,
            {
              anchor: 'middle',
            },
          ),
        ),
      ];
    });

export interface Note {
  x: number;
  y: number;
  text: string;
  detail?: string;
}

/** Words at one point of a line: "448 · the week's answer round starts". */
export const notesOf =
  (notes: readonly Note[]): Layer =>
  ({ x, y, left, right }) =>
    notes.flatMap(({ x: at, y: value, text, detail }): Shapes => {
      const px = x.at(at);
      const py = y.at(value);
      const start = px < (left + right) / 2;
      const room = start ? right - px - 8 : px - left - 8;
      const style = { size: labelSize, face: 'mono' } as const;
      const anchor = start ? 'start' : 'end';
      const tx = start ? px + 8 : px - 8;
      return [
        { kind: 'circle', x: px, y: py, r: 3.5, fill: 'card', stroke: 'ink', width: 1.75 },
        label(fitText(text, room, style), tx, py - 3, { anchor, fill: 'ink', halo: 'card' }),
        ...(detail ? [label(fitText(detail, room, style), tx, py + 11, { anchor, halo: 'card' })] : []),
      ];
    });
