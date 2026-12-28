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

const normalizeEngine = (raw: string | null): string | null =>
  raw === 'google_ai_overviews' ? 'ai_overviews' : raw;

const canShowSharePercent = (item: {
  readonly value: number | null;
  readonly state: string;
  readonly needs: number;
  readonly base: number;
}): boolean =>
  item.value !== null &&
  item.state !== 'thin' &&
  item.state !== 'few_needs' &&
  item.needs >= 10 &&
  item.base >= 100;

function AnswersView({ product }: { product: Product }) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();

  const window = params.window;
  const engine = normalizeEngine(params.engine);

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
  const annotations = useRead(
    'metric.annotation_list',
    { product_id: product.id, kinds: ['engine_release'], limit: 50 },
    { events: ['round.*', 'product.*'] },
  );
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('productAIAnswers.archived.about') : undefined;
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
    headline !== undefined && canShowSharePercent(headline) && headline.value !== null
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
          .map((item) => {
            const value = normalizeEngine(item.engine) ?? '';
            return { value, label: item.engine_name ?? value };
          })
          .filter((opt, idx, arr) => arr.findIndex((o) => o.value === opt.value) === idx)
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
              disabled={isArchived}
              reason={archivedReason}
              anchor="sample-now"
              elsewhere
            />
          </>
        }
      />
      {isArchived ? (
        <Note state="watch" title={t('productAIAnswers.archived.title')} anchor="archived-readonly">
          {t('productAIAnswers.archived.about')}
        </Note>
      ) : null}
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
            const pooledHasPercent = pooled !== undefined && canShowSharePercent(pooled);
            const pooledCountText =
              pooled !== undefined
                ? t('productAIAnswers.share.count_of_base', {
                    count: pooled.count,
                    base: format.number(pooled.base),
                  })
                : '';
            const pooledBarShare =
              pooled === undefined
                ? 0
                : pooled.value !== null
                  ? pooled.value
                  : pooled.base > 0
                    ? pooled.count / pooled.base
                    : 0;
            const hasAiOverviews =
              allShares.state === 'ready' &&
              allShares.data.items.some(
                (item) =>
                  normalizeEngine(item.engine) === 'ai_overviews' ||
                  (item.engine_name ?? '').toLowerCase().includes('overview'),
              );
            const rawSource = data.items[0]?.source;
            const sourceLabel =
              rawSource === undefined || rawSource === 'sampled_answers'
                ? t('productAIAnswers.source_sampled')
                : rawSource;
            return (
              <Stack gap={16}>
                {pooled === undefined || pooled.base === 0 ? null : (
                  <Row wrap gap={16} align="end">
                    <Display>
                      {pooledHasPercent && pooled.value !== null
                        ? format.percent(pooled.value)
                        : pooledCountText}
                    </Display>
                    <Stack gap={4}>
                      <Text size="small" tone="dim">
                        {t('productAIAnswers.share.headline_sub', {
                          count: pooled.count,
                          base: format.number(pooled.base),
                        })}
                      </Text>
                      <Progress
                        label={t('productAIAnswers.share.title')}
                        share={Math.max(0, Math.min(1, pooledBarShare))}
                        value={
                          pooledHasPercent && pooled.value !== null
                            ? format.percent(pooled.value)
                            : pooledCountText
                        }
                        state={pooledHasPercent ? 'sea' : 'plain'}
                      />
                    </Stack>
                  </Row>
                )}
                {data.items.map((item) => {
                  const key = normalizeEngine(item.engine) ?? 'pooled';
                  const showPercent = canShowSharePercent(item);
                  const ratio = item.base > 0 ? Math.max(0, Math.min(1, item.count / item.base)) : 0;
                  const countText = t('productAIAnswers.share.count_of_base', {
                    count: item.count,
                    base: format.number(item.base),
                  });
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
                      {!showPercent ? (
                        <Stack gap={4} anchor={`share-${key}`}>
                          <Progress
                            label={t('productAIAnswers.share.label', {
                              engine: item.engine_name ?? item.name,
                              count: item.count,
                              base: format.number(item.base),
                            })}
                            share={ratio}
                            value={item.base > 0 ? countText : '—'}
                            state="plain"
                          />
                          <Text size="small" tone="dim">
                            {item.state === 'few_needs' || item.needs < 10
                              ? t('productAIAnswers.share.few_needs_detail', {
                                  count: item.count,
                                  base: format.number(item.base),
                                })
                              : item.base < 100 && item.state !== 'thin'
                                ? t('productAIAnswers.share.small_base_detail', {
                                    count: item.count,
                                    base: format.number(item.base),
                                  })
                                : t('productAIAnswers.share.thin_detail', {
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
            const setMarks: Mark[] = ordered.flatMap((item, idx) => {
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
            const earliest = ordered[0]?.window.from ?? ordered[0]?.window.to ?? null;
            const latest = ordered.at(-1)?.window.to ?? null;
            const minMs = earliest !== null ? toMillis(earliest) : Number.NEGATIVE_INFINITY;
            const maxMs = latest !== null ? toMillis(latest) : Number.POSITIVE_INFINITY;
            const releaseMarks: Mark[] =
              annotations.state === 'ready' && ordered.length > 0
                ? annotations.data.items.flatMap((ann) => {
                    if (ann.kind !== 'engine_release') return [];
                    const at = toMillis(ann.starts_on);
                    if (at < minMs || at > maxMs) return [];
                    return [
                      {
                        id: `engine-release-${ann.id}`,
                        at,
                        label: ann.note || t('productAIAnswers.windows.engine_release'),
                        tone: 'ink' as const,
                      },
                    ];
                  })
                : [];
            const marks: Mark[] = [...setMarks, ...releaseMarks];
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
        isArchived={isArchived}
        onDone={tell}
      />

      <ScheduleAndRounds
        productId={product.id}
        productKey={product.key}
        schedule={schedule}
        setInfo={setInfo}
        rounds={rounds}
        isArchived={isArchived}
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
