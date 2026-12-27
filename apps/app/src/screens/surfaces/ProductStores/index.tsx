/** ProductStores: `/p/:product/stores`. Chapter 18a section 10.6, settled in §14 rows 31 & 39. */
import { windowWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, RouteMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Empty,
  Facts,
  Grow,
  Kpis,
  List,
  ListRow,
  MainAside,
  Note,
  PageHead,
  Panel,
  Progress,
  Row,
  Segments,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import {
  AddTermDialog,
  EditReplyDialog,
  HistoryDialog,
  OfProduct,
  PlanExperimentDialog,
  ProposeStoreStandingDialog,
  RecordExperimentDialog,
  type StoreExperiment,
  type StoreReview,
} from './parts/dialogs.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductStores');

const storeWindows = ['28d', '3m'] as const;

function OneProduct({ product }: { product: Product }) {
  const { t, format, locale } = useWords();
  const [{ store, window }, setParams] = useParams();
  const go = useGo();
  const [historyStore, setHistoryStore] = useState<string | null>(null);
  const [showAddTerm, setShowAddTerm] = useState(false);
  const [showPlanExp, setShowPlanExp] = useState(false);
  const [recordExp, setRecordExp] = useState<StoreExperiment | null>(null);
  const [editReview, setEditReview] = useState<StoreReview | null>(null);
  const [showPropose, setShowPropose] = useState(false);
  const [selectedExpId, setSelectedExpId] = useState<string | null>(null);

  const activeWindow = window === '3m' ? '3m' : window === 'prev' ? 'prev' : window === '6w' ? '6w' : '28d';
  const showApple = store === null || store === 'app_store';
  const showPlay = store === null || store === 'google_play';

  const metrics = useRead(
    'metric.query',
    {
      product_id: product.id,
      surface: 'stores',
      window: activeWindow,
      limit: 50,
    },
    { events: ['round.*', 'product.*'] },
  );
  const appleListing = useRead(
    'store.listing_get',
    showApple ? { product_id: product.id, store: 'app_store' } : null,
    { events: ['round.*'] },
  );
  const playListing = useRead(
    'store.listing_get',
    showPlay ? { product_id: product.id, store: 'google_play' } : null,
    { events: ['round.*'] },
  );
  const standings = useRead(
    'standing.list',
    { product_id: product.id, kinds: ['review_reply', 'listing_change'], limit: 50 },
    { events: ['standing.*'] },
  );
  const keywords = useReadPages(
    'store.keyword_list',
    {
      product_id: product.id,
      ...(store === null ? {} : { store }),
      state: 'active',
      limit: 50,
    },
    { events: ['round.*'] },
  );
  const experiments = useReadPages(
    'store.experiment_list',
    {
      product_id: product.id,
      ...(store === null ? {} : { store }),
      limit: 20,
    },
    { events: ['approval.*', 'round.*'] },
  );
  const chosenExp =
    experiments.items.find((item) => item.id === selectedExpId) ?? experiments.items[0] ?? null;
  const expDetail = useRead(
    'store.experiment_get',
    chosenExp !== null ? { experiment_id: chosenExp.id } : null,
    { events: ['approval.*', 'round.*'] },
  );
  const approvals = useRead(
    'approval.list',
    { product_id: product.id, states: ['pending'], limit: 20 },
    { events: ['approval.*'] },
  );
  const reviews = useReadPages(
    'store.review_list',
    {
      product_id: product.id,
      ...(store === null ? {} : { store }),
      limit: 30,
    },
    { events: ['draft.*', 'approval.*'] },
  );
  const replyStanding =
    standings.state === 'ready'
      ? (standings.data.items.find((item) => item.kind === 'review_reply') ?? null)
      : null;
  const listingStandings =
    standings.state === 'ready'
      ? standings.data.items.filter((item) => item.kind === 'listing_change' && item.state === 'active')
      : [];
  const released = useRead(
    'standing.release_list',
    replyStanding !== null ? { standing_approval_id: replyStanding.id, limit: 10 } : null,
    { events: ['standing.*', 'placement.*'] },
  );
  const sources = useRead(
    'metric.source_list',
    { product_id: product.id, limit: 50 },
    { events: ['connection.*', 'round.*'] },
  );

  const refreshListing = useAct('store.listing_refresh', { refresh: ['store.listing_get'] });
  const keywordSave = useAct('store.keyword_save', { refresh: ['store.keyword_list'] });
  const startExp = useAct('store.experiment_start', {
    refresh: ['store.experiment_list', 'store.experiment_get', 'approval.list'],
  });
  const stopExp = useAct('store.experiment_stop', {
    refresh: ['store.experiment_list', 'store.experiment_get', 'approval.list'],
  });
  const approveReply = useAct('approval.give', {
    refresh: ['store.review_list', 'approval.list'],
  });

  const metricItems = metrics.state === 'ready' ? metrics.data.items : [];
  const findVal = (part: string) => {
    const found = metricItems.find((item) => item.metric.includes(part));
    return found?.value !== null && found?.value !== undefined ? format.number(found.value) : '–';
  };
  const metricSource =
    metrics.state === 'ready'
      ? t('productStores.kpi.as_of', { day: format.day(metrics.data.window.to) })
      : t('productStores.eyebrow.stores', { product: product.name });

  const pendingApprovals = approvals.state === 'ready' ? approvals.data.items : [];
  const coveredFieldsFor = (storeKey: string) =>
    new Set(
      listingStandings
        .filter((s) => s.scope.listing?.store === storeKey)
        .flatMap((s) => s.scope.fields ?? []),
    );

  const renderListingCard = (storeKey: string, title: string, read: typeof appleListing) => {
    const covered = coveredFieldsFor(storeKey);
    return (
      <Card
        key={storeKey}
        title={title}
        level={2}
        anchor={`listing-${storeKey}`}
        actions={
          <Row wrap gap={6}>
            <Button
              label={t('productStores.action.history')}
              size="small"
              kind="ghost"
              onPress={() => setHistoryStore(storeKey)}
              anchor={`history-${storeKey}`}
            />
            <ActButton
              act={refreshListing}
              input={{ product_id: product.id, store: storeKey }}
              label={t('productStores.action.refresh')}
              size="small"
              anchor={`refresh-${storeKey}`}
              elsewhere
            />
          </Row>
        }
      >
        <Reading read={read}>
          {(listing) => (
            <Stack gap={12}>
              <Row wrap gap={8}>
                <Text size="small" tone="dim">
                  {listing.reading !== null
                    ? t('productStores.listings.last_read', {
                        at: format.dateTime(listing.reading.last_checked_at),
                      })
                    : t('productStores.listings.never_read')}
                </Text>
                {listing.source.connection_id === null ? (
                  <Chip state="watch">{t('productStores.listings.not_connected')}</Chip>
                ) : null}
              </Row>
              {listing.frozen !== null ? (
                <Note
                  state="watch"
                  icon="clock"
                  title={t('productStores.listings.frozen', {
                    day: listing.frozen.last_day ? format.day(listing.frozen.last_day) : '–',
                  })}
                />
              ) : null}
              <Stack gap={12}>
                {listing.fields.map((field) => {
                  const isCovered = covered.has(field.field);
                  const chars = field.characters ?? field.count ?? 0;
                  const most = field.characters_most ?? field.count_most ?? null;
                  return (
                    <Panel key={field.field} anchor={`field-${field.field}`}>
                      <Stack gap={4}>
                        <Row wrap gap={8}>
                          <Text size="small" weight={600}>
                            {field.label ?? field.field}
                          </Text>
                          <Chip state={isCovered ? 'sea' : 'plain'}>
                            {isCovered
                              ? t('productStores.listings.covered')
                              : t('productStores.listings.needs_yes')}
                          </Chip>
                          <Grow />
                          {most !== null ? (
                            <Text size="small" face="mono">
                              {`${chars} / ${most}`}
                            </Text>
                          ) : null}
                        </Row>
                        <Text size="small" tone="dim">
                          {field.value?.text ?? t('productStores.listings.hidden')}
                        </Text>
                        {most !== null ? (
                          <Progress
                            label={field.label ?? field.field}
                            share={chars / Math.max(most, 1)}
                            value={`${chars} / ${most}`}
                            state="plain"
                          />
                        ) : null}
                      </Stack>
                    </Panel>
                  );
                })}
              </Stack>
            </Stack>
          )}
        </Reading>
      </Card>
    );
  };

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('productStores.eyebrow.stores', { product: product.name })}
        title={t('productStores.title.summary', { product: product.name })}
        sub={t('productStores.sub')}
        actions={
          <>
            <Button
              label={t('productStores.action.assets')}
              icon="image"
              href={go.to('ProductAssets', { product: product.key })}
              anchor="open-assets"
            />
            <Button
              label={t('productStores.action.standing')}
              icon="compass"
              href={go.to('StandingApprovals', { product: product.key })}
              anchor="open-standing"
            />
            <Button
              label={t('productStores.action.approvals')}
              kind="ink"
              icon="approve"
              href={go.to('Approvals', { product: product.key })}
              anchor="open-approvals"
            />
          </>
        }
      />

      <Row wrap gap={12}>
        <Segments<string>
          label={t('productStores.filter.store')}
          value={store ?? 'both'}
          onChange={(next) => setParams({ store: next === 'both' ? null : next })}
          options={[
            { value: 'both', label: t('productStores.filter.both') },
            { value: 'app_store', label: t('productStores.filter.app_store') },
            { value: 'google_play', label: t('productStores.filter.google_play') },
          ]}
          anchor="filter-store"
        />
        <Segments<(typeof storeWindows)[number]>
          label={t('productStores.filter.window')}
          value={activeWindow === '3m' ? '3m' : '28d'}
          onChange={(next) => setParams({ window: next })}
          options={[
            { value: '28d', label: windowWord(locale, '28d') },
            { value: '3m', label: t('productStores.filter.window_3m') },
          ]}
          anchor="filter-window"
        />
      </Row>

      <ActAnswer
        act={refreshListing}
        label={t('productStores.action.refresh')}
        done={t('productStores.listings.refreshed')}
      />

      <Kpis
        items={[
          {
            key: 'installs',
            label: t('productStores.kpi.installs'),
            value: findVal('install'),
            source: metricSource,
          },
          {
            key: 'page_views',
            label: t('productStores.kpi.page_views'),
            value: findVal('page_view'),
            source: metricSource,
          },
          { key: 'rate', label: t('productStores.kpi.rate'), value: findVal('rate'), source: metricSource },
          {
            key: 'search',
            label: t('productStores.kpi.search'),
            value: findVal('search'),
            source: metricSource,
          },
          {
            key: 'impressions',
            label: t('productStores.kpi.impressions'),
            value: findVal('impression'),
            source: metricSource,
          },
        ]}
      />

      <MainAside
        width="wide"
        aside={
          showPlay
            ? renderListingCard('google_play', t('productStores.filter.google_play'), playListing)
            : null
        }
      >
        {showApple
          ? renderListingCard('app_store', t('productStores.filter.app_store'), appleListing)
          : showPlay
            ? renderListingCard('google_play', t('productStores.filter.google_play'), playListing)
            : null}
      </MainAside>

      <Card
        title={t('productStores.terms.title')}
        level={2}
        body="flush"
        actions={
          <Button
            label={t('productStores.action.add_term')}
            size="small"
            icon="plus"
            onPress={() => setShowAddTerm(true)}
            anchor="add-term"
          />
        }
      >
        <ActAnswer
          act={keywordSave}
          label={t('productStores.action.drop_term')}
          done={t('productStores.terms.saved')}
        />
        <ListReading read={keywords} empty={<Empty icon="search">{t('productStores.terms.empty')}</Empty>}>
          {(items) => (
            <Table
              label={t('productStores.terms.title')}
              rows={items}
              keyOf={(row) => row.id}
              anchorOf={(row) => `term-${row.id}`}
              columns={[
                {
                  key: 'term',
                  head: t('productStores.terms.col_term'),
                  text: (row) => row.text,
                  cell: (row) => (
                    <Text size="small" weight={600}>
                      {row.text}
                    </Text>
                  ),
                },
                {
                  key: 'store',
                  head: t('productStores.terms.col_store'),
                  text: (row) => row.store,
                  cell: (row) => <Text size="small">{row.store}</Text>,
                },
                {
                  key: 'place',
                  head: t('productStores.terms.col_place'),
                  text: (row) => {
                    const day = row.days[0];
                    return day?.place !== null && day?.place !== undefined
                      ? String(day.place)
                      : t('productStores.terms.unranked');
                  },
                  cell: (row) => {
                    const day = row.days[0];
                    if (day === undefined || day.place === null) {
                      return (
                        <Text size="small" tone="dim">
                          {t('productStores.terms.unranked')}
                        </Text>
                      );
                    }
                    return (
                      <Sounding
                        value={day.place}
                        low={day.best ?? day.place}
                        high={day.worst ?? day.place}
                        most={day.depth ?? 40}
                        says={String(day.place)}
                        range={
                          day.best !== null && day.worst !== null ? `${day.best}–${day.worst}` : undefined
                        }
                        label={`${row.text}: ${day.place}`}
                        tone="ours"
                      />
                    );
                  },
                },
                {
                  key: 'words',
                  head: t('productStores.terms.col_words'),
                  text: (row) =>
                    row.words?.fields.map((f) => f.field).join(', ') ?? t('productStores.terms.nowhere'),
                  cell: (row) => (
                    <Text size="small" tone="dim">
                      {row.words !== null && row.words.fields.length > 0
                        ? row.words.fields.map((f) => f.field).join(', ')
                        : t('productStores.terms.nowhere')}
                    </Text>
                  ),
                },
                {
                  key: 'actions',
                  head: t('productStores.terms.col_actions'),
                  quiet: true,
                  cell: (row) => (
                    <ActButton
                      act={keywordSave}
                      input={{ product_id: product.id, action: 'remove', term_id: row.id }}
                      label={t('productStores.action.drop_term')}
                      size="small"
                      kind="ghost"
                      anchor={`drop-term-${row.id}`}
                      elsewhere
                    />
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      </Card>

      <Card
        title={t('productStores.exp.title')}
        level={2}
        actions={
          <Button
            label={t('productStores.action.plan_experiment')}
            size="small"
            icon="plus"
            onPress={() => setShowPlanExp(true)}
            anchor="plan-experiment"
          />
        }
      >
        <ActAnswer
          act={startExp}
          label={t('productStores.action.start')}
          done={t('productStores.exp.started')}
        />
        <ActAnswer
          act={stopExp}
          label={t('productStores.action.stop')}
          done={t('productStores.exp.stopped')}
        />
        <Stack gap={12}>
          <Text size="small" tone="dim">
            {t('productStores.exp.never_standing')}
          </Text>
          <ListReading
            read={experiments}
            empty={<Empty icon="compass">{t('productStores.exp.empty')}</Empty>}
          >
            {(items) => (
              <Stack gap={12}>
                {items.map((exp) => {
                  const shown =
                    expDetail.state === 'ready' && expDetail.data.id === exp.id ? expDetail.data : exp;
                  return (
                    <Card
                      key={exp.id}
                      level={3}
                      anchor={`experiment-${exp.id}`}
                      title={shown.variant.name}
                      actions={
                        <Row wrap gap={6}>
                          <Chip state={shown.state === 'running' ? 'sea' : 'plain'}>{shown.state}</Chip>
                          {shown.route !== null ? <RouteMark route={shown.route} /> : null}
                          {shown.state === 'planned' ? (
                            <ActButton
                              act={startExp}
                              input={{ experiment_id: shown.id }}
                              label={t('productStores.action.start')}
                              size="small"
                              anchor={`start-exp-${shown.id}`}
                              elsewhere
                            />
                          ) : null}
                          {shown.state === 'running' ? (
                            <>
                              <Button
                                label={t('productStores.action.record')}
                                size="small"
                                onPress={() => setRecordExp(shown)}
                                anchor={`record-exp-${shown.id}`}
                              />
                              <ActButton
                                act={stopExp}
                                input={{ experiment_id: shown.id }}
                                label={t('productStores.action.stop')}
                                size="small"
                                kind="ghost"
                                anchor={`stop-exp-${shown.id}`}
                                elsewhere
                              />
                            </>
                          ) : null}
                          <Button
                            label={t('productStores.action.open_approval')}
                            size="small"
                            kind="ghost"
                            href={
                              shown.start_request !== null
                                ? go.to('ApprovalDetail', { approval: shown.start_request.approval_id })
                                : go.to('Approvals', { product: product.key })
                            }
                          />
                        </Row>
                      }
                    >
                      <Stack gap={6}>
                        <Text size="small" tone="dim">
                          {`${shown.store} · ${shown.element}${
                            shown.progress !== null
                              ? ` · ${t('productStores.exp.progress', {
                                  day: shown.progress.day,
                                  of_days: shown.progress.of_days,
                                })}`
                              : ''
                          }`}
                        </Text>
                        {shown.read_after !== null ? (
                          <Text size="small" tone="dim">
                            {t('productStores.exp.read_after', { day: format.day(shown.read_after) })}
                          </Text>
                        ) : null}
                        {shown.result === null ? (
                          <Text size="small" tone="dim">
                            {t('productStores.exp.no_result')}
                          </Text>
                        ) : (
                          <Chip state="fair">{shown.result.verdict}</Chip>
                        )}
                        {shown.id !== chosenExp?.id ? (
                          <Row>
                            <Button
                              label={shown.variant.name}
                              size="small"
                              kind="ghost"
                              onPress={() => setSelectedExpId(shown.id)}
                            />
                          </Row>
                        ) : null}
                      </Stack>
                    </Card>
                  );
                })}
              </Stack>
            )}
          </ListReading>
        </Stack>
      </Card>

      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            <Card
              title={t('productStores.reviews.standing_title')}
              level={2}
              anchor={replyStanding !== null ? `standing-${replyStanding.id}` : 'standing-none'}
              actions={
                <Button
                  label={t('productStores.action.propose_standing')}
                  size="small"
                  onPress={() => setShowPropose(true)}
                  anchor="propose-store-standing"
                />
              }
            >
              {replyStanding === null ? (
                <Text size="small" tone="dim">
                  {t('productStores.reviews.standing_none')}
                </Text>
              ) : (
                <Stack gap={8}>
                  {replyStanding.state === 'paused' ? (
                    <Note
                      state="watch"
                      icon="pause"
                      title={t('productStores.reviews.standing_paused', {
                        trip: replyStanding.paused?.trip ?? 'paused',
                      })}
                    />
                  ) : null}
                  <Facts
                    items={[
                      ...(replyStanding.scope.star_range !== undefined
                        ? [
                            {
                              key: 'stars',
                              term: t('productStores.reviews.standing_title'),
                              value: t('productStores.reviews.standing_range', {
                                from: replyStanding.scope.star_range.from,
                                to: replyStanding.scope.star_range.to,
                              }),
                            },
                          ]
                        : []),
                      ...(replyStanding.caps.per_day !== null
                        ? [
                            {
                              key: 'cap',
                              term: t('productStores.propose.per_day'),
                              value: t('productStores.reviews.standing_cap', {
                                day: replyStanding.caps.per_day,
                              }),
                            },
                          ]
                        : []),
                      ...(replyStanding.ends_at !== null
                        ? [
                            {
                              key: 'ends',
                              term: t('productStores.filter.window'),
                              value: t('productStores.reviews.standing_ends', {
                                day: format.day(replyStanding.ends_at),
                              }),
                            },
                          ]
                        : []),
                    ]}
                  />
                  <Button
                    label={t('productStores.action.standing')}
                    size="small"
                    kind="ghost"
                    href={go.to('StandingApprovalDetail', { standing: replyStanding.id })}
                  />
                  <Text size="small" weight={600}>
                    {t('productStores.reviews.released_title')}
                  </Text>
                  <Reading read={released}>
                    {(data) =>
                      data.items.length === 0 ? (
                        <Text size="small" tone="dim">
                          {t('productStores.reviews.released_empty')}
                        </Text>
                      ) : (
                        <List label={t('productStores.reviews.released_title')}>
                          {data.items.map((item) => (
                            <ListRow key={item.id} title={item.title} />
                          ))}
                        </List>
                      )
                    }
                  </Reading>
                </Stack>
              )}
            </Card>

            <Card
              title={t('productStores.collectors.title')}
              level={2}
              actions={
                <Button
                  label={t('productStores.action.lineage')}
                  size="small"
                  kind="ghost"
                  href={go.to('NumberLineage', { product: product.key })}
                  anchor="open-lineage"
                />
              }
            >
              <Reading read={sources}>
                {(data) =>
                  data.items.length === 0 ? (
                    <Text size="small" tone="dim">
                      {t('productStores.collectors.empty')}
                    </Text>
                  ) : (
                    <Table
                      label={t('productStores.collectors.title')}
                      rows={data.items}
                      keyOf={(row) => row.id}
                      columns={[
                        {
                          key: 'source',
                          head: t('productStores.collectors.col_source'),
                          text: (row) => row.source,
                          cell: (row) => <Text size="small">{row.source_name || row.source}</Text>,
                        },
                        {
                          key: 'state',
                          head: t('productStores.collectors.col_state'),
                          text: (row) => row.state,
                          cell: (row) => <Chip state="plain">{row.state}</Chip>,
                        },
                        {
                          key: 'last',
                          head: t('productStores.collectors.col_last'),
                          text: (row) => row.last_ok_at ?? '–',
                          cell: (row) => (
                            <Text size="small" face="mono">
                              {row.last_ok_at ? format.day(row.last_ok_at) : '–'}
                            </Text>
                          ),
                        },
                      ]}
                    />
                  )
                }
              </Reading>
            </Card>
          </Stack>
        }
      >
        <Card
          title={t('productStores.reviews.title')}
          level={2}
          actions={
            <Button
              label={t('productStores.action.profile')}
              size="small"
              kind="ghost"
              href={go.to('ProductProfile', { product: product.key })}
              anchor="open-profile"
            />
          }
        >
          <ActAnswer
            act={approveReply}
            label={t('productStores.action.approve_reply')}
            done={t('productStores.reviews.approved')}
          />
          <ListReading read={reviews} empty={<Empty icon="chat">{t('productStores.reviews.empty')}</Empty>}>
            {(items) => (
              <Stack gap={12}>
                {items.map((review) => {
                  const reviewOutside = reviews.outside.find(
                    (entry) => entry.source === `store_review:${review.id}`,
                  );
                  const pendingApproval =
                    review.reply.request !== null
                      ? pendingApprovals.find((a) => a.id === review.reply.request?.id)
                      : undefined;
                  return (
                    <Card key={review.id} level={3} anchor={`review-${review.id}`}>
                      <Stack gap={8}>
                        <Row wrap gap={8}>
                          <Text size="small" face="mono" weight={600}>
                            {t('productStores.reviews.stars', { stars: review.stars })}
                          </Text>
                          <Text size="small" tone="dim">
                            {`${review.store} · ${format.day(review.written_at)}`}
                          </Text>
                          <Chip state="plain">{review.reply.state}</Chip>
                        </Row>
                        {reviewOutside !== undefined ? <Outside text={reviewOutside} short /> : null}
                        {review.reply.draft !== null ? (
                          <Stack gap={6}>
                            <Text size="small">
                              {review.reply.draft.text ?? t('productStores.reviews.no_draft')}
                            </Text>
                            <Text size="small" tone="dim">
                              {t('productStores.reviews.checks', {
                                passed: review.reply.draft.checks_passed,
                                total: review.reply.draft.checks,
                              })}
                            </Text>
                            <Row wrap gap={6}>
                              <Button
                                label={t('productStores.action.edit_reply')}
                                size="small"
                                onPress={() => setEditReview(review)}
                                anchor={`edit-reply-${review.id}`}
                              />
                              {pendingApproval !== undefined ? (
                                <ActButton
                                  act={approveReply}
                                  input={{
                                    approval_id: pendingApproval.id,
                                    fingerprint: pendingApproval.fingerprint,
                                  }}
                                  label={t('productStores.action.approve_reply')}
                                  size="small"
                                  kind="ink"
                                  anchor={`approve-reply-${review.id}`}
                                  elsewhere
                                />
                              ) : null}
                            </Row>
                          </Stack>
                        ) : (
                          <Text size="small" tone="dim">
                            {t('productStores.reviews.no_draft')}
                          </Text>
                        )}
                      </Stack>
                    </Card>
                  );
                })}
              </Stack>
            )}
          </ListReading>
        </Card>
      </MainAside>

      {historyStore !== null ? (
        <HistoryDialog productId={product.id} store={historyStore} onClose={() => setHistoryStore(null)} />
      ) : null}
      {showAddTerm ? (
        <AddTermDialog
          productId={product.id}
          defaultStore={store ?? 'google_play'}
          onClose={() => setShowAddTerm(false)}
        />
      ) : null}
      {showPlanExp ? (
        <PlanExperimentDialog
          productId={product.id}
          defaultStore={store ?? 'google_play'}
          onClose={() => setShowPlanExp(false)}
        />
      ) : null}
      {recordExp !== null ? (
        <RecordExperimentDialog experiment={recordExp} onClose={() => setRecordExp(null)} />
      ) : null}
      {editReview !== null ? (
        <EditReplyDialog review={editReview} onClose={() => setEditReview(null)} />
      ) : null}
      {showPropose ? (
        <ProposeStoreStandingDialog
          productId={product.id}
          defaultStore={store ?? 'google_play'}
          onClose={() => setShowPropose(false)}
        />
      ) : null}
    </Stack>
  );
}

function ProductStores() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductStores')}
      gone={{
        says: t('productStores.gone', { product }),
        action: t('productStores.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProduct key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductStores', {
  Component: ProductStores,
  title: (t) => t('screen.ProductStores'),
});
