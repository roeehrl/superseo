/**
 * The chart of every screen (17 section 7): a count over time is a line or bars, a sample carries its range,
 * one series is ours. It says what it shows in words, has its legend beside it, names its source, and holds the
 * same values as a table.
 */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../text/Text.tsx';
import { useDirection } from '../theme/index.ts';
import { DataTable } from './DataTable.tsx';
import { Drawing, Framed, type Target, Targets, useWidth } from './Drawing.tsx';
import { Legend, type LegendEntry } from './Legend.tsx';
import {
  areaOf,
  axis,
  barsOf,
  type Frame,
  grid,
  type Layer,
  labelWidth,
  lineOf,
  type Mark,
  markRow,
  marksOf,
  type Note,
  notesOf,
  placeMarks,
  pointsOf,
  type Rule,
  rangeOf,
  rulesOf,
  type Span,
  spansOf,
  type Tick,
  type Tone,
  tones,
  type Value,
} from './layers.ts';
import { frameOf } from './Plot.tsx';
import { Gap, type GapProps, SurveyMark, type SurveyMarkProps } from './SurveyMark.tsx';
import { clamp, logTicks, niceTicks, spacedOut } from './scale.ts';
import { line, type Shapes } from './shapes.ts';

export interface Series {
  id: string;
  label: string;
  /** Bars of several series stand on one another. */
  kind: 'line' | 'area' | 'bar' | 'points';
  tone: Tone;
  dashed?: boolean;
  values: readonly Value[];
}

export interface ChartWords {
  /** The head of the table's first column, such as "Day". */
  at: string;
  /** In the place of a value that is not there: "Not in yet". */
  gap: string;
  /** The head of the column with the marks and notes, such as "What happened". Needed where there are any. */
  noted?: string;
  /** What a hollow value is: "Not final yet". Needed where there is one, for the legend and the table. */
  hollow?: string;
}

export interface ChartProps {
  /** What the chart shows, in a sentence with its answer. A screen reader reads it, and a small phone shows it. */
  label: string;
  series: readonly Series[];
  x: {
    /** How a value of the axis reads: a day, an hour. Values are numbers, such as milliseconds. */
    format(value: number): string;
    domain?: readonly [number, number];
    ticks?: readonly Tick[];
    title?: string;
  };
  y: {
    format(value: number): string;
    /** The largest value of the axis. Left out, it is found. The axis begins at zero, or at a power of ten. */
    max?: number;
    ticks?: readonly number[];
    /** Whole numbers only, for counts. */
    whole?: boolean;
    log?: boolean;
  };
  marks?: readonly Mark[];
  rules?: readonly Rule[];
  spans?: readonly Span[];
  notes?: readonly Note[];
  words: ChartWords;
  /**
   * What stands in the place of the drawing while no series has a value: what is missing, why, and what closes it.
   * An axis without a value would be made up.
   */
  none: Pick<GapProps, 'says' | 'why' | 'close'>;
  /** Every chart names its source. */
  survey: SurveyMarkProps;
  /** More for the legend than the series themselves, such as "Range of the sample". */
  legend?: readonly LegendEntry[];
  height?: number;
  /**
   * `words` puts the sentence in the place of the drawing, as a screen does that is not drawn for a phone
   * (18a section 5), and `table` the values.
   */
  form?: 'drawing' | 'words' | 'table';
  /** `chart` where nothing is said, by which an agent's mark finds it. */
  anchor?: string | undefined;
}

const legendMark = ({ kind, dashed, values }: Series): NonNullable<LegendEntry['mark']> => {
  if (kind === 'bar') return 'bar';
  if (kind === 'points') return 'dot';
  if (kind === 'area' || values.some(({ low }) => low !== undefined)) return dashed ? 'dashed-band' : 'band';
  return dashed ? 'dashed' : 'line';
};

/** An entry for the values that are not final, drawn as the first series that has one draws them. */
function hollowEntry({ series, words }: Pick<ChartProps, 'series' | 'words'>): LegendEntry[] {
  const found = series.find(({ values }) => values.some(({ y, hollow }) => y !== null && hollow));
  if (found === undefined || words.hollow === undefined) return [];
  return [{ label: words.hollow, tone: found.tone, mark: found.kind === 'bar' ? 'open-bar' : 'ring' }];
}

const everyX = (series: readonly Series[]): number[] =>
  [...new Set(series.flatMap(({ values }) => values.map(({ x }) => x)))].sort((a, b) => a - b);

/** The largest height of the drawing: of a stack where bars stand on one another. */
function highest({ series, rules = [] }: Pick<ChartProps, 'series' | 'rules'>): number {
  const stacks = new Map<number, number>();
  let most = Math.max(0, ...rules.map(({ at }) => at));
  for (const { kind, values } of series) {
    for (const { x, y, high } of values) {
      if (y === null) continue;
      if (kind === 'bar') stacks.set(x, (stacks.get(x) ?? 0) + y);
      else most = Math.max(most, y, high ?? 0);
    }
  }
  return Math.max(most, ...stacks.values());
}

/** One row for each place on the axis: its values, with the range of a sample, and what happened then. */
export function tableOf({ series, x, y, marks = [], notes = [], rules = [], spans = [], words }: ChartProps) {
  const said = spans.filter(({ label }) => label !== undefined);
  const noted = words.noted !== undefined && marks.length + notes.length + said.length > 0;
  const read = everyX(series);
  const places = [...new Set([...read, ...marks.map(({ at }) => at)])].sort((a, b) => a - b);
  const cell = (value: Value | undefined) => {
    if (value === undefined || value.y === null) return words.gap;
    const said = y.format(value.y);
    const range =
      value.low === undefined || value.high === undefined
        ? ''
        : ` (${y.format(value.low)}–${y.format(value.high)})`;
    const hollow = value.hollow && words.hollow !== undefined ? `, ${words.hollow}` : '';
    return `${said}${range}${hollow}`;
  };
  return {
    columns: [
      { head: words.at },
      ...series.map(({ label }) => ({ head: label, numeric: true })),
      ...rules.map(({ label }) => ({ head: label, numeric: true })),
      ...(noted ? [{ head: words.noted ?? '' }] : []),
    ],
    rows: places.map((at) => ({
      id: String(at),
      cells: [
        x.format(at),
        // A row that is there only for what happened has no value that could be missing.
        ...series.map(({ values }) =>
          read.includes(at) ? cell(values.find((value) => value.x === at)) : '',
        ),
        ...rules.map((rule) => y.format(rule.at)),
        ...(noted
          ? [
              [
                ...marks.filter((mark) => mark.at === at).map(({ label }) => label),
                ...notes
                  .filter((note) => note.x === at)
                  .map(({ text, detail }) => [text, detail].filter(Boolean).join(', ')),
                ...said.filter(({ from, to }) => from <= at && at <= to).map(({ label }) => label),
              ].join('. '),
            ]
          : []),
      ],
    })),
  };
}

function layout(props: ChartProps, width: number) {
  const { series, x, y, marks = [], rules = [], spans = [], notes = [], height = 236 } = props;
  const places = everyX(series);
  const most = Math.max(y.max ?? 0, highest(props));
  const smallest = Math.min(
    ...series.flatMap(({ values }) => values.flatMap(({ y: value }) => (value ? [value] : []))),
  );
  const ticks =
    y.ticks ??
    (y.log
      ? logTicks(most, Number.isFinite(smallest) ? smallest : 1)
      : niceTicks(most, Math.max(2, Math.round(height / 60)), { whole: y.whole ?? false }));
  const top = Math.max(most, ticks.at(-1) ?? most);

  const bars = series.filter(({ kind }) => kind === 'bar');
  const first = places[0] ?? 0;
  const last = places.at(-1) ?? 1;
  const nearest = places
    .slice(1)
    .reduce((least, at, index) => Math.min(least, at - (places[index] ?? at)), last - first || 1);
  const edge = bars.length > 0 ? nearest / 2 : 0;
  const domain = x.domain ?? ([first - edge, last + edge] as const);

  const yTicks = ticks.map((at) => ({ at, label: y.format(at) }));
  const start = Math.ceil(Math.max(0, ...yTicks.map(({ label }) => labelWidth(label)))) + 8;
  const extents = {
    height,
    x: { domain },
    y: { domain: [y.log ? (ticks[0] ?? 1) : 0, top] as const, log: y.log },
  };
  const margins = { start, end: 12, top: 12, bottom: x.title ? 44 : 26 };
  const wide = frameOf(width, { ...extents, margins });
  const placed = placeMarks(marks, wide.x, wide.left, wide.right);
  const rows = Math.max(0, ...placed.map(({ row }) => row + 1));
  const frame = frameOf(width, { ...extents, margins: { ...margins, top: 12 + rows * markRow } });

  const candidates = x.ticks ?? places.map((at) => ({ at, label: x.format(at) }));
  const inside = candidates.filter(({ at }) => at >= domain[0] && at <= domain[1]);
  const xTicks = spacedOut(
    inside.map(({ at }) => frame.x.at(at)),
    inside.map(({ label }) => labelWidth(label)),
  ).flatMap((index) => inside[index] ?? []);

  const thickness = clamp(Math.abs(frame.x.at(first + nearest) - frame.x.at(first)) * 0.62, 2, 38);
  const lines = series.filter(({ kind }) => kind === 'line' || kind === 'area');
  const layers: Layer[] = [
    spansOf(spans),
    grid(yTicks),
    ...lines.map(({ values, tone, kind }) =>
      kind === 'area' ? areaOf(values, tone) : rangeOf(values, tone),
    ),
    barsOf(bars, thickness),
    // Ours is drawn last, so that it lies over what it is compared with.
    ...lines
      .toSorted((a, b) => Number(a.tone === 'ours') - Number(b.tone === 'ours'))
      .flatMap(({ values, tone, dashed }) => {
        const alone = values.filter(({ y: value }) => value !== null).length;
        const few = alone <= 12 && tone === 'ours';
        return [
          lineOf(values, tone, { dashed, thin: dashed }),
          pointsOf(values, tone, dashed ? { only: 'hollow' } : few ? {} : { only: 'last' }),
        ];
      }),
    ...series.filter(({ kind }) => kind === 'points').map(({ values, tone }) => pointsOf(values, tone)),
    rulesOf(rules),
    marksOf(placed),
    notesOf(notes),
    axis(xTicks, { title: x.title }),
  ];
  const targets = placed.map(
    ({ mark, x: at, row, anchor, text }): Target => ({
      anchor: `mark-${mark.id}`,
      label: mark.label,
      x: anchor === 'start' ? at : at - 6 - labelWidth(text),
      y: frame.top - (rows - row) * markRow - 8,
      w: labelWidth(text) + 6,
      h: markRow,
    }),
  );
  return { frame, height, places, targets, shapes: layers.flatMap((layer) => layer(frame)) };
}

/** The values at one place, in a box beside a line, for whoever points at the chart. */
function reading(props: ChartProps, frame: Frame, at: number): Shapes {
  const { series, x, y, words } = props;
  const px = frame.x.at(at);
  const rows = series.map(({ label, tone, values }) => {
    const value = values.find((each) => each.x === at);
    return { label, tone, said: value?.y == null ? words.gap : y.format(value.y) };
  });
  const title = x.format(at);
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

export function Chart(props: ChartProps) {
  const { label, series, form = 'drawing', survey, legend = [], anchor = 'chart' } = props;
  const direction = useDirection();
  const [width, onLayout] = useWidth(720);
  const [pointed, setPointed] = useState<number>();
  const drawing = useMemo(() => layout(props, width), [props, width]);
  const table = useMemo(() => tableOf(props), [props]);

  const point = (pixels: number) => {
    const { frame, places } = drawing;
    const place = frame.x.back(direction === 'rtl' ? width - pixels : pixels);
    if (places.length === 0) return;
    setPointed(places.reduce((best, at) => (Math.abs(at - place) < Math.abs(best - place) ? at : best)));
  };
  const leave = () => setPointed(undefined);

  if (series.every(({ values }) => values.every(({ y }) => y === null)))
    return (
      <Framed anchor={anchor} label={label}>
        <Gap {...props.none} />
        <SurveyMark {...survey} />
      </Framed>
    );

  return (
    <Framed anchor={anchor} label={label} onLayout={onLayout}>
      {form === 'words' ? (
        <Text tone="dim">{label}</Text>
      ) : (
        <>
          <Legend
            entries={[
              ...series.map((each) => ({ label: each.label, tone: each.tone, mark: legendMark(each) })),
              ...hollowEntry(props),
              ...legend,
            ]}
          />
          {form === 'table' ? null : (
            <View style={{ height: drawing.height, overflow: 'hidden' }}>
              <Drawing shapes={drawing.shapes} width={width} height={drawing.height} label={label} />
              <Targets targets={drawing.targets} size={{ width, height: drawing.height }} />
              {/* The values under the pointer. The table holds them all, so nothing depends on this. */}
              <View
                aria-hidden
                testID="chart-pointer"
                style={{ position: 'absolute', start: 0, top: 0, width, height: drawing.height }}
                onPointerMove={({ nativeEvent }) => point(nativeEvent.offsetX)}
                onPointerLeave={leave}
                onStartShouldSetResponder={() => true}
                onResponderGrant={({ nativeEvent }) => point(nativeEvent.locationX)}
                onResponderMove={({ nativeEvent }) => point(nativeEvent.locationX)}
                onResponderRelease={leave}
                onResponderTerminate={leave}
              >
                {pointed === undefined ? null : (
                  <Drawing
                    shapes={reading(props, drawing.frame, pointed)}
                    width={width}
                    height={drawing.height}
                  />
                )}
              </View>
            </View>
          )}
          <DataTable caption={label} {...table} shown={form === 'table'} />
        </>
      )}
      <SurveyMark {...survey} />
    </Framed>
  );
}
