/** The first plan: `/p/[product]/setup/plan`. Chapter 18a section 7.5, section 14 row 38. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { openCompanion } from '@superseo/screens/companion';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useBareFrame, useProducts } from '@superseo/screens/shell';
import { Button, Card, Col, Empty, Note, PageHead, ProductMark, Row, Stack, Text } from '@superseo/ui';
import { productColor } from '@superseo/ui/tokens';
import { PlanHero } from './parts/hero.tsx';
import { PlanItemsBySurface } from './parts/items.tsx';
import { LeftOutAndDefaults } from './parts/left-out.tsx';
import { PlanningLiveCard } from './parts/live-planning.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Onboard4Plan');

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

  const productRead = useRead('product.get', productRow === null ? null : { product_id: productRow.id }, {
    events: ['product.*'],
  });
  const planRead = useRead('plan.get', productRow === null ? null : { product_id: productRow.id }, {
    events: ['plan_item.*', 'product.*', 'run.*'],
  });
  const planningRuns = planRead.state === 'ready' ? (planRead.data.planning_runs ?? []) : [];
  const plannerRunId = planRead.state === 'ready' ? (planRead.data.planner_run?.id ?? null) : null;
  const liveRecordIds = [
    ...new Set([...(plannerRunId === null ? [] : [plannerRunId]), ...planningRuns.map((r) => r.id)]),
  ];
  const planLiveRead = useRead(
    'plan.get',
    productRow === null || liveRecordIds.length === 0 ? null : { product_id: productRow.id },
    {
      events: ['plan_item.*', 'product.*', 'run.*'],
      records: liveRecordIds.map((id) => ({ kind: 'run' as const, id })),
    },
  );
  const shownPlanRead = liveRecordIds.length > 0 && planLiveRead.state === 'ready' ? planLiveRead : planRead;
  const replan = useAct('plan.replan', { refresh: ['plan.get', 'product.list'] });
  const budgetRead = useRead('budget.get', productRow === null ? null : { product_id: productRow.id }, {
    events: ['budget.*'],
  });
  const decisions = useReadPages(
    'decision.list',
    productRow === null ? null : { product_id: productRow.id, limit: 100 },
    { events: ['decision.*', 'plan_item.*'] },
  );
  useEveryPage(decisions);

  const productsWay = go.way('Products');
  const connectWay = go.way('Onboard5Connect', { product: params.product });
  const fullPlanWay = go.way('ProductPlan', { product: params.product });

  const plan = shownPlanRead.state === 'ready' ? shownPlanRead.data : null;
  const acceptedCount = plan?.counts.by_state.accepted ?? 0;
  const disputedCount = plan?.counts.by_state.disputed ?? 0;
  const openCount = plan?.counts.by_state.proposed ?? 0;
  const isPlanned = productRow !== null && (productRow.state === 'planned' || acceptedCount > 0);
  const isPlannerFailed =
    plan?.planner_run?.state === 'failed' ||
    plan?.planner_run?.state === 'stopped_budget' ||
    plan?.planner_run?.state === 'stopped';

  useBareFrame({
    stepNotes: {
      1: t('onboard4Plan.step.1.note'),
      2: t('onboard4Plan.step.2.note'),
      3: t('onboard4Plan.step.3.note'),
      4: t('onboard4Plan.step.4.note'),
      5: t('onboard4Plan.step.5.note'),
    },
  });

  if (products.state !== 'ready') {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard4Plan')} />
        <Reading read={products}>{() => null}</Reading>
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

  const configuredMinutes =
    productRead.state === 'ready' ? productRead.data.weekly_minutes : (plan?.totals.weekly_minutes ?? 0);

  const title =
    plan === null || plan.plan === null
      ? plan?.no_plan === 'planning'
        ? isPlannerFailed &&
          !(plan.planning_runs ?? []).some(
            (r) => r.state === 'queued' || r.state === 'running' || r.state === 'waiting',
          )
          ? t('onboard4Plan.title_stopped', { name: productRow.name })
          : t('onboard4Plan.title_planning', { name: productRow.name })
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
                <Button
                  label={t('onboard4Plan.items.ask')}
                  size="small"
                  icon="spark"
                  anchor="ask-plan-header"
                  onPress={() =>
                    openCompanion({
                      productId: productRow.id,
                      anchor: { kind: 'product', id: productRow.id, name: productRow.name },
                    })
                  }
                />
                {plan?.plan !== null && plan?.plan !== undefined ? (
                  <ActButton
                    act={replan}
                    input={{ product_id: productRow.id }}
                    label={t('onboard4Plan.planning.replan')}
                    size="small"
                    icon="refresh"
                    anchor="replan-header"
                    elsewhere
                  />
                ) : null}
                {isPlanned ? <Button label={t('onboard4Plan.open_full_plan')} {...fullPlanWay} /> : null}
                <Button label={t('onboard4Plan.save_and_leave')} {...productsWay} />
              </Row>
            }
          />
        </Col>
      </Row>

      <ActAnswer
        act={replan}
        label={t('onboard4Plan.planning.replan')}
        done={t('onboard4Plan.effort.replanned')}
      />

      <Reading read={shownPlanRead}>
        {(data) => (
          <Stack gap={20}>
            {data.is_paused ? <Note state="watch" title={t('onboard4Plan.state.paused')} /> : null}

            {isPlannerFailed ? (
              <Note
                state="foul"
                title={t('onboard4Plan.state.failed')}
                actions={
                  <ActButton
                    act={replan}
                    input={{ product_id: productRow.id }}
                    label={t('onboard4Plan.planning.replan')}
                    size="small"
                    kind="ink"
                    anchor="replan-failed"
                    elsewhere
                  />
                }
              >
                {data.planner_run?.state_reason ?? undefined}
              </Note>
            ) : null}

            {data.plan === null && data.no_plan !== null ? (
              data.no_plan === 'planning' ? (
                <PlanningLiveCard runs={data.planning_runs ?? []} fallbackRun={data.planner_run} />
              ) : (
                <Card body="normal">
                  <Empty icon="clock">{t(noPlanKey[data.no_plan])}</Empty>
                </Card>
              )
            ) : (
              <>
                <PlanHero
                  key={configuredMinutes}
                  productId={productRow.id}
                  productKey={params.product}
                  plan={data}
                  budgetRead={budgetRead}
                  initialMinutes={configuredMinutes}
                />

                <PlanItemsBySurface
                  productId={productRow.id}
                  items={data.items}
                  decisions={decisions.state === 'ready' ? decisions.items : []}
                />

                <LeftOutAndDefaults
                  productId={productRow.id}
                  leftOut={data.left_out}
                  decisionsRead={decisions}
                />
              </>
            )}
          </Stack>
        )}
      </Reading>

      {plan !== null && plan.plan === null && plan.no_plan === 'planning' ? null : (
        <Card body="tight">
          <Row gap={16} wrap>
            <Col gap={2} grow>
              {plan !== null ? (
                <Text weight={600}>
                  {t('onboard4Plan.footer.totals', {
                    accepted: acceptedCount + plan.counts.by_state.running + plan.counts.by_state.done,
                    disputed: disputedCount,
                    open: openCount,
                  })}
                </Text>
              ) : null}
              <Text size="small" tone="dim">
                {t('onboard4Plan.footer.note')}
              </Text>
            </Col>
            <Button
              label={t('onboard4Plan.discuss_plan')}
              size="large"
              icon="chat"
              anchor="discuss-plan"
              onPress={() =>
                openCompanion({
                  productId: productRow.id,
                  anchor: { kind: 'product', id: productRow.id, name: productRow.name },
                })
              }
            />
            <Button
              label={t('onboard4Plan.continue_connect')}
              kind="primary"
              size="large"
              iconEnd="arrow"
              {...connectWay}
            />
          </Row>
        </Card>
      )}
    </Stack>
  );
}

export default defineScreen('Onboard4Plan', {
  Component: Onboard4Plan,
  title: (t) => t('screen.Onboard4Plan'),
});
