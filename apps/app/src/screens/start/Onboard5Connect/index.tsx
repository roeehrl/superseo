/** Connect what the plan needs: `/p/[product]/setup/connect`. Chapter 18a section 7.6, section 14 rows 3, 27, 38. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { RunsAloneUntil, runwayEvents } from '@superseo/screens/records';
import { useBareFrame, useProducts } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Col,
  Empty,
  MainAside,
  Note,
  PageHead,
  ProductMark,
  Row,
  Stack,
  Text,
  Timeline,
} from '@superseo/ui';
import { productColor } from '@superseo/ui/tokens';
import { ConnectionsCard } from './parts/connections.tsx';
import { CodeSourcesCard, RunnerCard } from './parts/runner-codes.tsx';
import { StartersCard } from './parts/starters.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Onboard5Connect');

function Onboard5Connect() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const [params] = useParams();
  const go = useGo();
  const products = useProducts();

  useBareFrame({
    stepNotes: {
      1: t('onboard5Connect.step.1.note'),
      2: t('onboard5Connect.step.2.note'),
      3: t('onboard5Connect.step.3.note'),
      4: t('onboard5Connect.step.4.note'),
      5: t('onboard5Connect.step.5.note'),
    },
  });

  const productRow =
    products.state === 'ready'
      ? (products.data.items.find((item) => item.key === params.product) ?? null)
      : null;

  const catalogRead = useRead('connection.catalog', {}, { events: ['connection.*'] });
  const connections = useReadPages('connection.list', productRow === null ? null : { limit: 100 }, {
    events: ['connection.*'],
  });
  const connectionsAll = useEveryPage(connections);
  const planRead = useRead('plan.get', productRow === null ? null : { product_id: productRow.id }, {
    events: ['plan_item.*'],
  });
  const runners = useReadPages('runner.list', { limit: 50 }, { events: [] });
  const accounts = useReadPages(
    'account.list',
    productRow === null ? null : { product_id: productRow.id, limit: 50 },
    { events: ['connection.*'] },
  );
  const standings = useReadPages(
    'standing.list',
    productRow === null ? null : { product_id: productRow.id, states: ['proposed'], limit: 50 },
    { events: ['standing.*'] },
  );
  const runwayRead = useRead('queue.runway_get', productRow === null ? null : { product_id: productRow.id }, {
    events: runwayEvents,
  });
  const calendarRead = useRead('queue.calendar', productRow === null ? null : { product_id: productRow.id }, {
    events: ['task.*', 'standing.*'],
  });

  const checkGate = useAct('task.gate_check', { refresh: ['queue.calendar', 'plan.get'] });

  const productsWay = go.way('Products');
  const overviewWay = go.way('ProductOverview', { product: params.product });

  if (products.state !== 'ready') {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard5Connect')} />
        <Reading read={products}>{() => null}</Reading>
      </Stack>
    );
  }

  if (productRow === null) {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard5Connect')} />
        <Empty icon="alert" action={<Button label={t('onboard5Connect.back_products')} {...productsWay} />}>
          {t('onboard5Connect.not_found')}
        </Empty>
      </Stack>
    );
  }

  const providers = catalogRead.state === 'ready' ? catalogRead.data.providers : null;
  const connectedCount =
    providers !== null && connectionsAll
      ? providers.filter((p) =>
          connections.items.some((c) => c.provider === p.provider && c.state === 'healthy'),
        ).length
      : null;

  const upcomingDays =
    calendarRead.state === 'ready'
      ? calendarRead.data.days.filter((day) => day.tasks.length > 0 || day.gates.length > 0).slice(0, 5)
      : [];
  const firstGatedTask = upcomingDays.flatMap((day) => day.gates)[0] ?? null;

  const title =
    providers !== null && providers.length > 0 && connectedCount !== null
      ? t('onboard5Connect.title', { connected: connectedCount, total: providers.length })
      : t('onboard5Connect.title_none');

  return (
    <Stack gap={24}>
      <Row gap={16} wrap align="center">
        <ProductMark name={productRow.name} color={productColor(productRow.place)} />
        <Col grow>
          <PageHead
            eyebrow={t('onboard5Connect.eyebrow', { name: productRow.name })}
            title={title}
            actions={<Button label={t('onboard5Connect.save_and_leave')} {...productsWay} />}
          />
        </Col>
      </Row>

      <MainAside
        width="normal"
        aside={
          <Stack>
            <Card title={t('onboard5Connect.ready.title')} level={2} anchor="ready">
              <Stack gap={12}>
                <Reading read={planRead}>
                  {(plan) => {
                    const acceptedCount = plan.counts.by_state.accepted ?? 0;
                    const waitingItems = plan.items.filter(
                      (item) => item.state === 'accepted' && item.gate_state !== 'open',
                    );
                    return (
                      <Stack gap={6}>
                        <Text weight={600}>
                          {t('onboard5Connect.ready.summary', {
                            open: acceptedCount,
                            gated: waitingItems.length,
                          })}
                        </Text>
                        {waitingItems.length > 0 ? (
                          <Stack gap={4} anchor="ready-waiting-list">
                            <Text size="tiny" face="mono" tone="faint">
                              {t('onboard5Connect.ready.waiting_title')}
                            </Text>
                            {waitingItems.map((item) => {
                              const why =
                                item.blocked_on ??
                                item.gates
                                  .map((g) => g.needs || g.says)
                                  .filter((s) => s !== '')
                                  .join('; ');
                              return (
                                <Text key={item.id} size="small" tone="dim">
                                  {why !== '' ? `${item.title}: ${why}` : item.title}
                                </Text>
                              );
                            })}
                          </Stack>
                        ) : null}
                      </Stack>
                    );
                  }}
                </Reading>
                <Reading read={runwayRead}>
                  {(runway) => <RunsAloneUntil data={runway} product={productRow.id} />}
                </Reading>
                <ActAnswer
                  act={checkGate}
                  label={t('onboard5Connect.ready.check_gate')}
                  done={t('onboard5Connect.ready.gate_checked')}
                />
                {firstGatedTask !== null ? (
                  <ActButton
                    act={checkGate}
                    input={{ task_id: firstGatedTask.task_id }}
                    label={t('onboard5Connect.ready.check_gate')}
                    size="small"
                    elsewhere
                  />
                ) : null}
                <Button
                  label={t('onboard5Connect.finish_open', { name: productRow.name })}
                  kind="primary"
                  size="large"
                  iconEnd="arrow"
                  block
                  anchor="finish-open"
                  {...overviewWay}
                />
                <Text size="tiny" tone="faint">
                  {t('onboard5Connect.finish_note')}
                </Text>
              </Stack>
            </Card>

            <Card title={t('onboard5Connect.next.title')} level={2}>
              <Reading read={calendarRead}>
                {(calendar) => {
                  const days = calendar.days
                    .filter((day) => day.tasks.length > 0 || day.gates.length > 0)
                    .slice(0, 5);
                  const nowMs = clock.now().getTime();
                  const firstDay = days[0]?.date ?? new Date(nowMs).toISOString();
                  const firstStopAt = runwayRead.state === 'ready' ? runwayRead.data.first_stop_at : null;
                  const reviewAt = new Date(nowMs + 7 * 86_400_000).toISOString();
                  const milestones = [
                    {
                      key: 'milestone-runs',
                      when: format.day(firstDay),
                      title: t('onboard5Connect.next.milestone_runs'),
                    },
                    ...(firstStopAt !== null || standings.items.length > 0
                      ? [
                          {
                            key: 'milestone-standing',
                            when: format.day(firstStopAt ?? standings.items[0]?.ends_at ?? firstDay),
                            title: t('onboard5Connect.next.milestone_standing'),
                          },
                        ]
                      : []),
                    {
                      key: 'milestone-review',
                      when: format.day(reviewAt),
                      title: t('onboard5Connect.next.milestone_review'),
                    },
                  ];
                  const taskItems = days.map((day) => ({
                    key: day.date,
                    when: format.day(day.date),
                    title: day.tasks[0]?.title ?? day.gates[0]?.says ?? format.day(day.date),
                    ...(day.tasks.length > 1
                      ? { detail: t('onboard5Connect.next.tasks_count', { count: day.tasks.length }) }
                      : {}),
                  }));
                  const allItems = [...milestones, ...taskItems];
                  return allItems.length === 0 ? (
                    <Empty icon="calendar">{t('onboard5Connect.next.empty')}</Empty>
                  ) : (
                    <Timeline label={t('onboard5Connect.next.title')} items={allItems} />
                  );
                }}
              </Reading>
            </Card>

            <Note state="sea" title={t('onboard5Connect.alone_note.title')}>
              {t('onboard5Connect.alone_note.body')}
            </Note>
          </Stack>
        }
      >
        <Reading read={catalogRead}>
          {(catalog) => (
            <ConnectionsCard
              providers={catalog.providers}
              connectionsRead={connections}
              connectionsAll={connectionsAll}
              planRead={planRead}
            />
          )}
        </Reading>
        <RunnerCard runners={runners} />
        <CodeSourcesCard accounts={accounts} />
        <StartersCard standings={standings} />
      </MainAside>
    </Stack>
  );
}

export default defineScreen('Onboard5Connect', {
  Component: Onboard5Connect,
  title: (t) => t('screen.Onboard5Connect'),
});
