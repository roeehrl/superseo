/** Placements: `/placements`, `/placements/[placement]`. Chapter 18a section 11.2. */
import { windowWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Card, MainAside, PageHead, Row, Segments, Select, Stack, useAnchorRegistry } from '@superseo/ui';
import { PlacementDrawer } from './parts/detail.tsx';
import { HowWeKnowCard, RecordByHandCard } from './parts/hand.tsx';
import { RouteKpis } from './parts/kpis.tsx';
import {
  askedWindow,
  type PlacementRoute,
  type PlacementState,
  routes,
  routeWords,
  states,
  stateWords,
} from './parts/shared.ts';
import { LinksOverviewCard, PlacementsTable, StandingPlacementsCard } from './parts/table.tsx';

const { useReadPages, useAct, useParams } = screenHooks('Placements');

function Placements() {
  const { t, locale } = useWords();
  const { platform } = useEngine();
  const anchors = useAnchorRegistry();
  const [params, setParams] = useParams();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const chosenProduct =
    params.product === null ? null : (products.find((p) => p.key === params.product) ?? null);
  const filter = {
    ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    ...(params.state === null ? {} : { states: [params.state] }),
    ...(params.route === null ? {} : { route: params.route }),
  };

  const list = useReadPages(
    'placement.list',
    { limit: 50, ...filter },
    { events: ['placement.*', 'approval.*', 'standing.*'] },
  );
  const standingList = useReadPages(
    'placement.list',
    {
      limit: 20,
      released: 'standing',
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    },
    { events: ['placement.*', 'standing.*'] },
  );
  const links = useReadPages(
    'link.list',
    { limit: 50, ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }) },
    { events: ['placement.*'] },
  );
  const linkStats = useReadPages(
    'link.stats',
    {
      limit: 50,
      window: askedWindow(params.window),
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    },
    { events: ['placement.*'], idOf: (row) => row.link.id },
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
              onChange={(next) => setParams({ window: next })}
              options={[
                { value: '28d', label: windowWord(locale, '28d') },
                { value: 'prev', label: windowWord(locale, 'prev') },
                { value: '6w', label: windowWord(locale, '6w') },
              ]}
              closeLabel={t('placements.detail.close')}
            />
          </Row>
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
      <LinksOverviewCard links={links} stats={linkStats} />

      <MainAside width="wide" aside={<HowWeKnowCard />}>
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
