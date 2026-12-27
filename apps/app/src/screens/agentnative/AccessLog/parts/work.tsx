/** Who was at work: a lane for each kind of caller and one for what was refused, each on its own scale. */
import type { WorkLane } from '@superseo/api-contract/ops/main/org';
import { useWords } from '@superseo/screens/define';
import { Card, Col, Cols, Empty, Row, Stack, Text, useTheme } from '@superseo/ui';
import { Chart, type Tone } from '@superseo/ui/charts';
import { type Activity, day, type Range } from './filter.ts';

const lanes = [
  { lane: 'people', words: 'accessLog.work.people', tone: 'ink' },
  { lane: 'platform', words: 'accessLog.work.platform', tone: 'agent' },
  { lane: 'coding_agents', words: 'accessLog.work.coding_agents', tone: 'agent' },
  { lane: 'support', words: 'accessLog.work.support', tone: 'watch' },
  { lane: 'refused', words: 'accessLog.work.refused', tone: 'foul' },
] as const satisfies readonly { lane: WorkLane; words: string; tone: Tone }[];

export function AtWork({
  activity,
  range,
  from,
  readAt,
}: {
  activity: Activity;
  range: Range;
  from: Date;
  readAt: Date | string;
}) {
  const { t, format } = useWords();
  const isPhone = useTheme().width === 'phone';
  // The server counts by whole hours of UTC, and a bar of a day is a day of UTC, as the logs keep them.
  const startOf = (at: number) => Math.floor(at / range.bar) * range.bar;
  const first = startOf(from.getTime());
  const last = startOf(new Date(readAt).getTime());
  const bars = Array.from(
    { length: (last - first) / range.bar + 1 },
    (_, index) => first + index * range.bar,
  );
  const at = (value: number) =>
    range.bar >= day
      ? format.day(new Date(value))
      : range.long > day
        ? format.dateTime(new Date(value))
        : format.time(new Date(value));
  const counted = lanes.map(({ lane, words, tone }) => {
    const sums = new Map<number, number>();
    for (const one of activity.by_hour) {
      if (one.lane !== lane) continue;
      const bar = startOf(new Date(one.hour).getTime());
      sums.set(bar, (sums.get(bar) ?? 0) + one.count);
    }
    const values = bars.map((x) => ({ x, y: sums.get(x) ?? 0 }));
    const total = [...sums.values()].reduce((sum, count) => sum + count, 0);
    return { lane, name: t(words), tone, values, total };
  });
  const quiet = counted.filter(({ total }) => total === 0).map(({ name }) => name);
  return (
    <Card
      title={t('accessLog.work.title')}
      note={t(range.by)}
      level={2}
      anchor="work"
      footer={<Text size="small">{t('accessLog.work.about')}</Text>}
    >
      {activity.total === 0 ? (
        <Empty>{t('accessLog.work.none')}</Empty>
      ) : (
        <Stack gap={16}>
          <Cols min={420} gap={24}>
            {counted
              .filter(({ total }) => total > 0)
              .map(({ lane, name, tone, values, total }) => {
                const top = values.reduce((best, value) => (value.y > best.y ? value : best));
                return (
                  <Col key={lane} gap={4}>
                    <Row wrap gap={8}>
                      <Text size="small" weight={600}>
                        {name}
                      </Text>
                      <Text size="tiny" tone="dim">
                        {t('accessLog.work.count', { count: total })}
                      </Text>
                    </Row>
                    <Chart
                      label={t('accessLog.work.says', {
                        lane: name,
                        total: format.number(total),
                        most: format.number(top.y),
                        at: at(top.x),
                      })}
                      anchor={`work-${lane}`}
                      height={84}
                      form={isPhone ? 'words' : 'drawing'}
                      series={[{ id: lane, label: name, kind: 'bar', tone, values }]}
                      x={{ format: at }}
                      y={{ format: (count) => format.number(count), whole: true }}
                      words={{ at: t('accessLog.work.at'), gap: t('gap.not_in_yet') }}
                      none={{ says: t('gap.not_in_yet') }}
                      survey={{
                        from: [{ source: t('accessLog.work.source'), date: format.dateTime(readAt) }],
                      }}
                    />
                  </Col>
                );
              })}
          </Cols>
          {quiet.length === 0 ? null : (
            <Text size="small" tone="dim">
              {t('accessLog.work.quiet', { lanes: format.list(quiet) })}
            </Text>
          )}
        </Stack>
      )}
    </Card>
  );
}
