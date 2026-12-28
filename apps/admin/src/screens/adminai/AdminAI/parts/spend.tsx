/** Spend breakdown (`price.usage`) and AI audit log rows (`audit.list`). */
import { ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Col, Empty, Kpis, Segments, Stack, Table, Text } from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { useState } from 'react';
import { type AiRange, tierWords, usageBounds } from './ai.ts';

const { useRead, useReadPages } = screenHooks('AdminAI');
const seriesTones = ['ours', 'ink', 'agent', 'fair', 'watch', 'quiet'] as const;
const rowLimit = 10;

export function SpendCard({ range }: { range: AiRange }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [showAllOrgs, setShowAllOrgs] = useState(false);
  const bounds = usageBounds(range, clock.now());
  const read = useRead('price.usage', bounds, { events: [] });

  return (
    <Card title={t('adminAI.spend.title')} level={2} anchor="spend">
      <Reading read={read}>
        {(usage) => {
          const providerNames = new Map(usage.by_provider.map((p) => [p.provider, p.name]));
          const byProvider = new Map<string, Map<string, number>>();
          for (const point of usage.over_time) {
            const perAt = byProvider.get(point.provider) ?? new Map<string, number>();
            perAt.set(point.at, (perAt.get(point.at) ?? 0) + point.cost_micros);
            byProvider.set(point.provider, perAt);
          }
          const chartSeries = [...byProvider.entries()].map(([provider, perAt], index) => ({
            id: `cost-${provider}`,
            label: providerNames.get(provider) ?? provider,
            kind: 'bar' as const,
            tone: seriesTones[index % seriesTones.length] ?? 'ours',
            values: [...perAt.entries()]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([at, y]) => ({ x: new Date(at).getTime(), y })),
          }));
          const visibleTasks = showAllTasks ? usage.by_task : usage.by_task.slice(0, rowLimit);
          const visibleOrgs = showAllOrgs ? usage.by_organization : usage.by_organization.slice(0, rowLimit);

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
                series={chartSeries}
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
              {chartSeries.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('adminAI.spend.chart_none_close')}
                </Text>
              ) : null}
              <Col gap={8}>
                <Text size="small" weight={600}>
                  {t('adminAI.spend.by_provider')}
                </Text>
                {usage.by_provider.map((p) => (
                  <Col key={p.provider} gap={2}>
                    <Text size="small" face="mono">
                      {`${p.name}: ${format.money(p.cost_micros)} (${format.number(p.calls)})`}
                    </Text>
                    {p.tiers.map((tierRow) => (
                      <Text
                        key={`${p.provider}-${tierRow.tier ?? 'unknown'}`}
                        size="small"
                        tone="dim"
                        face="mono"
                      >
                        {`  ${tierRow.tier === null ? t('adminAI.spend.no_tier') : t(tierWords[tierRow.tier])}: ${format.money(tierRow.cost_micros)} (${format.number(tierRow.calls)})`}
                      </Text>
                    ))}
                  </Col>
                ))}
              </Col>
              {usage.by_task.length === 0 ? null : (
                <Col gap={4}>
                  <Text size="small" weight={600}>
                    {t('adminAI.spend.by_task')}
                  </Text>
                  {visibleTasks.map((row) => (
                    <Text key={row.task} size="small" face="mono">
                      {`${row.task}: ${format.money(row.cost_micros)} (${format.number(row.calls)})`}
                    </Text>
                  ))}
                  {usage.by_task.length > rowLimit ? (
                    <Button
                      label={
                        showAllTasks
                          ? t('adminAI.spend.show_less')
                          : t('adminAI.spend.show_all', { count: usage.by_task.length })
                      }
                      size="small"
                      anchor="spend-tasks-toggle"
                      onPress={() => setShowAllTasks((prev) => !prev)}
                    />
                  ) : null}
                </Col>
              )}
              {usage.by_organization.length === 0 ? null : (
                <Col gap={4}>
                  <Text size="small" weight={600}>
                    {t('adminAI.spend.by_org')}
                  </Text>
                  {visibleOrgs.map((row) => (
                    <Text key={row.org_id ?? 'platform'} size="small" face="mono">
                      {`${row.org_name ?? t('adminAI.spend.platform')}: ${format.money(row.cost_micros)}`}
                    </Text>
                  ))}
                  {usage.by_organization.length > rowLimit ? (
                    <Button
                      label={
                        showAllOrgs
                          ? t('adminAI.spend.show_less')
                          : t('adminAI.spend.show_all', { count: usage.by_organization.length })
                      }
                      size="small"
                      anchor="spend-orgs-toggle"
                      onPress={() => setShowAllOrgs((prev) => !prev)}
                    />
                  ) : null}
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
