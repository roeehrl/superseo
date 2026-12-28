/** Insights: `/insights`, `/insights/:insight`. Chapter 18a §12.3, §14 rows 11–12. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { dayIn } from '@superseo/screens/records';
import { useAllProducts } from '@superseo/screens/shell';
import { Button, Chip, Empty, Grow, Note, PageHead, Panel, Row, Segments, Stack, Text } from '@superseo/ui';
import { useMemo, useState } from 'react';
import { BottomCards } from './parts/bottom.tsx';
import { InsightCard } from './parts/card.tsx';
import { InsightDetailCard } from './parts/detail.tsx';
import { DisputeModal, RemindModal, SaveInsightModal } from './parts/modals.tsx';
import {
  type InsightRow,
  type InsightState,
  insightStates,
  insightStateWords,
  useTold,
} from './parts/shared.tsx';

const { useReadPages, useParams, useGo } = screenHooks('Insights');

function InsightsScreen() {
  const { t, format } = useWords();
  const { clock, platform } = useEngine();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();

  const [disputeId, setDisputeId] = useState<string | null>(null);
  const [remindInsight, setRemindInsight] = useState<InsightRow | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);

  const productsRead = useAllProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const activeProduct = params.product === null ? undefined : products.find((p) => p.key === params.product);
  const hasUnknownProduct =
    productsRead.state === 'ready' && params.product !== null && activeProduct === undefined;
  const activeState = params.state as InsightState | null;

  const list = useReadPages(
    'insight.list',
    {
      ...(activeProduct === undefined ? {} : { product_id: activeProduct.id }),
      ...(activeState === null ? {} : { states: [activeState] }),
      limit: 20,
    },
    { events: ['insight.*', 'revision.*'] },
  );

  const revisions = useReadPages(
    'revision.list',
    {
      ...(activeProduct === undefined ? {} : { product_id: activeProduct.id }),
      limit: 50,
    },
    { events: ['revision.*'] },
  );
  useEveryPage(revisions);

  const revisionByInsight = useMemo(() => {
    const map = new Map<string, (typeof revisions.items)[number]>();
    for (const rev of revisions.items) {
      for (const id of rev.insight_ids) {
        if (!map.has(id)) map.set(id, rev);
      }
    }
    return map;
  }, [revisions.items]);

  const isFiltered = activeProduct !== undefined || activeState !== null;
  const title =
    list.state === 'loading'
      ? t('insights.title.loading')
      : list.items.length === 0
        ? isFiltered
          ? t('insights.title.empty')
          : t('insights.title.none_yet')
        : list.hasMore
          ? t('insights.title.summary_more', { count: list.items.length })
          : t('insights.title.summary', { count: list.items.length });

  const defaultRemindDate = dayIn(clock.now().getTime(), platform.device.timeZone);

  const latestAt = list.items[0]?.created_at ?? null;
  const eyebrow =
    latestAt === null
      ? t('insights.eyebrow')
      : t('insights.eyebrow_with_time', { at: format.dateTime(latestAt) });

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('insights.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('insights.record_insight')}
              icon="plus"
              onPress={() => setSaveOpen(true)}
              anchor="record-insight"
            />
          </Row>
        }
      />

      {told}

      {hasUnknownProduct && params.product !== null ? (
        <Note
          state="watch"
          anchor="unknown-product"
          title={t('insights.filter.unknown_product', { product: params.product })}
          actions={
            <Button
              label={t('insights.empty.clear_filters')}
              size="small"
              kind="ghost"
              onPress={() => setParams({ product: null })}
            />
          }
        />
      ) : null}

      <Row wrap gap={12}>
        <Segments
          label={t('insights.filter.product')}
          value={activeProduct?.key ?? 'all'}
          onChange={(next) => setParams({ product: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('insights.filter.product_all') },
            ...products.map((p) => ({ value: p.key, label: p.name })),
          ]}
          anchor="filter-product"
        />
        <Segments
          label={t('insights.filter.state')}
          value={params.state ?? 'all'}
          onChange={(next) => setParams({ state: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('insights.filter.state_all') },
            ...insightStates.map((s) => ({ value: s, label: t(insightStateWords[s]) })),
          ]}
          anchor="filter-state"
        />
      </Row>

      <Panel>
        <Row wrap gap={16}>
          <Text size="label" face="mono" tone="faint">
            {t('insights.ladder.heading')}
          </Text>
          <Row gap={8}>
            <Chip state="plain">{t('insights.ladder.rung.Counted')}</Chip>
            <Text size="small" tone="dim">
              {t('insights.ladder.desc.Counted')}
            </Text>
          </Row>
          <Row gap={8}>
            <Chip state="watch">{t('insights.ladder.rung.Direction')}</Chip>
            <Text size="small" tone="dim">
              {t('insights.ladder.desc.Direction')}
            </Text>
          </Row>
          <Row gap={8}>
            <Chip state="fair">{t('insights.ladder.rung.Holds')}</Chip>
            <Text size="small" tone="dim">
              {t('insights.ladder.desc.Holds')}
            </Text>
          </Row>
          <Grow />
          <Button
            label={t('insights.the_rule')}
            size="small"
            kind="ghost"
            iconEnd="right"
            href={go.to('Numbers', {})}
          />
        </Row>
      </Panel>

      {params.insight === null ? null : (
        <InsightDetailCard
          insightId={params.insight}
          products={products}
          onClose={() => setParams({ insight: null })}
          onDispute={() => setDisputeId(params.insight)}
          onRemind={setRemindInsight}
          onDone={tell}
        />
      )}

      <ListReading
        read={list}
        empty={
          <Empty
            icon="bulb"
            anchor="empty"
            action={
              isFiltered ? (
                <Button
                  label={t('insights.empty.clear_filters')}
                  onPress={() => setParams({ product: null, state: null })}
                />
              ) : (
                <Button label={t('insights.record_insight')} onPress={() => setSaveOpen(true)} />
              )
            }
          >
            {isFiltered
              ? `${t('insights.empty.filtered')} ${t('insights.empty.filtered_next')}`
              : `${t('insights.empty.none')} ${t('insights.empty.none_next')}`}
          </Empty>
        }
      >
        {(items) => (
          <Stack gap={16}>
            {items.map((insight) => (
              <InsightCard
                key={insight.id}
                insight={insight}
                product={products.find((p) => p.id === insight.product_id)}
                revision={revisionByInsight.get(insight.id)}
                isSelected={params.insight === insight.id}
                onSelect={() => setParams({ insight: insight.id })}
                onDispute={() => setDisputeId(insight.id)}
                onRemind={() => setRemindInsight(insight)}
                onDone={tell}
              />
            ))}
            {list.hasMore ? (
              <Row>
                <Button
                  label={t('insights.show_more')}
                  busy={list.isReadingMore}
                  onPress={list.more}
                  anchor="show-more"
                />
              </Row>
            ) : null}
          </Stack>
        )}
      </ListReading>

      <BottomCards productId={activeProduct?.id} products={products} />

      <DisputeModal insightId={disputeId} onClose={() => setDisputeId(null)} onDone={tell} />
      <RemindModal
        insight={remindInsight}
        defaultDate={defaultRemindDate}
        onClose={() => setRemindInsight(null)}
        onDone={tell}
      />
      <SaveInsightModal
        open={saveOpen}
        products={products}
        defaultProductId={activeProduct?.id}
        onClose={() => setSaveOpen(false)}
        onDone={tell}
      />
    </Stack>
  );
}

export default defineScreen('Insights', {
  Component: InsightsScreen,
  title: (t) => t('screen.Insights'),
});
