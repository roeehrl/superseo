/** The last hours: one lane per agent with running bars and stop/fail events. Chapter 18b section 2.1. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, useEngine, useWords } from '@superseo/screens/define';
import { usePreferences } from '@superseo/screens/session';
import { useProducts } from '@superseo/screens/shell';
import { Card, Empty, Segments, useTheme } from '@superseo/ui';
import { type Lane, type LaneEvent, type LanePiece, Lanes } from '@superseo/ui/charts';
import { type RangeChoice, rangeChoices, rangeWords } from './shared.ts';

export function AgentLanesCard({
  agentsRead,
  runsRead,
  range,
  hours,
  onRangeChange,
}: {
  agentsRead: Read<DataOf<'main', 'agent.list'>>;
  runsRead: Read<DataOf<'main', 'run.list'>>;
  range: RangeChoice;
  hours: number;
  onRangeChange: (next: RangeChoice) => void;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const { width } = useTheme();
  const { mode } = usePreferences();
  const isPower = mode === 'power';
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const nowMs = clock.now().getTime();
  const fromMs = nowMs - hours * 3_600_000;

  return (
    <Card
      level={2}
      title={t('agents.lanes.title')}
      actions={
        <Segments<RangeChoice>
          label={t('agents.lanes.range')}
          value={range}
          onChange={onRangeChange}
          options={rangeChoices.map((choice) => ({ value: choice, label: t(rangeWords[choice]) }))}
          anchor="lanes-range"
        />
      }
      anchor="lanes-card"
    >
      <Reading read={agentsRead}>
        {(agentsData) => {
          const runs = runsRead.state === 'ready' ? runsRead.data.items : [];
          const lanes: Lane[] = agentsData.items.map((agent) => {
            const product =
              agent.product_id === null ? undefined : products.find((p) => p.id === agent.product_id);
            const matching = runs.filter(
              (run) =>
                run.agent_id === agent.id ||
                (agent.product_id !== null && run.product?.id === agent.product_id),
            );
            const pieces: LanePiece[] = [];
            const events: LaneEvent[] = [];

            for (const run of matching) {
              const startAt = new Date(run.started_at ?? run.created_at).getTime();
              const endAt = run.finished_at !== null ? new Date(run.finished_at).getTime() : nowMs;
              if (endAt >= fromMs && startAt <= nowMs) {
                const clampedFrom = Math.max(fromMs, startAt);
                const minSpanMs = Math.max(90_000, Math.round((nowMs - fromMs) * 0.02));
                const clampedTo = Math.min(nowMs, Math.max(endAt, clampedFrom + minSpanMs));
                const tone =
                  run.state === 'failed'
                    ? ('foul' as const)
                    : run.state === 'waiting'
                      ? ('ours' as const)
                      : run.state === 'stopped_budget'
                        ? ('watch' as const)
                        : ('agent' as const);
                pieces.push({
                  from: clampedFrom,
                  to: clampedTo,
                  tone,
                  kind: 'bar',
                  label: t('agents.lanes.piece.working', {
                    name: run.what ?? run.agent_name,
                    from: format.time(new Date(clampedFrom)),
                    to: format.time(new Date(clampedTo)),
                  }),
                });
              }
              if (run.state === 'waiting' && run.wait !== null) {
                const at = Math.max(fromMs, new Date(run.wait.since).getTime());
                events.push({
                  id: `wait-${run.id}`,
                  at: Math.min(at, nowMs),
                  tone: 'ours',
                  kind: 'dot',
                  label: `${run.id.slice(0, 4)} · ${t('agents.lanes.event.wait', { what: run.what ?? run.agent_name })}`,
                });
              } else if (run.state === 'failed') {
                const at = Math.max(fromMs, new Date(run.finished_at ?? run.created_at).getTime());
                events.push({
                  id: `fail-${run.id}`,
                  at: Math.min(at, nowMs),
                  tone: 'foul',
                  kind: 'square',
                  label: `${run.id.slice(0, 4)} · ${t('agents.lanes.event.failed', { what: run.what ?? run.agent_name })}`,
                });
              }
            }

            return {
              id: agent.id,
              name: agent.name,
              ...(product === undefined ? {} : { product: product.place }),
              pieces,
              events,
            };
          });

          if (lanes.length === 0 || runs.length === 0) {
            return <Empty>{t('agents.lanes.empty')}</Empty>;
          }

          const tickCount = 4;
          const step = (nowMs - fromMs) / tickCount;
          const ticks = Array.from({ length: tickCount + 1 }, (_, index) => {
            const at = fromMs + index * step;
            return { at, label: format.time(new Date(at)) };
          });

          return (
            <Lanes
              label={t('agents.lanes.label', { hours })}
              from={fromMs}
              to={nowMs}
              ticks={ticks}
              lanes={lanes}
              rules={[{ at: nowMs, label: t('agents.lanes.now'), tone: 'ink' }]}
              legend={[
                { label: t('agents.lanes.legend.working'), tone: 'agent', mark: 'bar' },
                { label: t('agents.lanes.legend.waiting'), tone: 'ours', mark: 'dot' },
                { label: t('agents.lanes.legend.failed'), tone: 'foul', mark: 'dot' },
              ]}
              words={{ lane: t('agents.lanes.col.lane'), what: t('agents.lanes.col.what') }}
              survey={{
                from: [
                  {
                    source: t(isPower ? 'agents.lanes.source' : 'agents.lanes.source_simple', {
                      from: format.time(new Date(fromMs)),
                      to: format.time(new Date(nowMs)),
                    }),
                  },
                ],
                note: t('agents.lanes.note'),
              }}
              form={width === 'phone' ? 'words' : 'drawing'}
              anchor="lanes-chart"
            />
          );
        }}
      </Reading>
    </Card>
  );
}
