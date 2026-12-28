/** Next four weeks of dated steps for the campaign from `queue.calendar`. Chapter 18a section 9.4. */
import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { dayIn, plusDays, RouteMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Col, List, ListRow, Row, Stack, Tag, Text, useTheme } from '@superseo/ui';
import { View } from 'react-native';
import { separator } from '../../ProductOverview/parts/shared.tsx';
import type { CampaignFull } from './campaign.ts';

const { useRead, useGo } = screenHooks('Campaign');

const weekdayKeys = [
  'campaign.cal.weekday.mon',
  'campaign.cal.weekday.tue',
  'campaign.cal.weekday.wed',
  'campaign.cal.weekday.thu',
  'campaign.cal.weekday.fri',
  'campaign.cal.weekday.sat',
  'campaign.cal.weekday.sun',
] as const;

const mondayOf = (day: string): string => {
  const dayOfWeek = new Date(Date.parse(`${day}T00:00:00.000Z`)).getUTCDay();
  return plusDays(day, -((dayOfWeek + 6) % 7));
};

export function CalendarCard({ product, campaign }: { product: Product; campaign: CampaignFull }) {
  const { t, format, locale } = useWords();
  const { clock, platform } = useEngine();
  const { width, colors } = useTheme();
  const go = useGo();
  const today = dayIn(clock.now().getTime(), platform.device.timeZone);
  const from = mondayOf(today);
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
          const dayByDate = new Map(calendar.days.map((day) => [day.date, day]));
          const allDays = Array.from({ length: 28 }, (_, index) => {
            const date = plusDays(from, index);
            const day = dayByDate.get(date);
            const tasks = (day?.tasks ?? []).filter(({ campaign_id }) => campaign_id === campaign.id);
            const taskIds = new Set(tasks.map(({ id }) => id));
            const leaving = (day?.leaving ?? []).filter(
              (item) => item.task_id !== null && taskIds.has(item.task_id),
            );
            const gates = (day?.gates ?? []).filter((gate) => taskIds.has(gate.task_id));
            const readings = day?.readings ?? [];
            const changes = (day?.dated_changes ?? []).filter(({ what }) => what !== null);
            const total = tasks.length + leaving.length + gates.length + readings.length + changes.length;
            return { date, tasks, leaving, gates, readings, changes, total };
          });
          const routesUsed = [
            ...new Set(
              allDays.flatMap(({ tasks }) => tasks.flatMap(({ route }) => (route === null ? [] : [route]))),
            ),
          ];
          const legendRoutes = routesUsed.length > 0 ? routesUsed : (['api', 'by_hand'] as const);
          const relevant = allDays.filter(({ total }) => total > 0);

          const legendBar = (
            <View
              style={{
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderBottomWidth: 1,
                borderColor: colors.line,
                backgroundColor: colors.chart,
              }}
            >
              <Row wrap gap={12} align="center">
                <Text size="tiny" face="mono" tone="faint">
                  {t('campaign.cal.legend')}
                </Text>
                {legendRoutes.map((route) => (
                  <RouteMark key={route} route={route} />
                ))}
              </Row>
            </View>
          );

          if (width === 'phone') {
            return (
              <Stack gap={0}>
                {legendBar}
                {relevant.length === 0 ? (
                  <Stack pad={16}>
                    <Text size="small" tone="dim">
                      {t('campaign.cal.empty')}
                    </Text>
                  </Stack>
                ) : (
                  <List label={t('campaign.cal.title')}>
                    {relevant.map((entry, at) => (
                      <ListRow
                        key={entry.date}
                        title={format.day(entry.date)}
                        top
                        last={at === relevant.length - 1}
                        lead={
                          entry.date === calendar.today ? (
                            <Tag look="shallows">{t('campaign.cal.today')}</Tag>
                          ) : undefined
                        }
                      >
                        <Stack gap={6}>
                          {entry.tasks.map((task) => (
                            <Row key={task.id} wrap gap={8} align="center">
                              {task.route === null ? null : <RouteMark route={task.route} />}
                              <Text size="small" weight={600}>
                                {task.title}
                              </Text>
                            </Row>
                          ))}
                          {entry.leaving.map((item) => (
                            <Text key={item.approval_id} size="small" tone="dim">
                              {[
                                item.title,
                                t('campaign.cal.leaving', { time: format.dateTime(item.leaves_at) }),
                              ].join(separator)}
                            </Text>
                          ))}
                          {entry.gates.map((gate) => (
                            <Text key={gate.id} size="small" tone="watch">
                              {t('campaign.cal.gate', { says: gate.says })}
                            </Text>
                          ))}
                          {entry.readings.map((reading) => (
                            <Text key={reading.id} size="small" tone="dim">
                              {t('campaign.cal.reading', {
                                state: stateWord(locale, 'readings', reading.state),
                              })}
                            </Text>
                          ))}
                          {entry.changes.map((change) => (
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
                )}
              </Stack>
            );
          }

          const weeks = [0, 1, 2, 3].map((weekIndex) => allDays.slice(weekIndex * 7, weekIndex * 7 + 7));
          return (
            <Stack gap={0}>
              {legendBar}
              <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: colors.line }}>
                {weekdayKeys.map((key, idx) => (
                  <View
                    key={key}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderEndWidth: idx === 6 ? 0 : 1,
                      borderColor: colors.line,
                      backgroundColor: colors.chart,
                    }}
                  >
                    <Text size="tiny" face="mono" tone="faint">
                      {t(key)}
                    </Text>
                  </View>
                ))}
              </View>
              {weeks.map((weekDays, weekIndex) => (
                <View
                  key={`week-${weekIndex}`}
                  style={{
                    flexDirection: 'row',
                    borderBottomWidth: weekIndex === 3 ? 0 : 1,
                    borderColor: colors.line,
                    minHeight: 92,
                  }}
                >
                  {weekDays.map((entry, dayIndex) => {
                    const isToday = entry.date === calendar.today || entry.date === today;
                    const isPast = entry.date < calendar.today;
                    return (
                      <View
                        key={entry.date}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: 8,
                          gap: 4,
                          borderEndWidth: dayIndex === 6 ? 0 : 1,
                          borderColor: colors.line,
                          backgroundColor: isToday ? colors.wash : isPast ? colors.chart : 'transparent',
                        }}
                      >
                        <Row wrap gap={4} align="center">
                          <Text
                            size="tiny"
                            face="mono"
                            weight={isToday ? 600 : 400}
                            tone={isToday ? 'magenta' : isPast ? 'faint' : 'dim'}
                          >
                            {format.day(entry.date)}
                          </Text>
                          {isToday ? <Tag look="shallows">{t('campaign.cal.today')}</Tag> : null}
                        </Row>
                        {entry.tasks.map((task) => (
                          <Stack key={task.id} gap={2}>
                            {task.route === null ? null : <RouteMark route={task.route} />}
                            <Text size="tiny" weight={600}>
                              {task.title}
                            </Text>
                          </Stack>
                        ))}
                        {entry.leaving.map((item) => (
                          <Text key={item.approval_id} size="tiny" tone="dim">
                            {[
                              item.title,
                              t('campaign.cal.leaving', { time: format.dateTime(item.leaves_at) }),
                            ].join(separator)}
                          </Text>
                        ))}
                        {entry.gates.map((gate) => (
                          <Text key={gate.id} size="tiny" tone="watch">
                            {t('campaign.cal.gate', { says: gate.says })}
                          </Text>
                        ))}
                        {entry.readings.map((reading) => (
                          <Text key={reading.id} size="tiny" tone="dim">
                            {t('campaign.cal.reading', {
                              state: stateWord(locale, 'readings', reading.state),
                            })}
                          </Text>
                        ))}
                        {entry.changes.map((change) => (
                          <Text key={change.id} size="tiny" tone="dim">
                            {t('campaign.cal.change', { title: change.what?.title ?? '' })}
                          </Text>
                        ))}
                      </View>
                    );
                  })}
                </View>
              ))}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
