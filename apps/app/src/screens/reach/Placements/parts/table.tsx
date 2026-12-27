/** The main placements table, standing-released list, and tagged links overview. */
import { standingKindWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark } from '@superseo/screens/records';
import { Button, Card, Chip, Col, Empty, Row, Stack, Table, Tag, Text } from '@superseo/ui';
import {
  type LinkStatsItem,
  linkFormWords,
  type Placement,
  releasedWords,
  routeWords,
  stateTones,
  stateWords,
  verifiedWords,
  whyNoClicksWords,
  whyNoCountWords,
} from './shared.ts';

const { useAct, useGo } = screenHooks('Placements');

function ClicksCell({ placement }: { placement: Placement }) {
  const { t, format } = useWords();
  if (placement.clicks.value !== null) return format.number(placement.clicks.value);
  const why = placement.clicks.why_none;
  return (
    <Text size="small" tone="faint">
      {why === null ? t('placements.clicks.unavailable') : t(whyNoClicksWords[why])}
    </Text>
  );
}

export function PlacementsTable({
  list,
  selectedId,
  hasFilters,
  onClearFilters,
  onSelect,
}: {
  list: ReadPages<DataOf<'main', 'placement.list'>>;
  selectedId: string | null;
  hasFilters: boolean;
  onClearFilters: () => void;
  onSelect: (id: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const total = list.beside?.summary?.total ?? null;

  return (
    <ListReading
      read={list}
      empty={
        <Empty
          icon="send"
          action={
            hasFilters ? (
              <Button label={t('placements.table.clear_filters')} onPress={onClearFilters} />
            ) : (
              <Button label={t('placements.table.empty_action')} href={go.to('Main', {})} />
            )
          }
        >
          {hasFilters ? t('placements.table.empty_filtered') : t('placements.table.empty')}
        </Empty>
      }
    >
      {(items) => (
        <Stack gap={8}>
          <Table<Placement>
            label={t('placements.table.label')}
            rows={items}
            keyOf={(row) => row.id}
            anchorOf={(row) => `placement-${row.id}`}
            selected={selectedId ?? undefined}
            onOpen={(row) => onSelect(row.id)}
            minWidth={900}
            columns={[
              {
                key: 'what',
                head: t('placements.table.col.what'),
                share: 2.2,
                text: (row) => row.title ?? t('placements.table.untitled'),
                cell: (row) => (
                  <Col gap={4}>
                    <Text weight={600}>{row.title ?? t('placements.table.untitled')}</Text>
                    <Text size="small" tone="faint">
                      {row.product?.name ?? t('placements.table.product_gone')}
                    </Text>
                  </Col>
                ),
              },
              {
                key: 'where',
                head: t('placements.table.col.where'),
                share: 1.3,
                cell: (row) => row.place.name,
              },
              {
                key: 'route',
                head: t('placements.table.col.route'),
                share: 1.2,
                text: (row) => t(routeWords[row.route]),
                cell: (row) => <RouteMark route={row.route} />,
              },
              {
                key: 'when',
                head: t('placements.table.col.when'),
                share: 1,
                cell: (row) => format.day(row.posted_at),
              },
              {
                key: 'state',
                head: t('placements.table.col.state'),
                share: 1.7,
                text: (row) => t(stateWords[row.state]),
                cell: (row) => (
                  <Col gap={4}>
                    <Row>
                      <Chip state={stateTones[row.state]}>{t(stateWords[row.state])}</Chip>
                    </Row>
                    <Text size="small" tone="dim">
                      {row.verified_by === null
                        ? t('placements.verified.none')
                        : t(verifiedWords[row.verified_by])}
                    </Text>
                  </Col>
                ),
              },
              {
                key: 'link',
                head: t('placements.table.col.link'),
                share: 1,
                text: (row) => row.link?.tag ?? t('placements.table.no_link'),
                cell: (row) =>
                  row.link === null ? (
                    <Text size="small" tone="faint">
                      {t('placements.table.no_link')}
                    </Text>
                  ) : (
                    <Tag>{row.link.tag}</Tag>
                  ),
              },
              {
                key: 'clicks',
                head: t('placements.table.col.clicks'),
                share: 0.9,
                numeric: true,
                text: (row) =>
                  row.clicks.value === null
                    ? t('placements.clicks.unavailable')
                    : format.number(row.clicks.value),
                cell: (row) => <ClicksCell placement={row} />,
              },
              {
                key: 'conversations',
                head: t('placements.table.col.conversations'),
                share: 1,
                numeric: true,
                cell: (row) => format.number(row.conversations),
              },
            ]}
          />
          {total !== null ? (
            <Row wrap>
              <Text size="small" tone="faint">
                {t('placements.table.showing', {
                  shown: format.number(items.length),
                  total: format.number(total),
                })}
              </Text>
            </Row>
          ) : null}
        </Stack>
      )}
    </ListReading>
  );
}

export function StandingPlacementsCard({
  list,
  onSelect,
}: {
  list: ReadPages<DataOf<'main', 'placement.list'>>;
  onSelect: (id: string) => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const count = list.beside?.summary?.total ?? list.items.length;

  return (
    <Card
      level={2}
      title={t('placements.standing.title')}
      note={list.state === 'ready' ? format.number(count) : undefined}
      body="flush"
      actions={
        <Button
          label={t('placements.standing.link')}
          size="small"
          kind="ghost"
          iconEnd="right"
          href={go.to('StandingApprovals', {})}
          anchor="open-standing-approvals"
        />
      }
      footer={t('placements.standing.note')}
    >
      <ListReading read={list} empty={<Empty icon="bot">{t('placements.standing.empty')}</Empty>}>
        {(items) => (
          <Table<Placement>
            label={t('placements.standing.title')}
            rows={items}
            keyOf={(row) => row.id}
            anchorOf={(row) => `standing-placement-${row.id}`}
            onOpen={(row) => onSelect(row.id)}
            minWidth={760}
            columns={[
              {
                key: 'what',
                head: t('placements.table.col.what'),
                share: 2.2,
                text: (row) => row.title ?? t('placements.table.untitled'),
                cell: (row) => <Text weight={600}>{row.title ?? t('placements.table.untitled')}</Text>,
              },
              {
                key: 'where',
                head: t('placements.table.col.where'),
                share: 1.2,
                cell: (row) => row.place.name,
              },
              {
                key: 'when',
                head: t('placements.table.col.when'),
                share: 1,
                cell: (row) => format.day(row.posted_at),
              },
              {
                key: 'state',
                head: t('placements.table.col.state'),
                share: 1.3,
                text: (row) => t(stateWords[row.state]),
                cell: (row) => <Chip state={stateTones[row.state]}>{t(stateWords[row.state])}</Chip>,
              },
              {
                key: 'under',
                head: t('placements.standing.col.under'),
                share: 1.4,
                text: (row) =>
                  row.released.standing_approval !== null
                    ? standingKindWord(locale, row.released.standing_approval.kind)
                    : t(releasedWords[row.released.how]),
                cell: (row) =>
                  row.released.standing_approval !== null ? (
                    <Button
                      label={standingKindWord(locale, row.released.standing_approval.kind)}
                      size="small"
                      kind="ghost"
                      href={go.to('StandingApprovalDetail', {
                        standing: row.released.standing_approval.id,
                      })}
                    />
                  ) : (
                    <Chip state="sea">{t(releasedWords[row.released.how])}</Chip>
                  ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}

function MetricCountCell({
  count,
}: {
  count: LinkStatsItem['clicks'] | LinkStatsItem['visits'] | LinkStatsItem['installs'];
}) {
  const { t, format } = useWords();
  if (count === null) return t('placements.clicks.unavailable');
  if (count.value !== null) return format.number(count.value);
  return (
    <Text size="small" tone="faint">
      {count.why_none === null ? t('placements.clicks.unavailable') : t(whyNoCountWords[count.why_none])}
    </Text>
  );
}

const metricCountText = (
  count: LinkStatsItem['clicks'] | LinkStatsItem['visits'] | LinkStatsItem['installs'],
  format: ReturnType<typeof useWords>['format'],
  t: ReturnType<typeof useWords>['t'],
) => (count?.value != null ? format.number(count.value) : t('placements.clicks.unavailable'));

export function LinksOverviewCard({ stats }: { stats: ReadPages<DataOf<'main', 'link.stats'>> }) {
  const { t, format } = useWords();
  const retire = useAct('link.retire', {
    refresh: ['link.list', 'link.stats', 'link.get', 'placement.get', 'placement.list'],
  });

  return (
    <Card
      level={2}
      title={t('placements.link.all_title')}
      note={
        stats.beside?.window
          ? t('placements.stats.window', {
              from: format.day(stats.beside.window.from),
              to: format.day(stats.beside.window.to),
            })
          : undefined
      }
      body="flush"
    >
      <Stack gap={8}>
        <ActAnswer act={retire} label={t('placements.link.retire')} done={t('placements.link.retire_done')} />
        <ListReading read={stats} empty={<Empty icon="link">{t('placements.link.all_empty')}</Empty>}>
          {(items) => (
            <Table<LinkStatsItem>
              label={t('placements.link.all_title')}
              rows={items}
              keyOf={(row) => row.link.id}
              minWidth={900}
              columns={[
                {
                  key: 'tag',
                  head: t('placements.link.all_col.tag'),
                  share: 1,
                  text: (row) => row.link.tag,
                  cell: (row) => <Tag>{row.link.tag}</Tag>,
                },
                {
                  key: 'form',
                  head: t('placements.link.all_col.form'),
                  share: 1,
                  cell: (row) => t(linkFormWords[row.link.form]),
                },
                {
                  key: 'url',
                  head: t('placements.link.all_col.url'),
                  share: 2,
                  cell: (row) => (
                    <Text size="small" face="mono">
                      {row.link.url}
                    </Text>
                  ),
                },
                {
                  key: 'clicks',
                  head: t('placements.clicks.short_clicks'),
                  share: 1,
                  numeric: true,
                  text: (row) => metricCountText(row.clicks, format, t),
                  cell: (row) => <MetricCountCell count={row.clicks} />,
                },
                {
                  key: 'visits',
                  head: t('placements.clicks.visits'),
                  share: 0.9,
                  numeric: true,
                  text: (row) => metricCountText(row.visits, format, t),
                  cell: (row) => <MetricCountCell count={row.visits} />,
                },
                {
                  key: 'installs',
                  head: t('placements.clicks.installs'),
                  share: 0.9,
                  numeric: true,
                  text: (row) => metricCountText(row.installs, format, t),
                  cell: (row) => <MetricCountCell count={row.installs} />,
                },
                {
                  key: 'state',
                  head: t('placements.link.all_col.state'),
                  share: 0.9,
                  text: (row) =>
                    row.link.retired === null
                      ? t('placements.link.state.active')
                      : t('placements.link.state.retired'),
                  cell: (row) => (
                    <Chip state={row.link.retired === null ? 'fair' : 'plain'}>
                      {row.link.retired === null
                        ? t('placements.link.state.active')
                        : t('placements.link.state.retired')}
                    </Chip>
                  ),
                },
                {
                  key: 'actions',
                  head: t('placements.link.all_col.actions'),
                  quiet: true,
                  share: 1.2,
                  cell: (row) =>
                    row.link.form === 'short' && row.link.retired === null ? (
                      <ActButton
                        act={retire}
                        input={{ link_id: row.link.id }}
                        label={t('placements.link.retire')}
                        size="small"
                        kind="danger"
                        anchor={`retire-link-${row.link.id}`}
                        elsewhere
                      />
                    ) : null,
                },
              ]}
            />
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}
