/** The first plan: `/p/[product]/setup/plan`. Chapter 18a section 7.5, section 14 row 38. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, Col, Empty, Note, PageHead, ProductMark, Row, Stack, Text } from '@superseo/ui';
import { productColor } from '@superseo/ui/tokens';
import { PlanHero } from './parts/hero.tsx';
import { PlanItemsBySurface } from './parts/items.tsx';
import { LeftOutAndDefaults } from './parts/left-out.tsx';
import { PlanSteps } from './parts/steps.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Onboard4Plan');

const noPlanKey = {
  planning: 'onboard4Plan.state.planning',
  not_learned: 'onboard4Plan.state.not_learned',
  profile_waits: 'onboard4Plan.state.profile_waits',
  not_started: 'onboard4Plan.state.not_started',
  archived: 'onboard4Plan.state.archived',
} as const;

function Onboard4Plan() {
  const { t } = useWords();
  const [params] = useParams();
  const go = useGo();
  const products = useProducts();

  const productRow =
    products.state === 'ready'
      ? (products.data.items.find((item) => item.key === params.product) ?? null)
      : null;

  const planRead = useRead('plan.get', productRow === null ? null : { product_id: productRow.id }, {
    events: ['plan_item.*', 'product.*'],
  });
  const budgetRead = useRead('budget.get', productRow === null ? null : { product_id: productRow.id }, {
    events: ['budget.*'],
  });
  const decisions = useReadPages(
    'decision.list',
    productRow === null ? null : { product_id: productRow.id, limit: 100 },
    { events: ['decision.*', 'plan_item.*'] },
  );

  const productsWay = go.way('Products');
  const connectWay = go.way('Onboard5Connect', { product: params.product });
  const chatsWay = go.way('Chats');
  const fullPlanWay = go.way('ProductPlan', { product: params.product });

  if (products.state === 'loading') {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard4Plan')} />
        <PlanSteps isPlanned={false} isFailed={false} />
      </Stack>
    );
  }

  if (productRow === null) {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard4Plan')} />
        <Empty icon="alert" action={<Button label={t('onboard4Plan.back_products')} {...productsWay} />}>
          {t('onboard4Plan.not_found')}
        </Empty>
      </Stack>
    );
  }

  const plan = planRead.state === 'ready' ? planRead.data : null;
  const acceptedCount = plan?.counts.by_state.accepted ?? 0;
  const disputedCount = plan?.counts.by_state.disputed ?? 0;
  const openCount = plan?.counts.by_state.proposed ?? 0;
  const isPlanned = productRow.state === 'planned' || acceptedCount > 0;
  const isPlannerFailed =
    plan?.planner_run?.state === 'failed' || plan?.planner_run?.state === 'stopped_budget';

  const title =
    plan === null || plan.plan === null
      ? plan?.no_plan === 'planning'
        ? t('onboard4Plan.title_planning', { name: productRow.name })
        : t('onboard4Plan.title_empty', { name: productRow.name })
      : t('onboard4Plan.title', {
          count: plan.items.length,
          minutes: plan.totals.weekly_minutes,
        });

  return (
    <Stack gap={24}>
      <Row gap={16} wrap align="center">
        <ProductMark name={productRow.name} color={productColor(productRow.place)} />
        <Col grow>
          <PageHead
            eyebrow={t('onboard4Plan.eyebrow', { name: productRow.name })}
            title={title}
            actions={
              <Row gap={8}>
                {isPlanned ? <Button label={t('onboard4Plan.open_full_plan')} {...fullPlanWay} /> : null}
                <Button label={t('onboard4Plan.save_and_leave')} {...productsWay} />
              </Row>
            }
          />
        </Col>
      </Row>

      <PlanSteps isPlanned={isPlanned} isFailed={isPlannerFailed} />

      <Reading read={planRead}>
        {(data) => (
          <Stack gap={20}>
            {data.is_paused ? <Note state="watch" title={t('onboard4Plan.state.paused')} /> : null}

            {isPlannerFailed && data.planner_run?.state_reason !== null ? (
              <Note state="foul" title={t('onboard4Plan.state.failed')}>
                {data.planner_run?.state_reason}
              </Note>
            ) : null}

            {data.plan === null && data.no_plan !== null ? (
              <Card body="normal">
                <Empty icon="clock">{t(noPlanKey[data.no_plan])}</Empty>
              </Card>
            ) : (
              <>
                <PlanHero
                  productId={productRow.id}
                  plan={data}
                  budget={budgetRead.state === 'ready' ? budgetRead.data : null}
                  initialMinutes={data.totals.weekly_minutes}
                />

                <PlanItemsBySurface
                  items={data.items}
                  decisions={decisions.state === 'ready' ? decisions.items : []}
                />

                <LeftOutAndDefaults
                  productId={productRow.id}
                  leftOut={data.left_out}
                  decisions={
                    decisions.state === 'ready' && decisions.beside !== null
                      ? {
                          items: [...decisions.items],
                          next_cursor: decisions.hasMore ? 'more' : null,
                          waiting: decisions.beside.waiting,
                          decided_by_default: decisions.beside.decided_by_default,
                          default_wait_hours: decisions.beside.default_wait_hours,
                        }
                      : null
                  }
                />
              </>
            )}
          </Stack>
        )}
      </Reading>

      <Card body="tight">
        <Row gap={16} wrap>
          <Col gap={2} grow>
            <Text weight={600}>
              {t('onboard4Plan.footer.totals', {
                accepted: acceptedCount,
                disputed: disputedCount,
                open: openCount,
              })}
            </Text>
            <Text size="small" tone="dim">
              {t('onboard4Plan.footer.note')}
            </Text>
          </Col>
          <Button label={t('onboard4Plan.discuss_plan')} size="large" icon="chat" {...chatsWay} />
          <Button
            label={t('onboard4Plan.continue_connect')}
            kind="primary"
            size="large"
            iconEnd="arrow"
            {...connectWay}
          />
        </Row>
      </Card>
    </Stack>
  );
}

export default defineScreen('Onboard4Plan', {
  Component: Onboard4Plan,
  title: (t) => t('screen.Onboard4Plan'),
});
