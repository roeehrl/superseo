/** AI answers for one product: `/p/:product/answers`. Chapter 18a section 10.2. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Display,
  Empty,
  Grow,
  Note,
  PageHead,
  Progress,
  Row,
  Segments,
  Stack,
  Text,
} from '@superseo/ui';
import { Chart, type Mark, Sounding } from '@superseo/ui/charts';
import { AnswersLists } from './parts/lists.tsx';
import { ScheduleAndRounds } from './parts/schedule.tsx';
import { OfProduct, toMillis, useTold } from './parts/shared.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductAIAnswers');

const windowOptions = ['28d', 'prev', '6w'] as const;
const windowWords = {
  '28d': 'productAIAnswers.window.28d',
  prev: 'productAIAnswers.window.prev',
  '6w': 'productAIAnswers.window.6w',
} as const;

function AnswersView({ product }: { product: Product }) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();

  const window = params.window;
  const engine = params.engine;

  const allShares = useRead(
    'sample.share',
    { product_id: product.id, window: window as '28d', by: 'engine' },
    { events: ['round.*'] },
  );
  const shares = useRead(
    'sample.share',
    {
      product_id: product.id,
      window: window as '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      by: 'engine',
    },
    { events: ['round.*'] },
  );
  const sixWindows = useRead(
    'sample.share',
    {
      product_id: product.id,
      window: '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      by: 'window',
    },
    { events: ['round.*'] },
  );
  const estimate = useRead('sample.estimate', { product_id: product.id }, { events: ['round.*'] });
  const setInfo = useRead(
    'sample.set_get',
    { product_id: product.id },
    { events: ['round.*', 'decision.*'] },
  );
  const schedule = useRead('sample.schedule_get', { product_id: product.id }, { events: ['round.*'] });
  const rounds = useReadPages(
    'sample.round_list',
    { product_id: product.id, limit: 12 },
    { events: ['round.*'] },
  );
  const runSample = useAct('sample.run', {
    refresh: ['sample.round_list', 'sample.share', 'sample.estimate'],
    onDone: () => tell(t('productAIAnswers.sample_started')),
  });

  const headline =
    shares.state === 'ready'
      ? (shares.data.items.find((item) => item.engine === null) ?? shares.data.items[0])
      : undefined;
  const hasClosedRound = rounds.state === 'ready' && rounds.items.some((r) => r.state === 'closed');
  const nextRoundAt = schedule.state === 'ready' ? schedule.data.next_round.opens_at : null;
  const isFirstReading =
    rounds.state === 'ready' && !hasClosedRound && nextRoundAt !== null && headline?.value == null;
  const title =
    headline !== undefined && headline.value !== null
      ? t('productAIAnswers.title.share', {
          product: product.name,
          share: format.percent(headline.value),
        })
      : isFirstReading && nextRoundAt !== null
        ? t('productAIAnswers.title.first_reading', { date: format.day(nextRoundAt) })
        : t('productAIAnswers.title.default', { product: product.name });

  const estCost = estimate.state === 'ready' ? estimate.data.cost_micros : undefined;
  const sampleLabel =
    estCost !== undefined
      ? t('productAIAnswers.sample_now_cost', { cost: format.money(estCost) })
      : t('productAIAnswers.sample_now');

  const currentVersion = setInfo.state === 'ready' ? setInfo.data.current?.version : undefined;
  const openRound = rounds.items.find((r) => r.state === 'open');
  const latestRound = rounds.items[0];
  const engineOptions =
    allShares.state === 'ready'
      ? allShares.data.items
          .filter((item) => item.engine !== null)
          .map((item) => ({ value: item.engine ?? '', label: item.engine_name ?? item.engine ?? '' }))
      : [];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('productAIAnswers.eyebrow', { product: product.name })}
        title={title}
        sub={t('productAIAnswers.sub')}
        actions={
          <>
            <Button
              label={
                currentVersion !== undefined
                  ? t('productAIAnswers.prompt_set', { version: currentVersion })
                  : t('productAIAnswers.prompt_set_none')
              }
              icon="list"
              href={go.to('AnswerPrompt', { product: product.key })}
              anchor="open-prompt-set"
            />
            <ActButton
              act={runSample}
              input={{ product_id: product.id }}
              label={sampleLabel}
              icon="refresh"
              kind="ink"
              anchor="sample-now"
              elsewhere
            />
          </>
        }
      />
      <ActAnswer act={runSample} label={t('productAIAnswers.sample_now')} />
      {told}

      <Row wrap gap={12}>
        <Segments
          label={t('productAIAnswers.window')}
          value={window}
          onChange={(next) => setParams({ window: next })}
          options={windowOptions.map((value) => ({ value, label: t(windowWords[value]) }))}
          anchor="window"
        />
        {engineOptions.length > 0 ? (
          <Segments
            label={t('productAIAnswers.engine')}
            value={engine ?? 'all'}
            onChange={(next) => setParams({ engine: next === 'all' ? null : next })}
            options={[{ value: 'all', label: t('productAIAnswers.all_engines') }, ...engineOptions]}
            anchor="engine"
          />
        ) : null}
        <Grow />
        <Button
          label={t('productAIAnswers.open_sources')}
          size="small"
          kind="ghost"
          href={go.to('AnswerSources', { product: product.key })}
        />
        <Button
          label={t('productAIAnswers.open_readiness')}
          size="small"
          kind="ghost"
          href={go.to('AgentReadiness', { product: product.key })}
        />
        <Button
          label={t('productAIAnswers.open_chats')}
          size="small"
          kind="ghost"
          href={go.to('Chats', {})}
        />
      </Row>

      {openRound !== undefined ? (
        <Note
          state="sea"
          title={t('productAIAnswers.share.open_round', {
            read: format.number(openRound.read),
            planned: format.number(openRound.planned),
          })}
        />
      ) : null}
      {latestRound?.state === 'skipped' ? (
        <Note
          state="watch"
          title={t('productAIAnswers.share.skipped', { reason: latestRound.state_reason ?? '' })}
        />
      ) : null}
      {latestRound?.state === 'stopped' ? (
        <Note
          state="foul"
          title={t('productAIAnswers.share.stopped', { reason: latestRound.state_reason ?? '' })}
        />
      ) : null}

      <Card level={2} title={t('productAIAnswers.share.title')}>
        <Reading read={shares}>
          {(data) => {
            if (data.items.length === 0) {
              return (
                <Empty icon="sounding">
                  {isFirstReading && nextRoundAt !== null
                    ? t('productAIAnswers.share.first_reading', { date: format.day(nextRoundAt) })
                    : t('productAIAnswers.share.empty')}
                </Empty>
              );
            }
            const pooled = data.items.find((item) => item.engine === null) ?? data.items[0];
            const pooledShare =
              pooled === undefined
                ? null
                : pooled.value !== null
                  ? pooled.value
                  : pooled.base > 0
                    ? pooled.count / pooled.base
                    : null;
            const hasAiOverviews =
              allShares.state === 'ready' &&
              allShares.data.items.some(
                (item) =>
                  item.engine === 'ai_overviews' ||
                  item.engine === 'google_ai_overviews' ||
                  (item.engine_name ?? '').toLowerCase().includes('overview'),
              );
            const rawSource = data.items[0]?.source;
            const sourceLabel =
              rawSource === undefined || rawSource === 'sampled_answers'
                ? t('productAIAnswers.source_sampled')
                : rawSource;
            return (
              <Stack gap={16}>
                {pooled === undefined || pooledShare === null ? null : (
                  <Row wrap gap={16} align="end">
                    <Display>{format.percent(pooledShare)}</Display>
                    <Stack gap={4}>
                      <Text size="small" tone="dim">
                        {t('productAIAnswers.share.headline_sub', {
                          count: pooled.count,
                          base: format.number(pooled.base),
                        })}
                      </Text>
                      <Progress
                        label={t('productAIAnswers.share.title')}
                        share={Math.max(0, Math.min(1, pooledShare))}
                        value={format.percent(pooledShare)}
                        state={pooled.value === null ? 'plain' : 'sea'}
                      />
                    </Stack>
                  </Row>
                )}
                {data.items.map((item) => {
                  const key = item.engine ?? 'pooled';
                  const isThin = item.state === 'thin' || item.value === null;
                  const ratio = item.base > 0 ? Math.max(0, Math.min(1, item.count / item.base)) : 0;
                  return (
                    <Stack key={key} gap={6}>
                      <Row wrap gap={8} align="center">
                        <Text weight={600}>{item.engine_name ?? item.name}</Text>
                        {item.interface === 'api' ? (
                          <Chip state="plain">{t('productAIAnswers.share.api_note')}</Chip>
                        ) : item.engine === null ? (
                          <Chip state="sea">{t('productAIAnswers.share.pooled_note')}</Chip>
                        ) : null}
                      </Row>
                      {isThin ? (
                        <Stack gap={4}>
                          <Progress
                            label={t('productAIAnswers.share.label', {
                              engine: item.engine_name ?? item.name,
                              count: item.count,
                              base: format.number(item.base),
                            })}
                            share={ratio}
                            value={item.base > 0 ? format.percent(ratio) : '—'}
                            state="plain"
                          />
                          <Text size="small" tone="dim">
                            {t('productAIAnswers.share.thin_detail', {
                              count: item.count,
                              base: format.number(item.base),
                            })}
                          </Text>
                        </Stack>
                      ) : (
                        <Sounding
                          value={item.value ?? 0}
                          low={item.low ?? undefined}
                          high={item.high ?? undefined}
                          says={format.percent(item.value ?? 0)}
                          range={
                            item.low !== null && item.high !== null
                              ? `${format.percent(item.low)}–${format.percent(item.high)}`
                              : undefined
                          }
                          label={t('productAIAnswers.share.label', {
                            engine: item.engine_name ?? item.name,
                            count: item.count,
                            base: format.number(item.base),
                          })}
                          anchor={`share-${key}`}
                        />
                      )}
                    </Stack>
                  );
                })}
                {hasAiOverviews || engine !== null ? null : (
                  <Stack gap={4}>
                    <Row wrap gap={8} align="center">
                      <Text weight={600}>{t('productAIAnswers.share.ai_overviews')}</Text>
                      <Chip state="plain">{t('productAIAnswers.share.ai_overviews_note')}</Chip>
                    </Row>
                  </Stack>
                )}
                <SourceMark
                  from={[
                    {
                      source: sourceLabel,
                      through: data.items[0]?.last_day ?? null,
                    },
                  ]}
                  lineage={{ product: product.key, window }}
                />
              </Stack>
            );
          }}
        </Reading>
      </Card>

      <Card level={2} title={t('productAIAnswers.windows.title')} anchor="windows">
        <Reading read={sixWindows}>
          {(data) => {
            const ordered = [...data.items].filter((item) => item.window.to !== null).reverse();
            const points = ordered.map((item) => ({
              x: toMillis(item.window.to ?? ''),
              y: item.value,
              low: item.low ?? undefined,
              high: item.high ?? undefined,
            }));
            const marks: Mark[] = ordered.flatMap((item, idx) => {
              const prev = idx > 0 ? ordered[idx - 1] : undefined;
              const prevVersions = prev?.set_versions.join(',') ?? '';
              const curVersions = item.set_versions.join(',');
              const changed =
                item.set_versions.length > 1 || (prev !== undefined && prevVersions !== curVersions);
              if (!changed || item.window.to === null) return [];
              return [
                {
                  id: `set-change-${item.window.to}`,
                  at: toMillis(item.window.to),
                  label: t('productAIAnswers.windows.set_changed'),
                },
              ];
            });
            return (
              <Chart
                label={t('productAIAnswers.windows.label')}
                series={[
                  {
                    id: 'share',
                    label: product.name,
                    kind: 'line',
                    tone: 'ours',
                    values: points,
                  },
                ]}
                x={{ format: (ms) => format.day(new Date(ms)) }}
                y={{ format: (v) => format.percent(v), max: 1 }}
                marks={marks}
                words={{
                  at: t('productAIAnswers.windows.window'),
                  gap: t('productAIAnswers.windows.gap'),
                  noted: t('productAIAnswers.windows.set_changed'),
                }}
                none={{
                  says: t('productAIAnswers.windows.none_says'),
                  why: t('productAIAnswers.windows.none_why'),
                }}
                survey={{
                  from: [{ source: t('productAIAnswers.source_sampled') }],
                  href: go.to('NumberLineage', { product: product.key, window }),
                }}
              />
            );
          }}
        </Reading>
      </Card>

      <AnswersLists
        productId={product.id}
        productKey={product.key}
        window={window}
        engine={engine}
        onDone={tell}
      />

      <ScheduleAndRounds
        productId={product.id}
        productKey={product.key}
        schedule={schedule}
        setInfo={setInfo}
        rounds={rounds}
        onDone={tell}
      />
    </Stack>
  );
}

function ProductAIAnswers() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductAIAnswers')}
      gone={{
        says: t('productAIAnswers.gone', { product }),
        action: t('productAIAnswers.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <AnswersView key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductAIAnswers', {
  Component: ProductAIAnswers,
  title: (t) => t('screen.ProductAIAnswers'),
});
