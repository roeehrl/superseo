/** Bottom cards on Insights: earlier outcomes, next readings, mechanism checks, and Analyst rules. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RecordLink } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Cols,
  List,
  ListRow,
  ProductDot,
  productColor,
  Row,
  Stack,
  Table,
  Text,
  Timeline,
  type TimelineItem,
} from '@superseo/ui';

const { useRead, useGo } = screenHooks('Insights');

const checkResultChip = {
  fired: 'fair',
  did_not_fire: 'foul',
  unknown: 'watch',
} as const;

const checkResultWords = {
  fired: 'insights.checks.result.fired',
  did_not_fire: 'insights.checks.result.did_not_fire',
  unknown: 'insights.checks.result.unknown',
} as const;

const lessonStateWords = {
  proposed: 'insights.earlier.state.proposed',
  applied: 'insights.earlier.state.applied',
  waiting_review: 'insights.earlier.state.waiting_review',
  rejected: 'insights.earlier.state.rejected',
  rolled_back: 'insights.earlier.state.rolled_back',
  expired: 'insights.earlier.state.expired',
} as const;

const lessonStateChip = {
  proposed: 'watch',
  applied: 'fair',
  waiting_review: 'watch',
  rejected: 'plain',
  rolled_back: 'foul',
  expired: 'plain',
} as const;

const readingStateWords = {
  due: 'insights.readings.state.due',
  read: 'insights.readings.state.read',
  read_again: 'insights.readings.state.read_again',
} as const;

export function BottomCards({
  productId,
  products,
}: {
  productId: string | undefined;
  products: readonly Product[];
}) {
  const { t, format } = useWords();
  const go = useGo();

  const lessons = useRead(
    'lesson.list',
    { ...(productId === undefined ? {} : { product_id: productId }), limit: 5 },
    { events: ['lesson.*'] },
  );
  const calendar = useRead('queue.calendar', productId === undefined ? {} : { product_id: productId }, {
    events: ['task.*', 'insight.*', 'revision.*'],
  });
  const checks = useRead(
    'metric.check_list',
    { ...(productId === undefined ? {} : { product_id: productId }), limit: 10 },
    { events: ['metric_source.*', 'placement.*', 'task.*'] },
  );

  const rules = [
    t('insights.rules.1'),
    t('insights.rules.2'),
    t('insights.rules.3'),
    t('insights.rules.4'),
    t('insights.rules.5'),
    t('insights.rules.6'),
    t('insights.rules.7'),
  ];

  return (
    <Stack gap={24}>
      <Card
        title={t('insights.checks.title')}
        note={t('insights.checks.note')}
        level={2}
        body="flush"
        anchor="mechanism-checks"
      >
        <Reading read={checks}>
          {({ items, counts }) => (
            <Stack gap={0}>
              <Row wrap gap={12}>
                <Text size="small" tone="dim">
                  {t('insights.checks.counts', {
                    fired: format.number(counts.fired),
                    missed: format.number(counts.did_not_fire),
                    unknown: format.number(counts.unknown),
                  })}
                </Text>
              </Row>
              <Table
                label={t('insights.checks.title')}
                rows={items}
                keyOf={(row) => row.id}
                empty={
                  <Text size="small" tone="dim">
                    {t('insights.checks.empty')}
                  </Text>
                }
                columns={[
                  {
                    key: 'check',
                    head: t('insights.checks.col_check'),
                    share: 2,
                    cell: (row) => (
                      <Stack gap={2}>
                        <Text size="small" weight={600}>
                          {row.description}
                        </Text>
                        <Text size="tiny" face="mono" tone="faint">
                          {row.check}
                        </Text>
                      </Stack>
                    ),
                    text: (row) => `${row.description} ${row.check}`,
                  },
                  {
                    key: 'result',
                    head: t('insights.checks.col_result'),
                    cell: (row) => (
                      <Chip state={checkResultChip[row.result]}>{t(checkResultWords[row.result])}</Chip>
                    ),
                    text: (row) => t(checkResultWords[row.result]),
                  },
                  {
                    key: 'due',
                    head: t('insights.checks.col_due'),
                    numeric: true,
                    cell: (row) => format.day(row.due_by),
                    text: (row) => format.day(row.due_by),
                  },
                ]}
              />
            </Stack>
          )}
        </Reading>
      </Card>

      <Cols min={280} gap={16}>
        <Card
          title={t('insights.earlier.title')}
          level={2}
          body="flush"
          actions={
            <Button
              label={t('insights.earlier.ledger')}
              size="small"
              kind="ghost"
              iconEnd="right"
              href={go.to('Lessons', {})}
            />
          }
          anchor="earlier-insights"
        >
          <Reading read={lessons}>
            {({ items }) =>
              items.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('insights.earlier.empty')}
                </Text>
              ) : (
                <List label={t('insights.earlier.title')}>
                  {items.map((lesson) => {
                    const product =
                      lesson.product === null ? undefined : products.find((p) => p.id === lesson.product?.id);
                    return (
                      <ListRow
                        key={lesson.id}
                        lead={
                          product === undefined ? null : <ProductDot color={productColor(product.place)} />
                        }
                        title={lesson.statement}
                        meta={format.date(lesson.proposed.at)}
                        trail={
                          <Chip state={lessonStateChip[lesson.state]}>
                            {t(lessonStateWords[lesson.state])}
                          </Chip>
                        }
                      >
                        <RecordLink kind="lessons" id={lesson.id}>
                          {t('insights.earlier.ledger')}
                        </RecordLink>
                      </ListRow>
                    );
                  })}
                </List>
              )
            }
          </Reading>
        </Card>

        <Card
          title={t('insights.readings.title')}
          level={2}
          actions={
            <Button
              label={t('insights.readings.calendar')}
              size="small"
              kind="ghost"
              iconEnd="right"
              href={go.to('Calendar', {})}
            />
          }
          anchor="next-readings"
        >
          <Reading read={calendar}>
            {(data) => {
              const items: TimelineItem[] = data.days.flatMap((day) =>
                day.readings.map((reading) => {
                  const product = products.find((p) => p.id === reading.product_id);
                  const base = {
                    key: reading.id,
                    when: format.day(day.date),
                    title: product?.name ?? t('insights.readings.unknown_product'),
                    detail: `${t('insights.readings.window', {
                      from: format.day(reading.block_start),
                      to: format.day(reading.block_end),
                    })} · ${t(readingStateWords[reading.state])}`,
                  };
                  return reading.state === 'due'
                    ? { ...base, state: 'sea' as const, stateLabel: t(readingStateWords[reading.state]) }
                    : base;
                }),
              );
              if (items.length === 0) {
                return (
                  <Text size="small" tone="dim">
                    {t('insights.readings.empty')}
                  </Text>
                );
              }
              return <Timeline label={t('insights.readings.title')} items={items.slice(0, 8)} />;
            }}
          </Reading>
        </Card>

        <Card title={t('insights.rules.title')} level={2} anchor="analyst-rules">
          <Stack gap={8}>
            {rules.map((rule) => (
              <Text key={rule} size="small">
                {rule}
              </Text>
            ))}
          </Stack>
        </Card>
      </Cols>
    </Stack>
  );
}
