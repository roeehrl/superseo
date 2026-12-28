/** Where the product is found: the rose with one petal for each surface, and the answer in a sentence. 18a §9.1. */
import { gapWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Card,
  Col,
  Delta,
  Display,
  Facts,
  Note,
  PageHead,
  Row,
  Rule,
  Stack,
  Text,
  useDirection,
  useTheme,
} from '@superseo/ui';
import {
  bearingText,
  clamp,
  DataTable,
  Drawing,
  Legend,
  labelSize,
  line,
  logScale,
  logTicks,
  type Petal,
  type Point,
  type Run,
  type Shape,
  type Shapes,
  type Step,
  type Survey,
  SurveyMark,
  strokes,
  surveyText,
  type Target,
  Targets,
  tones,
  useWidth,
  wrapText,
} from '@superseo/ui/charts';
import { useMemo } from 'react';
import { View } from 'react-native';
import {
  type Overview,
  type Surface,
  type SurfaceReading,
  surfaceWords,
  useNumbers,
  useSurfacePage,
  type Window,
} from './overview.ts';

const { useGo } = screenHooks('ProductOverview');

const unitWords = {
  search: 'productOverview.unit.clicks',
  answers: 'productOverview.unit.visits',
  stores: 'productOverview.unit.installs',
  oss: 'productOverview.unit.cloners',
  communities: 'productOverview.unit.clicks',
  outreach: 'productOverview.unit.conversations',
  site: 'productOverview.unit.visits',
} as const satisfies Record<Surface, string>;

interface Standing {
  readonly strongest: SurfaceReading | null;
  readonly rising: SurfaceReading | null;
  readonly started: readonly SurfaceReading[];
  readonly holding: readonly SurfaceReading[];
}

/**
 * What stands out among the ways to the product. The product's own site is no way to it: its figure counts every visit,
 * wherever the visitor came from.
 */
function useStanding(readings: Overview['readings']): Standing {
  const { surfaceMoved } = useNumbers();
  const ways = readings.filter(({ surface, value }) => surface !== 'site' && (value ?? 0) > 0);
  const most = (list: readonly SurfaceReading[], of: (one: SurfaceReading) => number) =>
    list.reduce<SurfaceReading | null>(
      (best, one) => (best === null || of(one) > of(best) ? one : best),
      null,
    );
  const up = ways.filter((one) => {
    const { isUp, before } = surfaceMoved(one);
    return isUp === true && before !== null && before > 0;
  });
  const strongest = most(ways, ({ value }) => value ?? 0);
  return {
    strongest,
    rising: most(up, (one) => (one.value ?? 0) / (surfaceMoved(one).before ?? 1)),
    started: ways.filter((one) => surfaceMoved(one).before === 0),
    // What is the strongest already says enough of itself.
    holding: ways.filter(
      (one) => one !== strongest && one.readings[0]?.change === 'within' && surfaceMoved(one).before !== null,
    ),
  };
}

const bearing = (index: number, count: number): number => Math.round((index * 360) / count);
const turn = (degrees: number) => ((degrees - 90) * Math.PI) / 180;
const polar = (x: number, y: number, r: number, degrees: number): Point => [
  x + r * Math.cos(turn(degrees)),
  y + r * Math.sin(turn(degrees)),
];
const closedPath = (points: readonly Point[], closed: boolean): Step[] => [
  ...points.map(([x, y], index): Step => [index === 0 ? 'M' : 'L', x, y]),
  ...(closed ? [['Z'] as const] : []),
];

const roseNatural = { width: 920, height: 500, reach: 132, core: 18, innerRing: 148, outerRing: 162 };

function scaleForRose(petals: readonly Petal[]) {
  const known = petals.flatMap(({ value, before }) => [value ?? 0, before ?? 0]).filter((value) => value > 0);
  const largest = Math.max(10, ...known);
  const ticks = logTicks(largest, 10);
  const top = Math.max(ticks.at(-1) ?? largest, largest);
  const scale = logScale([3, top], [roseNatural.core, roseNatural.reach]);
  return {
    ticks,
    at: (value: number) =>
      value > 0 ? clamp(scale.at(value), roseNatural.core * 0.6, roseNatural.reach) : roseNatural.core * 0.6,
  };
}

function ExposureRose({
  label,
  petals,
  format,
  words,
  form,
}: {
  label: string;
  petals: readonly Petal[];
  format: (value: number) => string;
  words: { surface: string; now: string; before: string; gap: string };
  form: 'drawing' | 'words';
}) {
  const [width, onLayout] = useWidth(roseNatural.width);
  const turned = useDirection() === 'rtl';

  const drawn = useMemo(() => {
    const size = Math.max(width, 640);
    const baseHeight = roseNatural.height;
    const cx = size / 2;
    const baseCy = baseHeight / 2;
    const count = Math.max(petals.length, 1);
    const each = 360 / count;
    const { ticks, at } = scaleForRose(petals);

    const buildCallout = (petal: Petal, degrees: number, cy: number) => {
      const [sx, sy] = polar(cx, cy, roseNatural.outerRing, degrees);
      const upright = degrees === 0 || degrees === 180;
      const right = degrees < 180;
      const anchor = upright ? 'middle' : right ? 'start' : 'end';
      const offset = roseNatural.outerRing + 18;
      const x = upright ? cx : right ? cx + offset : cx - offset;
      const room = upright ? Math.min(size - 24, 380) : Math.max(size / 2 - offset - 12, 160);
      const detailLines =
        petal.value === null
          ? wrapText(petal.gap ?? '', room, { size: 12 }, 2)
          : petal.detail === undefined
            ? []
            : wrapText(petal.detail, room, { size: 12 }, 2);
      const surveyLines =
        petal.survey === undefined
          ? []
          : wrapText(`◇ ${surveyText([petal.survey])}`, room, { size: labelSize, face: 'mono' }, 2);
      const h = 26 + (petal.value === null ? 0 : 26) + detailLines.length * 16 + surveyLines.length * 14;
      const y =
        degrees === 0
          ? cy - roseNatural.outerRing - 16 - h
          : degrees === 180
            ? cy + roseNatural.outerRing + 16
            : clamp(sy - h / 2, 0, cy * 2 - h);
      const head: Run[] = [
        { text: bearingText(degrees), fill: 'magentaInk', strong: true },
        { text: petal.name.toUpperCase(), before: 7 },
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
      const out = polar(cx, cy, roseNatural.outerRing + (upright ? 12 : 10), degrees);
      const shapes: Shape[] = [
        line([[sx, sy], out], { stroke: 'ink', width: 1 }),
        { kind: 'circle', x: sx, y: sy, r: 2.2, fill: 'ink' },
        { kind: 'text', x, y: base, text: head, size: 11, face: 'mono', spacing: 0.9, fill: 'ink2', anchor },
        ...(petal.value === null
          ? []
          : [
              {
                kind: 'text',
                x,
                y: next(25),
                text: figure,
                size: 21,
                face: 'title',
                fill: 'ink',
                anchor,
              } as const,
            ]),
        ...detailLines.map(
          (text): Shape => ({ kind: 'text', x, y: next(16), text, size: 12, fill: 'ink2', anchor }),
        ),
        ...surveyLines.map(
          (text): Shape => ({
            kind: 'text',
            x,
            y: next(14),
            text,
            size: labelSize,
            face: 'mono',
            fill: 'ink3',
            anchor,
          }),
        ),
      ];
      return {
        box: { x: upright ? x - room / 2 : right ? x : x - room, y, w: room, h },
        shapes,
      };
    };

    const initial = petals.map((petal, index) => buildCallout(petal, bearing(index, count), baseCy));
    const minY = Math.min(0, ...initial.map(({ box }) => box.y));
    const maxY = Math.max(baseHeight, ...initial.map(({ box }) => box.y + box.h));
    const topPad = minY < 0 ? Math.ceil(-minY + 12) : 0;
    const bottomPad = maxY > baseHeight ? Math.ceil(maxY - baseHeight + 12) : 0;
    const height = baseHeight + topPad + bottomPad;
    const cy = baseCy + topPad;
    const callouts = petals.map((petal, index) => buildCallout(petal, bearing(index, count), cy));

    const around = (step: number, from: number, to: number, skip: number) =>
      Array.from({ length: 360 / step }, (_, index) => index * step)
        .filter((degrees) => degrees % skip !== 0)
        .map((degrees) => [polar(cx, cy, from, degrees), polar(cx, cy, to, degrees)] as const);

    const corner = (index: number, side: -1 | 1, length: number) =>
      polar(cx, cy, Math.min(20, length * 0.6), index * each + (side * each) / 2);

    const dialShapes: Shapes = [
      { kind: 'circle', x: cx, y: cy, r: roseNatural.outerRing, fill: 'chart' },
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
      { kind: 'circle', x: cx, y: cy, r: roseNatural.innerRing, stroke: 'line2', width: 1 },
      { kind: 'circle', x: cx, y: cy, r: roseNatural.outerRing, stroke: 'ink3', width: 1 },
      strokes(around(2, roseNatural.outerRing - 4.5, roseNatural.outerRing, 10), {
        stroke: 'line2',
        width: 1,
      }),
      strokes(around(10, roseNatural.outerRing - 9, roseNatural.outerRing, 30), { stroke: 'ink3', width: 1 }),
      strokes(
        Array.from(
          { length: 12 },
          (_, index) =>
            [
              polar(cx, cy, roseNatural.innerRing, index * 30),
              polar(cx, cy, roseNatural.outerRing, index * 30),
            ] as const,
        ),
        { stroke: 'ink', width: 1.25 },
      ),
      strokes(
        petals.map(
          (_, index) =>
            [
              polar(cx, cy, roseNatural.core, bearing(index, count)),
              polar(cx, cy, roseNatural.innerRing, bearing(index, count)),
            ] as const,
        ),
        { stroke: 'line2', width: 1 },
      ),
      {
        kind: 'path',
        steps: closedPath(
          [
            [cx - 7, cy - roseNatural.outerRing],
            [cx + 7, cy - roseNatural.outerRing],
            [cx, cy - roseNatural.innerRing - 2],
          ],
          true,
        ),
        fill: 'ink',
      },
      ...ticks.map((tick): Shape => {
        const radius = tick === ticks.at(-1) ? roseNatural.innerRing - 10 : at(tick);
        const [tx, ty] = polar(cx, cy, radius, each / 2);
        return {
          kind: 'text',
          x: tx,
          y: ty + 3,
          text: format(tick),
          size: labelSize,
          face: 'mono',
          fill: 'ink3',
          anchor: 'middle',
          halo: 'chart',
        };
      }),
    ];

    const wedges: Shapes = [
      ...petals.map(({ id, value }, index): Shape => {
        const centre: Point = [cx, cy];
        if (value === null) {
          return {
            kind: 'group',
            id: `petal-${id}`,
            shapes: [
              {
                kind: 'path',
                steps: closedPath(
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
        return {
          kind: 'group',
          id: `petal-${id}`,
          shapes: [
            {
              kind: 'path',
              steps: closedPath([centre, tip, corner(index, 1, at(value))], true),
              fill: 'magentaWash',
              stroke: 'magenta',
              width: 1,
            },
            {
              kind: 'path',
              steps: closedPath([centre, corner(index, -1, at(value)), tip], true),
              fill: 'magenta',
              stroke: 'magenta',
              width: 1,
            },
          ],
        };
      }),
      ...petals.flatMap(({ before: value }, index): Shapes => {
        if (value == null) return [];
        const tip = polar(cx, cy, at(value), index * each);
        return [
          {
            kind: 'path',
            steps: closedPath([corner(index, -1, at(value)), tip, corner(index, 1, at(value))], false),
            stroke: 'ink',
            width: 1,
            dash: [3, 2.5],
          },
          { kind: 'circle', x: tip[0], y: tip[1], r: 2.6, fill: 'card', stroke: 'ink', width: 1 },
        ];
      }),
      ...petals.flatMap(({ value }, index): Shapes => {
        if (value === null) return [];
        const [px, py] = polar(cx, cy, at(value), index * each);
        return [{ kind: 'circle', x: px, y: py, r: 3.4, fill: 'magenta', stroke: 'card', width: 1.5 }];
      }),
      { kind: 'circle', x: cx, y: cy, r: 5, fill: 'card', stroke: 'ink', width: 1.25 },
      { kind: 'circle', x: cx, y: cy, r: 1.4, fill: 'ink' },
    ];

    return {
      width: size,
      height,
      boxes: callouts.map(({ box }) => box),
      shapes: [...dialShapes, ...wedges, ...callouts.flatMap(({ shapes }) => shapes)],
    };
  }, [petals, format, width]);

  const zoom = Math.min(1, width / drawn.width);
  const sources = new Map<string, Survey>(
    petals.flatMap(({ survey }) => (survey === undefined ? [] : [[surveyText([survey]), survey] as const])),
  );
  const targets = petals.flatMap((petal, index): Target[] => {
    const box = drawn.boxes[index];
    if (box === undefined) return [];
    const summary = [
      petal.name,
      petal.value === null ? petal.gap : [petal.says, petal.unit].filter(Boolean).join(' '),
      petal.change?.says,
      petal.detail,
    ]
      .filter((part) => part !== undefined && part !== '')
      .join(', ');
    return [
      {
        anchor: `petal-${petal.id}`,
        label: summary,
        ...box,
        x: turned ? drawn.width - box.x - box.w : box.x,
        ...(petal.href === undefined ? {} : { href: petal.href }),
      },
    ];
  });

  if (form === 'words') {
    return (
      <Stack gap={8} anchor="rose" label={label}>
        <Text tone="dim">{label}</Text>
        {sources.size === 0 ? null : <SurveyMark from={[...sources.values()]} />}
      </Stack>
    );
  }

  return (
    <Stack gap={8} anchor="rose" label={label}>
      <View onLayout={onLayout} style={{ width: '100%', alignItems: 'center' }}>
        <View style={{ width: drawn.width * zoom, height: drawn.height * zoom }}>
          <Drawing
            shapes={drawn.shapes}
            width={drawn.width}
            height={drawn.height}
            zoom={zoom}
            label={label}
            mirrored={false}
          />
          <Targets targets={targets} size={{ width: drawn.width, height: drawn.height }} zoom={zoom} />
        </View>
      </View>
      <DataTable
        caption={label}
        shown={false}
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
    </Stack>
  );
}

function Dial({ data, product, window }: { data: Overview; product: Product; window: Window }) {
  const { t, format, locale } = useWords();
  const { width } = useTheme();
  const { say, surfaceMoved } = useNumbers();
  const pageOf = useSurfacePage(product.key, window);
  const go = useGo();
  const petals = data.readings.map((one): Petal => {
    const { surface, value, readings, beside } = one;
    const [first] = readings;
    const isOff = value === null && first?.state === 'not_connected';
    const { before, says, isUp } = surfaceMoved(one);
    const details = beside.flatMap((other) => {
      const read = say(other);
      return read === null ? [] : [t('productOverview.rose.beside', { name: other.name, value: read })];
    });
    const surveySource =
      surface === 'answers' ? t('productOverview.rose.source_answers') : (first?.source ?? '');
    return {
      id: surface,
      name: t(surfaceWords[surface]),
      value,
      unit: t(unitWords[surface]),
      href: isOff ? go.to('Connections', {}) : pageOf(surface),
      before,
      ...(value === null ? {} : { says: format.number(value) }),
      ...(says === null
        ? {}
        : { change: { says, tone: isUp === null ? 'quiet' : isUp ? 'fair' : 'foul' } as const }),
      ...(details.length === 0 ? {} : { detail: format.list(details, 'unit') }),
      ...(value !== null
        ? {}
        : {
            gap:
              data.first_reading_on !== null
                ? t('productOverview.first_reading', { day: format.day(data.first_reading_on) })
                : (one.why ?? gapWord(locale, isOff ? 'not_connected' : 'not_in_yet')),
          }),
      ...(first === undefined || value === null
        ? {}
        : {
            survey: {
              source: surveySource,
              ...(first.last_day === null
                ? {}
                : { date: t('productOverview.to_day', { day: format.day(first.last_day) }) }),
            },
          }),
    };
  });
  const said = petals.map(({ name, value, says, unit, gap }) =>
    value === null ? `${name}: ${gap ?? ''}` : `${name}: ${says ?? ''} ${unit ?? ''}`,
  );
  return (
    <ExposureRose
      label={t('productOverview.rose.label', {
        product: product.name,
        from: format.day(data.window.from),
        to: format.day(data.window.to),
        readings: format.list(said),
      })}
      petals={petals}
      format={(value) => format.number(value)}
      words={{
        surface: t('productOverview.rose.surface'),
        now: t('productOverview.rose.now'),
        before: t('productOverview.rose.before'),
        gap: t('productOverview.rose.gap'),
      }}
      form={width === 'phone' ? 'words' : 'drawing'}
    />
  );
}

/** The answer beside the drawing: how much, what stands out, and how the drawing is read. */
function Answer({ data }: { data: Overview }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const { surfaceMoved } = useNumbers();
  const { strongest, rising, started, holding } = useStanding(data.readings);
  const site = data.readings.find(({ surface }) => surface === 'site');
  const siteMoved = site === undefined ? null : surfaceMoved(site);
  const bearingOf = (one: SurfaceReading) =>
    bearingText(Math.round((data.readings.indexOf(one) * 360) / data.readings.length));
  const line = (one: SurfaceReading, says: string) => (
    <Text size="small">
      {t('productOverview.rose.line', {
        bearing: bearingOf(one),
        surface: t(surfaceWords[one.surface]),
        says,
      })}
    </Text>
  );
  const change = (one: SurfaceReading) => {
    const { before } = surfaceMoved(one);
    if (before === null || one.value === null) return format.number(one.value ?? 0);
    return t('productOverview.rose.from_to', {
      before: format.number(before),
      now: format.number(one.value),
    });
  };
  const previous = data.readings
    .flatMap(({ readings }) => readings)
    .find(({ previous_window }) => previous_window !== null)?.previous_window;
  return (
    <Stack gap={16}>
      {site?.value == null ? null : (
        <Row gap={12} align="end" wrap>
          <Display>{format.number(site.value)}</Display>
          <Stack gap={2}>
            <Text size="small" tone="dim">
              {t('productOverview.rose.site_visits')}
            </Text>
            {siteMoved?.says == null ? null : (
              <Delta good={siteMoved.isUp}>
                {t('productOverview.rose.against_before', { change: siteMoved.says })}
              </Delta>
            )}
          </Stack>
        </Row>
      )}
      <Text tone="dim">{t('productOverview.rose.about')}</Text>
      <Facts
        termWidth={104}
        items={[
          ...(strongest === null
            ? []
            : [
                {
                  key: 'strongest',
                  term: t('productOverview.rose.strongest'),
                  value: line(
                    strongest,
                    `${format.number(strongest.value ?? 0)} ${t(unitWords[strongest.surface])}`,
                  ),
                },
              ]),
          ...(rising === null
            ? []
            : [
                {
                  key: 'rising',
                  term: t('productOverview.rose.rising'),
                  value: line(rising, change(rising)),
                },
              ]),
          ...started.slice(0, 1).map((one) => ({
            key: 'new',
            term: t('productOverview.rose.new'),
            value: line(one, change(one)),
          })),
          ...holding.slice(0, 1).map((one) => ({
            key: 'holding',
            term: t('productOverview.rose.holding'),
            value: line(one, change(one)),
          })),
        ]}
      />
      {width === 'phone' ? null : (
        <>
          <Rule />
          <Legend
            entries={[
              { label: t('productOverview.rose.now'), tone: 'ours', mark: 'bar' },
              {
                label:
                  previous == null
                    ? t('productOverview.rose.before')
                    : t('productOverview.rose.before_days', {
                        from: format.day(previous.from),
                        to: format.day(previous.to),
                      }),
                tone: 'ink',
                mark: 'dashed',
              },
            ]}
          />
          <Text size="small" tone="dim">
            {t('productOverview.rose.rings')}
          </Text>
        </>
      )}
      <Text size="tiny" tone="faint">
        {t('productOverview.rose.site_about')}
      </Text>
    </Stack>
  );
}

/** The title of the page: through what the product is found, and what grew most. */
function useTitle(data: Overview | null, product: Product): string {
  const { t } = useWords();
  const { strongest, rising } = useStanding(data?.readings ?? []);
  if (data === null) return t('productOverview.title.loading', { product: product.name });
  if (strongest === null) return t('productOverview.title.nothing', { product: product.name });
  const found = t('productOverview.title.found', {
    product: product.name,
    surface: t(surfaceWords[strongest.surface]),
  });
  return rising === null
    ? found
    : `${found} ${t('productOverview.title.rising', { surface: t(surfaceWords[rising.surface]) })}`;
}

export function WhereFound({
  read,
  product,
  window,
}: {
  read: Read<Overview>;
  product: Product;
  window: Window;
}) {
  const { t, format } = useWords();
  const data = read.state === 'ready' ? read.data : null;
  const title = useTitle(data, product);
  const answer = (
    <Col gap={16}>
      <PageHead
        eyebrow={
          data === null
            ? undefined
            : t('productOverview.eyebrow', {
                from: format.day(data.window.from),
                to: format.day(data.window.to),
              })
        }
        title={title}
      />
      <Reading read={read}>
        {(found) => (
          <Stack gap={16}>
            {found.first_reading_on === null ? null : (
              <Note
                icon="calendar"
                anchor="first-reading"
                title={t('productOverview.first_reading', { day: format.day(found.first_reading_on) })}
              >
                <Text>{t('productOverview.first_reading_about')}</Text>
              </Note>
            )}
            <Answer data={found} />
          </Stack>
        )}
      </Reading>
    </Col>
  );
  const dial = data === null ? null : <Dial data={data} product={product} window={window} />;
  return (
    <Card label={t('productOverview.rose.title')}>
      <Stack gap={24}>
        {answer}
        {dial}
      </Stack>
    </Card>
  );
}
