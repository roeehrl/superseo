/** Diagrams: product plan drawings and agent map. `/agents/diagrams`. Chapter 18b section 2.6. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, Empty, MainAside, Note, PageHead, Segments, Stack } from '@superseo/ui';
import { AgentCallCard } from './parts/agent-call.tsx';
import { AgentsMapCard } from './parts/agents-map.tsx';
import { DiagramCard } from './parts/drawing.tsx';
import { DiagramReadingCard } from './parts/reading.tsx';
import type { DiagramKind } from './parts/shared.ts';

const { useRead, useParams, useGo } = screenHooks('Diagrams');

function Diagrams() {
  const { t } = useWords();
  const go = useGo();
  const [params, setParams] = useParams();

  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const matchedProduct =
    params.product === null ? null : (products.find((p) => p.key === params.product) ?? null);
  const chosenProduct = matchedProduct ?? products[0] ?? null;
  const invalidProduct = params.product !== null && productsRead.state === 'ready' && matchedProduct === null;

  const diagramKind: DiagramKind = params.diagram ?? 'strategy';
  const diagramRead = useRead(
    'product.diagram_get',
    chosenProduct === null
      ? null
      : {
          product_id: chosenProduct.id,
          diagram: diagramKind,
          ...(params.node === null ? {} : { node: params.node }),
        },
    {
      events: [
        'plan_item.*',
        'task.*',
        'campaign.*',
        'product.*',
        'connection.*',
        'insight.*',
        'placement.*',
      ],
    },
  );

  const insightsRead = useRead(
    'insight.list',
    chosenProduct === null ? null : { product_id: chosenProduct.id, limit: 3 },
    { events: ['insight.*'] },
  );

  const agentMapRead = useRead('agent.map', chosenProduct === null ? {} : { product_id: chosenProduct.id }, {
    events: ['run.*', 'pause.*', 'product.*'],
  });

  const opRead = useRead('mcp.operation_get', { name: 'product.diagram_get' }, { events: [] });

  const title =
    diagramRead.state === 'ready'
      ? diagramRead.data.nodes.length === 0
        ? t('diagrams.title.empty')
        : t('diagrams.title.counts', {
            nodes:
              diagramRead.data.nodes.length === 1
                ? t('diagrams.title.nodes.one')
                : t('diagrams.title.nodes.other', { count: diagramRead.data.nodes.length }),
            links:
              diagramRead.data.links.length === 1
                ? t('diagrams.title.links.one')
                : t('diagrams.title.links.other', { count: diagramRead.data.links.length }),
          })
      : t('diagrams.title.default');

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('diagrams.eyebrow')}
        title={title}
        sub={t('diagrams.sub')}
        actions={
          products.length > 0 && chosenProduct !== null ? (
            <Segments<string>
              label={t('diagrams.picker.product')}
              value={chosenProduct.key}
              onChange={(next) => setParams({ product: next, node: null })}
              options={products.map((p) => ({ value: p.key, label: p.name }))}
              anchor="product-picker"
            />
          ) : undefined
        }
      />

      <Reading read={productsRead}>
        {() => {
          if (chosenProduct === null) {
            return (
              <Card level={2}>
                <Empty
                  action={
                    <Button
                      label={t('diagrams.empty.products_action')}
                      href={go.to('Onboard1Register', {})}
                    />
                  }
                >
                  {t('diagrams.empty.products')}
                </Empty>
              </Card>
            );
          }

          return (
            <Stack gap={24}>
              {invalidProduct && params.product !== null ? (
                <Note
                  state="watch"
                  title={t('diagrams.param.invalid_product', {
                    value: params.product,
                    fallback: chosenProduct.name,
                  })}
                  anchor="invalid-product-note"
                  actions={
                    <Button
                      size="small"
                      label={t('diagrams.param.clear')}
                      onPress={() => setParams({ product: null })}
                    />
                  }
                />
              ) : null}

              <DiagramCard
                product={chosenProduct}
                diagramKind={diagramKind}
                chosenNodeId={params.node}
                zoom={params.zoom ?? undefined}
                onZoomChange={(next) => setParams({ zoom: next })}
                diagramRead={diagramRead}
                onKindChange={(next) => setParams({ diagram: next, node: null })}
                onNodeSelect={(id) => setParams({ node: id })}
              />

              <MainAside
                width="wide"
                aside={
                  <Stack gap={16}>
                    <DiagramReadingCard insightsRead={insightsRead} productKey={chosenProduct.key} />
                    <AgentCallCard
                      opRead={opRead}
                      productId={chosenProduct.id}
                      diagramKind={diagramKind}
                      chosenNodeId={params.node}
                    />
                  </Stack>
                }
              >
                <AgentsMapCard mapRead={agentMapRead} />
              </MainAside>
            </Stack>
          );
        }}
      </Reading>
    </Stack>
  );
}

export default defineScreen('Diagrams', {
  Component: Diagrams,
  title: (t) => t('screen.Diagrams'),
});
