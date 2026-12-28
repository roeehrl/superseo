/** Rulebook: `/rulebook`. Chapter 18b section 2.7. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark } from '@superseo/screens/records';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  type Column,
  Empty,
  Input,
  MainAside,
  PageHead,
  RouteChip,
  Row,
  Segments,
  Stack,
  Table,
  Tag,
  Text,
  TierTag,
} from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import {
  DatedChangesCard,
  OverridesCard,
  RecentChangesCard,
  ReverifyScheduleCard,
  RulebookChecksCard,
} from './parts/panels.tsx';
import { VenuePreviewDrawer } from './parts/preview.tsx';
import { RequestPlaceCard } from './parts/request.tsx';
import {
  type RouteFilter,
  routeFilterValues,
  routeWords,
  tierWords,
  type VenueRow,
  verifyTone,
  verifyWords,
} from './parts/shared.ts';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Rulebook');

function pacingSummary(row: VenueRow, t: ReturnType<typeof useWords>['t']): string {
  const parts: string[] = [];
  if (row.pacing.account_per_day !== null) {
    parts.push(t('rulebook.table.pacing.day', { count: row.pacing.account_per_day }));
  }
  if (row.pacing.account_per_week !== null) {
    parts.push(t('rulebook.table.pacing.week', { count: row.pacing.account_per_week }));
  }
  if (row.pacing.community !== null) {
    parts.push(
      t('rulebook.table.pacing.community', {
        posts: row.pacing.community.posts,
        days: row.pacing.community.days,
      }),
    );
  }
  return parts.length > 0 ? parts.join(' · ') : t('rulebook.table.pacing.default');
}

function Rulebook() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [requestPrefill, setRequestPrefill] = useState<{ name: string; count: number } | null>(null);

  const list = useReadPages(
    'venue.list',
    {
      limit: 50,
      ...(params.route === null ? {} : { route: params.route }),
      ...(params.q === null || params.q.trim() === '' ? {} : { q: params.q.trim() }),
      ...(params.changed === true ? { changed: true } : {}),
    },
    { events: ['venue.*'] },
  );

  // Full list for counts, recent changes, and organization overrides cards.
  const allVenues = useReadPages('venue.list', { limit: 100 }, { events: ['venue.*'] });
  useEveryPage(allVenues);

  const calendar = useRead('queue.calendar', {}, { events: ['task.*', 'venue.*'] });
  const draftSummary = useRead('draft.summary', { days: 28 }, { events: ['draft.*', 'placement.*'] });
  const settings = useRead('settings.get', {}, { events: ['venue.*'] });

  const hasFilters =
    params.route !== null || (params.q !== null && params.q !== '') || params.changed === true;
  const fullItems = allVenues.items;
  const title =
    allVenues.state === 'ready'
      ? t('rulebook.title.count', { count: fullItems.length })
      : t('rulebook.title.default');

  const columns: Column<VenueRow>[] = [
    {
      key: 'place',
      head: t('rulebook.table.col.place'),
      share: 1.5,
      cell: (row) => (
        <Stack gap={4}>
          <Text weight={600}>{row.name}</Text>
          <Text size="small" tone="dim">
            {row.network}
          </Text>
        </Stack>
      ),
      text: (row) => `${row.name} (${row.network})`,
    },
    {
      key: 'listen',
      head: t('rulebook.table.col.listen'),
      cell: (row) => t(routeWords[row.listen_route]),
      text: (row) => t(routeWords[row.listen_route]),
    },
    {
      key: 'post',
      head: t('rulebook.table.col.post'),
      cell: (row) => <RouteMark route={row.post_route} postsAsYou={row.posts_as_you === true} />,
      text: (row) => t(routeWords[row.post_route]),
    },
    {
      key: 'reply',
      head: t('rulebook.table.col.reply'),
      cell: (row) => <RouteMark route={row.reply_route} postsAsYou={row.posts_as_you === true} />,
      text: (row) => t(routeWords[row.reply_route]),
    },
    {
      key: 'tier',
      head: t('rulebook.table.col.tier'),
      share: 1.5,
      cell: (row) => (
        <View style={{ flexShrink: 0, alignSelf: 'flex-start' }}>
          <TierTag tier={row.text_tier}>{t(tierWords[row.text_tier])}</TierTag>
        </View>
      ),
      text: (row) => t(tierWords[row.text_tier]),
    },
    {
      key: 'pacing',
      head: t('rulebook.table.col.pacing'),
      cell: (row) => pacingSummary(row, t),
      text: (row) => pacingSummary(row, t),
    },
    {
      key: 'verified',
      head: t('rulebook.table.col.verified'),
      cell: (row) => (
        <Stack gap={4}>
          <Chip state={verifyTone[row.verification.state]}>{t(verifyWords[row.verification.state])}</Chip>
          <Text size="small" tone="dim">
            {row.verification.last_verified_at === null
              ? t('rulebook.table.verified_never')
              : format.day(row.verification.last_verified_at)}
          </Text>
        </Stack>
      ),
      text: (row) => t(verifyWords[row.verification.state]),
    },
    {
      key: 'flags',
      head: t('rulebook.table.col.flags'),
      share: 1.4,
      cell: (row) => (
        <Row wrap gap={4}>
          {row.override !== null ? <Tag>{t('rulebook.table.overridden')}</Tag> : null}
          {row.is_paused ? <Chip state="watch">{t('rulebook.table.paused')}</Chip> : null}
          {row.verification.state === 'unverified' ? (
            <Text size="small" tone="dim">
              {t('rulebook.table.unverified_fallback')}
            </Text>
          ) : null}
          {row.changes.some((c) => c.in_review) ? (
            <Chip state="watch">{t('rulebook.table.tightened_in_review')}</Chip>
          ) : null}
          {row.waiting_for_reading.length > 0 ? (
            <Chip state="foul">{t('rulebook.table.standing_paused')}</Chip>
          ) : null}
          {row.posts_as_you === true ? (
            <Chip state="sea">
              {row.posts_as.length > 0
                ? t('rulebook.table.posts_as_you_for', {
                    accounts: row.posts_as.map((a) => a.account.handle).join(', '),
                  })
                : t('rulebook.table.posts_as_you')}
            </Chip>
          ) : row.posts_as_you === false ? (
            <Text size="small" tone="dim">
              {t('rulebook.table.by_hand_optional')}
            </Text>
          ) : null}
        </Row>
      ),
      text: (row) =>
        [
          row.override !== null ? t('rulebook.table.overridden') : '',
          row.is_paused ? t('rulebook.table.paused') : '',
          row.posts_as_you === true ? t('rulebook.table.posts_as_you') : '',
          row.posts_as_you === false ? t('rulebook.table.by_hand_optional') : '',
        ]
          .filter(Boolean)
          .join(', '),
    },
    {
      key: 'actions',
      head: t('rulebook.table.col.actions'),
      quiet: true,
      cell: (row) => (
        <Button
          label={t('rulebook.table.preview_label')}
          name={t('rulebook.table.preview', { name: row.name })}
          size="small"
          kind="ghost"
          anchor={`preview-${row.id}`}
          onPress={() => setPreviewId(row.id)}
        />
      ),
      text: (row) => t('rulebook.table.preview', { name: row.name }),
    },
  ];

  const requests = list.beside?.requests ?? allVenues.beside?.requests ?? [];

  return (
    <Stack gap={24}>
      <PageHead eyebrow={t('rulebook.eyebrow')} title={title} sub={t('rulebook.sub')} />

      <Card level={2} title={t('rulebook.table.title')} body="flush">
        <Stack gap={12}>
          {fullItems.length > 0 ? (
            <Row wrap gap={8} align="center">
              {routeFilterValues.map((routeKey) => {
                const routeCount = fullItems.filter((v) => v.post_route === routeKey).length;
                return routeCount > 0 ? (
                  <Row key={routeKey} gap={4} align="center">
                    <RouteChip route={routeKey}>{t(routeWords[routeKey])}</RouteChip>
                    <Text size="tiny" face="mono" tone="faint">
                      {format.number(routeCount)}
                    </Text>
                  </Row>
                ) : null;
              })}
              {(['brief_only', 'assisted_draft', 'draft_ok'] as const).map((tierKey) => {
                const tierCount = fullItems.filter((v) => v.text_tier === tierKey).length;
                return tierCount > 0 ? (
                  <Row key={tierKey} gap={4} align="center">
                    <TierTag tier={tierKey}>{t(tierWords[tierKey])}</TierTag>
                    <Text size="tiny" face="mono" tone="faint">
                      {format.number(tierCount)}
                    </Text>
                  </Row>
                ) : null;
              })}
            </Row>
          ) : null}
          <Row wrap gap={12} align="center">
            <Segments<RouteFilter | 'all'>
              label={t('rulebook.filter.route')}
              value={params.route ?? 'all'}
              onChange={(next) => setParams({ route: next === 'all' ? null : next })}
              anchor="filter-route"
              options={[
                { value: 'all', label: t('rulebook.filter.route.all') },
                ...routeFilterValues.map((value) => ({ value, label: t(routeWords[value]) })),
              ]}
            />
            <View style={{ minWidth: 260, flexGrow: 1, maxWidth: 360 }}>
              <Input
                value={params.q ?? ''}
                onChange={(next) => setParams({ q: next === '' ? null : next })}
                placeholder={t('rulebook.filter.q.placeholder')}
                label={t('rulebook.filter.q')}
                anchor="filter-q"
              />
            </View>
            <Checkbox
              checked={params.changed === true}
              onChange={(checked) => setParams({ changed: checked ? true : null })}
              label={t('rulebook.filter.changed')}
              anchor="filter-changed"
            />
            {hasFilters ? (
              <Button
                label={t('rulebook.filter.clear')}
                size="small"
                kind="ghost"
                onPress={() => setParams({ route: null, q: null, changed: null })}
              />
            ) : null}
          </Row>

          <ListReading
            read={list}
            empty={
              <Empty
                action={
                  hasFilters ? (
                    <Row wrap gap={8}>
                      <Button
                        label={t('rulebook.table.empty_ask')}
                        size="small"
                        kind="ink"
                        anchor="empty-ask-place"
                        onPress={() =>
                          setRequestPrefill((prev) => ({
                            name: params.q?.trim() ?? '',
                            count: (prev?.count ?? 0) + 1,
                          }))
                        }
                      />
                      <Button
                        label={t('rulebook.filter.clear')}
                        size="small"
                        onPress={() => setParams({ route: null, q: null, changed: null })}
                      />
                    </Row>
                  ) : undefined
                }
              >
                {hasFilters ? t('rulebook.table.empty_filtered') : t('rulebook.table.empty')}
              </Empty>
            }
          >
            {(rows) => (
              <Table
                label={t('rulebook.table.label')}
                columns={columns}
                rows={rows}
                keyOf={(row) => row.id}
                anchorOf={(row) => `venue-${row.id}`}
                hrefOf={(row) => go.to('VenueDetail', { venue: row.id })}
                minWidth={1080}
              />
            )}
          </ListReading>
        </Stack>
      </Card>

      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            <DatedChangesCard read={calendar} />
            <ReverifyScheduleCard />
            <RulebookChecksCard read={draftSummary} />
          </Stack>
        }
      >
        <Stack gap={16}>
          <RecentChangesCard venues={fullItems} />
          <OverridesCard venues={fullItems} settingsRead={settings} />
          <RequestPlaceCard requests={requests} prefill={requestPrefill} />
        </Stack>
      </MainAside>

      {previewId === null ? null : (
        <VenuePreviewDrawer venueId={previewId} onClose={() => setPreviewId(null)} />
      )}
    </Stack>
  );
}

export default defineScreen('Rulebook', {
  Component: Rulebook,
  title: (t) => t('screen.Rulebook'),
});
