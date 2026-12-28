/**
 * The horizon (17 section 2, 28 section 6): a level line from today to a date, with a tick for each day. A
 * product's line ends at its first stop. The organization's carries both of its dates: the mark stands on the
 * first stop, and the line goes on, thinner, to the day it runs alone until. The line is blue, and the mark turns
 * magenta when the stop is under two days away.
 */
import { type ReactNode, useMemo } from 'react';
import { View } from 'react-native';
import { Eyebrow, Text } from '../text/Text.tsx';
import { Drawing, Framed, useWidth } from './Drawing.tsx';
import { label as caption, labelWidth, placeMarks, type Tick } from './layers.ts';
import { clamp, linearScale } from './scale.ts';
import { type Shape, type Shapes, line as stroke, strokes } from './shapes.ts';

export const dayMs = 86_400_000;
const urgentWithin = 2 * dayMs;

export interface HorizonStop {
  at: number;
  /** What stands beside it on the line: "First stop: MrFix's email outreach". */
  label?: string | undefined;
}

export interface HorizonLine {
  id: string;
  /** All of it in a sentence, with both dates. */
  label: string;
  /** The day it runs alone until. For a product it is its first stop. */
  until: HorizonStop;
  /** The organization's first stop. Left out for a product, whose line ends at its mark. */
  firstStop?: HorizonStop | undefined;
  /** How far it would run with one yes, and with the next: dashed, then dotted. */
  wouldRun?: readonly HorizonStop[] | undefined;
  /** What a person does by hand, which blocks nothing. */
  byHand?: readonly HorizonStop[] | undefined;
  /** Explicit urgency override from clock time (`stop - clock.now < 2 * dayMs`). */
  urgent?: boolean | undefined;
}

export interface HorizonSpan {
  now: number;
  /** The end of the drawing. Several lines under one another share it. */
  end: number;
}

/** Whether the stop is so near that a person is asked for. */
export const isNear = (stop: number, now: number): boolean => stop - now < urgentWithin;

const inset = 8;
const middle = 11;

const scaleOf = ({ now, end }: HorizonSpan, width: number) =>
  linearScale([now, Math.max(end, now + dayMs)], [inset, width - inset]);

/** A tick for each day, or for each week where the days would run into one another. */
function dayTicks({ now, end }: HorizonSpan, width: number): number[] {
  const days = Math.max(1, Math.ceil((end - now) / dayMs));
  const step = (width - inset * 2) / days >= 4 ? 1 : 7;
  return Array.from({ length: Math.floor(days / step) + 1 }, (_, index) => now + index * step * dayMs).filter(
    (at) => at <= Math.max(end, now + dayMs),
  );
}

export function horizonShapes(
  line: HorizonLine,
  span: HorizonSpan,
  width: number,
): { shapes: Shapes; height: number } {
  const x = scaleOf(span, width);
  const at = (moment: number) => clamp(x.at(moment), inset, width - inset);
  const level = (from: number, to: number, look: Partial<Shape>): Shape =>
    ({
      ...stroke(
        [
          [at(from), middle],
          [at(to), middle],
        ],
        { stroke: 'sea', width: 2 },
      ),
      ...look,
    }) as Shape;
  const post = (moment: number, tall: number): Shape =>
    stroke(
      [
        [at(moment), middle - tall],
        [at(moment), middle + tall],
      ],
      { stroke: 'sea', width: 2 },
    );
  const stop = line.firstStop ?? line.until;
  const near = line.urgent ?? isNear(stop.at, span.now);
  const goesOn = line.firstStop !== undefined && line.until.at > line.firstStop.at;
  const would = line.wouldRun ?? [];

  const beside = [
    ...(stop.label
      ? [{ id: 'first-stop', at: stop.at, label: stop.label, tone: near ? 'ours' : 'agent' } as const]
      : []),
    ...(goesOn && line.until.label ? [{ id: 'until', at: line.until.at, label: line.until.label }] : []),
    ...would.flatMap(({ at: moment, label }, index) =>
      label ? [{ id: `would-${index}`, at: moment, label }] : [],
    ),
    ...(line.byHand ?? []).flatMap(({ at: moment, label }, index) =>
      label ? [{ id: `hand-${index}`, at: moment, label }] : [],
    ),
  ];
  const placed = placeMarks(beside, x, 0, width);
  const rows = Math.max(0, ...placed.map(({ row }) => row + 1));

  return {
    height: 22 + rows * 15,
    shapes: [
      strokes(
        dayTicks(span, width).map((moment) => [
          [at(moment), middle - 3],
          [at(moment), middle + 3],
        ]),
        { stroke: 'line2', width: 1 },
      ),
      level(span.now, span.end, { stroke: 'line2', width: 1 }),
      ...would.flatMap(({ at: moment }, index) => [
        level(would[index - 1]?.at ?? line.until.at, moment, { dash: index === 0 ? [6, 4] : [2, 3] }),
        post(moment, 5),
      ]),
      ...(goesOn ? [level(stop.at, line.until.at, { width: 2 }), post(line.until.at, 6)] : []),
      level(span.now, stop.at, { width: 5, round: true }),
      { kind: 'circle', x: at(span.now), y: middle, r: 5.5, fill: 'card' },
      { kind: 'circle', x: at(span.now), y: middle, r: 4.5, fill: 'sea' },
      ...(line.byHand ?? []).map(
        ({ at: moment }): Shape => ({
          kind: 'circle',
          x: at(moment),
          y: middle,
          r: 4,
          fill: 'card',
          stroke: 'magenta',
          width: 2,
        }),
      ),
      {
        kind: 'group',
        id: 'first-stop',
        shapes: [
          { kind: 'circle', x: at(stop.at), y: middle, r: 8.5, fill: near ? 'magentaWash' : 'seaWash' },
          { kind: 'circle', x: at(stop.at), y: middle, r: 5.5, fill: near ? 'magenta' : 'sea' },
        ],
      },
      ...placed.map(({ mark, x: place, row, anchor, text }) =>
        caption(text, anchor === 'start' ? place + 4 : place - 4, 33 + row * 15, {
          anchor,
          fill: mark.tone === 'ours' ? 'magentaInk' : mark.tone === 'agent' ? 'seaInk' : 'ink2',
        }),
      ),
    ],
  };
}

/** The days over the line. The first ones given win where two would touch. */
export function captionShapes(captions: readonly Tick[], span: HorizonSpan, width: number): Shapes {
  const x = scaleOf(span, width);
  const taken: [number, number][] = [];
  return captions.flatMap(({ at, label }, index) => {
    const half = labelWidth(label) / 2;
    const place = clamp(x.at(at), half, Math.max(width - half, half));
    if (at < span.now || at > span.end) return [];
    if (taken.some(([from, to]) => place + half + 8 > from && place - half - 8 < to)) return [];
    taken.push([place - half, place + half]);
    return [caption(label, place, 12, { anchor: 'middle', fill: index === 0 ? 'ink' : 'ink3' })];
  });
}

function Level({ line, ...span }: HorizonSpan & { line: HorizonLine }) {
  const [width, onLayout] = useWidth(480);
  const { now, end } = span;
  const { shapes, height } = useMemo(() => horizonShapes(line, { now, end }, width), [line, now, end, width]);
  return (
    <View onLayout={onLayout} style={{ minHeight: height, overflow: 'hidden' }}>
      <Drawing shapes={shapes} width={width} height={height} label={line.label} />
    </View>
  );
}

function Days({ captions, ...span }: HorizonSpan & { captions: readonly Tick[] }) {
  const [width, onLayout] = useWidth(480);
  // The days are in the sentence of each line, so a reader is not given them twice.
  return (
    <View onLayout={onLayout} style={{ height: 16, overflow: 'hidden' }} aria-hidden>
      <Drawing shapes={captionShapes(captions, span, width)} width={width} height={16} />
    </View>
  );
}

export interface HorizonProps extends HorizonSpan {
  /** "Runs alone until", over the line, and the date: "Mon 1 Feb". */
  title: string;
  date: string;
  line: HorizonLine;
  /** "First stop: Thu 14 Jan, MrFix's email outreach". Shown beside the date, never without it. */
  stop?: string | undefined;
  captions?: readonly Tick[];
  /** Why it stops, and the one thing that moves it. */
  children?: ReactNode;
  /** `runs-alone` where nothing is said. */
  anchor?: string | undefined;
  /** Explicit urgency override from clock time (`stop - clock.now < 2 * dayMs`). */
  urgent?: boolean | undefined;
}

/** One line with its words, as a phone, a review and a product show it. */
export function Horizon({
  title,
  date,
  line,
  stop,
  captions = [],
  children,
  anchor = 'runs-alone',
  urgent,
  ...span
}: HorizonProps) {
  const near = urgent ?? line.urgent ?? isNear((line.firstStop ?? line.until).at, span.now);
  const drawnLine = line.urgent === near ? line : { ...line, urgent: near };
  return (
    <Framed anchor={anchor} label={line.label} gap={8}>
      <View>
        <Eyebrow>{title}</Eyebrow>
        <Text size="heading" face="title" weight={600}>
          {date}
        </Text>
      </View>
      {captions.length === 0 ? null : <Days captions={captions} {...span} />}
      <Level line={drawnLine} {...span} />
      {stop === undefined ? null : (
        <Text weight={600} tone={near ? 'magenta' : 'ink'}>
          {stop}
        </Text>
      )}
      {children}
    </Framed>
  );
}

export interface HorizonBoardProps extends HorizonSpan {
  captions: readonly Tick[];
  lines: readonly (HorizonLine & {
    name: string;
    detail?: string;
    /** The product's place, for its colour. Left out for the organization. */
    product?: number;
    /** "Thu 14 Jan" and what moves it, at the end of the line. */
    aside?: ReactNode;
  })[];
  /** `runs-alone` where nothing is said. */
  anchor?: string | undefined;
}

/** The organization's line and one for each product, over the same days. */
export function HorizonBoard({ captions, lines, anchor = 'runs-alone', ...span }: HorizonBoardProps) {
  const [width, onLayout] = useWidth(1100);
  const stacked = width < 640;
  const name = { width: stacked ? undefined : 132 };
  const aside = { width: stacked ? undefined : 220 };
  const row = { flexDirection: stacked ? 'column' : 'row', gap: stacked ? 4 : 24 } as const;
  const main = stacked ? {} : ({ flex: 1, minWidth: 0 } as const);
  return (
    <Framed anchor={anchor} label={lines.map(({ label }) => label).join(' ')} onLayout={onLayout}>
      <View style={row}>
        {stacked ? null : <View style={name} />}
        <View style={main}>
          <Days captions={captions} {...span} />
        </View>
        {stacked ? null : <View style={aside} />}
      </View>
      {lines.map(({ name: title, detail, product, aside: more, ...line }) => (
        <View key={line.id} style={row}>
          <View style={name}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Drawing
                width={8}
                height={8}
                shapes={[
                  {
                    kind: 'rect',
                    x: 0,
                    y: 0,
                    w: 8,
                    h: 8,
                    r: 2,
                    fill: product === undefined ? 'ink' : `product-${product}`,
                    ...(product === undefined ? {} : { stroke: 'productEdge' as const, width: 1 }),
                  },
                ]}
              />
              <Text weight={600}>{title}</Text>
            </View>
            {detail === undefined ? null : (
              <Text size="tiny" tone="faint">
                {detail}
              </Text>
            )}
          </View>
          <View style={main}>
            <Level line={line} {...span} />
          </View>
          {more === undefined && stacked ? null : <View style={aside}>{more}</View>}
        </View>
      ))}
    </Framed>
  );
}
