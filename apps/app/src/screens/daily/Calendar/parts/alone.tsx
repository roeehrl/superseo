/** The horizon over one week of the month: how far the whole runs alone, with its first stop. 18a section 8.7. */
import { useEngine, useWords } from '@superseo/screens/define';
import { Col, Text } from '@superseo/ui';
import { Drawing, isNear, line, type Shapes, useWidth } from '@superseo/ui/charts';
import { View } from 'react-native';
import type { Beside } from './context.ts';
import { type Day, dayIn, noonOf } from './days.ts';

/** The space between two columns of the month. */
export const columnGap = 8;
const height = 10;
const middle = height / 2;
const separator = ' · ';

/** Where the line is in this week, in columns. Null: the whole does not run alone on any of its days. */
export function spanOf(
  days: readonly Day[],
  { runway, today, zone }: Pick<Beside, 'runway' | 'today' | 'zone'>,
): {
  readonly from: number;
  readonly to: number;
  readonly stop: number | null;
  readonly ends: boolean;
} | null {
  if (runway === null || runway.runs_alone_until === null) return null;
  const until = dayIn(runway.runs_alone_until, zone);
  const stop = runway.first_stop_at === null ? null : dayIn(runway.first_stop_at, zone);
  const on = days.flatMap(({ date }, column) => (date >= today && date <= until ? [column] : []));
  const [from] = on;
  const to = on.at(-1);
  if (from === undefined || to === undefined) return null;
  const at = stop === null ? -1 : days.findIndex(({ date }) => date === stop);
  return { from, to, stop: at === -1 ? null : at, ends: days[to]?.date === until };
}

/** The line itself, on the columns of the days under it. After the first stop it goes on thinner. */
function shapesOf(
  span: NonNullable<ReturnType<typeof spanOf>>,
  isPast: boolean,
  isSoon: boolean,
  width: number,
): Shapes {
  const column = (width - 6 * columnGap) / 7;
  const start = (place: number) => place * (column + columnGap);
  const centre = (place: number) => start(place) + column / 2;
  const from = start(span.from);
  const to = span.ends ? centre(span.to) : start(span.to) + column;
  const level = (a: number, b: number, thick: number) =>
    line(
      [
        [a, middle],
        [b, middle],
      ],
      { stroke: 'sea', width: thick },
    );
  return [
    ...(span.stop === null
      ? [level(from, to, isPast ? 1.5 : 4)]
      : [level(from, centre(span.stop), 4), level(centre(span.stop), to, 1.5)]),
    ...(span.stop === null
      ? []
      : ([
          { kind: 'circle', x: centre(span.stop), y: middle, r: 4, fill: isSoon ? 'magenta' : 'sea' },
        ] as const)),
    ...(span.ends
      ? [
          line(
            [
              [to, 0],
              [to, height],
            ],
            { stroke: 'sea', width: 2 },
          ),
        ]
      : []),
  ];
}

export function AloneThisWeek({ days, beside }: { days: readonly Day[]; beside: Beside }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const [width, onLayout] = useWidth(1100);
  const { runway, standing, zone, today } = beside;
  const span = spanOf(days, beside);
  if (span === null || runway?.runs_alone_until == null) return null;
  const [first] = days;
  const last = days.at(-1);
  const stop = runway.first_stop_at === null ? null : dayIn(runway.first_stop_at, zone);
  const isPast = stop !== null && first !== undefined && stop < first.date;
  const isSoon =
    runway.first_stop_at !== null && isNear(new Date(runway.first_stop_at).getTime(), clock.now().getTime());
  // What goes by itself on any day of this week that is not over.
  const covers = standing.filter(
    ({ paused, starts_at, ends_at }) =>
      paused === null &&
      dayIn(ends_at, zone) >= (first === undefined || first.date < today ? today : first.date) &&
      (starts_at === null || last === undefined || dayIn(starts_at, zone) <= last.date),
  );
  const names = covers.map(({ product, place, sentence }) =>
    product === null || place === null
      ? sentence
      : t('calendar.mark.standing', { product: product.name, place: place.name }),
  );
  return (
    <Col gap={2}>
      <View onLayout={onLayout}>
        <Drawing width={width} height={height} shapes={shapesOf(span, isPast, isSoon, width)} />
      </View>
      <Text size="tiny" tone="sea">
        {[
          t('calendar.alone.until', { day: format.day(noonOf(dayIn(runway.runs_alone_until, zone))) }),
          ...(names.length === 0 ? [] : [t('calendar.alone.by_itself', { what: format.list(names) })]),
        ].join(separator)}
      </Text>
    </Col>
  );
}
