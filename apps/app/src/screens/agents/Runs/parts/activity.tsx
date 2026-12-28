/** Activity stacked bar chart with stop/failure marks. Chapter 18b section 2.2. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, useWords } from '@superseo/screens/define';
import { Card, Note, Segments, Stack, useTheme } from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { markWords, type RangeChoice, rangeChoices, rangeWords } from './shared.ts';

export function ActivityChartCard({
  activityRead,
  range,
  onRangeChange,
}: {
  activityRead: Read<DataOf<'main', 'run.activity'>>;
  range: RangeChoice;
  onRangeChange: (next: RangeChoice) => void;
}) {
  const { t, format } = useWords();
  const { width } = useTheme();

  return (
    <Card
      level={2}
      title={t('runs.activity.title')}
      actions={
        <Segments<RangeChoice>
          label={t('runs.activity.range')}
          value={range}
          onChange={onRangeChange}
          options={rangeChoices.map((choice) => ({ value: choice, label: t(rangeWords[choice]) }))}
          anchor="activity-range"
        />
      }
      anchor="activity-card"
    >
      <Reading read={activityRead}>
        {(activity) => {
          const isLong = range === '7d';
          const formatX = (ms: number) => (isLong ? format.day(new Date(ms)) : format.time(new Date(ms)));

          const toolValues = activity.intervals.map((bucket) => ({
            x: new Date(bucket.at).getTime(),
            y: bucket.tool_calls,
          }));
          const modelValues = activity.intervals.map((bucket) => ({
            x: new Date(bucket.at).getTime(),
            y: bucket.model_calls,
          }));
          const marks = activity.marks.map((mark, index) => ({
            id: `${mark.run_id}-${index}`,
            at: new Date(mark.at).getTime(),
            label: t(markWords[mark.mark]),
            tone:
              mark.mark === 'failed'
                ? ('foul' as const)
                : mark.mark === 'budget'
                  ? ('watch' as const)
                  : ('ours' as const),
          }));

          return (
            <Stack gap={8}>
              {activity.marks_cut ? <Note state="plain" title={t('runs.activity.marks_cut')} /> : null}
              <Chart
                label={t('runs.activity.label', { range: t(rangeWords[range]) })}
                series={[
                  {
                    id: 'tool_calls',
                    label: t('runs.activity.series.tools'),
                    kind: 'bar',
                    tone: 'ink',
                    values: toolValues,
                  },
                  {
                    id: 'model_calls',
                    label: t('runs.activity.series.models'),
                    kind: 'bar',
                    tone: 'agent',
                    values: modelValues,
                  },
                ]}
                x={{ format: formatX }}
                y={{ format: (v) => format.number(v), whole: true }}
                marks={marks}
                words={{
                  at: t('runs.activity.axis.at'),
                  gap: t('runs.activity.axis.gap'),
                  noted: t('runs.activity.axis.noted'),
                }}
                none={{
                  says: t('runs.activity.none.says'),
                  why: t('runs.activity.none.why'),
                  close: { label: t('runs.activity.none.close'), onPress: () => onRangeChange('7d') },
                }}
                survey={{
                  from: [
                    {
                      source: t('runs.activity.source', {
                        from: format.dateTime(activity.from),
                        to: format.dateTime(activity.to),
                      }),
                    },
                  ],
                  note: t('runs.activity.note', {
                    runs: format.number(activity.total.runs),
                    steps: format.number(activity.total.steps),
                    calls: format.number(activity.total.model_calls),
                    cost: format.money(activity.total.cost_micros),
                  }),
                }}
                form={width === 'phone' ? 'words' : 'drawing'}
                anchor="chart"
              />
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
