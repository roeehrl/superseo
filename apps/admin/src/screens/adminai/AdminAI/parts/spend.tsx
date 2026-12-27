/** Spend breakdown (`price.usage`) and AI audit log rows (`audit.list`). */
import { ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Card, Col, Empty, Kpis, Segments, Stack, Table, Text } from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { useState } from 'react';
import { type AiRange, usageBounds } from './ai.ts';

const { useRead, useReadPages } = screenHooks('AdminAI');

export function SpendCard({ range }: { range: AiRange }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const bounds = usageBounds(range, clock.now());
  const read = useRead('price.usage', bounds, { events: [] });

  return (
    <Card title={t('adminAI.spend.title')} level={2} anchor="spend">
      <Reading read={read}>
        {(usage) => {
          const byAt = new Map<string, number>();
          for (const point of usage.over_time) {
            byAt.set(point.at, (byAt.get(point.at) ?? 0) + point.cost_micros);
          }
          const seriesValues = [...byAt.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([at, y]) => ({ x: new Date(at).getTime(), y }));

          return (
            <Stack gap={16}>
              <Kpis
                items={[
                  {
                    key: 'total',
                    label: t('adminAI.spend.total'),
                    value: format.money(usage.total.cost_micros),
                    source: t('adminAI.spend.chart_source'),
                  },
                  {
                    key: 'calls',
                    label: t('adminAI.spend.calls'),
                    value: format.number(usage.total.calls),
                    source: t('adminAI.spend.chart_source'),
                  },
                  {
                    key: 'shadow',
                    label: t('adminAI.spend.shadow'),
                    value: format.number(usage.total.shadow.calls),
                    source: t('adminAI.spend.chart_source'),
                  },
                  {
                    key: 'batch',
                    label: t('adminAI.spend.batch'),
                    value: format.number(usage.total.batch.calls),
                    source: t('adminAI.spend.chart_source'),
                  },
                ]}
              />
              <Chart
                label={t('adminAI.spend.chart_label')}
                form="table"
                series={[
                  {
                    id: 'cost',
                    label: t('adminAI.spend.total'),
                    kind: 'bar',
                    tone: 'ours',
                    values: seriesValues,
                  },
                ]}
                x={{
                  format: (ms) => format.date(new Date(ms).toISOString()),
                }}
                y={{
                  format: (micros) => format.money(micros),
                }}
                words={{
                  at: t('adminAI.spend.chart_axis_at'),
                  gap: t('adminAI.spend.chart_gap'),
                }}
                none={{
                  says: t('adminAI.spend.chart_none'),
                  why: t('adminAI.spend.chart_none_why'),
                }}
                survey={{
                  from: [{ source: t('adminAI.spend.chart_source'), date: format.date(usage.until) }],
                }}
              />
              <Col gap={8}>
                <Text size="small" weight={600}>
                  {t('adminAI.spend.by_provider')}
                </Text>
                {usage.by_provider.map((p) => (
                  <Text key={p.provider} size="small" face="mono">
                    {`${p.name}: ${format.money(p.cost_micros)} (${format.number(p.calls)})`}
                  </Text>
                ))}
              </Col>
              {usage.by_task.length === 0 ? null : (
                <Col gap={4}>
                  <Text size="small" weight={600}>
                    {t('adminAI.spend.by_task')}
                  </Text>
                  {usage.by_task.slice(0, 10).map((row) => (
                    <Text key={row.task} size="small" face="mono">
                      {`${row.task}: ${format.money(row.cost_micros)} (${format.number(row.calls)})`}
                    </Text>
                  ))}
                </Col>
              )}
              {usage.by_organization.length === 0 ? null : (
                <Col gap={4}>
                  <Text size="small" weight={600}>
                    {t('adminAI.spend.by_org')}
                  </Text>
                  {usage.by_organization.slice(0, 10).map((row) => (
                    <Text key={row.org_id ?? 'platform'} size="small" face="mono">
                      {`${row.org_name ?? t('adminAI.spend.platform')}: ${format.money(row.cost_micros)}`}
                    </Text>
                  ))}
                </Col>
              )}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}

const groups = ['provider', 'model', 'price'] as const;
const groupWords = {
  provider: 'adminAI.changes.group_provider',
  model: 'adminAI.changes.group_model',
  price: 'adminAI.changes.group_price',
} as const;

export function ChangesCard() {
  const { t, format } = useWords();
  const [group, setGroup] = useState<(typeof groups)[number]>('provider');
  const list = useReadPages('audit.list', { limit: 15, group }, { events: [] });

  return (
    <Card
      title={t('adminAI.changes.title')}
      level={2}
      body="flush"
      actions={
        <Segments
          label={t('adminAI.changes.group_label')}
          value={group}
          onChange={setGroup}
          options={groups.map((value) => ({
            value,
            label: t(groupWords[value]),
            anchor: `audit-group-${value}`,
          }))}
        />
      }
    >
      <ListReading read={list} empty={<Empty icon="list">{t('adminAI.changes.empty')}</Empty>}>
        {(rows) => (
          <Table
            label={t('adminAI.changes.title')}
            rows={rows}
            keyOf={({ id }) => id}
            minWidth={560}
            columns={[
              {
                key: 'when',
                head: t('adminAI.changes.when'),
                cell: ({ at }) => (
                  <Text size="small" face="mono">
                    {format.dateTime(at)}
                  </Text>
                ),
              },
              {
                key: 'who',
                head: t('adminAI.changes.who'),
                cell: ({ caller }) => <Text size="small">{caller.name}</Text>,
              },
              {
                key: 'operation',
                head: t('adminAI.changes.operation'),
                cell: ({ operation }) => (
                  <Text size="small" face="mono">
                    {operation}
                  </Text>
                ),
              },
              {
                key: 'reason',
                head: t('adminAI.changes.reason'),
                cell: ({ reason }) => <Text size="small">{reason ?? ''}</Text>,
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
