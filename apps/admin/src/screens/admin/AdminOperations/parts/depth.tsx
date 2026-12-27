/** The key figures, and the jobs waiting over time against the alert line. */
import { useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import { Card, Chip, Kpis, useTheme } from '@superseo/ui';
import { Chart, Spark } from '@superseo/ui/charts';
import { dot, type Stats, since } from './operations.ts';

const minute = 60_000;

/** The points with a break where no worker ran: a line over it would say something that nobody counted. */
export function withBreaks<Point extends { readonly at: string }>(
  points: readonly Point[],
  every: number,
  value: (point: Point) => number,
): { x: number; y: number | null }[] {
  const step = every * minute;
  return points.flatMap((point, place) => {
    const x = Date.parse(point.at);
    const before = points[place - 1];
    const isBroken = before !== undefined && x - Date.parse(before.at) > 1.5 * step;
    return [...(isBroken ? [{ x: x - step, y: null }] : []), { x, y: value(point) }];
  });
}

export function Figures({ stats }: { stats: Stats }) {
  const { t, format } = useWords();
  const { total, queues, range } = stats;
  const span = t(rangeWords[range]);
  const sum = (key: 'failed' | 'retrying') => queues.reduce((all, queue) => all + queue[key], 0);
  const oldest = queues
    .flatMap(({ oldest_waiting_since: at }) => (at === null ? [] : [at]))
    .sort()
    .at(0);
  const counted = <SourceMark from={[{ source: t('adminOperations.source.workers'), through: null }]} />;
  const queue = <SourceMark from={[{ source: t('adminOperations.source.queue'), through: null }]} />;
  const { ended } = total;
  return (
    <Kpis
      items={[
        {
          key: 'done',
          label: t('adminOperations.figure.done', { span }),
          value: ended === null ? '' : format.number(ended.done),
          ...(ended === null ? { gap: t('gap.not_in_yet') } : {}),
          source: ended === null ? t('adminOperations.figure.not_counted') : counted,
          anchor: 'figure-done',
        },
        {
          key: 'gave_up',
          label: t('adminOperations.figure.gave_up', { span }),
          value: ended === null ? '' : format.number(ended.failed),
          ...(ended === null
            ? { gap: t('gap.not_in_yet') }
            : { unit: t('adminOperations.figure.of', { all: format.number(ended.done + ended.failed) }) }),
          source: ended === null ? t('adminOperations.figure.not_counted') : counted,
          anchor: 'figure-gave-up',
        },
        {
          key: 'waiting',
          label: t('adminOperations.figure.waiting'),
          value: format.number(total.waiting),
          ...(total.points.length === 0
            ? {}
            : {
                drawing: (
                  <Spark
                    values={total.points.map(({ waiting }) => waiting)}
                    tone={total.is_over ? 'foul' : 'ink'}
                  />
                ),
              }),
          source:
            oldest === undefined
              ? t('adminOperations.figure.none_waits')
              : t('adminOperations.figure.oldest', {
                  time: format.duration(since(oldest, stats.until), 'short'),
                }),
          anchor: 'figure-waiting',
        },
        {
          key: 'retrying',
          label: t('adminOperations.figure.retrying'),
          value: format.number(sum('retrying')),
          source: queue,
          anchor: 'figure-retrying',
        },
        {
          key: 'failed',
          label: t('adminOperations.figure.failed'),
          value: format.number(sum('failed')),
          source: t('adminOperations.figure.failed_about'),
          anchor: 'figure-failed',
        },
      ]}
    />
  );
}

export const rangeWords = {
  '1h': 'adminOperations.range.1h',
  '24h': 'adminOperations.range.24h',
  '7d': 'adminOperations.range.7d',
} as const satisfies Record<Stats['range'], string>;

export function Depth({ stats }: { stats: Stats }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const { total, point_minutes, range } = stats;
  const { alert } = total;
  const values = withBreaks(total.points, point_minutes, ({ waiting }) => waiting);
  const most = total.points.reduce((top, { waiting }) => Math.max(top, waiting), 0);
  const line = t('adminOperations.depth.alert', {
    waiting: format.number(alert.waiting),
    time: format.duration(alert.for_minutes * minute, 'short'),
  });
  return (
    <Card
      title={t('adminOperations.depth.title')}
      level={2}
      anchor="queue-depth"
      note={t('adminOperations.depth.point', { time: format.duration(point_minutes * minute) })}
      actions={total.is_over ? <Chip state="foul">{t('adminOperations.depth.over')}</Chip> : undefined}
    >
      {values.length === 0 ? (
        <MissingNumber gone={{ gap: 'not_in_yet', why: t('adminOperations.depth.none') }} />
      ) : (
        <Chart
          form={width === 'phone' ? 'words' : 'drawing'}
          label={[
            t('adminOperations.depth.said', {
              most: format.number(most),
              now: format.number(total.waiting),
            }),
            line,
          ].join(dot)}
          series={[
            {
              id: 'waiting',
              label: t('adminOperations.depth.waiting'),
              kind: 'area',
              tone: 'ink',
              values,
            },
          ]}
          x={{
            format: (at) =>
              range === '7d'
                ? format.dateTime(new Date(at).toISOString())
                : format.time(new Date(at).toISOString()),
          }}
          y={{ format: (value) => format.number(value), whole: true }}
          rules={[{ at: alert.waiting, label: line, tone: 'foul' }]}
          words={{ at: t('adminOperations.depth.at'), gap: t('gap.not_in_yet') }}
          none={{ says: t('gap.not_in_yet'), why: t('adminOperations.depth.none') }}
          survey={{ from: [{ source: t('adminOperations.source.workers') }] }}
        />
      )}
    </Card>
  );
}
