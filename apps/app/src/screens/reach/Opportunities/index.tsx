/** Opportunities: `/opportunities` and `/opportunities/:opportunity`. Chapter 18a section 11.1. */
import { ListReading, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, RouteMark, TierMark } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Dot,
  Empty,
  Kpis,
  List,
  ListRow,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Select,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { OpportunityDetail } from './parts/detail.tsx';
import { AddOpportunityDialog, ListeningTermsDialog } from './parts/dialogs.tsx';
import {
  freshnessDot,
  freshnessWords,
  kindWords,
  lessonStateWords,
  lookupOf,
  type OpportunityKind,
  type OpportunityState,
  sourceStateWords,
  stateTone,
  stateWords,
} from './parts/types.ts';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Opportunities');

function Opportunities() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const products = useProducts();
  const [showAdd, setShowAdd] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const whyNotAdd = useWhyNot('venue.opportunity_add');
  const whyNotListen = useWhyNot('venue.listen_set');

  const productList = products.data?.items ?? [];
  const chosenProduct =
    params.product === null ? undefined : productList.find(({ key }) => key === params.product);
  const productKeyOf = (id: string) => productList.find((item) => item.id === id)?.key;

  const states: OpportunityState[] =
    params.state === null ? ['new', 'queued'] : [params.state as OpportunityState];
  const list = useReadPages(
    'venue.opportunity_list',
    {
      limit: 50,
      ...(chosenProduct === undefined ? {} : { product_id: chosenProduct.id }),
      ...(params.kind === null ? {} : { kinds: [params.kind as OpportunityKind] }),
      ...(params.route === null
        ? {}
        : { routes: [params.route as 'api' | 'browser' | 'by_hand' | 'pull_request'] }),
      ...(params.tier === null
        ? {}
        : { text_tiers: [params.tier as 'brief_only' | 'assisted_draft' | 'draft_ok'] }),
      states,
      ...(params.fit === null ? {} : { fit: params.fit }),
      order: 'fit',
    },
    { events: ['opportunity.*', 'task.*'] },
  );

  const lessons = useRead(
    'lesson.list',
    {
      limit: 5,
      ...(chosenProduct === undefined ? {} : { product_id: chosenProduct.id }),
    },
    { events: ['lesson.*'] },
  );

  const items = list.items;
  const firstItem = items[0];
  const openId = params.opportunity ?? firstItem?.id ?? null;
  const hasSource = list.beside?.has_source ?? true;
  const venuesSeen = Array.from(
    new Map(items.map((item) => [item.venue.id, { id: item.venue.id, name: item.venue.name }])).values(),
  );

  const freshCount = items.filter((item) => item.freshness === 'fresh').length;
  const queuedCount = items.filter((item) => item.state === 'queued').length;
  const highFitCount = items.filter((item) => item.fit !== null && item.fit >= 70).length;
  const hasFilters =
    params.product !== null ||
    params.kind !== null ||
    params.route !== null ||
    params.tier !== null ||
    params.state !== null ||
    params.fit !== null;

  const title =
    list.state !== 'ready'
      ? t('opportunities.title.default')
      : items.length === 1
        ? t('opportunities.title.one', { count: 1 })
        : t('opportunities.title.fresh', { open: items.length, fresh: freshCount });

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={
          firstItem !== undefined
            ? t('opportunities.eyebrow.listening', { at: format.dateTime(firstItem.seen_at) })
            : t('opportunities.eyebrow.empty')
        }
        title={title}
        sub={t('opportunities.sub')}
        actions={
          <>
            <Button
              label={t('opportunities.action.rulebook')}
              icon="book"
              href={go.to('Rulebook', {})}
              anchor="open-rulebook"
            />
            <Button
              label={t('opportunities.action.listening')}
              icon="sliders"
              disabled={whyNotListen !== null}
              reason={whyNotListen ?? undefined}
              onPress={() => setShowTerms(true)}
              anchor="open-listening"
            />
            <Button
              label={t('opportunities.action.add')}
              kind="ink"
              icon="plus"
              disabled={whyNotAdd !== null}
              reason={whyNotAdd ?? undefined}
              onPress={() => setShowAdd(true)}
              anchor="open-add"
            />
          </>
        }
      />

      {list.state === 'ready' ? (
        <Kpis
          items={[
            {
              key: 'open',
              label: t('opportunities.kpi.open'),
              value: format.number(items.length),
              source: t('opportunities.kpi.open_note', { count: items.length }),
            },
            {
              key: 'fresh',
              label: t('opportunities.kpi.fresh'),
              value: format.number(freshCount),
              source: t('opportunities.kpi.fresh_note'),
            },
            {
              key: 'queued',
              label: t('opportunities.kpi.queued'),
              value: format.number(queuedCount),
              source: t('opportunities.kpi.queued_note'),
            },
            {
              key: 'high_fit',
              label: t('opportunities.kpi.high_fit'),
              value: format.number(highFitCount),
              source: t('opportunities.kpi.high_fit_note'),
            },
          ]}
        />
      ) : null}

      {!hasSource ? (
        <Note
          state="watch"
          icon="plug"
          title={t('opportunities.list.no_source_title')}
          anchor="no-source-note"
        >
          <Stack gap={8}>
            <Text size="small">{t('opportunities.list.no_source')}</Text>
            <Row>
              <Button
                label={t('opportunities.action.connect')}
                size="small"
                href={go.to('Connections', {})}
                anchor="no-source-connect"
              />
            </Row>
          </Stack>
        </Note>
      ) : null}

      <Row wrap gap={12}>
        <Segments<string>
          label={t('opportunities.filter.product')}
          value={params.product ?? 'all'}
          onChange={(next) => setParams({ product: next === 'all' ? null : next, opportunity: null })}
          options={[
            { value: 'all', label: t('opportunities.filter.all_products') },
            ...productList.map((item) => ({ value: item.key, label: item.name })),
          ]}
          anchor="filter-product"
        />
        <Select
          label={t('opportunities.filter.kind')}
          value={params.kind ?? 'all'}
          onChange={(next) => setParams({ kind: next === 'all' ? null : next, opportunity: null })}
          options={[
            { value: 'all', label: t('opportunities.filter.any_kind') },
            ...(Object.keys(kindWords) as OpportunityKind[]).map((key) => ({
              value: key,
              label: t(kindWords[key]),
            })),
          ]}
          closeLabel={t('opportunities.action.close')}
          anchor="filter-kind"
        />
        <Select
          label={t('opportunities.filter.route')}
          value={params.route ?? 'all'}
          onChange={(next) => setParams({ route: next === 'all' ? null : next, opportunity: null })}
          options={[
            { value: 'all', label: t('opportunities.filter.any_route') },
            { value: 'api', label: t('opportunities.route.api') },
            { value: 'browser', label: t('opportunities.route.browser') },
            { value: 'by_hand', label: t('opportunities.route.by_hand') },
            { value: 'pull_request', label: t('opportunities.route.pull_request') },
          ]}
          closeLabel={t('opportunities.action.close')}
          anchor="filter-route"
        />
        <Select
          label={t('opportunities.filter.tier')}
          value={params.tier ?? 'all'}
          onChange={(next) => setParams({ tier: next === 'all' ? null : next, opportunity: null })}
          options={[
            { value: 'all', label: t('opportunities.filter.any_tier') },
            { value: 'brief_only', label: t('opportunities.tier.brief_only') },
            { value: 'assisted_draft', label: t('opportunities.tier.assisted_draft') },
            { value: 'draft_ok', label: t('opportunities.tier.draft_ok') },
          ]}
          closeLabel={t('opportunities.action.close')}
          anchor="filter-tier"
        />
        <Select
          label={t('opportunities.filter.state')}
          value={params.state ?? 'open'}
          onChange={(next) => setParams({ state: next === 'open' ? null : next, opportunity: null })}
          options={[
            { value: 'open', label: t('opportunities.filter.state_open') },
            ...(Object.keys(stateWords) as OpportunityState[]).map((key) => ({
              value: key,
              label: t(stateWords[key]),
            })),
          ]}
          closeLabel={t('opportunities.action.close')}
          anchor="filter-state"
        />
        <Select
          label={t('opportunities.filter.fit')}
          value={params.fit === null ? 'default' : String(params.fit)}
          onChange={(next) => setParams({ fit: next === 'default' ? null : Number(next), opportunity: null })}
          options={[
            { value: 'default', label: t('opportunities.filter.fit_default') },
            { value: '0', label: t('opportunities.filter.fit_all') },
            { value: '70', label: t('opportunities.filter.fit_70') },
          ]}
          closeLabel={t('opportunities.action.close')}
          anchor="filter-fit"
        />
      </Row>

      <MainAside
        side="start"
        width="wide"
        aside={
          <Stack gap={16}>
            <Card
              title={t('opportunities.list.title')}
              level={2}
              note={t('opportunities.list.note')}
              body="flush"
              footer={
                <Row wrap gap={8}>
                  <Text size="small" tone="dim">
                    {list.hasMore
                      ? t('opportunities.list.showing_more', { shown: items.length })
                      : t('opportunities.list.showing_count', { shown: items.length })}
                  </Text>
                </Row>
              }
            >
              <ListReading
                read={list}
                empty={
                  <Empty
                    icon="radar"
                    action={
                      hasFilters ? (
                        <Button
                          label={t('opportunities.action.clear_filters')}
                          onPress={() =>
                            setParams({
                              product: null,
                              kind: null,
                              route: null,
                              tier: null,
                              state: null,
                              fit: null,
                              opportunity: null,
                            })
                          }
                          anchor="clear-filters"
                        />
                      ) : (
                        <Button
                          label={t('opportunities.action.add')}
                          disabled={whyNotAdd !== null}
                          reason={whyNotAdd ?? undefined}
                          onPress={() => setShowAdd(true)}
                          anchor="empty-add"
                        />
                      )
                    }
                  >
                    {hasFilters ? t('opportunities.list.empty_filtered') : t('opportunities.list.empty')}
                  </Empty>
                }
              >
                {(rows) => (
                  <List label={t('opportunities.list.title')}>
                    {rows.map((row) => {
                      const titleOutside = list.outside.find(
                        (entry) => entry.source === `opportunity:${row.id}`,
                      );
                      return (
                        <ListRow
                          key={row.id}
                          anchor={`opportunity-${row.id}`}
                          selected={row.id === openId}
                          onPress={() => setParams({ opportunity: row.id })}
                          lead={
                            <Text size="control" weight={600} face="mono">
                              {row.fit === null ? t('opportunities.list.unscored') : format.number(row.fit)}
                            </Text>
                          }
                          title={`${row.product.name} · ${row.venue.name}`}
                          meta={
                            <Row wrap gap={6}>
                              <Row gap={4}>
                                <Dot state={freshnessDot[row.freshness]} />
                                <Text size="small" tone="dim">
                                  {t(freshnessWords[row.freshness])}
                                </Text>
                              </Row>
                              {row.kind !== null ? <Chip state="plain">{t(kindWords[row.kind])}</Chip> : null}
                              <RouteMark route={row.route} />
                              <TierMark tier={row.text_tier} />
                              <Chip state={stateTone[row.state]}>{t(stateWords[row.state])}</Chip>
                              {row.paid_reads_spent ? (
                                <Chip state="watch">{t('opportunities.list.paid_spent')}</Chip>
                              ) : null}
                              {row.missing_fact !== null ? (
                                <Chip state="watch">{t('opportunities.list.missing_fact')}</Chip>
                              ) : null}
                            </Row>
                          }
                        >
                          {titleOutside !== undefined ? (
                            <Outside text={titleOutside} language={row.language ?? undefined} short />
                          ) : null}
                        </ListRow>
                      );
                    })}
                  </List>
                )}
              </ListReading>
            </Card>

            <Card
              title={t('opportunities.lessons.title')}
              level={2}
              actions={
                <Button
                  label={t('opportunities.action.lessons')}
                  size="small"
                  kind="ghost"
                  href={go.to('Lessons', {})}
                  anchor="open-lessons"
                />
              }
            >
              <Reading read={lessons}>
                {(data) =>
                  data.items.length === 0 ? (
                    <Text size="small" tone="dim">
                      {t('opportunities.lessons.empty')}
                    </Text>
                  ) : (
                    <Stack gap={8}>
                      {data.items.map((lesson) => (
                        <Stack key={lesson.id} gap={2}>
                          <Text size="small" weight={600}>
                            {lesson.statement}
                          </Text>
                          <Text size="small" tone="dim">
                            {(() => {
                              const w = lookupOf(lessonStateWords, lesson.state);
                              return w !== undefined ? t(w) : lesson.state;
                            })()}
                          </Text>
                        </Stack>
                      ))}
                    </Stack>
                  )
                }
              </Reading>
            </Card>
          </Stack>
        }
      >
        {openId === null ? (
          <Card level={2}>
            <Empty icon="radar">{t('opportunities.detail.choose')}</Empty>
          </Card>
        ) : (
          <OpportunityDetail opportunityId={openId} productKeyOf={productKeyOf} />
        )}
      </MainAside>

      {venuesSeen.length > 0 && (chosenProduct?.id ?? firstItem?.product.id) !== undefined ? (
        <ListeningNetworksCard
          productId={chosenProduct?.id ?? firstItem?.product.id ?? ''}
          venues={venuesSeen.slice(0, 6)}
        />
      ) : null}

      {showAdd ? (
        <AddOpportunityDialog
          products={productList}
          defaultProductId={chosenProduct?.id}
          onClose={() => setShowAdd(false)}
          onAdded={(id) => setParams({ opportunity: id })}
        />
      ) : null}

      {showTerms ? (
        <ListeningTermsDialog
          products={productList}
          venues={venuesSeen}
          defaultProductId={chosenProduct?.id}
          defaultVenueId={items.find((row) => row.id === openId)?.venue.id ?? venuesSeen[0]?.id}
          onClose={() => setShowTerms(false)}
        />
      ) : null}
    </Stack>
  );
}

function ListeningNetworkRow({
  productId,
  venue,
}: {
  productId: string;
  venue: { id: string; name: string };
}) {
  const { t, format } = useWords();
  const listen = useRead(
    'venue.listen_get',
    { product_id: productId, venue_id: venue.id },
    {
      events: ['venue.*', 'connection.*'],
    },
  );
  if (listen.state !== 'ready') return null;
  const activeCount = listen.data.queries.filter((q) => q.state === 'active').length;
  const firstSource = listen.data.sources[0];
  const stateWordKey = firstSource === undefined ? undefined : lookupOf(sourceStateWords, firstSource.state);
  return (
    <Row wrap gap={12}>
      <Text size="small" weight={600} grow>
        {venue.name}
      </Text>
      <Text size="small" tone="dim" grow>
        {firstSource === undefined ? t('opportunities.networks.none') : firstSource.name}
      </Text>
      <Chip state={firstSource?.state === 'healthy' ? 'fair' : 'watch'}>
        {stateWordKey !== undefined
          ? t(stateWordKey)
          : (firstSource?.state ?? t('opportunities.networks.none'))}
      </Chip>
      <Text size="small" face="mono" tone="dim">
        {format.number(activeCount)}
      </Text>
      <Text size="small" face="mono" tone={listen.data.paid_reads?.is_spent ? 'foul' : 'dim'}>
        {listen.data.paid_reads !== null
          ? format.money(listen.data.paid_reads.cost_micros)
          : t('opportunities.networks.free')}
      </Text>
      <Text size="small" face="mono" tone="faint">
        {firstSource?.last_ok_at ? format.dateTime(firstSource.last_ok_at) : t('opportunities.networks.none')}
      </Text>
    </Row>
  );
}

function ListeningNetworksCard({
  productId,
  venues,
}: {
  productId: string;
  venues: readonly { id: string; name: string }[];
}) {
  const { t } = useWords();
  return (
    <Card title={t('opportunities.networks.title')} level={2} anchor="listening-networks">
      <Stack gap={8}>
        <Row wrap gap={12}>
          <Text size="label" face="mono" tone="faint" grow>
            {t('opportunities.networks.col_place')}
          </Text>
          <Text size="label" face="mono" tone="faint" grow>
            {t('opportunities.networks.col_sources')}
          </Text>
          <Text size="label" face="mono" tone="faint">
            {t('opportunities.networks.col_state')}
          </Text>
          <Text size="label" face="mono" tone="faint">
            {t('opportunities.networks.col_queries')}
          </Text>
          <Text size="label" face="mono" tone="faint">
            {t('opportunities.networks.col_paid')}
          </Text>
          <Text size="label" face="mono" tone="faint">
            {t('opportunities.networks.col_last')}
          </Text>
        </Row>
        {venues.map((venue) => (
          <ListeningNetworkRow key={venue.id} productId={productId} venue={venue} />
        ))}
      </Stack>
    </Card>
  );
}

export default defineScreen('Opportunities', {
  Component: Opportunities,
  title: (t) => t('screen.Opportunities'),
});
