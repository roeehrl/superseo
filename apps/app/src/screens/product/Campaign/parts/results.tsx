/** What went out, and what it brought: placements and tagged link stats. Chapter 18a section 9.4. */
import { routeWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Empty,
  Eyebrow,
  List,
  ListRow,
  Mono,
  Row,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { separator } from '../../ProductOverview/parts/shared.tsx';
import type { CampaignFull, LinkStat, PlacementItem } from './campaign.ts';

const { useReadPages, useGo } = screenHooks('Campaign');

const whyClickNone = {
  no_link: 'campaign.res.no_link',
  not_connected: 'campaign.res.not_connected',
  not_read: 'campaign.res.not_read',
} as const satisfies Record<NonNullable<PlacementItem['clicks']['why_none']>, string>;

const whyStatNone = {
  not_connected: 'campaign.res.links_why_not_connected',
  not_read: 'campaign.res.links_why_not_read',
  withheld: 'campaign.res.links_why_withheld',
} as const satisfies Record<NonNullable<NonNullable<LinkStat['clicks']>['why_none']>, string>;

export function ResultsCard({ product, campaign }: { product: Product; campaign: CampaignFull }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const placements = useReadPages(
    'placement.list',
    { campaign_id: campaign.id, limit: 200 },
    { events: ['placement.*', 'opportunity.*'] },
  );
  const links = useReadPages(
    'link.stats',
    { campaign_id: campaign.id, window: '28d', limit: 50 },
    { events: ['placement.*'], idOf: ({ link }) => link.id },
  );
  useEveryPage(placements);

  const countText = (
    stat: LinkStat['clicks'] | LinkStat['visits'] | LinkStat['installs'],
    wordKey: 'campaign.res.links_clicks' | 'campaign.res.links_visits' | 'campaign.res.links_installs',
  ): string | null => {
    if (stat === null) return null;
    if (stat.value === null) {
      return stat.why_none === null ? null : t(whyStatNone[stat.why_none]);
    }
    const val = stat.is_least
      ? t('campaign.res.links_least', { value: format.number(stat.value) })
      : format.number(stat.value);
    return t(wordKey, { value: val });
  };

  const summary = placements.beside?.summary ?? null;
  const firstDue = campaign.results.first_due_on;

  return (
    <Card
      title={t('campaign.res.title')}
      level={2}
      body="flush"
      anchor="results"
      actions={
        <Button
          label={t('campaign.res.all')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Placements', { product: product.key })}
          anchor="open-placements"
        />
      }
      footer={
        <Row wrap gap={12}>
          {summary === null ? null : (
            <Text size="small" tone="dim">
              {t('campaign.res.summary', {
                live: format.number(summary.live),
                total: format.number(summary.total),
              })}
            </Text>
          )}
          <Text size="small" tone="dim">
            {t('campaign.res.note')}
          </Text>
        </Row>
      }
    >
      <Stack gap={0}>
        <ListReading
          read={placements}
          empty={
            <Empty icon="megaphone">
              {firstDue === null
                ? t('campaign.res.empty_no_day')
                : t('campaign.res.empty', { day: format.day(firstDue) })}
            </Empty>
          }
        >
          {(items) => (
            <Table
              label={t('campaign.res.title')}
              rows={items}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `placement-${id}`}
              minWidth={760}
              columns={[
                {
                  key: 'placement',
                  head: t('campaign.res.col_placement'),
                  share: 2.8,
                  text: ({ title }) => title ?? t('campaign.res.untitled'),
                  cell: (row) => (
                    <Stack gap={2}>
                      <Text weight={600}>{row.title ?? t('campaign.res.untitled')}</Text>
                      {row.removed?.reason == null ? null : (
                        <Text size="tiny" tone="foul">
                          {row.removed.reason}
                        </Text>
                      )}
                    </Stack>
                  ),
                },
                {
                  key: 'venue',
                  head: t('campaign.res.col_venue'),
                  share: 1.6,
                  cell: ({ place }) => place.name,
                },
                {
                  key: 'route',
                  head: t('campaign.res.col_route'),
                  share: 1.1,
                  text: ({ route }) => routeWord(locale, route),
                  cell: ({ route }) => <RouteMark route={route} />,
                },
                {
                  key: 'live',
                  head: t('campaign.res.col_live'),
                  share: 1.4,
                  text: (row) =>
                    row.removed !== null
                      ? t('campaign.res.removed_on', { day: format.day(row.removed.at) })
                      : row.live_verified_at !== null
                        ? t('campaign.res.live_since', { day: format.day(row.live_verified_at) })
                        : t('campaign.res.not_seen'),
                  cell: (row) =>
                    row.removed !== null ? (
                      <Chip state="foul">
                        {t('campaign.res.removed_on', { day: format.day(row.removed.at) })}
                      </Chip>
                    ) : row.live_verified_at !== null ? (
                      <Chip state="fair">
                        {t('campaign.res.live_since', { day: format.day(row.live_verified_at) })}
                      </Chip>
                    ) : (
                      <Chip state="watch">{t('campaign.res.not_seen')}</Chip>
                    ),
                },
                {
                  key: 'clicks',
                  head: t('campaign.res.col_clicks'),
                  share: 0.9,
                  numeric: true,
                  cell: ({ clicks }) =>
                    clicks.value !== null
                      ? format.number(clicks.value)
                      : clicks.why_none === null
                        ? ''
                        : t(whyClickNone[clicks.why_none]),
                },
                {
                  key: 'conversations',
                  head: t('campaign.res.col_conv'),
                  share: 1,
                  numeric: true,
                  cell: ({ conversations }) => format.number(conversations),
                },
              ]}
            />
          )}
        </ListReading>
        {links.items.length === 0 ? null : (
          <Stack gap={8} pad={16} anchor="link-stats">
            <Eyebrow>{t('campaign.res.links_title')}</Eyebrow>
            <List label={t('campaign.res.links_title')}>
              {links.items.map((stat, at) => {
                const counts = [
                  countText(stat.clicks, 'campaign.res.links_clicks'),
                  countText(stat.visits, 'campaign.res.links_visits'),
                  countText(stat.installs, 'campaign.res.links_installs'),
                ].filter((part): part is string => part !== null);
                return (
                  <ListRow
                    key={stat.link.id}
                    title={stat.link.tag}
                    last={at === links.items.length - 1}
                    lead={<Mono size="tiny">{stat.link.form}</Mono>}
                    meta={
                      <Text size="small" tone="dim">
                        {counts.join(separator)}
                      </Text>
                    }
                    trail={
                      stat.link.retired === null ? undefined : <Tag>{t('campaign.res.links_retired')}</Tag>
                    }
                  />
                );
              })}
            </List>
            {links.hasMore ? (
              <Row wrap gap={12} align="center">
                <Text size="small" tone="dim">
                  {t('campaign.res.links_showing', { count: links.items.length })}
                </Text>
                <Button
                  label={t('campaign.res.links_show_more')}
                  size="small"
                  busy={links.isReadingMore}
                  onPress={links.more}
                  anchor="links-show-more"
                />
              </Row>
            ) : null}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
