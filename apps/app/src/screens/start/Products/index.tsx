/** All products: `/products`. Chapter 18a section 7.7. */
import { ActAnswer, ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { runwayEvents } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Col, Cols, Empty, PageHead, Row, Stack, Text, Way } from '@superseo/ui';
import { useCallback, useState } from 'react';
import { ProductCard, type ProductCardSummary } from './parts/card.tsx';
import { OrganizationsCard } from './parts/orgs.tsx';
import { PlaybooksTable, ProductsSummaryTable } from './parts/tables.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Products');

const everyState = [
  'registered',
  'learning',
  'profile_proposed',
  'planning',
  'plan_proposed',
  'planned',
  'archived',
] as const;

function Products() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const showingArchived = params.show === 'archived';

  // Fetch all products (including archived) so creation-order `place` colors stay stable across filters.
  const list = useReadPages(
    'product.list',
    { states: [...everyState], limit: 100 },
    { events: ['product.*', 'pause.*'] },
  );
  const allLoaded = useEveryPage(list);
  const runwayRead = useRead('queue.runway_get', {}, { events: runwayEvents });
  const agentsRead = useRead('agent.list', {}, { events: ['run.*'] });

  const archive = useAct('product.archive', { refresh: ['product.list'] });
  const restore = useAct('product.restore', { refresh: ['product.list'] });
  const remove = useAct('product.delete', { refresh: ['product.list'] });
  const [lastAct, setLastAct] = useState<'archive' | 'restore' | 'remove' | null>(null);
  const wrapArchive = {
    ...archive,
    act: (input: Parameters<typeof archive.act>[0]) => {
      setLastAct('archive');
      return archive.act(input);
    },
  };
  const wrapRestore = {
    ...restore,
    act: (input: Parameters<typeof restore.act>[0]) => {
      setLastAct('restore');
      return restore.act(input);
    },
  };
  const wrapRemove = {
    ...remove,
    act: (input: Parameters<typeof remove.act>[0]) => {
      setLastAct('remove');
      return remove.act(input);
    },
  };

  const numbersWay = go.way('Numbers');
  const registerWay = go.way('Onboard1Register');

  const placedAll: readonly Product[] =
    list.state === 'ready'
      ? list.items.map((item, at, arr) => ({ ...item, place: arr.length - 1 - at }))
      : [];
  const items: readonly Product[] = placedAll.filter((item) =>
    showingArchived ? item.state === 'archived' : item.state !== 'archived',
  );

  const title = !allLoaded
    ? t('screen.Products')
    : items.length === 0
      ? t(showingArchived ? 'products.empty_archived' : 'products.title_empty')
      : showingArchived
        ? t('products.title_archived', { count: items.length })
        : t('products.title', { count: items.length });

  const [summaries, setSummaries] = useState<Readonly<Record<string, ProductCardSummary>>>({});
  const handleSummary = useCallback((productId: string, next: ProductCardSummary) => {
    setSummaries((prev) => {
      const curr = prev[productId];
      if (
        curr !== undefined &&
        curr.primaryName === next.primaryName &&
        curr.primaryValue === next.primaryValue &&
        curr.clicks === next.clicks &&
        curr.surfaces.join(',') === next.surfaces.join(',')
      ) {
        return prev;
      }
      return { ...prev, [productId]: next };
    });
  }, []);

  const agents = agentsRead.state === 'ready' ? agentsRead.data.items : [];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t(showingArchived ? 'products.eyebrow_archived' : 'products.eyebrow')}
        title={title}
        sub={t('products.sub')}
        actions={
          <Row gap={8} wrap>
            <Button
              label={t(showingArchived ? 'products.show_active' : 'products.show_archived')}
              size="small"
              onPress={() => setParams({ show: showingArchived ? null : 'archived' })}
            />
            <Button label={t('products.all_numbers')} icon="chart" {...numbersWay} />
            <Button label={t('products.register')} kind="primary" icon="plus" {...registerWay} />
          </Row>
        }
      />

      {lastAct === 'archive' || archive.now.state === 'asks' ? (
        <ActAnswer act={archive} label={t('products.card.archive')} done={t('products.card.archived_ok')} />
      ) : null}
      {lastAct === 'restore' || restore.now.state === 'asks' ? (
        <ActAnswer act={restore} label={t('products.card.restore')} done={t('products.card.restored_ok')} />
      ) : null}
      {lastAct === 'remove' || remove.now.state === 'asks' ? (
        <ActAnswer act={remove} label={t('products.card.delete')} done={t('products.card.deleted_ok')} />
      ) : null}

      <ListReading
        read={list}
        empty={
          <Empty
            icon="box"
            action={
              showingArchived ? undefined : (
                <Button label={t('products.register')} icon="plus" {...registerWay} />
              )
            }
          >
            {t(showingArchived ? 'products.empty_archived' : 'products.empty')}
          </Empty>
        }
      >
        {() =>
          items.length === 0 && allLoaded ? (
            <Empty
              icon="box"
              action={
                showingArchived ? undefined : (
                  <Button label={t('products.register')} icon="plus" {...registerWay} />
                )
              }
            >
              {t(showingArchived ? 'products.empty_archived' : 'products.empty')}
            </Empty>
          ) : (
            <Stack gap={24}>
              <Cols min={340} gap={16}>
                {items.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    runwayRead={runwayRead}
                    supervisor={agents.find((a) => a.product_id === product.id) ?? null}
                    archive={wrapArchive}
                    restore={wrapRestore}
                    remove={wrapRemove}
                    onSummary={handleSummary}
                  />
                ))}
              </Cols>

              {showingArchived ? null : (
                <Card ground="chart" body="normal">
                  <Stack gap={12}>
                    <Row gap={16} wrap align="center">
                      <Col gap={2} grow>
                        <Text weight={600} size="large">
                          {t('products.register_card.title')}
                        </Text>
                        <Text size="small" tone="dim">
                          {t('products.register_card.sub')}
                        </Text>
                      </Col>
                      <Button
                        label={t('products.register_card.start')}
                        kind="ink"
                        iconEnd="arrow"
                        {...registerWay}
                      />
                    </Row>
                    <Way
                      label={t('products.register_card.steps_label')}
                      words={{
                        done: t('products.register_card.done'),
                        now: t('products.register_card.now'),
                        ahead: t('products.register_card.ahead'),
                        failed: t('products.register_card.failed'),
                      }}
                      steps={[
                        { key: '1', label: t('products.register_card.step.1'), state: 'ahead' },
                        { key: '2', label: t('products.register_card.step.2'), state: 'ahead' },
                        { key: '3', label: t('products.register_card.step.3'), state: 'ahead' },
                        { key: '4', label: t('products.register_card.step.4'), state: 'ahead' },
                        { key: '5', label: t('products.register_card.step.5'), state: 'ahead' },
                      ]}
                    />
                  </Stack>
                </Card>
              )}

              <ProductsSummaryTable products={items} agentsRead={agentsRead} summaries={summaries} />
              <PlaybooksTable products={items} />
            </Stack>
          )
        }
      </ListReading>

      <OrganizationsCard />
    </Stack>
  );
}

export default defineScreen('Products', {
  Component: Products,
  title: (t) => t('screen.Products'),
});
