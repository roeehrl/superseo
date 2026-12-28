/**
 * Lanes over one axis of time: a week of standing approvals, the gates of a plan, a recording, a day of the
 * runner. Each lane is a line or bars, with what happened on it.
 */
import { useMemo } from 'react';
import { View } from 'react-native';
import { Text } from '../text/Text.tsx';
import { DataTable } from './DataTable.tsx';
import { Drawing, Framed, useWidth } from './Drawing.tsx';
import { Legend, type LegendEntry } from './Legend.tsx';
import { label, labelWidth, type Rule, type Tick, type Tone, tones } from './layers.ts';
import type { Paint } from './paint.ts';
import { SurveyMark, type SurveyMarkProps } from './SurveyMark.tsx';
import { clamp, linearScale, spacedOut } from './scale.ts';
import { diamond, line, type Shape, type Shapes, strokes } from './shapes.ts';
import { fitText } from './text.ts';

export interface LanePiece {
  from: number;
  to: number;
  tone: Tone;
  /** `bar` is work, `open` is time that is waited, `thin` and `dashed` are a line. */
  kind: 'bar' | 'open' | 'thin' | 'dashed';
  /** In words, for the table: "Dana's part, 13 to 19 Jan". */
  label: string;
}

export interface LaneEvent {
  id: string;
  at: number;
  tone: Tone;
  /** A dot went out or happened, a ring is held or by hand, a diamond is a gate or a decision, a square a stop. */
  kind: 'dot' | 'ring' | 'diamond' | 'square' | 'tick';
  label: string;
  /** Written beside it, and not only in the table. */
  shown?: boolean;
}

export interface Lane {
  id: string;
  name: string;
  detail?: string;
  /** The product's place, for its colour. */
  product?: number;
  pieces?: readonly LanePiece[];
  events?: readonly LaneEvent[];
}

export interface LanesProps {
  /** What the lanes show, in a sentence. */
  label: string;
  from: number;
  to: number;
  ticks: readonly Tick[];
  lanes: readonly Lane[];
  /** Times set apart, such as a weekend. */
  shade?: readonly { from: number; to: number }[];
  /** A line across all lanes: now, or a day that everything is read against. */
  rules?: readonly Rule[];
  legend?: readonly LegendEntry[];
  words: { lane: string; what: string };
  survey: SurveyMarkProps;
  /**
   * `words` puts the sentence in the place of the drawing, as a screen does that is not drawn for a phone
   * (18a section 5), and `table` the values.
   */
  form?: 'drawing' | 'words' | 'table';
  anchor?: string | undefined;
}

const laneHeight = 38;
const head = 22;

function eventShape({ kind, tone, id }: LaneEvent, x: number, y: number): Shape {
  const { mark } = tones[tone];
  const shapes: Record<LaneEvent['kind'], Shape> = {
    dot: { kind: 'circle', x, y, r: 6, fill: mark, stroke: 'card', width: 2 },
    ring: { kind: 'circle', x, y, r: 4.5, fill: 'card', stroke: mark, width: 2 },
    diamond: diamond(x, y, 6, { fill: mark, stroke: 'card', width: 1 }),
    square: { kind: 'rect', x: x - 5, y: y - 5, w: 10, h: 10, fill: mark },
    tick: strokes(
      [
        [
          [x, y - 5],
          [x, y + 5],
        ],
      ],
      { stroke: mark, width: 2 },
    ),
  };
  return { kind: 'group', id: `event-${id}`, shapes: [shapes[kind]] };
}

export function laneShapes(
  props: Omit<LanesProps, 'words' | 'survey' | 'label' | 'form'>,
  width: number,
): { shapes: Shapes; height: number } {
  const { from, to, ticks, lanes, shade = [], rules = [] } = props;
  const names = clamp(width * 0.2, 96, 200);
  const x = linearScale([from, to], [names, width - 10]);
  const at = (value: number) => clamp(x.at(value), names, width - 10);
  const top = head + (rules.length > 0 ? 14 : 0);
  const height = top + lanes.length * laneHeight + 6;
  const chosen = spacedOut(
    ticks.map((tick) => x.at(tick.at)),
    ticks.map((tick) => labelWidth(tick.label)),
    10,
    [0, width],
  );
  return {
    height,
    shapes: [
      ...shade.map(
        ({ from: a, to: b }): Shape => ({
          kind: 'rect',
          x: at(a),
          y: head,
          w: at(b) - at(a),
          h: height - head,
          fill: 'chart',
        }),
      ),
      strokes(
        ticks.map((tick) => [
          [at(tick.at), head],
          [at(tick.at), height],
        ]),
        { stroke: 'line', width: 1 },
      ),
      ...chosen.flatMap((index) => {
        const tick = ticks[index];
        if (!tick) return [];
        const half = labelWidth(tick.label) / 2;
        return [
          label(tick.label, clamp(x.at(tick.at), names + half, width - half), 13, { anchor: 'middle' }),
        ];
      }),
      ...lanes.flatMap(({ id, name, detail, product, pieces = [], events = [] }, index): Shapes => {
        const y = top + index * laneHeight + 14;
        const mark: Paint | undefined = product === undefined ? undefined : `product-${product}`;
        const indent = mark === undefined ? 0 : 16;
        const room = names - indent - 10;
        return [
          {
            kind: 'group',
            id: `lane-${id}`,
            shapes: [
              ...(mark === undefined
                ? []
                : [
                    {
                      kind: 'rect',
                      x: 0,
                      y: y - 8,
                      w: 8,
                      h: 8,
                      r: 2,
                      fill: mark,
                      stroke: 'productEdge',
                      width: 1,
                    } as const,
                  ]),
              {
                kind: 'text',
                x: indent,
                y,
                text: fitText(name, room, { size: 12, strong: true }),
                size: 12,
                strong: true,
                fill: 'ink',
              },
              ...(detail ? [label(fitText(detail, room, { size: 11, face: 'mono' }), indent, y + 14)] : []),
              ...pieces.map((piece): Shape => {
                const [a, b] = [at(piece.from), at(piece.to)];
                const paint = tones[piece.tone];
                if (piece.kind === 'thin' || piece.kind === 'dashed') {
                  return line(
                    [
                      [a, y],
                      [b, y],
                    ],
                    { stroke: paint.mark, width: 1.5, ...(piece.kind === 'dashed' ? { dash: [2, 5] } : {}) },
                  );
                }
                return {
                  kind: 'rect',
                  x: a,
                  y: y - 4,
                  w: Math.max(b - a, 2),
                  h: 8,
                  r: 2,
                  fill: piece.kind === 'bar' ? paint.mark : paint.wash,
                  ...(piece.kind === 'open' ? { stroke: paint.mark, width: 1 } : {}),
                };
              }),
              ...events.map((event) => eventShape(event, at(event.at), y)),
              ...events
                .filter(({ shown }) => shown)
                .map((event): Shape => {
                  const place = at(event.at);
                  const start = place < (names + width) / 2;
                  const free = start ? width - place - 10 : place - names - 10;
                  return label(
                    fitText(event.label, free, { size: 11, face: 'mono' }),
                    start ? place : place + 6,
                    y + 18,
                    { anchor: start ? 'start' : 'end', fill: tones[event.tone].text, halo: 'card' },
                  );
                }),
            ],
          },
          line(
            [
              [0, y + 23.5],
              [width, y + 23.5],
            ],
            { stroke: 'line', width: 1 },
          ),
        ];
      }),
      ...rules.flatMap(({ at: moment, label: text, tone = 'quiet' }): Shapes => {
        const place = at(moment);
        const start = place < width * 0.7;
        return [
          line(
            [
              [place, head],
              [place, height],
            ],
            { stroke: tones[tone].mark, width: 1.25, dash: [4, 3] },
          ),
          label(text, start ? place + 5 : place - 5, head + 10, {
            anchor: start ? 'start' : 'end',
            fill: tones[tone].text,
            halo: 'card',
          }),
        ];
      }),
    ],
  };
}

export function Lanes({
  words,
  survey,
  label: says,
  legend,
  form = 'drawing',
  anchor,
  ...drawn
}: LanesProps) {
  const [width, onLayout] = useWidth(1100);
  const { from, to, ticks, lanes, shade, rules } = drawn;
  const { shapes, height } = useMemo(
    () =>
      laneShapes({ from, to, ticks, lanes, ...(shade ? { shade } : {}), ...(rules ? { rules } : {}) }, width),
    [from, to, ticks, lanes, shade, rules, width],
  );
  if (form === 'words')
    return (
      <Framed anchor={anchor} label={says}>
        <Text tone="dim">{says}</Text>
        <SurveyMark {...survey} />
      </Framed>
    );
  return (
    <Framed anchor={anchor} label={says}>
      {form === 'table' ? null : (
        <>
          {legend === undefined ? null : <Legend entries={legend} />}
          <View onLayout={onLayout} style={{ minHeight: height, overflow: 'hidden' }}>
            <Drawing shapes={shapes} width={width} height={height} label={says} />
          </View>
        </>
      )}
      <DataTable
        caption={says}
        shown={form === 'table'}
        columns={[{ head: words.lane }, { head: words.what }]}
        rows={lanes.map(({ id, name, detail, pieces = [], events = [] }) => ({
          id,
          cells: [
            detail === undefined ? name : `${name}, ${detail}`,
            [...pieces, ...events].map(({ label: text }) => text).join('. '),
          ],
        }))}
      />
      <SurveyMark {...survey} />
    </Framed>
  );
}
