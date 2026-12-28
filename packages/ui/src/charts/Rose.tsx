/**
 * The exposure rose of a product: one bearing for each way it is found. A petal's length is this window's
 * reading on a log scale, so the same growth moves every point the same distance. A dashed outline is the window
 * before. A surface with no data is an empty petal with its reason.
 */
import { type ReactNode, useMemo } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useAnchor } from '../anchor/index.ts';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { Text } from '../text/Text.tsx';
import { useDirection, useTheme } from '../theme/index.ts';
import { steps } from '../tokens/index.ts';
import { DataTable } from './DataTable.tsx';
import { Drawing, Framed, type Target, Targets, useWidth } from './Drawing.tsx';
import { labelSize, type Tone, tones } from './layers.ts';
import { type Survey, SurveyMark, surveyText } from './SurveyMark.tsx';
import { clamp, logScale, logTicks } from './scale.ts';
import { line, type Point, type Run, type Shape, type Shapes, type Step, strokes } from './shapes.ts';
import { fitText, wrapText } from './text.ts';

export interface Petal extends Pick<PressProps, 'onPress' | 'href' | 'call'> {
  /** The surface: `search`, `ai_answers`. */
  id: string;
  name: string;
  /** Null where there is no data. `gap` then says why. */
  value: number | null;
  /** The value as it reads, and its unit: "940", "clicks". */
  says?: string;
  unit?: string;
  before?: number | null;
  change?: { says: string; tone: Extract<Tone, 'fair' | 'foul' | 'quiet' | 'agent'> };
  detail?: string;
  gap?: string;
  survey?: Survey;
}

export interface RoseProps {
  /** The whole rose in a sentence, with every reading. */
  label: string;
  /** Clockwise from the north. */
  petals: readonly Petal[];
  /** A ring's value as it reads: "1,000". */
  format(value: number): string;
  words: { surface: string; now: string; before: string; gap: string };
  /**
   * `words` puts the sentence in the place of the drawing, as a screen does that is not drawn for a phone
   * (18a section 5), and `table` the values.
   */
  form?: 'drawing' | 'words' | 'table';
  /** `rose` where nothing is said. */
  anchor?: string | undefined;
}

const natural = { width: 780, height: 556, reach: 150, core: 20 };
const narrowest = 660;

const turn = (degrees: number) => ((degrees - 90) * Math.PI) / 180;
const polar = (x: number, y: number, r: number, degrees: number): Point => [
  x + r * Math.cos(turn(degrees)),
  y + r * Math.sin(turn(degrees)),
];
export const bearing = (index: number, count: number): number => Math.round((index * 360) / count);
/** A bearing is three digits, as on a chart. */
export const bearingText = (degrees: number): string => `${String(degrees).padStart(3, '0')}°`;

const path = (points: readonly Point[], closed: boolean): Step[] => [
  ...points.map(([x, y], index): Step => [index === 0 ? 'M' : 'L', x, y]),
  ...(closed ? [['Z'] as const] : []),
];

export function roseScale(petals: readonly Petal[]) {
  const known = petals.flatMap(({ value, before }) => [value ?? 0, before ?? 0]).filter((value) => value > 0);
  const largest = Math.max(10, ...known);
  // The core is a tenth of the first ring, so that a reading under it still has a length.
  const ticks = logTicks(largest, 10);
  const scale = logScale([3, ticks.at(-1) ?? largest], [natural.core, natural.reach]);
  return { ticks, at: (value: number) => (value > 0 ? scale.at(value) : natural.core * 0.6) };
}

/** The dial: rings, bearings and the compass around them. */
function dial(
  cx: number,
  cy: number,
  count: number,
  ticks: readonly number[],
  at: (value: number) => number,
  format: RoseProps['format'],
): Shapes {
  const around = (step: number, from: number, to: number, skip: number) =>
    Array.from({ length: 360 / step }, (_, index) => index * step)
      .filter((degrees) => degrees % skip !== 0)
      .map((degrees) => [polar(cx, cy, from, degrees), polar(cx, cy, to, degrees)] as const);
  const bearings = Array.from({ length: count }, (_, index) => bearing(index, count));
  return [
    { kind: 'circle', x: cx, y: cy, r: 181, fill: 'chart' },
    ...ticks.map(
      (tick, index): Shape => ({
        kind: 'circle',
        x: cx,
        y: cy,
        r: at(tick),
        stroke: 'line2',
        width: 1,
        ...(index % 2 === 1 ? { dash: [1, 3] } : {}),
      }),
    ),
    { kind: 'circle', x: cx, y: cy, r: 166, stroke: 'line2', width: 1 },
    { kind: 'circle', x: cx, y: cy, r: 181, stroke: 'ink3', width: 1 },
    strokes(around(2, 176.5, 181, 10), { stroke: 'line2', width: 1 }),
    strokes(around(10, 172, 181, 30), { stroke: 'ink3', width: 1 }),
    strokes(
      Array.from(
        { length: 12 },
        (_, index) => [polar(cx, cy, 166, index * 30), polar(cx, cy, 181, index * 30)] as const,
      ),
      { stroke: 'ink', width: 1.25 },
    ),
    strokes(
      bearings.map((degrees) => [polar(cx, cy, natural.core, degrees), polar(cx, cy, 166, degrees)] as const),
      { stroke: 'line2', width: 1 },
    ),
    // North.
    {
      kind: 'path',
      steps: path(
        [
          [cx - 8, cy - 181],
          [cx + 8, cy - 181],
          [cx, cy - 168],
        ],
        true,
      ),
      fill: 'ink',
    },
    // The rings' values stand half way between two bearings, where no petal is.
    ...ticks.map((tick): Shape => {
      const [x, y] = polar(cx, cy, at(tick), 180 / count);
      return {
        kind: 'text',
        x,
        y: y + 3,
        text: format(tick),
        size: labelSize,
        face: 'mono',
        fill: 'ink3',
        anchor: 'middle',
        halo: 'chart',
      };
    }),
  ];
}

function petalShapes(
  cx: number,
  cy: number,
  petals: readonly Petal[],
  at: (value: number) => number,
): Shapes {
  const each = 360 / petals.length;
  const corner = (index: number, side: -1 | 1, length: number) =>
    polar(cx, cy, Math.min(26, length * 0.7), index * each + (side * each) / 2);
  const outline = (index: number, value: number) =>
    path(
      [corner(index, -1, at(value)), polar(cx, cy, at(value), index * each), corner(index, 1, at(value))],
      false,
    );
  const before = petals.flatMap(({ before: value }, index) => (value == null ? [] : [{ index, value }]));
  return [
    ...petals.map(({ id, value }, index): Shape => {
      const centre: Point = [cx, cy];
      if (value === null) {
        return {
          kind: 'group',
          id: `petal-${id}`,
          shapes: [
            {
              kind: 'path',
              steps: path(
                [
                  centre,
                  corner(index, -1, at(30)),
                  polar(cx, cy, at(30), index * each),
                  corner(index, 1, at(30)),
                ],
                true,
              ),
              fill: 'card',
              stroke: 'ink3',
              width: 1,
              dash: [2, 3],
            },
          ],
        };
      }
      const tip = polar(cx, cy, at(value), index * each);
      // One half is filled and one is pale, as the points of a compass are drawn.
      return {
        kind: 'group',
        id: `petal-${id}`,
        shapes: [
          {
            kind: 'path',
            steps: path([centre, tip, corner(index, 1, at(value))], true),
            fill: 'magentaWash',
            stroke: 'magenta',
            width: 1,
          },
          {
            kind: 'path',
            steps: path([centre, corner(index, -1, at(value)), tip], true),
            fill: 'magenta',
            stroke: 'magenta',
            width: 1,
          },
        ],
      };
    }),
    ...before.map(
      ({ index, value }): Shape => ({
        kind: 'path',
        steps: outline(index, value),
        stroke: 'ink',
        width: 1,
        dash: [3, 2.5],
      }),
    ),
    ...before.map(({ index, value }): Shape => {
      const [x, y] = polar(cx, cy, at(value), index * each);
      return { kind: 'circle', x, y, r: 2.6, fill: 'card', stroke: 'ink', width: 1 };
    }),
    ...petals.flatMap(({ value }, index): Shapes => {
      if (value === null) return [];
      const [x, y] = polar(cx, cy, at(value), index * each);
      return [{ kind: 'circle', x, y, r: 3.4, fill: 'magenta', stroke: 'card', width: 1.5 }];
    }),
    { kind: 'circle', x: cx, y: cy, r: 5, fill: 'card', stroke: 'ink', width: 1.25 },
    { kind: 'circle', x: cx, y: cy, r: 1.4, fill: 'ink' },
  ];
}

interface Called {
  shapes: Shapes;
  box: { x: number; y: number; w: number; h: number };
}

/** The words of a petal, outside the dial, with a line to its bearing. */
function callout(petal: Petal, degrees: number, cx: number, cy: number, width: number): Called {
  const [sx, sy] = polar(cx, cy, 181, degrees);
  const upright = degrees === 0 || degrees === 180;
  const right = degrees < 180;
  const anchor = upright ? 'middle' : right ? 'start' : 'end';
  const x = upright ? cx : right ? cx + 188 : cx - 188;
  const room = upright ? Math.min(width - 16, 360) : Math.max(width / 2 - 194, 0);
  const small = { size: 12 };
  const detail =
    petal.value === null
      ? wrapText(petal.gap ?? '', room, small, 2)
      : petal.detail === undefined
        ? []
        : wrapText(petal.detail, room, small, 2);
  const h = 27 + (petal.value === null ? 0 : 27) + detail.length * 16 + (petal.survey ? 16 : 0);
  const y = degrees === 0 ? cy - 193 - h : degrees === 180 ? cy + 193 : clamp(sy - h / 2, 0, cy * 2 - h);
  const head: Run[] = [
    { text: bearingText(degrees), fill: 'magentaInk', strong: true },
    {
      text: fitText(petal.name.toUpperCase(), room - 44, { size: 11, face: 'mono', spacing: 0.9 }),
      before: 7,
    },
  ];
  const figure: Run[] = [
    { text: petal.says ?? '' },
    ...(petal.unit
      ? [{ text: petal.unit, face: 'text', size: 12, strong: false, fill: 'ink2', before: 5 } as const]
      : []),
    ...(petal.change
      ? [
          {
            text: petal.change.says,
            face: 'mono',
            size: 12,
            strong: false,
            fill: tones[petal.change.tone].text,
            before: 8,
          } as const,
        ]
      : []),
  ];
  let base = y + 13;
  const next = (by: number) => {
    base += by;
    return base;
  };
  const shapes: Shape[] = [
    { kind: 'text', x, y: base, text: head, size: 11, face: 'mono', spacing: 0.9, fill: 'ink2', anchor },
    ...(petal.value === null
      ? []
      : [
          {
            kind: 'text',
            x,
            y: next(27),
            text: figure,
            size: steps.titlePhone.fontSize,
            face: 'title',
            fill: 'ink',
            anchor,
          } as const,
        ]),
    ...detail.map((text): Shape => ({ kind: 'text', x, y: next(17), text, size: 12, fill: 'ink2', anchor })),
    ...(petal.survey
      ? [
          {
            kind: 'text',
            x,
            y: next(16),
            text: fitText(`◇ ${surveyText([petal.survey])}`, room, { size: labelSize, face: 'mono' }),
            size: labelSize,
            face: 'mono',
            fill: 'ink3',
            anchor,
          } as const,
        ]
      : []),
  ];
  const out = polar(cx, cy, upright ? 190 : 186, degrees);
  return {
    box: { x: upright ? x - room / 2 : right ? x : x - room, y, w: room, h },
    shapes: [
      line([[sx, sy], out], { stroke: 'ink', width: 1 }),
      { kind: 'circle', x: sx, y: sy, r: 2.2, fill: 'ink' },
      ...shapes,
    ],
  };
}

export function roseShapes({ petals, format }: Pick<RoseProps, 'petals' | 'format'>, width: number) {
  const called = width >= narrowest;
  const size = called ? width : 372;
  const baseHeight = called ? natural.height : 372;
  const cx = size / 2;
  const baseCy = baseHeight / 2;
  const { ticks, at } = roseScale(petals);
  const initialCallouts = called
    ? petals.map((petal, index) => callout(petal, bearing(index, petals.length), cx, baseCy, size))
    : [];
  const minY = Math.min(0, ...initialCallouts.map(({ box }) => box.y));
  const maxY = Math.max(baseHeight, ...initialCallouts.map(({ box }) => box.y + box.h));
  const topPad = minY < 0 ? Math.ceil(-minY + 8) : 0;
  const bottomPad = maxY > baseHeight ? Math.ceil(maxY - baseHeight + 8) : 0;
  const height = baseHeight + topPad + bottomPad;
  const cy = baseCy + topPad;
  const callouts = called
    ? petals.map((petal, index) => callout(petal, bearing(index, petals.length), cx, cy, size))
    : [];
  return {
    width: size,
    height,
    called,
    boxes: callouts.map(({ box }) => box),
    shapes: [
      ...dial(cx, cy, petals.length, ticks, at, format),
      ...petalShapes(cx, cy, petals, at),
      ...callouts.flatMap(({ shapes }) => shapes),
    ],
  };
}

const sentence = ({ name, says, unit, change, detail, gap, value }: Petal) =>
  [name, value === null ? gap : [says, unit].filter(Boolean).join(' '), change?.says, detail]
    .filter((part) => part !== undefined && part !== '')
    .join(', ');

export function Rose({ label, petals, format, words, form = 'drawing', anchor = 'rose' }: RoseProps) {
  const [width, onLayout] = useWidth(natural.width);
  const drawn = useMemo(() => roseShapes({ petals, format }, width), [petals, format, width]);
  const zoom = drawn.called ? 1 : Math.min(1, width / drawn.width);
  // The dial is not mirrored, so what lies over it is counted from the other side.
  const turned = useDirection() === 'rtl';
  const targets = petals.flatMap((petal, index): Target[] => {
    const box = drawn.boxes[index];
    const { onPress, href, call } = petal;
    return box
      ? [
          {
            anchor: `petal-${petal.id}`,
            label: sentence(petal),
            ...box,
            x: turned ? drawn.width - box.x - box.w : box.x,
            onPress,
            href,
            call,
          },
        ]
      : [];
  });
  // In the drawing each petal names its own source. Without one they stand under it, each of them once.
  const sources = new Map(
    petals.flatMap(({ survey }) => (survey === undefined ? [] : [[surveyText([survey]), survey] as const])),
  );
  const marks = sources.size === 0 ? null : <SurveyMark from={[...sources.values()]} />;
  if (form === 'words')
    return (
      <Framed anchor={anchor} label={label}>
        <Text tone="dim">{label}</Text>
        {marks}
      </Framed>
    );
  const table = (
    <DataTable
      caption={label}
      shown={form === 'table'}
      columns={[
        { head: words.surface },
        { head: words.now, numeric: true },
        { head: words.before, numeric: true },
      ]}
      rows={petals.map((petal) => ({
        id: petal.id,
        cells: [
          petal.name,
          petal.value === null
            ? (petal.gap ?? words.gap)
            : [petal.says ?? format(petal.value), petal.unit].filter(Boolean).join(' '),
          petal.before == null ? words.gap : format(petal.before),
        ],
      }))}
    />
  );
  if (form === 'table')
    return (
      <Framed anchor={anchor} label={label}>
        {table}
        {marks}
      </Framed>
    );
  return (
    <Framed anchor={anchor} label={label} onLayout={onLayout}>
      <View style={{ height: drawn.height * zoom, alignSelf: 'center', width: drawn.width * zoom }}>
        <Drawing
          shapes={drawn.shapes}
          width={drawn.width}
          height={drawn.height}
          zoom={zoom}
          label={label}
          mirrored={false}
        />
        <Targets targets={targets} size={drawn} zoom={zoom} />
      </View>
      {drawn.called
        ? null
        : petals.map((petal, index) => (
            <PetalRow key={petal.id} petal={petal} degrees={bearing(index, petals.length)} />
          ))}
      {table}
    </Framed>
  );
}

/** Under a rose that is too small for words around it, one row for each petal. */
function PetalRow({ petal, degrees }: { petal: Petal; degrees: number }) {
  const { colors } = useTheme();
  const { onPress, href, call, change } = petal;
  const press = { anchor: `petal-${petal.id}`, label: sentence(petal), onPress, href, call };
  const content = (
    <>
      <View style={{ width: 40 }}>
        <Text size="small" face="mono" weight={500} tone="magenta">
          {bearingText(degrees)}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text weight={600}>{petal.name}</Text>
        {petal.value === null || petal.detail !== undefined ? (
          <Text size="small" tone="dim">
            {petal.value === null ? petal.gap : petal.detail}
          </Text>
        ) : null}
        {petal.survey === undefined ? null : <SurveyMark from={[petal.survey]} />}
      </View>
      {petal.value === null ? null : (
        <View style={{ alignItems: 'flex-end' }}>
          <Text face="mono">{[petal.says, petal.unit].filter(Boolean).join(' ')}</Text>
          {change === undefined ? null : (
            <Text
              size="small"
              face="mono"
              tone={change.tone === 'quiet' ? 'faint' : change.tone === 'agent' ? 'sea' : change.tone}
            >
              {change.says}
            </Text>
          )}
        </View>
      )}
    </>
  );
  const row = {
    flexDirection: 'row',
    gap: 8,
    minHeight: 44,
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingTop: 8,
  } as const;
  if (onPress === undefined && href === undefined) return <Row {...press} style={row} content={content} />;
  return (
    <BarePress {...press} says style={() => row}>
      {() => content}
    </BarePress>
  );
}

function Row({
  anchor,
  label,
  style,
  content,
}: {
  anchor: string;
  label: string;
  style: ViewStyle;
  content: ReactNode;
}) {
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  return (
    <View ref={ref} testID={testID} style={style}>
      {content}
    </View>
  );
}
