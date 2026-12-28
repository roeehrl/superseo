/** Places table with route, text tier, pacing and verification state. */
import { textTierWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark, TierMark } from '@superseo/screens/records';
import { Card, Chip, Col, Empty, Row, Segments, Table, Tag, Text } from '@superseo/ui';
import { filterWords, routeLabel, type VenueRow } from './types.ts';

const { useParams } = screenHooks('AdminRulebook');

function pacingSummary(row: VenueRow, t: ReturnType<typeof useWords>['t']): string {
  const parts: string[] = [];
  if (row.pacing_in_force.account_per_day !== null) {
    parts.push(t('adminRulebook.table.pacing_day', { count: row.pacing_in_force.account_per_day }));
  }
  if (row.pacing_in_force.account_per_week !== null) {
    parts.push(t('adminRulebook.table.pacing_week', { count: row.pacing_in_force.account_per_week }));
  }
  if (row.pacing_in_force.promotional_share !== null) {
    parts.push(
      t('adminRulebook.table.pacing_share', {
        percent: row.pacing_in_force.promotional_share.percent,
      }),
    );
  }
  return parts.length === 0 ? t('adminRulebook.table.pacing_default') : parts.join(' · ');
}

function stateLabels(row: VenueRow, isProvisional: boolean, t: ReturnType<typeof useWords>['t']): string {
  const labels: string[] = [];
  if (isProvisional) labels.push(t('adminRulebook.state.provisional'));
  if (row.is_overdue) labels.push(t('adminRulebook.state.overdue'));
  else if (row.verification.state === 'due') labels.push(t('adminRulebook.state.due'));
  else if (row.verification.state === 'unverified') labels.push(t('adminRulebook.state.unverified'));
  else if (!isProvisional) labels.push(t('adminRulebook.state.verified'));
  return labels.join(' · ');
}

export function PlacesCard({
  rows,
  filter,
  selectedVenueId,
  provisionalIds,
}: {
  rows: readonly VenueRow[];
  filter: 'all' | 'networks' | 'communities' | 'due' | 'changed';
  selectedVenueId: string | null;
  provisionalIds?: ReadonlySet<string>;
}) {
  const { t, format, locale } = useWords();
  const [, setParams] = useParams();

  // `due` and `changed` are pushed to `venue.list` server-side; `networks`/`communities` have no API filter yet.
  const filtered = rows.filter((row) => {
    if (filter === 'networks') return row.is_network;
    if (filter === 'communities') return !row.is_network;
    if (filter === 'due') return row.verification.state === 'due' || row.verification.state === 'unverified';
    if (filter === 'changed')
      return (
        row.waiting_changes.length > 0 ||
        row.verification.provisional_since !== null ||
        provisionalIds?.has(row.id) === true
      );
    return true;
  });

  return (
    <Card
      title={t('adminRulebook.table.title')}
      level={2}
      body="flush"
      anchor="places-table"
      actions={
        <Segments
          label={t('adminRulebook.filter.label')}
          value={filter}
          onChange={(next) => setParams({ filter: next })}
          options={(['all', 'networks', 'communities', 'due', 'changed'] as const).map((value) => ({
            value,
            label: t(filterWords[value]),
            anchor: `filter-${value}`,
          }))}
        />
      }
      footer={t('adminRulebook.table.footer')}
    >
      <Table
        label={t('adminRulebook.table.title')}
        rows={filtered}
        keyOf={(row) => row.id}
        anchorOf={(row) => `venue-${row.id}`}
        selected={selectedVenueId ?? undefined}
        onOpen={(row) => setParams({ venue: row.id, change: null })}
        minWidth={1020}
        empty={<Empty icon="book">{t('adminRulebook.table.empty')}</Empty>}
        columns={[
          {
            key: 'place',
            head: t('adminRulebook.table.col_place'),
            share: 2.2,
            cell: (row) => (
              <Col gap={2}>
                <Text size="control" weight={600}>
                  {row.community === null ? row.name : `↳ ${row.community}`}
                </Text>
                {row.community === null ? null : (
                  <Text size="small" tone="faint">
                    {row.name}
                  </Text>
                )}
              </Col>
            ),
            text: (row) => row.community ?? row.name,
          },
          {
            key: 'post',
            head: t('adminRulebook.table.col_post'),
            share: 1.1,
            cell: (row) =>
              row.post_route === 'none' ? (
                <Tag>{t('adminRulebook.route.none')}</Tag>
              ) : (
                <RouteMark route={row.post_route} />
              ),
            text: (row) => routeLabel(row.post_route, t, locale),
          },
          {
            key: 'reply',
            head: t('adminRulebook.table.col_reply'),
            share: 1.1,
            cell: (row) =>
              row.reply_route === 'none' ? (
                <Tag>{t('adminRulebook.route.none')}</Tag>
              ) : (
                <RouteMark route={row.reply_route} />
              ),
            text: (row) => routeLabel(row.reply_route, t, locale),
          },
          {
            key: 'tier',
            head: t('adminRulebook.table.col_tier'),
            share: 1.3,
            cell: (row) => <TierMark tier={row.text_tier} />,
            text: (row) => textTierWord(locale, row.text_tier),
          },
          {
            key: 'pacing',
            head: t('adminRulebook.table.col_pacing'),
            share: 2.6,
            cell: (row) => pacingSummary(row, t),
          },
          {
            key: 'verified',
            head: t('adminRulebook.table.col_verified'),
            share: 1.1,
            cell: (row) =>
              row.verification.last_verified_at === null
                ? t('adminRulebook.table.never_verified')
                : format.date(row.verification.last_verified_at),
          },
          {
            key: 'every',
            head: t('adminRulebook.table.col_every'),
            share: 0.7,
            numeric: true,
            cell: (row) => t('adminRulebook.table.every_days', { days: row.verification.every_days }),
          },
          {
            key: 'state',
            head: t('adminRulebook.table.col_state'),
            share: 1.6,
            cell: (row) => {
              const isProvisional =
                row.verification.provisional_since !== null || provisionalIds?.has(row.id) === true;
              return (
                <Row wrap gap={4}>
                  {isProvisional ? <Chip state="magenta">{t('adminRulebook.state.provisional')}</Chip> : null}
                  {row.is_overdue ? (
                    <Chip state="foul">{t('adminRulebook.state.overdue')}</Chip>
                  ) : row.verification.state === 'due' ? (
                    <Chip state="watch">{t('adminRulebook.state.due')}</Chip>
                  ) : row.verification.state === 'unverified' ? (
                    <Chip state="foul">{t('adminRulebook.state.unverified')}</Chip>
                  ) : isProvisional ? null : (
                    <Chip state="fair">{t('adminRulebook.state.verified')}</Chip>
                  )}
                </Row>
              );
            },
            text: (row) =>
              stateLabels(
                row,
                row.verification.provisional_since !== null || provisionalIds?.has(row.id) === true,
                t,
              ),
          },
        ]}
      />
    </Card>
  );
}
