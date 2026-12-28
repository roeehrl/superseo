/** Who was at work: a lane for each kind of caller and one for what was refused, each on its own scale. */
import type { WorkLane } from '@superseo/api-contract/ops/main/org';
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, useWords } from '@superseo/screens/define';
import { Card, Empty, Text, useTheme } from '@superseo/ui';
import { type BarLane, BarLanes, type Tone } from '@superseo/ui/charts';
import { RangeChoice } from './bar.tsx';
import { type AccessList, day, type Range } from './filter.ts';

export interface Logs {
  readonly audit: Read<DataOf<'main', 'org.audit_list'>>;
  readonly calls: Read<DataOf<'main', 'mcp.call_list'>>;
  readonly reads: Read<AccessList>;
}

const lanes = [
  { lane: 'people', words: 'accessLog.work.people', tone: 'ink' },
  { lane: 'platform', words: 'accessLog.work.platform', tone: 'agent' },
  { lane: 'coding_agents', words: 'accessLog.work.coding_agents', tone: 'agent' },
  { lane: 'support', words: 'accessLog.work.support', tone: 'ours' },
  { lane: 'refused', words: 'accessLog.work.refused', tone: 'foul' },
] as const satisfies readonly { lane: WorkLane; words: string; tone: Tone }[];

export function AtWork({ logs, range, from }: { logs: Logs; range: Range; from: Date }) {
  const { t } = useWords();
  return (
    <Card
      title={t('accessLog.work.title')}
      note={t(range.by)}
      level={2}
      anchor="work"
      actions={<RangeChoice />}
      footer={<Text size="small">{t('accessLog.work.about')}</Text>}
    >
      <Reading read={logs.audit}>
        {({ activity }) => (activity === null ? null : <TheLanes logs={logs} range={range} from={from} />)}
      </Reading>
    </Card>
  );
}

function TheLanes({ logs: { audit, calls, reads }, range, from }: { logs: Logs; range: Range; from: Date }) {
  const { t, format } = useWords();
  const isPhone = useTheme().width === 'phone';
  const readAt = audit.readAt ?? from.toISOString();
  // The server counts by whole hours of UTC, and a bar of a day is a day of UTC, as the logs keep them.
  const barOf = (at: string | number | Date) => Math.floor(new Date(at).getTime() / range.bar) * range.bar;
  const first = barOf(from);
  const bars = Array.from(
    { length: (barOf(readAt) - first) / range.bar + 1 },
    (_, index) => first + index * range.bar,
  );
  const at = (value: number) =>
    range.bar >= day
      ? format.day(new Date(value))
      : range.long > day
        ? format.dateTime(new Date(value))
        : format.time(new Date(value));
  /** The first bar of each day after the first, by the calendar of the person. */
  const days = bars.filter(
    (bar, index) => index > 0 && format.day(new Date(bar)) !== format.day(new Date(bar - range.bar)),
  );

  const activity = audit.data?.activity ?? null;
  const called = calls.data?.counts ?? null;
  const sessions = reads.data?.support_sessions ?? null;
  const rowsOf = (lane: WorkLane) =>
    (activity?.by_hour ?? [])
      .filter((one) => one.lane === lane)
      .map((one) => ({ at: one.hour, count: one.count }));
  const totalOf = (rows: readonly { count: number }[]) => rows.reduce((sum, { count }) => sum + count, 0);
  const isNothing = activity?.total === 0 && (called?.total ?? 0) === 0 && (sessions?.length ?? 0) === 0;

  const drawn = lanes.map(({ lane, words, tone }): BarLane => {
    let rows = rowsOf(lane);
    const changes = totalOf(rows);
    let detail =
      lane === 'refused'
        ? t('accessLog.work.refusals', { count: changes })
        : t('accessLog.work.changes', { count: changes });
    let isRead = true;
    if (lane === 'coding_agents' && called !== null) {
      // The connector counts by hour over a day. Over a longer range the bars are of the changes alone.
      if (range.long <= day)
        rows = (calls.data?.hours ?? []).map((hour) => ({ at: hour.at, count: hour.ran + hour.refused }));
      detail =
        range.long <= day
          ? t('accessLog.work.calls', { count: called.total })
          : t('accessLog.work.changes_of', {
              changes: t('accessLog.work.changes', { count: changes }),
              calls: t('accessLog.work.calls', { count: called.total }),
            });
    }
    if (lane === 'support') {
      isRead = sessions !== null;
      // How many of the platform's team were here at the time. One that is open may end later, so it ends now.
      const spans = (sessions ?? []).map((one) => ({
        start: barOf(one.started_at),
        end: barOf(one.is_open ? readAt : one.ends_at),
      }));
      rows = bars.map((bar) => ({
        at: new Date(bar).toISOString(),
        count: spans.filter(({ start, end }) => start <= bar && bar <= end).length,
      }));
      detail = isRead ? t('accessLog.work.sessions', { count: spans.length }) : t('gap.not_in_yet');
    }
    const sums = new Map<number, number>();
    for (const one of rows) sums.set(barOf(one.at), (sums.get(barOf(one.at)) ?? 0) + one.count);
    return {
      id: lane,
      name: t(words),
      detail,
      tone,
      values: bars.map((x) => ({ x, y: isRead ? (sums.get(x) ?? 0) : null })),
    };
  });

  if (isNothing) return <Empty>{t('accessLog.work.none')}</Empty>;
  return (
    <BarLanes
      label={drawn
        .map(({ name, detail }) => t('accessLog.work.says', { lane: name, detail: detail ?? '' }))
        .join(' ')}
      lanes={drawn}
      x={{
        format: at,
        ...(range.long > day && range.bar < day
          ? { ticks: days.map((bar) => ({ at: bar, label: format.day(new Date(bar)) })) }
          : {}),
      }}
      y={{ format: (count) => format.number(count) }}
      {...(range.long > day
        ? {}
        : { rules: days.map((bar) => ({ at: bar - range.bar / 2, label: format.day(new Date(bar)) })) })}
      words={{ at: t('accessLog.work.at'), gap: t('gap.not_in_yet') }}
      none={{ says: t('gap.not_in_yet') }}
      survey={{
        from: [
          { source: t('accessLog.work.audit'), date: format.dateTime(readAt) },
          { source: t('accessLog.work.connector'), date: format.dateTime(calls.readAt ?? readAt) },
        ],
      }}
      form={isPhone ? 'words' : 'drawing'}
      anchor="lanes"
    />
  );
}
