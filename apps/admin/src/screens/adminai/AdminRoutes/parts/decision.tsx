/** Section 03: The decision model tasks and choice spread. Chapter 18b section 5.9. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Row, Stack, Tag, Text, useTheme } from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { useMemo } from 'react';
import { last24hBounds, type TaskEntry, tierWords } from './routes.ts';

const { useRead } = screenHooks('AdminRoutes');

function DecisionTaskSummary({ entry, onOpen }: { entry: TaskEntry; onOpen: (task: string) => void }) {
  const { t, format } = useWords();
  return (
    <Stack gap={6}>
      <Row wrap gap={8} align="center">
        <Text face="mono" weight={600}>
          {entry.task}
        </Text>
        {entry.route === null ? (
          <Chip state="foul">{t('adminRoutes.state.none')}</Chip>
        ) : entry.route.is_starting_guess ? (
          <Chip state="watch">{t('adminRoutes.state.starting_guess')}</Chip>
        ) : (
          <Chip state="fair">{t('adminRoutes.state.tuned', { version: entry.route.version })}</Chip>
        )}
      </Row>
      <Text size="small" tone="dim">
        {entry.does}
      </Text>
      {entry.route === null ? null : (
        <Row wrap gap={4}>
          {entry.route.pairs.map((pair) => (
            <Tag key={`${pair.place}-${pair.provider}`}>
              {`${pair.provider_name} · ${pair.tier === null ? pair.model : t(tierWords[pair.tier])}`}
            </Tag>
          ))}
        </Row>
      )}
      <Row wrap gap={8} align="center">
        <Text size="small" face="mono">
          {t('adminRoutes.decision.calls_cost', {
            calls: format.number(entry.last_24_hours.calls),
            cost: format.money(entry.last_24_hours.cost_micros),
          })}
        </Text>
        <Button
          size="small"
          kind="ghost"
          label={t('adminRoutes.decision.open_route', { task: entry.task })}
          onPress={() => onOpen(entry.task)}
        />
      </Row>
    </Stack>
  );
}

export function DecisionModelCard({
  tasks,
  onSelectTask,
}: {
  tasks: readonly TaskEntry[];
  onSelectTask: (task: string) => void;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const { width } = useTheme();
  const bounds = useMemo(() => last24hBounds(clock.now()), [clock]);
  const usage = useRead('price.usage', bounds, { events: [] });

  const decisionTasks = tasks.filter(
    (entry) => entry.task === 'decide.route' || entry.task === 'decide.judge',
  );

  return (
    <Card level={2} title={t('adminRoutes.decision.title')} anchor="decision-model">
      <Stack gap={16}>
        <Text size="small" tone="dim">
          {t('adminRoutes.decision.sub')}
        </Text>
        {decisionTasks.map((entry) => (
          <DecisionTaskSummary key={entry.task} entry={entry} onOpen={onSelectTask} />
        ))}
        <Reading read={usage}>
          {(data) => {
            const byHour = new Map<number, number>();
            for (const choice of data.choices) {
              const bucket = new Date(choice.at);
              bucket.setUTCMinutes(0, 0, 0);
              const ts = bucket.getTime();
              byHour.set(ts, (byHour.get(ts) ?? 0) + 1);
            }
            const values = [...byHour.entries()].sort(([a], [b]) => a - b).map(([x, y]) => ({ x, y }));
            return (
              <Chart
                label={t('adminRoutes.decision.chart_label')}
                form={width === 'phone' ? 'words' : 'drawing'}
                height={180}
                series={[
                  {
                    id: 'choices',
                    label: t('adminRoutes.decision.chart_series'),
                    kind: 'bar',
                    tone: 'ours',
                    values,
                  },
                ]}
                x={{ format: (ms) => format.dateTime(new Date(ms)) }}
                y={{ whole: true, format: (n) => format.number(n) }}
                words={{
                  at: t('adminRoutes.decision.chart_axis_at'),
                  gap: t('adminRoutes.decision.chart_gap'),
                }}
                none={{
                  says: t('adminRoutes.decision.chart_none'),
                  why: t('adminRoutes.decision.chart_none_why'),
                }}
                survey={{
                  from: [
                    { source: t('adminRoutes.decision.chart_source'), date: format.dateTime(data.until) },
                  ],
                }}
              />
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}
