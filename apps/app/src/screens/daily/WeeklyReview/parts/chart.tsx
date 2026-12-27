/** The week on one line for each standing approval: what left, what was held or removed, and where one stopped. */
import { useWords } from '@superseo/screens/define';
import { Card, useTheme } from '@superseo/ui';
import { type Lane, type LaneEvent, type LanePiece, Lanes } from '@superseo/ui/charts';
import { dayAfter, midnight, useProductOf, useStandingName, type Week } from './week.tsx';

const time = (at: string): number => new Date(at).getTime();

function useLanes(week: Week, from: number, to: number): readonly Lane[] {
  const { t, format } = useWords();
  const nameOf = useStandingName();
  const productOf = useProductOf();
  const isIn = (at: string) => time(at) >= from && time(at) < to;
  const says = (at: string, what: string) => t('weeklyReview.chart.event', { at: format.dateTime(at), what });
  const { working, paused } = week.standing;
  const known = [...working, ...paused];
  const { items } = week.went_out;
  // One that ended since is still named by what left or was held under it.
  const refs = [
    ...known,
    ...items.map(({ standing_approval: ref }) => ref),
    ...week.held.map(({ approval }) => approval.waits?.held_under ?? null),
  ].flatMap((ref) => (ref === null ? [] : [{ id: ref.id, sentence: ref.sentence }]));
  const all = [...new Map(refs.map((ref) => [ref.id, ref])).values()];

  const lanes = all.flatMap(({ id, sentence }): Lane[] => {
    const one = known.find((other) => other.id === id);
    const left = items.filter(({ standing_approval: ref }) => ref?.id === id);
    const held = week.held.filter(({ approval }) => approval.waits?.held_under?.id === id);
    const given = one?.given_at ?? null;
    const stopped = one?.paused ?? null;
    const begins = given === null ? from : Math.max(from, time(given));
    const stops = stopped === null ? to : Math.min(to, Math.max(from, time(stopped.at)));
    if (left.length + held.length === 0 && (begins >= to || stops <= from)) return [];
    const events: LaneEvent[] = [
      ...(given === null || !isIn(given)
        ? []
        : [
            {
              id: `${id}-given`,
              at: time(given),
              tone: 'ink' as const,
              kind: 'tick' as const,
              label: says(given, t('weeklyReview.chart.given')),
            },
          ]),
      ...left.map((item) => ({
        id: item.approval_id,
        at: time(item.left_at),
        tone: 'agent' as const,
        kind: 'dot' as const,
        label: says(item.left_at, item.title),
      })),
      ...left.flatMap(({ approval_id, title, placement }) =>
        placement === null || placement.removed === null || !isIn(placement.removed.at)
          ? []
          : [
              {
                id: `${approval_id}-removed`,
                at: time(placement.removed.at),
                tone: 'foul' as const,
                kind: 'ring' as const,
                label: says(placement.removed.at, t('weeklyReview.chart.removed', { title })),
              },
            ],
      ),
      ...held.map(({ approval }) => ({
        id: approval.id,
        at: time(approval.created_at),
        tone: 'ours' as const,
        kind: 'ring' as const,
        label: says(approval.created_at, t('weeklyReview.chart.held', { title: approval.title })),
      })),
      ...(stopped === null || !isIn(stopped.at)
        ? []
        : [
            {
              id: `${id}-stopped`,
              at: time(stopped.at),
              tone: 'ours' as const,
              kind: 'square' as const,
              label: says(
                stopped.at,
                t(stopped.trip === null ? 'weeklyReview.chart.paused' : 'weeklyReview.chart.stopped'),
              ),
              shown: true,
            },
          ]),
    ];
    const pieces: LanePiece[] = [
      ...(begins < stops
        ? [
            {
              from: begins,
              to: stops,
              tone: 'quiet' as const,
              kind: 'thin' as const,
              label: t('weeklyReview.chart.worked'),
            },
          ]
        : []),
      ...(stops < to
        ? [
            {
              from: Math.max(stops, begins),
              to,
              tone: 'quiet' as const,
              kind: 'dashed' as const,
              label: t('weeklyReview.chart.stood'),
            },
          ]
        : []),
    ];
    const place = productOf(one?.product?.id ?? left[0]?.product_id ?? null)?.place;
    return [
      {
        id,
        name:
          one?.product != null && one.place != null
            ? `${one.product.name} · ${one.place.name}`
            : one === undefined
              ? sentence
              : nameOf(one),
        detail: t('weeklyReview.chart.detail', {
          out: format.number(left.length),
          held: format.number(held.length),
        }),
        ...(place === undefined ? {} : { product: place }),
        pieces,
        events,
      },
    ];
  });
  const decided = week.decided_without.items.flatMap(({ id, title, defaulted_at: at }) =>
    at === null || !isIn(at)
      ? []
      : [{ id, at: time(at), tone: 'agent' as const, kind: 'diamond' as const, label: says(at, title) }],
  );
  return decided.length === 0
    ? lanes
    : [...lanes, { id: 'decided', name: t('weeklyReview.did.decided'), events: decided }];
}

export function WeekChart({ week }: { week: Week }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const from = midnight(week.week, week.time_zone);
  const to = midnight(dayAfter(week.ends_on, 1), week.time_zone);
  const lanes = useLanes(week, from, to);
  if (lanes.length === 0) return null;
  const days = Array.from({ length: 7 }, (_, at) => dayAfter(week.week, at));
  const mark = { tone: 'ours', mark: 'ring' } as const;
  const eventCount = lanes.reduce((sum, lane) => sum + (lane.events?.length ?? 0), 0);
  const label =
    width === 'phone' ? t('weeklyReview.chart.words', { count: eventCount }) : t('weeklyReview.chart.title');
  return (
    <Card title={t('weeklyReview.chart.title')}>
      <Lanes
        label={label}
        form={width === 'phone' ? 'words' : 'drawing'}
        from={from}
        to={to}
        ticks={days.map((day) => ({ at: midnight(day, week.time_zone), label: format.day(day) }))}
        shade={[{ from: midnight(dayAfter(week.week, 5), week.time_zone), to }]}
        lanes={lanes}
        legend={[
          { label: t('weeklyReview.did.went_out'), tone: 'agent', mark: 'dot' },
          { label: t('weeklyReview.did.held'), ...mark },
          { label: t('weeklyReview.did.removed'), tone: 'foul', mark: 'ring' },
          { label: t('weeklyReview.did.stopped'), tone: 'ours', mark: 'square' },
          { label: t('weeklyReview.did.decided'), tone: 'agent', mark: 'diamond' },
        ]}
        words={{ lane: t('weeklyReview.did.scope'), what: t('weeklyReview.chart.what') }}
        survey={{
          from: [{ source: t('weeklyReview.did.source.release'), date: format.day(week.ends_on) }],
        }}
        anchor="week-chart"
      />
    </Card>
  );
}
