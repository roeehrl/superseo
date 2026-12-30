/** One product card for Products (18a §7.7). */
import { designPhrases } from '@superseo/i18n';
import { ActButton, Reading } from '@superseo/screens/answer';
import { type Act, type Read, useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  dayIn,
  MissingNumber,
  midnightOf,
  plusDays,
  RouteMark,
  SourceMark,
  startOfDay,
  useRecordAddress,
} from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  AgentBadge,
  Button,
  Card,
  Chip,
  Col,
  Dot,
  HBar,
  Link,
  List,
  ListRow,
  Note,
  ProductMark,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { dayMs, Horizon, isNear, Sounding, Spark } from '@superseo/ui/charts';
import { productColor } from '@superseo/ui/tokens';
import { useEffect } from 'react';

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

export interface ProductCardSummary {
  readonly surfaces: readonly string[];
  readonly primaryName: string | null;
  readonly primaryValue: number | null;
  readonly clicks: number | null;
}

const stopWhyKey = {
  standing_approval_ends: 'products.runway.why.standing_approval_ends',
  approvals_run_out: 'products.runway.why.approvals_run_out',
  budget_runs_out: 'products.runway.why.budget_runs_out',
  sign_in_lapses: 'products.runway.why.sign_in_lapses',
  decision_waits: 'products.runway.why.decision_waits',
  standing_approval_paused: 'products.runway.why.standing_approval_paused',
  mailbox_paused: 'products.runway.why.mailbox_paused',
  outbound_paused: 'products.runway.why.outbound_paused',
  product_paused: 'products.runway.why.product_paused',
  sequence_paused: 'products.runway.why.sequence_paused',
  waits_for_yes: 'products.runway.why.waits_for_yes',
  handoff_waits: 'products.runway.why.handoff_waits',
  connection_lost: 'products.runway.why.connection_lost',
  connection_paused: 'products.runway.why.connection_paused',
  sign_in_lost: 'products.runway.why.sign_in_lost',
  account_paused: 'products.runway.why.account_paused',
  place_paused: 'products.runway.why.place_paused',
  place_unverified: 'products.runway.why.place_unverified',
  budget_spent: 'products.runway.why.budget_spent',
} as const;

function ProductHorizon({ data, productId }: { data: RunwayData; productId: string }) {
  const { clock } = useEngine();
  const { t, format, locale } = useWords();
  const addressOf = useRecordAddress();
  const one = data.products.find((row) => row.product_id === productId) ?? null;
  if (one === null) return null;
  const { runsAloneUntil, firstStop } = designPhrases(locale);
  const now = clock.now().getTime();
  const today = startOfDay(now, data.time_zone);
  const stopped = one.streams.filter((stream) => stream.stopped);
  const end =
    Math.max(
      today + 7 * dayMs,
      ...(one.runs_alone_until === null ? [] : [new Date(one.runs_alone_until).getTime()]),
    ) + dayMs;
  const totalDays = Math.max(7, Math.round((end - today) / dayMs));
  const stepDays = totalDays <= 14 ? 7 : Math.max(14, Math.ceil(totalDays / 2 / 7) * 7);
  const startDay = dayIn(now, data.time_zone);
  const captions = [0, stepDays, totalDays]
    .filter((offset, idx, arr) => offset <= totalDays && arr.indexOf(offset) === idx)
    .map((offset) => {
      const day = plusDays(startDay, offset);
      return { at: midnightOf(day, data.time_zone), label: format.day(day) };
    });

  const moveHref = (move: NonNullable<typeof one.first_stop>['move']) =>
    move.record === null ? null : addressOf(move.record.kind, move.record.id);

  return (
    <Stack gap={12}>
      {one.runs_alone_until === null ? (
        <Note
          title={t(stopped.length > 0 ? 'products.runway.nothing' : 'products.runway.no_end')}
          anchor={`runs-alone-${one.product_id}`}
        />
      ) : (
        <Horizon
          title={t('products.runway.title')}
          date={format.day(one.runs_alone_until)}
          urgent={
            one.first_stop !== null
              ? isNear(new Date(one.first_stop.at).getTime(), now)
              : isNear(new Date(one.runs_alone_until).getTime(), now)
          }
          line={{
            id: one.product_id,
            label: [
              runsAloneUntil(format.day(one.runs_alone_until)),
              ...(one.first_stop === null ? [] : [firstStop(format.day(one.first_stop.at))]),
            ].join('. '),
            until: { at: new Date(one.runs_alone_until).getTime() },
          }}
          now={today}
          end={end}
          captions={captions}
          anchor={`runs-alone-${one.product_id}`}
          stop={
            one.first_stop === null
              ? undefined
              : `${firstStop(format.day(one.first_stop.at))} · ${one.first_stop.name}`
          }
        >
          {one.first_stop === null ? null : (
            <Col gap={4}>
              <Text
                size="small"
                tone={isNear(new Date(one.first_stop.at).getTime(), now) ? 'magenta' : 'dim'}
              >
                {t(stopWhyKey[one.first_stop.why])}
              </Text>
              {(() => {
                const href = moveHref(one.first_stop.move);
                return href !== null ? (
                  <Link size="small" href={href}>
                    {one.first_stop.move.words}
                  </Link>
                ) : (
                  <Text size="small">{one.first_stop.move.words}</Text>
                );
              })()}
            </Col>
          )}
        </Horizon>
      )}
      {stopped.length === 0 ? null : (
        <Stack gap={6}>
          <Text size="tiny" face="mono" tone="foul">
            {t('products.runway.stopped')}
          </Text>
          {stopped.map((stream) => {
            const href = stream.move === null ? null : moveHref(stream.move);
            return (
              <Note
                key={`${one.product_id}-${stream.key}`}
                state="foul"
                title={stream.name}
                anchor={`stream-${stream.key}`}
              >
                <Stack gap={4}>
                  {stream.why === null && stream.waits_for === null ? null : (
                    <Text size="small" tone="dim">
                      {[
                        ...(stream.why === null ? [] : [t(stopWhyKey[stream.why])]),
                        ...(stream.waits_for === null
                          ? []
                          : [t('products.runway.waits_for', { who: stream.waits_for })]),
                      ].join(' ')}
                    </Text>
                  )}
                  {stream.move === null ? null : href !== null ? (
                    <Link size="small" href={href}>
                      {stream.move.words}
                    </Link>
                  ) : (
                    <Text size="small">{stream.move.words}</Text>
                  )}
                </Stack>
              </Note>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}

export function ProductCard({
  product,
  runwayRead,
  supervisor,
  archive,
  restore,
  remove,
  onSummary,
}: {
  product: Product;
  runwayRead: Read<RunwayData>;
  supervisor: AgentRow | null;
  archive: Act<DataOf<'main', 'product.archive'>, { product_id: string }>;
  restore: Act<DataOf<'main', 'product.restore'>, { product_id: string }>;
  remove: Act<DataOf<'main', 'product.delete'>, { product_id: string }>;
  onSummary?: (productId: string, summary: ProductCardSummary) => void;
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
    { metrics: ['search.clicks'], product_id: product.id, window: '28d', series: 'day' },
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
    { product_id: product.id, states: ['active'], limit: 20 },
    { events: ['campaign.*'] },
  );
  const campaignsAll = useEveryPage(campaigns);
  const queueRead = useRead('queue.get', { product_id: product.id }, { events: ['task.*', 'approval.*'] });

  const ask = useAct('chat.thread_open', {
    onDone: (data) => go('Chats', { thread: data.thread_id }),
  });

  const detailData = detailRead.state === 'ready' ? detailRead.data : null;
  const clicksItem = clicksRead.state === 'ready' ? (clicksRead.data.items[0] ?? null) : null;
  const primaryReading =
    detailData !== null
      ? (detailData.readings.find((r) => r.value !== null) ?? detailData.readings[0] ?? null)
      : null;
  const surfacesKey = detailData !== null ? detailData.surfaces.join(',') : '';
  const primaryName = primaryReading?.name ?? null;
  const primaryValue = primaryReading?.value ?? null;
  const clicksValue = clicksItem?.value ?? null;

  useEffect(() => {
    if (onSummary === undefined || (detailData === null && clicksItem === null)) return;
    onSummary(product.id, {
      surfaces: surfacesKey === '' ? [] : surfacesKey.split(','),
      primaryName,
      primaryValue,
      clicks: clicksValue,
    });
  }, [onSummary, product.id, surfacesKey, primaryName, primaryValue, clicksValue, detailData, clicksItem]);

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

  const rawLastRunWhat = supervisor?.last_run?.what ?? null;
  const resolvedLastRunWhat =
    rawLastRunWhat !== null && /^Learns the product from 0 sources?$/i.test(rawLastRunWhat.trim())
      ? detailData !== null && detailData.sources > 0
        ? t('products.card.supervisor_learns_sources', { count: detailData.sources })
        : t('products.card.supervisor_learns')
      : rawLastRunWhat;

  const lastRunText =
    supervisor?.last_run != null && resolvedLastRunWhat !== null
      ? supervisor.last_run.finished_at !== null
        ? t('products.card.supervisor_last_run', {
            what: resolvedLastRunWhat,
            at: format.dateTime(supervisor.last_run.finished_at),
          })
        : resolvedLastRunWhat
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
              const reading = detail.readings.find((r) => r.value !== null) ?? detail.readings[0] ?? null;
              const clickSeries = clicksItem?.series ?? null;
              const besideMax = Math.max(
                reading?.value ?? 0,
                ...(reading?.beside ?? []).map((b) => b.value ?? 0),
                1,
              );
              return reading !== null && reading.value !== null ? (
                <Col gap={6}>
                  <Row gap={12} align="end" justify="spread" wrap>
                    <Row gap={8} align="end">
                      <Text size="figure" face="title" weight={600}>
                        {format.number(reading.value)}
                      </Text>
                      <Text size="small" tone="dim">
                        {reading.name}
                      </Text>
                    </Row>
                    {clickSeries !== null && clickSeries.length > 1 ? (
                      <Spark values={clickSeries.map((pt) => pt.value)} tone="ours" width={96} height={24} />
                    ) : null}
                  </Row>
                  {reading.beside.length > 0 ? (
                    <Stack gap={4}>
                      {reading.beside.slice(0, 2).map((item) => (
                        <HBar
                          key={item.metric}
                          label={item.name}
                          share={(item.value ?? 0) / besideMax}
                          value={item.value !== null ? format.number(item.value) : '—'}
                          state="sea"
                        />
                      ))}
                    </Stack>
                  ) : null}
                  <SourceMark
                    from={reading.readings.map((r) => ({ source: r.source, through: r.last_day }))}
                    note={reading.name}
                    lineage={
                      reading.readings[0] !== undefined
                        ? { metric: reading.readings[0].metric, product: product.key, window: '28d' }
                        : undefined
                    }
                  />
                </Col>
              ) : reading?.readings[0]?.state === 'withheld' ? (
                <MissingNumber gone={{ under: 5 }} />
              ) : reading?.readings[0]?.state === 'not_connected' ||
                reading?.readings[0]?.state === 'turned_off' ? (
                <MissingNumber
                  gone={{ gap: 'not_connected', why: reading?.why ?? undefined, connection: true }}
                />
              ) : reading?.readings[0]?.state === 'under_floor' ? (
                <MissingNumber gone={{ gap: 'not_reported', why: reading?.why ?? undefined }} />
              ) : (
                <MissingNumber gone={{ gap: 'not_in_yet', why: reading?.why ?? undefined }} />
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
                const row =
                  data.items.find((i) => i.engine === null && i.metric === 'answers.named') ??
                  data.items.find((i) => i.metric === 'answers.named') ??
                  data.items[0] ??
                  null;
                const value = row?.value ?? null;
                if (row !== null && value !== null) {
                  const rangeText =
                    row.low !== null && row.high !== null
                      ? t('products.card.ai_range', {
                          low: format.number(Math.round(row.low * 100)),
                          high: format.number(Math.round(row.high * 100)),
                        })
                      : undefined;
                  const label =
                    row.low !== null && row.high !== null
                      ? t('products.card.ai_label_range', {
                          share: format.percent(value),
                          base: format.number(row.base),
                          low: format.number(Math.round(row.low * 100)),
                          high: format.number(Math.round(row.high * 100)),
                        })
                      : t('products.card.ai_label', {
                          share: format.percent(value),
                          base: format.number(row.base),
                        });
                  return (
                    <Stack gap={4}>
                      <Sounding
                        value={value}
                        low={row.low ?? undefined}
                        high={row.high ?? undefined}
                        says={format.percent(value)}
                        range={rangeText}
                        label={label}
                      />
                      <SourceMark
                        from={[
                          {
                            source: row.engine_name ?? t('products.card.ai_answers'),
                            through: row.window.to,
                          },
                        ]}
                        note={t('products.card.ai_ratio', {
                          count: row.count,
                          base: format.number(row.base),
                        })}
                        lineage={{ metric: row.metric, product: product.key, window: '28d' }}
                      />
                    </Stack>
                  );
                }
                if (row !== null && row.base > 0) {
                  return (
                    <Stack gap={4}>
                      <Text weight={600}>
                        {t('products.card.ai_ratio', {
                          count: row.count,
                          base: format.number(row.base),
                        })}
                      </Text>
                      <SourceMark
                        from={[
                          {
                            source: row.engine_name ?? t('products.card.ai_answers'),
                            through: row.window.to,
                          },
                        ]}
                        lineage={{ metric: row.metric, product: product.key, window: '28d' }}
                      />
                    </Stack>
                  );
                }
                return (
                  <MissingNumber
                    gone={{
                      gap: row === null || row.state === 'no_answers' ? 'not_in_yet' : 'not_reported',
                    }}
                  />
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
                const item = data.items[0] ?? null;
                const value = item?.value ?? null;
                return (
                  <Row gap={8} align="center" wrap>
                    {value !== null ? (
                      <Text weight={600}>{format.number(value)}</Text>
                    ) : item?.state === 'withheld' ? (
                      <MissingNumber gone={{ under: 5 }} />
                    ) : item?.state === 'under_floor' ? (
                      <MissingNumber
                        gone={{
                          gap: 'not_reported',
                          ...(item.state_text === null ? {} : { why: item.state_text }),
                        }}
                      />
                    ) : item === null || item.state === 'not_connected' || item.state === 'turned_off' ? (
                      <MissingNumber
                        gone={{
                          gap: 'not_connected',
                          ...(item?.state_text == null ? {} : { why: item.state_text }),
                          connection: true,
                        }}
                      />
                    ) : (
                      <MissingNumber
                        gone={{
                          gap: 'not_in_yet',
                          ...(item.state_text === null ? {} : { why: item.state_text }),
                        }}
                      />
                    )}
                    {item?.series !== null && item?.series !== undefined && item.series.length > 1 ? (
                      <Spark values={item.series.map((pt) => pt.value)} tone="ours" width={56} height={18} />
                    ) : null}
                  </Row>
                );
              }}
            </Reading>
          </Col>
        </Row>

        <Col gap={4}>
          <Text size="tiny" face="mono" tone="faint">
            {campaignsAll
              ? planRead.state === 'ready' && planRead.data.plan !== null
                ? t('products.card.plan_title_week', {
                    week: format.day(planRead.data.plan.made.at),
                    campaigns: campaigns.items.length,
                  })
                : t('products.card.plan_title', { campaigns: campaigns.items.length })
              : t('products.card.plan_heading')}
          </Text>
          <Reading read={planRead}>
            {(plan) => {
              const gated = plan.items.filter((item) => item.gate_state !== 'open').length;
              return (
                <Text size="small" tone="dim">
                  {plan.plan !== null
                    ? t('products.card.plan_counts', {
                        done: plan.counts.by_state.done ?? 0,
                        running: plan.counts.by_state.running ?? 0,
                        gated,
                      })
                    : t('products.card.plan_none')}
                </Text>
              );
            }}
          </Reading>
        </Col>

        <Reading read={runwayRead}>
          {(runway) => <ProductHorizon data={runway} productId={product.id} />}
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
