/** Placements: `/placements`, `/placements/[placement]`. Chapter 18a section 11.2. */
import { windowWord } from '@superseo/i18n';
import { ActAnswer, ActButton, LevelPlaceholder } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Select,
  Stack,
  useAnchorRegistry,
} from '@superseo/ui';
import { PlacementDrawer } from './parts/detail.tsx';
import { HowWeKnowCard, RecordByHandCard, RemovedPlacementsCard } from './parts/hand.tsx';
import { RouteKpis } from './parts/kpis.tsx';
import {
  askedWindow,
  type PlacementRoute,
  type PlacementState,
  resolveWindowDates,
  routes,
  routeWords,
  states,
  stateWords,
  type Window,
} from './parts/shared.ts';
import { LinksOverviewCard, PlacementsTable, StandingPlacementsCard } from './parts/table.tsx';

const { useReadPages, useAct, useParams } = screenHooks('Placements');

function Placements() {
  const { t, locale } = useWords();
  const { platform, clock } = useEngine();
  const anchors = useAnchorRegistry();
  const [params, setParams] = useParams();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const chosenProduct =
    params.product === null ? null : (products.find((p) => p.key === params.product) ?? null);
  const waitingForProducts = params.product !== null && productsRead.state === 'loading';
  const unknownProduct = params.product !== null && productsRead.state === 'ready' && chosenProduct === null;
  const blockReads = waitingForProducts || unknownProduct;

  const windowDates = resolveWindowDates(params.window, clock.now(), platform.device.timeZone);
  const hold = params.placement !== null;

  const filter = {
    ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    ...(params.state === null ? {} : { states: [params.state] }),
    ...(params.route === null ? {} : { route: params.route }),
    ...(windowDates === null ? {} : windowDates),
  };

  const list = useReadPages('placement.list', blockReads ? null : { limit: 50, ...filter }, {
    events: ['placement.*', 'approval.*', 'standing.*'],
    hold,
  });
  const standingList = useReadPages(
    'placement.list',
    blockReads
      ? null
      : {
          limit: 20,
          released: 'standing',
          ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
          ...(windowDates === null ? {} : windowDates),
        },
    { events: ['placement.*', 'standing.*'], hold },
  );
  const linkStats = useReadPages(
    'link.stats',
    blockReads
      ? null
      : {
          limit: 50,
          window: askedWindow(params.window),
          ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
        },
    { events: ['placement.*'], idOf: (row) => row.link.id, hold },
  );
  const links = useReadPages(
    'link.list',
    blockReads
      ? null
      : {
          limit: 50,
          ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
        },
    { events: ['placement.*'], hold },
  );

  const exportCsv = useAct('placement.export', {
    onDone: (data) => {
      void platform.outside.open(data.link);
    },
  });

  const summary = list.beside?.summary ?? null;
  const waitingCount = summary === null ? 0 : summary.recorded + summary.not_found;
  const title =
    summary === null
      ? t('screen.Placements')
      : summary.total === 0
        ? t('placements.title.none')
        : t('placements.title.summary', {
            total: t('placements.title.total', { count: summary.total }),
            live: t('placements.title.live', { count: summary.live }),
            waiting: t('placements.title.waiting', { count: waitingCount }),
            removed: t('placements.title.removed', { count: summary.removed }),
          });

  const eyebrow = t('placements.eyebrow', {
    window:
      params.window === '28d' || params.window === 'prev' || params.window === '6w'
        ? windowWord(locale, params.window)
        : params.window,
    products:
      chosenProduct !== null
        ? chosenProduct.name
        : products.length > 0
          ? t('placements.eyebrow.products', { count: products.length })
          : t('placements.eyebrow.all_products'),
  });

  const hasFilters = params.product !== null || params.state !== null || params.route !== null;
  const isNamedWindow = params.window === '28d' || params.window === 'prev' || params.window === '6w';
  const windowOptions = [
    { value: '28d', label: windowWord(locale, '28d') },
    { value: 'prev', label: windowWord(locale, 'prev') },
    { value: '6w', label: windowWord(locale, '6w') },
    ...(isNamedWindow ? [] : [{ value: params.window, label: params.window }]),
  ];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('placements.sub')}
        actions={
          <Row wrap gap={8}>
            <ActButton
              act={exportCsv}
              input={{ ...filter, format: 'csv' }}
              label={t('placements.export.csv')}
              icon="download"
              anchor="export-csv"
              elsewhere
            />
            <ActButton
              act={exportCsv}
              input={{ ...filter, format: 'json' }}
              label={t('placements.export.json')}
              icon="download"
              kind="ghost"
              anchor="export-json"
              elsewhere
            />
            <Button
              label={t('placements.action.record_hand')}
              kind="ink"
              icon="plus"
              anchor="jump-record-by-hand"
              onPress={() => {
                const target = anchors?.byTestId('hand-url') ?? anchors?.byTestId('record-by-hand');
                if (target !== null && target !== undefined) {
                  if ('scrollIntoView' in target && typeof target.scrollIntoView === 'function') {
                    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                  target.focus();
                }
              }}
            />
          </Row>
        }
      />
      <ActAnswer
        act={exportCsv}
        label={t('placements.export')}
        done={
          exportCsv.now.state === 'ok'
            ? t('placements.export.done', { name: exportCsv.now.data.name })
            : undefined
        }
      />
      {summary === null ? null : <RouteKpis summary={summary} />}

      {unknownProduct && params.product !== null ? (
        <Note
          state="watch"
          actions={
            <Button
              label={t('placements.table.clear_filters')}
              size="small"
              onPress={() => setParams({ product: null })}
            />
          }
        >
          {t('placements.table.product_unknown', { product: params.product })}
        </Note>
      ) : null}

      <Card level={2} title={t('placements.table.title')} body="flush">
        <Stack gap={12}>
          <Row wrap gap={12}>
            <Segments<string>
              label={t('placements.table.filter.product')}
              value={params.product ?? 'all'}
              onChange={(next) => setParams({ product: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('placements.table.filter.all') },
                ...products.map((p) => ({ value: p.key, label: p.name })),
              ]}
            />
            <Segments<PlacementState | 'all'>
              label={t('placements.table.filter.state')}
              value={params.state ?? 'all'}
              onChange={(next) => setParams({ state: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('placements.table.filter.all_states') },
                ...states.map((one) => ({ value: one, label: t(stateWords[one]) })),
              ]}
            />
            <Select
              label={t('placements.table.filter.route')}
              value={params.route ?? 'all'}
              onChange={(next) => setParams({ route: next === 'all' ? null : (next as PlacementRoute) })}
              options={[
                { value: 'all', label: t('placements.table.filter.all_routes') },
                ...routes.map((one) => ({ value: one, label: t(routeWords[one]) })),
              ]}
              closeLabel={t('placements.detail.close')}
            />
            <Select
              label={t('placements.table.filter.window')}
              value={params.window}
              onChange={(next) => setParams({ window: next as Window })}
              options={windowOptions}
              closeLabel={t('placements.detail.close')}
            />
          </Row>
          {list.placeholder.map((hidden) => (
            <LevelPlaceholder key={hidden.subject} hidden={hidden} />
          ))}
          <Announce>
            {list.waiting > 0 ? (
              <Row>
                <Button
                  label={t('placements.table.new_waiting', { count: list.waiting })}
                  size="small"
                  kind="sea"
                  onPress={list.showWaiting}
                />
              </Row>
            ) : null}
          </Announce>
          <PlacementsTable
            list={list}
            selectedId={params.placement}
            hasFilters={hasFilters}
            onClearFilters={() => setParams({ product: null, state: null, route: null })}
            onSelect={(id) => setParams({ placement: id })}
          />
        </Stack>
      </Card>

      <StandingPlacementsCard list={standingList} onSelect={(id) => setParams({ placement: id })} />
      <LinksOverviewCard
        stats={linkStats}
        links={links}
        onSelectPlacement={(id) => setParams({ placement: id })}
      />

      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            <HowWeKnowCard />
            <RemovedPlacementsCard
              removed={list.items.filter((row) => row.state === 'removed')}
              onSelect={(id) => setParams({ placement: id })}
            />
          </Stack>
        }
      >
        <RecordByHandCard />
      </MainAside>

      {params.placement === null ? null : (
        <PlacementDrawer
          key={params.placement}
          id={params.placement}
          onClose={() => {
            setParams({ placement: null });
            anchors?.byTestId(`placement-${params.placement}`)?.focus();
          }}
        />
      )}
    </Stack>
  );
}

export default defineScreen('Placements', {
  Component: Placements,
  title: (t) => t('screen.Placements'),
});
