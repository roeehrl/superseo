/** Each queue: how deep it is, what runs, what failed and how long its oldest job waits. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Link, Mono, Row, Table, Text } from '@superseo/ui';
import { Spark } from '@superseo/ui/charts';
import { type QueueStats, type Stats, since } from './operations.ts';

const { useGo, useParams } = screenHooks('AdminOperations');

const minute = 60_000;

const overWords = {
  warn: 'adminOperations.queues.warn',
  page: 'adminOperations.queues.page',
} as const satisfies Record<NonNullable<QueueStats['over']>, string>;

export function Queues({ stats, chosen }: { stats: Stats; chosen: string | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const [params] = useParams();
  const oldest = ({ oldest_waiting_since: at }: QueueStats) =>
    at === null ? t('adminOperations.queues.nothing') : format.duration(since(at, stats.until), 'short');
  const lines = ({ alert }: QueueStats) =>
    alert === null
      ? t('adminOperations.queues.no_alert')
      : t('adminOperations.queues.alert', {
          warn: format.duration(alert.warn_minutes * minute, 'short'),
          page: format.duration(alert.page_minutes * minute, 'short'),
        });
  const count = (value: number | undefined) =>
    value === undefined ? t('adminOperations.queues.not_counted') : format.number(value);
  return (
    <Card
      title={t('adminOperations.queues.title')}
      level={2}
      body="flush"
      note={t('adminOperations.queues.about')}
      anchor="queues"
      footer={
        <Text size="small" tone="dim">
          {t('adminOperations.queues.foot')}
        </Text>
      }
    >
      <Table
        label={t('adminOperations.queues.title')}
        rows={stats.queues}
        keyOf={({ queue }) => queue}
        anchorOf={({ queue }) => `queue-${queue}`}
        selected={chosen ?? undefined}
        minWidth={720}
        columns={[
          {
            key: 'queue',
            head: t('adminOperations.queues.queue'),
            share: 2.4,
            text: ({ queue, about }) => `${queue}: ${about}`,
            cell: ({ queue, about, over, ...rest }) => (
              <Col gap={2}>
                <Row gap={8} wrap>
                  <Link href={go.to('AdminOperations', { ...params, queue })} face="mono" weight={600}>
                    {queue}
                  </Link>
                  {over === null ? null : (
                    <Chip state={over === 'page' ? 'foul' : 'watch'}>{t(overWords[over])}</Chip>
                  )}
                </Row>
                <Text size="small" tone="dim">
                  {about}
                </Text>
                <Text size="small" tone="faint">
                  {lines({ queue, about, over, ...rest })}
                </Text>
              </Col>
            ),
          },
          {
            key: 'trend',
            head: t('adminOperations.queues.trend'),
            share: 1.1,
            text: ({ points }) =>
              points.length === 0
                ? t('adminOperations.queues.not_counted')
                : t('adminOperations.queues.most', {
                    count: Math.max(...points.map(({ waiting }) => waiting)),
                  }),
            cell: ({ points }) =>
              points.length === 0 ? (
                <Text size="small" tone="faint">
                  {t('adminOperations.queues.not_counted')}
                </Text>
              ) : (
                <Spark
                  values={points.map(({ waiting }) => waiting)}
                  label={t('adminOperations.queues.most', {
                    count: Math.max(...points.map(({ waiting }) => waiting)),
                  })}
                />
              ),
          },
          {
            key: 'waiting',
            head: t('adminOperations.queues.waiting'),
            numeric: true,
            cell: ({ waiting }) => format.number(waiting),
          },
          {
            key: 'running',
            head: t('adminOperations.queues.running'),
            numeric: true,
            cell: ({ running }) => format.number(running),
          },
          {
            key: 'done',
            head: t('adminOperations.queues.done'),
            numeric: true,
            cell: ({ ended }) => count(ended?.done),
          },
          {
            key: 'failed',
            head: t('adminOperations.queues.failed'),
            numeric: true,
            text: ({ failed }) => format.number(failed),
            cell: ({ failed }) => (
              <Mono size="control" align="end" tone={failed === 0 ? 'dim' : 'foul'}>
                {format.number(failed)}
              </Mono>
            ),
          },
          {
            key: 'oldest',
            head: t('adminOperations.queues.oldest'),
            numeric: true,
            share: 1.2,
            cell: oldest,
          },
        ]}
      />
    </Card>
  );
}
