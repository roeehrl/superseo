/** Next four weeks of dated steps for the campaign from `queue.calendar`. Chapter 18a section 9.4. */
import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { dayIn, plusDays, RouteMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Col, Empty, List, ListRow, Row, Stack, Tag, Text } from '@superseo/ui';
import { separator } from '../../ProductOverview/parts/shared.tsx';
import type { CampaignFull } from './campaign.ts';

const { useRead, useGo } = screenHooks('Campaign');

export function CalendarCard({ product, campaign }: { product: Product; campaign: CampaignFull }) {
  const { t, format, locale } = useWords();
  const { clock, platform } = useEngine();
  const go = useGo();
  const from = dayIn(clock.now().getTime(), platform.device.timeZone);
  const to = plusDays(from, 27);

  const read = useRead(
    'queue.calendar',
    { product_id: product.id, from, to },
    { events: ['task.*', 'approval.*', 'standing.*', 'decision.*'] },
  );

  return (
    <Card
      title={t('campaign.cal.title')}
      level={2}
      note={t('campaign.cal.note', { from: format.day(from), to: format.day(to) })}
      body="flush"
      anchor="calendar"
      actions={
        <Button
          label={t('campaign.cal.open')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Calendar', { product: product.key, from })}
          anchor="open-calendar"
        />
      }
      footer={
        <Text size="small" tone="dim">
          {t('campaign.cal.foot')}
        </Text>
      }
    >
      <Reading read={read}>
        {(calendar) => {
          const relevant = calendar.days
            .map((day) => {
              const tasks = day.tasks.filter(({ campaign_id }) => campaign_id === campaign.id);
              const taskIds = new Set(tasks.map(({ id }) => id));
              const leaving = day.leaving.filter(
                (item) => item.task_id !== null && taskIds.has(item.task_id),
              );
              const gates = day.gates.filter((gate) => taskIds.has(gate.task_id));
              const readings = day.readings;
              const changes = day.dated_changes.filter(({ what }) => what !== null);
              const total = tasks.length + leaving.length + gates.length + readings.length + changes.length;
              return { day, tasks, leaving, gates, readings, changes, total };
            })
            .filter(({ total }) => total > 0);

          if (relevant.length === 0) {
            return <Empty icon="calendar">{t('campaign.cal.empty')}</Empty>;
          }

          return (
            <List label={t('campaign.cal.title')}>
              {relevant.map(({ day, tasks, leaving, gates, readings, changes }, at) => (
                <ListRow
                  key={day.date}
                  title={format.day(day.date)}
                  top
                  last={at === relevant.length - 1}
                  lead={
                    day.date === calendar.today ? (
                      <Tag look="shallows">{t('campaign.cal.today')}</Tag>
                    ) : undefined
                  }
                >
                  <Stack gap={6}>
                    {tasks.map((task) => (
                      <Row key={task.id} wrap gap={8} align="center">
                        {task.route === null ? null : <RouteMark route={task.route} />}
                        <Text size="small" weight={600}>
                          {task.title}
                        </Text>
                      </Row>
                    ))}
                    {leaving.map((item) => (
                      <Text key={item.approval_id} size="small" tone="dim">
                        {[
                          item.title,
                          t('campaign.cal.leaving', { time: format.dateTime(item.leaves_at) }),
                        ].join(separator)}
                      </Text>
                    ))}
                    {gates.map((gate) => (
                      <Text key={gate.id} size="small" tone="watch">
                        {t('campaign.cal.gate', { says: gate.says })}
                      </Text>
                    ))}
                    {readings.map((reading) => (
                      <Text key={reading.id} size="small" tone="dim">
                        {t('campaign.cal.reading', { state: stateWord(locale, 'readings', reading.state) })}
                      </Text>
                    ))}
                    {changes.map((change) => (
                      <Col key={change.id} gap={0}>
                        <Text size="small" tone="dim">
                          {t('campaign.cal.change', { title: change.what?.title ?? '' })}
                        </Text>
                      </Col>
                    ))}
                  </Stack>
                </ListRow>
              ))}
            </List>
          );
        }}
      </Reading>
    </Card>
  );
}
