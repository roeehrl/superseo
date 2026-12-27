/** One product card for Products (18a §7.7). */
import { ActButton, Reading } from '@superseo/screens/answer';
import { type Act, type Read, useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { MissingNumber, RouteMark, RunsAloneUntil, SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  AgentBadge,
  Button,
  Card,
  Chip,
  Col,
  Dot,
  Link,
  List,
  ListRow,
  ProductMark,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { productColor } from '@superseo/ui/tokens';

const { useRead, useReadPages, useAct, useGo } = screenHooks('Products');

type RunwayData = DataOf<'main', 'queue.runway_get'>;
type AgentRow = DataOf<'main', 'agent.list'>['items'][number];
type QueueTask = DataOf<'main', 'queue.get'>['week']['first'][number];

const typeKey = {
  store_app: 'products.type.store_app',
  browser_extension: 'products.type.browser_extension',
  desktop_plugin: 'products.type.desktop_plugin',
  open_source: 'products.type.open_source',
  appliance: 'products.type.appliance',
  business_platform: 'products.type.business_platform',
} as const;

const stateKey = {
  registered: 'products.state.registered',
  learning: 'products.state.learning',
  profile_proposed: 'products.state.profile_proposed',
  planning: 'products.state.planning',
  plan_proposed: 'products.state.plan_proposed',
  planned: 'products.state.planned',
  archived: 'products.state.archived',
} as const;

function taskTarget(go: ReturnType<typeof useGo>, productKey: string, task: QueueTask) {
  if (task.record?.kind === 'approval') return go.way('ApprovalDetail', { approval: task.record.id });
  if (task.record?.kind === 'browser_session') return go.way('BrowserSession', { session: task.record.id });
  if (task.draft_id !== null && task.group === 'post_by_hand') {
    return go.way('Brief', { draft: task.draft_id });
  }
  if (task.draft_id !== null) return go.way('Draft', { draft: task.draft_id });
  if (task.group === 'approve') return go.way('Approvals', { product: productKey });
  const group = task.group === 'post_by_hand' ? 'by_hand' : task.group === 'unblock' ? 'unblock' : undefined;
  return go.way('Main', { product: productKey, ...(group === undefined ? {} : { group }) });
}

export function ProductCard({
  product,
  runwayRead,
  supervisor,
  archive,
  restore,
  remove,
}: {
  product: Product;
  runwayRead: Read<RunwayData>;
  supervisor: AgentRow | null;
  archive: Act<DataOf<'main', 'product.archive'>, { product_id: string }>;
  restore: Act<DataOf<'main', 'product.restore'>, { product_id: string }>;
  remove: Act<DataOf<'main', 'product.delete'>, { product_id: string }>;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const detailRead = useRead(
    'product.get',
    { product_id: product.id, window: '28d' },
    { events: ['product.*', 'metric_source.*'] },
  );
  const clicksRead = useRead(
    'metric.query',
    { metrics: ['search.clicks'], product_id: product.id, window: '28d' },
    { events: ['metric_source.*'] },
  );
  const shareRead = useRead(
    'sample.share',
    { product_id: product.id, window: '28d' },
    { events: ['round.*'] },
  );
  const planRead = useRead('plan.get', { product_id: product.id }, { events: ['plan_item.*'] });
  const campaigns = useReadPages(
    'campaign.list',
    { product_id: product.id, limit: 20 },
    { events: ['campaign.*'] },
  );
  const campaignsAll = useEveryPage(campaigns);
  const queueRead = useRead('queue.get', { product_id: product.id }, { events: ['task.*', 'approval.*'] });

  const ask = useAct('chat.thread_open', {
    onDone: (data) => go.to('Chats', { thread: data.thread_id }),
  });

  const targetWay =
    product.onboarding === 'learning'
      ? go.way('Onboard2Learning', { product: product.key })
      : product.onboarding === 'profile'
        ? go.way('Onboard3Profile', { product: product.key })
        : product.onboarding === 'plan'
          ? go.way('Onboard4Plan', { product: product.key })
          : go.way('ProductOverview', { product: product.key });

  const planWay = go.way('ProductPlan', { product: product.key });
  const numbersWay = go.way('ProductNumbers', { product: product.key });

  const weekLabel =
    queueRead.state === 'ready'
      ? t('products.card.week_title', {
          total: queueRead.data.week.tasks,
          faster: queueRead.data.week.faster_with_you,
        })
      : t('products.card.week_heading');

  const lastRunText =
    supervisor?.last_run != null && supervisor.last_run.what !== null
      ? supervisor.last_run.finished_at !== null
        ? t('products.card.supervisor_last_run', {
            what: supervisor.last_run.what,
            at: format.dateTime(supervisor.last_run.finished_at),
          })
        : supervisor.last_run.what
      : null;

  return (
    <Card
      anchor={`product-${product.key}`}
      label={product.name}
      footer={
        <>
          <Button
            label={
              product.onboarding !== null
                ? t('products.card.continue_setup')
                : t('products.card.open', { name: product.name })
            }
            size="small"
            kind="ink"
            iconEnd="right"
            {...targetWay}
          />
          <Button label={t('products.card.plan')} size="small" kind="ghost" {...planWay} />
          <Button label={t('products.card.numbers')} size="small" kind="ghost" {...numbersWay} />
          {supervisor !== null ? (
            <ActButton
              act={ask}
              input={{ agent_id: supervisor.id, product_id: product.id }}
              label={t('products.card.ask')}
              size="small"
              kind="ghost"
              icon="chat"
            />
          ) : null}
          {product.state === 'archived' ? (
            <Row gap={4}>
              <ActButton
                act={restore}
                input={{ product_id: product.id }}
                label={t('products.card.restore')}
                name={t('products.card.restore_one', { name: product.name })}
                size="small"
                kind="ghost"
                elsewhere
              />
              <ActButton
                act={remove}
                input={{ product_id: product.id }}
                label={t('products.card.delete')}
                name={t('products.card.delete_one', { name: product.name })}
                size="small"
                kind="danger"
                elsewhere
              />
            </Row>
          ) : (
            <ActButton
              act={archive}
              input={{ product_id: product.id }}
              label={t('products.card.archive')}
              name={t('products.card.archive_one', { name: product.name })}
              size="small"
              kind="ghost"
              elsewhere
            />
          )}
        </>
      }
    >
      <Stack gap={12}>
        <Row gap={12} align="start">
          <ProductMark name={product.name} color={productColor(product.place)} />
          <Col gap={2} grow>
            <Row gap={8} wrap>
              {targetWay.href !== undefined ? (
                <Link href={targetWay.href}>
                  <Text weight={600} size="large">
                    {product.name}
                  </Text>
                </Link>
              ) : (
                <Text weight={600} size="large">
                  {product.name}
                </Text>
              )}
              <Tag>{product.type !== null ? t(typeKey[product.type]) : t('products.type.unset')}</Tag>
              {product.paused && product.state !== 'archived' ? (
                <Chip state="watch">{t('products.state.paused')}</Chip>
              ) : product.state !== 'planned' ? (
                <Chip state={product.state === 'archived' ? 'plain' : 'sea'}>
                  {t(stateKey[product.state])}
                </Chip>
              ) : null}
            </Row>
            {product.one_line !== null ? (
              <Text size="small" tone="dim">
                {product.one_line}
              </Text>
            ) : null}
          </Col>
        </Row>

        <Col gap={6} anchor={`product-${product.key}-number`} label={t('products.card.main_number')}>
          <Text size="tiny" face="mono" tone="faint">
            {t('products.card.main_number')}
          </Text>
          <Reading read={detailRead}>
            {(detail) => {
              const primaryReading =
                detail.readings.find((r) => r.value !== null) ?? detail.readings[0] ?? null;
              return primaryReading !== null && primaryReading.value !== null ? (
                <Col gap={2}>
                  <Text size="figure" face="title" weight={600}>
                    {format.number(primaryReading.value)}
                  </Text>
                  <SourceMark
                    from={primaryReading.readings.map((r) => ({ source: r.source, through: r.last_day }))}
                    note={primaryReading.name}
                  />
                </Col>
              ) : (
                <MissingNumber
                  gone={{ gap: 'not_connected', why: primaryReading?.why ?? undefined, connection: true }}
                />
              );
            }}
          </Reading>
        </Col>

        <Row gap={16} wrap>
          <Col gap={2} grow>
            <Text size="tiny" tone="faint">
              {t('products.card.ai_answers')}
            </Text>
            <Reading read={shareRead}>
              {(data) => {
                const value = data.items[0]?.value ?? null;
                return (
                  <Text weight={600}>
                    {value !== null ? format.percent(value) : t('products.card.not_connected')}
                  </Text>
                );
              }}
            </Reading>
          </Col>
          <Col gap={2} grow>
            <Text size="tiny" tone="faint">
              {t('products.card.search_clicks')}
            </Text>
            <Reading read={clicksRead}>
              {(data) => {
                const value = data.items[0]?.value ?? null;
                return (
                  <Text weight={600}>
                    {value !== null ? format.number(value) : t('products.card.not_connected')}
                  </Text>
                );
              }}
            </Reading>
          </Col>
        </Row>

        <Col gap={4}>
          <Text size="tiny" face="mono" tone="faint">
            {campaignsAll
              ? t('products.card.plan_title', { campaigns: campaigns.items.length })
              : t('products.card.plan_heading')}
          </Text>
          <Reading read={planRead}>
            {(plan) => (
              <Text size="small" tone="dim">
                {plan.plan !== null
                  ? t('products.card.plan_counts', {
                      done: plan.counts.by_state.done ?? 0,
                      running: plan.counts.by_state.running ?? 0,
                      disputed: plan.counts.by_state.disputed ?? 0,
                    })
                  : t('products.card.plan_none')}
              </Text>
            )}
          </Reading>
        </Col>

        <Reading read={runwayRead}>
          {(runway) => <RunsAloneUntil data={runway} product={product.id} />}
        </Reading>

        <Col gap={4} anchor={`product-${product.key}-tasks`} label={weekLabel}>
          <Reading read={queueRead}>
            {(queue) => (
              <>
                <Text size="tiny" face="mono" tone="faint">
                  {t('products.card.week_title', {
                    total: queue.week.tasks,
                    faster: queue.week.faster_with_you,
                  })}
                </Text>
                {queue.week.by_itself > 0 ? (
                  <Text size="tiny" tone="sea">
                    {t('products.card.week_auto', { count: queue.week.by_itself })}
                  </Text>
                ) : null}
                {queue.week.first.length === 0 ? (
                  <Text size="small" tone="faint">
                    {t('products.card.week_none')}
                  </Text>
                ) : (
                  <List label={product.name}>
                    {queue.week.first.slice(0, 3).map((task, index, list) => {
                      const taskWay = taskTarget(go, product.key, task);
                      return (
                        <ListRow
                          key={task.id}
                          last={index === list.length - 1}
                          lead={<Dot state={task.state === 'needs_person' ? 'magenta' : 'sea'} />}
                          title={task.title}
                          trail={task.route !== null ? <RouteMark route={task.route} /> : undefined}
                          {...(taskWay.href !== undefined ? { href: taskWay.href } : {})}
                        />
                      );
                    })}
                  </List>
                )}
              </>
            )}
          </Reading>
        </Col>

        {supervisor !== null ? (
          <Row gap={8} align="center">
            <AgentBadge
              name={supervisor.name}
              short={product.name.slice(0, 2)}
              size="small"
              live={supervisor.state === 'working'}
              beside
            />
            <Col gap={0} grow>
              <Text size="small" weight={600}>
                {supervisor.name}
              </Text>
              <Text size="tiny" tone="dim">
                {lastRunText ??
                  t(
                    supervisor.state === 'working'
                      ? 'products.card.supervisor_working'
                      : supervisor.state === 'paused'
                        ? 'products.card.supervisor_paused'
                        : 'products.card.supervisor_idle',
                  )}
              </Text>
            </Col>
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}
