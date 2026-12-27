/** ProductStores: `/p/:product/stores`. Chapter 18a section 10.6, settled in §14 rows 31 & 39. */
import { windowWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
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
  useStoreLabel,
} from './parts/dialogs.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductStores');

const defaultStores = ['app_store', 'google_play'] as const;
const storeWindows = ['28d', 'prev', '6w', '3m'] as const;
const twoDatesPattern = /^(\d{4}-\d\d-\d\d)\.\.(\d{4}-\d\d-\d\d)$/;

function toMetricWindow(raw: string | null): string {
  if (raw === null || raw === '' || raw === '28d') return '28d';
  if (raw === '3m') return '12w';
  if (raw === 'prev' || raw === '6w' || raw === '12w') return raw;
  const pair = twoDatesPattern.exec(raw);
  if (pair !== null) return `${pair[1]}_${pair[2]}`;
  return '28d';
}

const standingPriority: Readonly<Record<string, number>> = {
  active: 0,
  paused: 1,
  proposed: 2,
};

const verdictTone = {
  better: 'fair',
  worse: 'foul',
  none: 'plain',
} as const;

const verdictWords = {
  better: 'productStores.verdict.better',
  worse: 'productStores.verdict.worse',
  none: 'productStores.verdict.none',
} as const;

const elementWords = {
  description: 'productStores.element.description',
  screenshots: 'productStores.element.screenshots',
  icon: 'productStores.element.icon',
  video: 'productStores.element.video',
} as const;

const expStateWords = {
  planned: 'productStores.exp_state.planned',
  waiting_release: 'productStores.exp_state.waiting_release',
  in_review: 'productStores.exp_state.in_review',
  running: 'productStores.exp_state.running',
  ended: 'productStores.exp_state.ended',
  read: 'productStores.exp_state.read',
  applied: 'productStores.exp_state.applied',
  stopped: 'productStores.exp_state.stopped',
} as const;

const replyStateWords = {
  none: 'productStores.reviews.reply_state.none',
  queued: 'productStores.reviews.reply_state.queued',
  drafted: 'productStores.reviews.reply_state.drafted',
  waiting_approval: 'productStores.reviews.reply_state.waiting_approval',
  approved: 'productStores.reviews.reply_state.approved',
  sent: 'productStores.reviews.reply_state.sent',
  gone: 'productStores.reviews.reply_state.gone',
  answered: 'productStores.reviews.reply_state.answered',
} as const;

const reviewKindWords = {
  fault: 'productStores.reviews.kind.fault',
  request: 'productStores.reviews.kind.request',
  question: 'productStores.reviews.kind.question',
  praise: 'productStores.reviews.kind.praise',
  price_complaint: 'productStores.reviews.kind.price_complaint',
  not_about_product: 'productStores.reviews.kind.not_about_product',
} as const;

const secondReaderWords = {
  agreed: 'productStores.reviews.second_reader_state.agreed',
  disagreed: 'productStores.reviews.second_reader_state.disagreed',
  not_run: 'productStores.reviews.second_reader_state.not_run',
} as const;

const tripWords = {
  account_warning: 'productStores.trip.account_warning',
  complaint: 'productStores.trip.complaint',
  mail_health: 'productStores.trip.mail_health',
  sent_back: 'productStores.trip.sent_back',
  fact_changed: 'productStores.trip.fact_changed',
  rule_changed: 'productStores.trip.rule_changed',
  budget: 'productStores.trip.budget',
  paused: 'productStores.trip.paused',
} as const;

const sourceStateWords = {
  ok: 'productStores.source_state.ok',
  late: 'productStores.source_state.late',
  at_risk: 'productStores.source_state.at_risk',
} as const;

function lookupOf<const MapType extends Record<string, string>>(
  map: MapType,
  key: string,
): MapType[keyof MapType] | undefined {
  return Object.hasOwn(map, key) ? map[key as keyof MapType] : undefined;
}

const installMetricsByStore: Readonly<Record<string, string>> = {
  app_store: 'appstore.first_downloads',
  google_play: 'play.installs',
  chrome_web_store: 'cws.installs',
};

const pageViewMetricsByStore: Readonly<Record<string, string>> = {
  app_store: 'appstore.page_views',
  google_play: 'play.listing_visitors',
  chrome_web_store: 'cws.page_views',
};

const impressionMetricsByStore: Readonly<Record<string, string>> = {
  app_store: 'appstore.impressions',
  chrome_web_store: 'cws.impressions',
};

const storeFromSourceName = (name: string): string | null => {
  if (name === 'app_store' || name === 'apple' || name === 'appstore') return 'app_store';
  if (name === 'google_play' || name === 'play') return 'google_play';
  if (name === 'chrome_web_store' || name === 'cws') return 'chrome_web_store';
  return null;
};

function OneProduct({ product }: { product: Product }) {
  const { t, format, locale } = useWords();
  const storeLabel = useStoreLabel();
  const [{ store, window }, setParams] = useParams();
  const go = useGo();
  const [historyStore, setHistoryStore] = useState<string | null>(null);
  const [showAddTerm, setShowAddTerm] = useState(false);
  const [showPlanExp, setShowPlanExp] = useState(false);
  const [recordExp, setRecordExp] = useState<StoreExperiment | null>(null);
  const [editReview, setEditReview] = useState<StoreReview | null>(null);
  const [showPropose, setShowPropose] = useState(false);
  const [selectedExpId, setSelectedExpId] = useState<string | null>(null);

  const whyNotKeyword = useWhyNot('store.keyword_save');
  const whyNotPlan = useWhyNot('store.experiment_save');
  const whyNotRecord = useWhyNot('store.experiment_record');
  const whyNotEdit = useWhyNot('draft.save');
  const whyNotPropose = useWhyNot('standing.propose');

  const queryWindow = toMetricWindow(window);
  const activeSegment =
    window === '3m' || window === 'prev' || window === '6w' || window === '28d' ? window : '28d';

  const sources = useRead(
    'metric.source_list',
    { product_id: product.id, limit: 50 },
    { events: ['connection.*', 'product.*'] },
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
    { events: ['product.*'] },
  );
  const experiments = useReadPages(
    'store.experiment_list',
    {
      product_id: product.id,
      ...(store === null ? {} : { store }),
      limit: 20,
    },
    { events: ['approval.*', 'experiment.*'] },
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

  // Discover store keys dynamically from product sources, records, and URL param (finding #22).
  const discoveredStores = new Set<string>();
  if (sources.state === 'ready') {
    for (const s of sources.data.items) {
      const mapped = storeFromSourceName(s.source);
      if (mapped !== null) discoveredStores.add(mapped);
    }
  }
  for (const k of keywords.items) discoveredStores.add(k.store);
  for (const e of experiments.items) discoveredStores.add(e.store);
  for (const r of reviews.items) discoveredStores.add(r.store);
  if (standings.state === 'ready') {
    for (const s of standings.data.items) {
      if (s.scope.listing?.store) discoveredStores.add(s.scope.listing.store);
    }
  }
  if (store !== null) discoveredStores.add(store);
  const availableStores = discoveredStores.size > 0 ? [...discoveredStores] : [...defaultStores];
  const visibleStores = store !== null ? [store] : availableStores;

  const showApple = visibleStores.includes('app_store');
  const showPlay = visibleStores.includes('google_play');
  const showCws = visibleStores.includes('chrome_web_store');
  const extraStores = visibleStores.filter(
    (s) => s !== 'app_store' && s !== 'google_play' && s !== 'chrome_web_store',
  );

  const metrics = useRead(
    'metric.query',
    {
      product_id: product.id,
      surface: 'stores',
      window: queryWindow,
      ...(store === null ? {} : { dimensions: { store } }),
      limit: 50,
    },
    { events: ['product.*', 'connection.*'] },
  );
  const appleListing = useRead(
    'store.listing_get',
    showApple ? { product_id: product.id, store: 'app_store' } : null,
    { events: ['experiment.*', 'product.*'] },
  );
  const playListing = useRead(
    'store.listing_get',
    showPlay ? { product_id: product.id, store: 'google_play' } : null,
    { events: ['experiment.*', 'product.*'] },
  );
  const cwsListing = useRead(
    'store.listing_get',
    showCws ? { product_id: product.id, store: 'chrome_web_store' } : null,
    { events: ['experiment.*', 'product.*'] },
  );

  const chosenExp =
    experiments.items.find((item) => item.id === selectedExpId) ?? experiments.items[0] ?? null;
  const expDetail = useRead(
    'store.experiment_get',
    chosenExp !== null ? { experiment_id: chosenExp.id } : null,
    { events: ['approval.*', 'experiment.*'] },
  );

  const approvals = useReadPages(
    'approval.list',
    { product_id: product.id, states: ['pending'], limit: 50 },
    { events: ['approval.*'] },
  );
  useEveryPage(approvals);

  const replyStanding =
    standings.state === 'ready'
      ? (standings.data.items
          .filter((item) => item.kind === 'review_reply' && Object.hasOwn(standingPriority, item.state))
          .sort((a, b) => (standingPriority[a.state] ?? 9) - (standingPriority[b.state] ?? 9))[0] ?? null)
      : null;
  const listingStandings =
    standings.state === 'ready'
      ? standings.data.items.filter(
          (item) =>
            item.kind === 'listing_change' &&
            (item.state === 'active' || item.state === 'paused' || item.state === 'proposed'),
        )
      : [];
  const released = useRead(
    'standing.release_list',
    replyStanding !== null ? { standing_approval_id: replyStanding.id, limit: 10 } : null,
    { events: ['standing.*', 'placement.*'] },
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

  // Exact metric matching per store (finding #2).
  const metricItems = metrics.state === 'ready' ? metrics.data.items : [];
  const matchingStore = (item: (typeof metricItems)[number]) =>
    store === null || item.dimensions.store === undefined || item.dimensions.store === store;
  const exactOf = (key: string) => metricItems.find((item) => item.metric === key && matchingStore(item));
  const sumExact = (keys: readonly string[]) => {
    const matches = keys.map((k) => exactOf(k)).filter((m): m is NonNullable<typeof m> => m !== undefined);
    const withVal = matches.filter((m) => m.value !== null);
    if (withVal.length === 0) {
      const withheld = matches.some((m) => m.state === 'under_floor' || m.state === 'withheld');
      return { value: withheld ? t('productStores.kpi.under_5') : '–', count: 0 };
    }
    const total = withVal.reduce((acc, m) => acc + (m.value ?? 0), 0);
    return { value: format.number(total), count: withVal.length };
  };

  const installKeys =
    store !== null
      ? installMetricsByStore[store] !== undefined
        ? [installMetricsByStore[store]]
        : []
      : Object.values(installMetricsByStore);
  const pageViewKeys =
    store !== null
      ? pageViewMetricsByStore[store] !== undefined
        ? [pageViewMetricsByStore[store]]
        : []
      : Object.values(pageViewMetricsByStore);
  const impressionKeys =
    store !== null
      ? impressionMetricsByStore[store] !== undefined
        ? [impressionMetricsByStore[store]]
        : []
      : Object.values(impressionMetricsByStore);

  const installsKpi = sumExact(installKeys);
  const pageViewsKpi = sumExact(pageViewKeys);
  const impressionsKpi = sumExact(impressionKeys);

  const rateMetric = exactOf('store.page_to_install');
  const rateValue =
    rateMetric === undefined
      ? '–'
      : rateMetric.state === 'under_floor' || rateMetric.state === 'withheld'
        ? t('productStores.kpi.under_5')
        : rateMetric.value !== null
          ? format.percent(rateMetric.value, 1)
          : '–';

  const searchItems = metricItems.filter(
    (item) => installKeys.includes(item.metric) && item.dimensions.source === 'search' && matchingStore(item),
  );
  const searchValue =
    searchItems.length === 0
      ? '–'
      : searchItems.some((m) => m.state === 'under_floor' || m.state === 'withheld')
        ? t('productStores.kpi.under_5')
        : searchItems.some((m) => m.value !== null)
          ? format.number(searchItems.reduce((acc, m) => acc + (m.value ?? 0), 0))
          : '–';

  const ratingMetric = exactOf('store.rating');
  const reviewsCountMetric = exactOf('store.reviews');
  const ratingValue =
    ratingMetric === undefined
      ? '–'
      : ratingMetric.state === 'under_floor' || ratingMetric.state === 'withheld'
        ? t('productStores.kpi.under_5')
        : ratingMetric.value !== null
          ? format.number(ratingMetric.value, { maximumFractionDigits: 2 })
          : '–';

  const metricSource =
    metrics.state === 'ready'
      ? t('productStores.kpi.as_of', { day: format.day(metrics.data.window.to) })
      : t('productStores.eyebrow.stores', { product: product.name });
  const rateSource =
    store === null && installsKpi.count > 1
      ? `${t('productStores.kpi.two_stores')} · ${metricSource}`
      : metricSource;
  const ratingSource =
    ratingMetric === undefined
      ? t('productStores.kpi.not_connected')
      : reviewsCountMetric?.value !== null && reviewsCountMetric?.value !== undefined
        ? t('productStores.kpi.as_of_reviews', {
            reviews: format.number(reviewsCountMetric.value),
            day: ratingMetric.last_day
              ? format.day(ratingMetric.last_day)
              : format.day(ratingMetric.window.to),
          })
        : t('productStores.kpi.as_of', {
            day: ratingMetric.last_day
              ? format.day(ratingMetric.last_day)
              : format.day(ratingMetric.window.to),
          });

  const pendingApprovals = approvals.items;
  const activeListingStandings = listingStandings.filter((s) => s.state === 'active');
  const coveredFieldsFor = (storeKey: string) =>
    new Set(
      activeListingStandings
        .filter((s) => s.scope.listing?.store === storeKey)
        .flatMap((s) => s.scope.fields ?? []),
    );

  const renderListingCard = (storeKey: string, read: typeof appleListing) => {
    const covered = coveredFieldsFor(storeKey);
    return (
      <Card
        key={storeKey}
        title={storeLabel(storeKey)}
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

  const listingEntries: readonly { key: string; read: typeof appleListing }[] = [
    ...(showApple ? [{ key: 'app_store', read: appleListing }] : []),
    ...(showPlay ? [{ key: 'google_play', read: playListing }] : []),
    ...(showCws ? [{ key: 'chrome_web_store', read: cwsListing }] : []),
  ];
  const primaryListing = listingEntries[0] ?? null;
  const secondaryListing = listingEntries[1] ?? null;

  const formatChange = (row: (typeof keywords.items)[number]) => {
    const ch = row.change;
    if (ch === null) return '–';
    const day = format.day(ch.since);
    if (ch.state === 'same') return t('productStores.terms.change_same', { day });
    if (ch.state === 'seen_once') return t('productStores.terms.change_seen_once', { day });
    if (ch.places === null) return t('productStores.terms.change_places_unknown', { day });
    if (ch.state === 'better') {
      return t('productStores.terms.change_better', { places: Math.abs(ch.places), day });
    }
    return t('productStores.terms.change_worse', { places: Math.abs(ch.places), day });
  };

  const defaultStoreForDialog = store ?? availableStores[0] ?? 'google_play';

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
            ...availableStores.map((s) => ({ value: s, label: storeLabel(s) })),
          ]}
          anchor="filter-store"
        />
        <Segments<(typeof storeWindows)[number]>
          label={t('productStores.filter.window')}
          value={activeSegment}
          onChange={(next) => setParams({ window: next })}
          options={[
            { value: '28d', label: windowWord(locale, '28d') },
            { value: 'prev', label: windowWord(locale, 'prev') },
            { value: '6w', label: windowWord(locale, '6w') },
            { value: '3m', label: windowWord(locale, '12w') },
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
            value: installsKpi.value,
            source: metricSource,
          },
          {
            key: 'page_views',
            label: t('productStores.kpi.page_views'),
            value: pageViewsKpi.value,
            source: metricSource,
          },
          {
            key: 'rate',
            label: t('productStores.kpi.rate'),
            value: rateValue,
            source: rateSource,
          },
          {
            key: 'search',
            label: t('productStores.kpi.search'),
            value: searchValue,
            source: metricSource,
          },
          {
            key: 'impressions',
            label: t('productStores.kpi.impressions'),
            value: impressionsKpi.value,
            source: metricSource,
          },
          {
            key: 'rating',
            label: t('productStores.kpi.rating'),
            value: ratingValue,
            source: ratingSource,
          },
        ]}
      />

      {/* Render secondary listing in aside ONLY when >= 2 listings are visible (finding #3). */}
      {primaryListing !== null ? (
        <MainAside
          width="wide"
          aside={
            secondaryListing !== null ? renderListingCard(secondaryListing.key, secondaryListing.read) : null
          }
        >
          {renderListingCard(primaryListing.key, primaryListing.read)}
        </MainAside>
      ) : (
        <Empty icon="box">{t('productStores.listings.empty')}</Empty>
      )}
      {listingEntries.slice(2).map((entry) => renderListingCard(entry.key, entry.read))}
      {extraStores.map((key) => (
        <Card key={key} title={storeLabel(key)} level={2} anchor={`listing-${key}`}>
          <Text size="small" tone="dim">
            {t('productStores.listings.never_read')}
          </Text>
        </Card>
      ))}

      {listingStandings.length > 0 ? (
        <Card title={t('productStores.reviews.listing_standing_title')} level={2}>
          <Stack gap={12}>
            {listingStandings.map((s) => (
              <Panel key={s.id} anchor={`standing-${s.id}`}>
                <Stack gap={6}>
                  <Row wrap gap={8}>
                    <Text size="small" weight={600}>
                      {s.scope.listing?.store ? storeLabel(s.scope.listing.store) : s.kind}
                    </Text>
                    {s.state === 'paused' ? (
                      <Chip state="watch">
                        {t('productStores.reviews.standing_paused', {
                          trip: t(
                            lookupOf(tripWords, s.paused?.trip ?? 'paused') ?? 'productStores.trip.paused',
                          ),
                        })}
                      </Chip>
                    ) : null}
                    <Grow />
                    <Button
                      label={t('productStores.action.standing')}
                      size="small"
                      kind="ghost"
                      href={go.to('StandingApprovalDetail', { standing: s.id })}
                    />
                  </Row>
                  <Facts
                    items={[
                      ...(s.scope.fields !== undefined && s.scope.fields.length > 0
                        ? [
                            {
                              key: 'fields',
                              term: t('productStores.reviews.term_fields'),
                              value: s.scope.fields.join(', '),
                            },
                          ]
                        : []),
                      ...(s.ends_at !== null
                        ? [
                            {
                              key: 'ends',
                              term: t('productStores.reviews.term_ends'),
                              value: format.day(s.ends_at),
                            },
                          ]
                        : []),
                    ]}
                  />
                </Stack>
              </Panel>
            ))}
          </Stack>
        </Card>
      ) : null}

      <Card
        title={t('productStores.terms.title')}
        level={2}
        body="flush"
        actions={
          <Button
            label={t('productStores.action.add_term')}
            size="small"
            icon="plus"
            disabled={whyNotKeyword !== null}
            reason={whyNotKeyword ?? undefined}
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
                  text: (row) => storeLabel(row.store),
                  cell: (row) => <Text size="small">{storeLabel(row.store)}</Text>,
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
                      <Stack gap={4}>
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
                        {day.low_confidence || day.approximate ? (
                          <Row wrap gap={4}>
                            {day.low_confidence ? (
                              <Chip state="watch">{t('productStores.terms.low_conf')}</Chip>
                            ) : null}
                            {day.approximate ? (
                              <Chip state="plain">{t('productStores.terms.approximate')}</Chip>
                            ) : null}
                          </Row>
                        ) : null}
                      </Stack>
                    );
                  },
                },
                {
                  key: 'change',
                  head: t('productStores.terms.col_change'),
                  text: formatChange,
                  cell: (row) => (
                    <Text size="small" tone="dim">
                      {formatChange(row)}
                    </Text>
                  ),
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
            disabled={whyNotPlan !== null}
            reason={whyNotPlan ?? undefined}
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
                  const isDetail = expDetail.state === 'ready' && expDetail.data.id === exp.id;
                  const shown = isDetail ? expDetail.data : exp;
                  const expOutside = (isDetail ? expDetail.outside : experiments.outside).filter(
                    (entry) => entry.source === `store_experiment:${shown.id}`,
                  );
                  const stateWord = lookupOf(expStateWords, shown.state);
                  const stateLabel = stateWord !== undefined ? t(stateWord) : shown.state;
                  return (
                    <Card
                      key={exp.id}
                      level={3}
                      anchor={`experiment-${exp.id}`}
                      title={shown.variant.name}
                      actions={
                        <Row wrap gap={6}>
                          <Chip
                            state={
                              shown.state === 'running'
                                ? 'sea'
                                : shown.state === 'waiting_release'
                                  ? 'watch'
                                  : 'plain'
                            }
                          >
                            {stateLabel}
                          </Chip>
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
                                disabled={whyNotRecord !== null}
                                reason={whyNotRecord ?? undefined}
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
                          {`${storeLabel(shown.store)} · ${t(elementWords[shown.element])}${
                            shown.progress !== null
                              ? ` · ${t('productStores.exp.progress', {
                                  day: shown.progress.day,
                                  of_days: shown.progress.of_days,
                                })}`
                              : ''
                          }`}
                        </Text>
                        {shown.state === 'waiting_release' ? (
                          <Text size="small" tone="dim">
                            {t('productStores.exp.waiting_approval')}
                          </Text>
                        ) : null}
                        {shown.read_after !== null ? (
                          <Text size="small" tone="dim">
                            {t('productStores.exp.read_after', { day: format.day(shown.read_after) })}
                          </Text>
                        ) : null}
                        {shown.result === null ? (
                          <Text size="small" tone="dim">
                            {shown.state === 'running'
                              ? t('productStores.exp.runs_on')
                              : t('productStores.exp.no_result')}
                          </Text>
                        ) : (
                          <Chip state={verdictTone[shown.result.verdict]}>
                            {t(verdictWords[shown.result.verdict])}
                          </Chip>
                        )}
                        {expOutside.map((entry, idx) => (
                          <Outside key={`${entry.source}-${idx}`} text={entry} short />
                        ))}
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
                  disabled={whyNotPropose !== null}
                  reason={whyNotPropose ?? undefined}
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
                        trip: t(
                          lookupOf(tripWords, replyStanding.paused?.trip ?? 'paused') ??
                            'productStores.trip.paused',
                        ),
                      })}
                    />
                  ) : null}
                  <Facts
                    items={[
                      ...(replyStanding.scope.star_range !== undefined
                        ? [
                            {
                              key: 'stars',
                              term: t('productStores.reviews.term_stars'),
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
                              term: t('productStores.reviews.term_ends'),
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
                          text: (row) => row.source_name || row.source,
                          cell: (row) => <Text size="small">{row.source_name || row.source}</Text>,
                        },
                        {
                          key: 'state',
                          head: t('productStores.collectors.col_state'),
                          text: (row) => {
                            const w = lookupOf(sourceStateWords, row.state);
                            return w !== undefined ? t(w) : row.state;
                          },
                          cell: (row) => {
                            const w = lookupOf(sourceStateWords, row.state);
                            return (
                              <Chip state={row.state === 'ok' ? 'fair' : 'watch'}>
                                {w !== undefined ? t(w) : row.state}
                              </Chip>
                            );
                          },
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
                  const storeReplyOutside = reviews.outside.find(
                    (entry) => entry.source === `store_reply:${review.id}`,
                  );
                  const pendingApproval =
                    review.reply.request !== null
                      ? pendingApprovals.find((a) => a.id === review.reply.request?.id)
                      : undefined;
                  const replyWord = lookupOf(replyStateWords, review.reply.state);
                  const replyLabel = replyWord !== undefined ? t(replyWord) : review.reply.state;
                  const kindWord = review.kind !== null ? lookupOf(reviewKindWords, review.kind) : undefined;
                  const kindLabel = kindWord !== undefined ? t(kindWord) : null;
                  const req = review.reply.request;
                  return (
                    <Card key={review.id} level={3} anchor={`review-${review.id}`}>
                      <Stack gap={8}>
                        <Row wrap gap={8}>
                          <Text size="small" face="mono" weight={600}>
                            {t('productStores.reviews.stars', { stars: review.stars })}
                          </Text>
                          <Text size="small" tone="dim">
                            {`${storeLabel(review.store)} · ${format.day(review.written_at)}`}
                          </Text>
                          <Chip state="plain">{replyLabel}</Chip>
                          {kindLabel !== null ? <Chip state="plain">{kindLabel}</Chip> : null}
                          {review.hostile === true ? (
                            <Chip state="foul">{t('productStores.reviews.hostile')}</Chip>
                          ) : null}
                        </Row>
                        {review.reply_until !== null ? (
                          <Text size="small" tone="dim">
                            {t('productStores.reviews.reply_until', {
                              at: format.dateTime(review.reply_until),
                            })}
                          </Text>
                        ) : null}
                        {reviewOutside !== undefined ? <Outside text={reviewOutside} short /> : null}
                        {storeReplyOutside !== undefined ? (
                          <Stack gap={4}>
                            <Text size="small" tone="dim">
                              {t('productStores.reviews.store_reply_label')}
                            </Text>
                            <Outside text={storeReplyOutside} short />
                          </Stack>
                        ) : null}
                        {req?.waits_because ? (
                          <Text size="small" tone="dim">
                            {t('productStores.reviews.waits_because', { reason: req.waits_because })}
                          </Text>
                        ) : null}
                        {req?.waits_check ? (
                          <Text size="small" tone="dim">
                            {t('productStores.reviews.waits_check', { check: req.waits_check })}
                          </Text>
                        ) : null}
                        {req?.second_reader ? (
                          <Text size="small" tone="dim">
                            {t('productStores.reviews.second_reader', {
                              note: t(secondReaderWords[req.second_reader]),
                            })}
                          </Text>
                        ) : null}
                        {req?.standing_approval_id ? (
                          <Row>
                            <Button
                              label={t('productStores.reviews.under_standing')}
                              size="small"
                              kind="ghost"
                              href={go.to('StandingApprovalDetail', {
                                standing: req.standing_approval_id,
                              })}
                            />
                          </Row>
                        ) : null}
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
                                disabled={whyNotEdit !== null}
                                reason={whyNotEdit ?? undefined}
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
          stores={availableStores}
          defaultStore={defaultStoreForDialog}
          onClose={() => setShowAddTerm(false)}
        />
      ) : null}
      {showPlanExp ? (
        <PlanExperimentDialog
          productId={product.id}
          stores={availableStores}
          defaultStore={defaultStoreForDialog}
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
          stores={availableStores}
          defaultStore={defaultStoreForDialog}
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
