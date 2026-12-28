/**
 * Several counts over one axis of time, each in a lane with a scale of its own: who was at work, hour by hour. For
 * counts that differ so much that on one scale the small ones would not be seen. Heights compare within a lane and
 * never between two, so each lane says its own total beside its name.
 */
import { useMemo } from 'react';
import { View } from 'react-native';
import { Text } from '../text/Text.tsx';
import { type ChartWords, tableOf } from './Chart.tsx';
import { DataTable } from './DataTable.tsx';
import { Drawing, Framed, useWidth } from './Drawing.tsx';
import { Legend, type LegendEntry } from './Legend.tsx';
import { barsOf, label, labelWidth, type Rule, type Tick, type Tone, tones, type Value } from './layers.ts';
import { frameOf } from './Plot.tsx';
import { Pointer } from './Pointer.tsx';
import { Gap, type GapProps, SurveyMark, type SurveyMarkProps } from './SurveyMark.tsx';
import { clamp, spacedOut } from './scale.ts';
import { line, type Shapes } from './shapes.ts';
import { fitText } from './text.ts';

export interface BarLane {
  id: string;
  name: string;
  /** Under the name, such as "1,045 calls". */
  detail?: string | undefined;
  tone: Tone;
  /** Null is a gap, and zero a bar of no height. */
  values: readonly Value[];
}

export interface BarLanesProps {
  /** What the lanes show, in a sentence with its answer. A screen reader reads it, and a small phone shows it. */
  label: string;
  lanes: readonly BarLane[];
  /** `ticks` where not every bar may have a label. As many of them are written as fit. */
  x: { format(value: number): string; ticks?: readonly Tick[] };
  y: { format(value: number): string };
  /** Lines across all lanes, such as where a day begins. */
  rules?: readonly Rule[];
  words: Pick<ChartWords, 'at' | 'gap' | 'hollow'>;
  /** What stands in the place of the drawing while no lane has a value. */
  none: Pick<GapProps, 'says' | 'why' | 'close'>;
  /** One source for all of them. */
  survey: SurveyMarkProps;
  /** The lanes are named where they stand. This is for what the colours have in common. */
  legend?: readonly LegendEntry[];
  /**
   * `words` puts the sentence in the place of the drawing, as a screen does that is not drawn for a phone
   * (18a section 5), and `table` the values.
   */
  form?: 'drawing' | 'words' | 'table';
  anchor?: string | undefined;
}

const laneHeight = 42;
const barRoom = 28;
const foot = 26;

function layout({ lanes, x, rules = [] }: Pick<BarLanesProps, 'lanes' | 'x' | 'rules'>, width: number) {
  const names = clamp(width * 0.2, 96, 200);
  const top = rules.length > 0 ? 22 : 8;
  const height = top + lanes.length * laneHeight + foot;
  const places = [...new Set(lanes.flatMap(({ values }) => values.map(({ x: at }) => at)))].sort(
    (a, b) => a - b,
  );
  const first = places[0] ?? 0;
  const last = places.at(-1) ?? 1;
  const nearest = places
    .slice(1)
    .reduce((least, at, index) => Math.min(least, at - (places[index] ?? at)), last - first || 1);
  const domain = [first - nearest / 2, last + nearest / 2] as const;
  const frameFor = (bottom: number, most: number) =>
    frameOf(width, {
      height,
      x: { domain },
      y: { domain: [0, most] },
      margins: { start: names, end: 12, top: bottom - barRoom, bottom: height - bottom },
    });
  const bottomOf = (index: number) => top + (index + 1) * laneHeight - 8;
  const whole = { ...frameFor(bottomOf(lanes.length - 1), 1), top };
  const thickness = clamp(Math.abs(whole.x.at(first + nearest) - whole.x.at(first)) * 0.78, 2, 38);

  const ticks = (x.ticks ?? places.map((at) => ({ at, label: x.format(at) }))).filter(
    ({ at }) => at >= domain[0] && at <= domain[1],
  );
  const written = spacedOut(
    ticks.map(({ at }) => whole.x.at(at)),
    ticks.map(({ label: text }) => labelWidth(text)),
    14,
    [0, whole.right + 4],
  ).flatMap((index) => ticks[index] ?? []);

  const shapes: Shapes = [
    ...rules.flatMap(({ at, label: text, tone = 'quiet' }): Shapes => {
      const place = clamp(whole.x.at(at), whole.left, whole.right);
      const isStart = place < (whole.left + whole.right) / 2;
      const room = (isStart ? whole.right - place : place - whole.left) - 6;
      return [
        line(
          [
            [place, 4],
            [place, whole.bottom],
          ],
          { stroke: tones[tone].mark, width: 1, dash: [2, 4] },
        ),
        label(fitText(text, room, { size: 11, face: 'mono' }), isStart ? place + 6 : place - 6, 14, {
          anchor: isStart ? 'start' : 'end',
          fill: tones[tone].text,
        }),
      ];
    }),
    ...lanes.flatMap(({ id, name, detail, tone, values }, index): Shapes => {
      const bottom = bottomOf(index);
      const read = values.flatMap(({ y }) => (y === null ? [] : [y]));
      const frame = frameFor(bottom, Math.max(0, ...read) || 1);
      const room = names - 10;
      return [
        {
          kind: 'group',
          id: `lane-${id}`,
          shapes: [
            {
              kind: 'text',
              x: 0,
              y: detail === undefined ? bottom - 4 : bottom - 15,
              text: fitText(name, room, { size: 12, strong: true }),
              size: 12,
              strong: true,
              fill: 'ink',
            },
            ...(detail === undefined
              ? []
              : [label(fitText(detail, room, { size: 11, face: 'mono' }), 0, bottom - 1)]),
            ...barsOf([{ tone, values }], thickness)(frame),
          ],
        },
        line(
          [
            [frame.left, bottom],
            [frame.right, bottom],
          ],
          { stroke: 'line2', width: 1 },
        ),
      ];
    }),
    ...written.map(({ at, label: text }) => {
      const half = labelWidth(text) / 2;
      const place = clamp(whole.x.at(at), whole.left + half, Math.max(width - half, whole.left + half));
      return label(text, place, whole.bottom + 18, { anchor: 'middle' });
    }),
  ];
  return { frame: whole, height, places, shapes };
}

export function BarLanes(props: BarLanesProps) {
  const { label: says, lanes, x, y, rules, words, none, survey, legend, form = 'drawing', anchor } = props;
  const [width, onLayout] = useWidth(1100);
  const drawing = useMemo(
    () => layout({ lanes, x, ...(rules === undefined ? {} : { rules }) }, width),
    [lanes, x, rules, width],
  );
  const series = lanes.map(({ id, name, tone, values }) => ({
    id,
    label: name,
    kind: 'bar' as const,
    tone,
    values,
  }));
  if (lanes.every(({ values }) => values.every(({ y: value }) => value === null)))
    return (
      <Framed anchor={anchor} label={says}>
        <Gap {...none} />
        <SurveyMark {...survey} />
      </Framed>
    );
  return (
    <Framed anchor={anchor} label={says} onLayout={onLayout}>
      {form === 'words' ? (
        <Text tone="dim">{says}</Text>
      ) : (
        <>
          {form === 'table' ? null : (
            <>
              {legend === undefined ? null : <Legend entries={legend} />}
              <View style={{ height: drawing.height, overflow: 'hidden' }}>
                <Drawing shapes={drawing.shapes} width={width} height={drawing.height} label={says} />
                <Pointer
                  {...{ series, width }}
                  frame={drawing.frame}
                  height={drawing.height}
                  places={drawing.places}
                  format={{ x: x.format, y: y.format, gap: words.gap }}
                />
              </View>
            </>
          )}
          <DataTable
            caption={says}
            {...tableOf({ label: says, series, x, y, words, none, survey })}
            shown={form === 'table'}
          />
        </>
      )}
      <SurveyMark {...survey} />
    </Framed>
  );
}
