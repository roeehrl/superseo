/** Enrolled runners table. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Empty, Link, Table, Text } from '@superseo/ui';
import { channelWords, healthState, healthWords, type RunnerList, type RunnerRange } from './runners.ts';

const { useGo } = screenHooks('AdminRunners');

export function RunnersCard({
  list,
  selected,
  range,
}: {
  list: ReadPages<RunnerList>;
  selected: string | null;
  range: RunnerRange;
}) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('adminRunners.list.title')}
      level={2}
      body="flush"
      footer={
        <Link href={go.to('AdminRecords', { part: 'audit', group: 'runner' })}>
          {t('adminRunners.list.records_link')}
        </Link>
      }
    >
      <ListReading read={list} empty={<Empty icon="server">{t('adminRunners.list.empty')}</Empty>}>
        {(runners) => (
          <Table
            label={t('adminRunners.list.title')}
            rows={runners}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `runner-${id}`}
            selected={selected ?? undefined}
            minWidth={760}
            columns={[
              {
                key: 'label',
                head: t('adminRunners.list.label'),
                text: ({ label }) => label,
                cell: ({ label }) => <Text weight={600}>{label}</Text>,
              },
              {
                key: 'org',
                head: t('adminRunners.list.org'),
                cell: ({ org_id, org_name }) => (
                  <Link href={go.to('AdminCustomers', { org: org_id })}>{org_name}</Link>
                ),
              },
              {
                key: 'version',
                head: t('adminRunners.list.version'),
                cell: ({ version }) => (
                  <Text size="small" face="mono">
                    {version ?? '—'}
                  </Text>
                ),
              },
              {
                key: 'channel',
                head: t('adminRunners.list.channel'),
                cell: ({ update_channel }) => <Chip>{t(channelWords[update_channel])}</Chip>,
              },
              {
                key: 'health',
                head: t('adminRunners.list.health'),
                cell: ({ health }) => <Chip state={healthState[health]}>{t(healthWords[health])}</Chip>,
              },
              {
                key: 'last_seen',
                head: t('adminRunners.list.last_seen'),
                cell: ({ last_seen_at }) => (
                  <Text size="small" tone="dim">
                    {last_seen_at === null ? t('adminRunners.list.never') : format.dateTime(last_seen_at)}
                  </Text>
                ),
              },
              {
                key: 'sessions',
                head: t('adminRunners.list.sessions'),
                cell: ({ sessions_today }) => (
                  <Text size="small" face="mono">
                    {t('adminRunners.list.sessions_counts', {
                      total: sessions_today.total,
                      held: sessions_today.held,
                    })}
                  </Text>
                ),
              },
              {
                key: 'open',
                head: t('adminRunners.list.open'),
                quiet: true,
                cell: (one) => (
                  <Button
                    label={t('adminRunners.list.manage')}
                    name={t('adminRunners.list.manage_one', { label: one.label })}
                    size="small"
                    href={go.to('AdminRunners', { runner: one.id, range })}
                  />
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
