/** Numbers of one product: `/p/:product/numbers`. Chapter 18a section 9.6. */
import { gapWord, windowWord, withheldWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Delta,
  Grow,
  type Kpi,
  Kpis,
  Link,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { Chart, Drawing, linearScale, type Shape, Spark, tones } from '@superseo/ui/charts';
import { useState } from 'react';
import { OfProduct } from '../ProductOverview/parts/shared.tsx';
import { AddMarkModal, CollectorsCard, GapsCard, PaidCollectModal } from './parts/aside.tsx';
import { KeywordsCard, LinkStatsCard, StoresCard } from './parts/breakdowns.tsx';
import { askedWindow, funnels, stepLabelKeys } from './parts/helpers.ts';

const { useRead, useReadPages, useParams, useGo, useAct } = screenHooks('ProductNumbers');

const windows = ['28d', 'prev', '6w'] as const;

function isSparseIntegerSeries(values: readonly (number | null)[]): boolean {
  const known = values.filter((value): value is number => value !== null);
  if (known.length < 2) return false;
  const max = Math.max(...known);
  const allIntegers = known.every((value) => Number.isInteger(value) && value >= 0);
  if (!allIntegers) return false;
  const zeroCount = known.filter((value) => value === 0).length;
  return max <= 10 || (max <= 20 && zeroCount / known.length >= 0.35);
}

function MetricSpark({ values, label }: { values: readonly (number | null)[]; label: string }) {
  if (!isSparseIntegerSeries(values)) {
    return <Spark values={values} width={76} height={22} label={label} />;
  }
  const width = 76;
  const height = 22;
  const known = values.filter((value): value is number => value !== null);
  const max = Math.max(1, ...known);
  const step = (width - 2) / Math.max(values.length, 1);
  const barWidth = Math.max(1.6, Math.min(4, step - 1));
  const y = linearScale([0, max], [height - 3, 3]);
  const shapes: Shape[] = [
    {
      kind: 'path',
      steps: [
        ['M', 1, height - 2.5],
        ['L', width - 1, height - 2.5],
      ],
      stroke: 'line2',
      width: 1,
    },
    ...values.flatMap((value, index): Shape[] => {
      if (value === null || value <= 0) return [];
      const barTop = y.at(value);
      const barHeight = Math.max(2, height - 2.5 - barTop);
      return [
        {
          kind: 'rect',
          x: 1 + index * step + (step - barWidth) / 2,
          y: barTop,
          w: barWidth,
          h: barHeight,
          r: 1,
          fill: tones.ours.mark,
        },
      ];
    }),
  ];
  return <Drawing shapes={shapes} width={width} height={height} label={label} />;
}

function OneProductNumbers({ product }: { product: Product }) {
  const { t, format, locale } = useWords();
  const { platform } = useEngine();
  const { width } = useTheme();
  const [{ window }, setParams] = useParams();
  const go = useGo();
  const isArchived = product.state === 'archived';
  const [markOpen, setMarkOpen] = useState(false);
  const [paidOpen, setPaidOpen] = useState(false);
  const [told, setTold] = useState<string | null>(null);

  const type = product.type ?? 'business_platform';
  const steps = funnels[type];
  const allMetrics = [...new Set(steps.flatMap(({ metrics }) => [...metrics]))];
  const apiWindow = askedWindow(window);

  const query = useRead(
    'metric.query',
    {
      product_id: product.id,
      metrics: allMetrics,
      window: apiWindow,
      series: 'day',
      limit: 200,
    },
    { events: ['metric_source.*', 'connection.*', 'run.*', 'placement.*', 'lead.*'] },
  );
  const annotations = useRead(
    'metric.annotation_list',
    { product_id: product.id, limit: 50 },
    { events: ['metric_source.*'] },
  );
  const keywordsRead = useReadPages(
    'store.keyword_list',
    { product_id: product.id, limit: 25 },
    { events: ['run.*'] },
  );
  const linksRead = useReadPages(
    'link.stats',
    { product_id: product.id, window: apiWindow, limit: 25 },
    { events: ['placement.*'], idOf: ({ link }) => link.id },
  );
  const sourcesRead = useReadPages(
    'metric.source_list',
    { product_id: product.id, limit: 50 },
    { events: ['metric_source.*', 'connection.*', 'run.*'] },
  );
  useEveryPage(sourcesRead);
  const runsRead = useRead(
    'metric.runs',
    { product_id: product.id, limit: 20 },
    { events: ['run.*', 'metric_source.*'] },
  );

  const exporter = useAct('metric.export', {
    onDone: (file) => {
      void platform.files.save({
        name: file.name,
        contentType: file.content_type,
        link: file.link,
      });
      setTold(t('productNumbers.exported', { name: file.name }));
    },
  });

  const data = query.state === 'ready' ? query.data : null;
  const isListed = windows.some((one) => one === window);

  const kpiItems: Kpi[] =
    data === null
      ? []
      : steps.map((step, index) => {
          const anchor = `figure-${step.primaryMetric}`;
          const label = t('productNumbers.funnel.step', {
            n: index + 1,
            name: t(stepLabelKeys[step.key]),
          });
          if (step.unmeasured) {
            return {
              key: step.key,
              anchor,
              label,
              value: '',
              gap: gapWord(locale, 'not_reported'),
              source: (
                <Text size="small" tone="dim">
                  {t('productNumbers.funnel.unmeasured')}
                </Text>
              ),
            };
          }
          const matched = data.items.filter(
            (one) => step.metrics.includes(one.metric) && Object.keys(one.dimensions).length === 0,
          );
          const known = matched.filter((one) => one.value !== null);
          const first = matched[0];
          const isAnyRate = matched.some((one) => one.unit === 'share' || one.unit === 'rate');
          if (known.length === 0 || (matched.length > 1 && (isAnyRate || known.length !== matched.length))) {
            return {
              key: step.key,
              anchor,
              label,
              value: '',
              gap:
                first?.state === 'withheld'
                  ? withheldWord(locale, 5)
                  : gapWord(
                      locale,
                      first?.state === 'not_connected'
                        ? 'not_connected'
                        : first === undefined
                          ? 'not_reported'
                          : 'not_in_yet',
                    ),
              source: (
                <Stack gap={4}>
                  {first?.state_text ? (
                    <Text size="small" tone="dim">
                      {first.state_text}
                    </Text>
                  ) : null}
                  {first?.state === 'not_connected' ? (
                    <Link href={go.to('Connections', {})} size="small">
                      {t('productNumbers.funnel.connect')}
                    </Link>
                  ) : null}
                </Stack>
              ),
            };
          }
          const total = known.reduce((sum, one) => sum + (one.value ?? 0), 0);
          const only = known.length === 1 ? known[0] : undefined;
          const series = only?.series ?? [];
          const previousTotal =
            only !== undefined
              ? only.previous
              : known.every((one) => one.previous !== null)
                ? known.reduce((sum, one) => sum + (one.previous ?? 0), 0)
                : null;
          const diff = only?.difference ?? (previousTotal === null ? null : total - previousTotal);
          const isRate = only?.unit === 'share' || only?.unit === 'rate';
          const smallRate = isRate && only?.base !== null && only?.base !== undefined && only.base < 100;
          const smallCount = !isRate && (total < 30 || (previousTotal !== null && previousTotal < 30));
          const signed = (n: number) =>
            format.number(n, { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
          const shownValue = smallRate
            ? t('productNumbers.funnel.of', {
                count: only?.count ?? Math.round(total * (only?.base ?? 0)),
                base: format.number(only?.base ?? 0),
              })
            : isRate
              ? format.percent(total, 0)
              : format.number(total);
          const prevSmallRate =
            isRate &&
            only?.previous_base !== null &&
            only?.previous_base !== undefined &&
            only.previous_base < 100;
          const shownPrev =
            previousTotal === null
              ? null
              : prevSmallRate
                ? t('productNumbers.funnel.of', {
                    count: only?.previous_count ?? Math.round(previousTotal * (only?.previous_base ?? 0)),
                    base: format.number(only?.previous_base ?? 0),
                  })
                : isRate
                  ? format.percent(previousTotal, 0)
                  : format.number(previousTotal);
          const deltaText =
            diff === null || smallRate
              ? null
              : isRate
                ? t('productNumbers.funnel.points', { points: signed(diff * 100) })
                : !smallCount && only?.percent_change !== null && only?.percent_change !== undefined
                  ? format.number(only.percent_change, {
                      style: 'percent',
                      maximumFractionDigits: 0,
                      signDisplay: 'exceptZero',
                    })
                  : signed(diff);
          return {
            key: step.key,
            anchor,
            label,
            value: shownValue,
            drawing: (
              <Row wrap align="center" gap={12}>
                {series.length < 2 ? null : (
                  <MetricSpark values={series.map(({ value }) => value)} label={t(stepLabelKeys[step.key])} />
                )}
                {deltaText === null ? null : (
                  <Delta good={only?.change === 'up' ? true : only?.change === 'down' ? false : null}>
                    {deltaText}
                  </Delta>
                )}
                {shownPrev === null ? null : (
                  <Text size="tiny" tone="faint">
                    {t('productNumbers.funnel.was', { value: shownPrev })}
                  </Text>
                )}
              </Row>
            ),
            source: (
              <SourceMark
                from={known.map((one) => ({ source: one.source, through: one.last_day }))}
                lineage={{ metric: step.primaryMetric, product: product.key, window }}
              />
            ),
          };
        });

  const mainSeriesItem = data?.items.find((one) => one.series !== null && one.series.length > 0) ?? null;
  const chartValues = (mainSeriesItem?.series ?? []).map((pt) => ({
    x: Date.parse(`${pt.day}T00:00:00.000Z`),
    y: pt.withheld ? null : pt.value,
    hollow: pt.is_provisional,
  }));

  const rawMarks = annotations.state === 'ready' ? annotations.data.items : [];
  const marks = rawMarks.map((mark, index) => ({
    id: mark.id,
    at: Date.parse(`${mark.starts_on}T00:00:00.000Z`),
    label: format.number(index + 1),
  }));

  const title =
    query.state === 'loading'
      ? t('productNumbers.title.loading', { product: product.name })
      : mainSeriesItem !== null && mainSeriesItem.value !== null
        ? t('productNumbers.title.summary', {
            value: format.number(mainSeriesItem.value),
            name: mainSeriesItem.name,
          })
        : t('productNumbers.title.empty', { product: product.name });

  return (
    <Stack gap={24}>
      <Row wrap gap={12}>
        <Segments
          label={t('productNumbers.window')}
          value={window}
          onChange={(next) => setParams({ window: next })}
          options={[
            ...windows.map((value) => ({ value, label: windowWord(locale, value) })),
            ...(isListed
              ? []
              : [
                  {
                    value: window,
                    label:
                      data === null
                        ? windowWord(locale, 'dates')
                        : t('window.between', {
                            from: format.day(data.window.from),
                            to: format.day(data.window.to),
                          }),
                  },
                ]),
          ]}
          anchor="window"
        />
        <Grow />
        <Button
          label={t('productNumbers.origin')}
          icon="sounding"
          href={go.to('NumberLineage', { product: product.key, window })}
          anchor="open-lineage"
        />
        <ActButton
          act={exporter}
          input={{ product_id: product.id, format: 'csv', window: apiWindow }}
          label={t('productNumbers.export')}
          icon="download"
          elsewhere
          anchor="export"
        />
        <Button
          label={t('productNumbers.open_data')}
          kind="ghost"
          href={go.to('Data', {})}
          anchor="open-data"
        />
      </Row>

      <ActAnswer act={exporter} label={t('productNumbers.export')} />

      <PageHead
        eyebrow={
          data === null
            ? undefined
            : t('productNumbers.eyebrow', {
                type: t(`product_type.${type}`),
                from: format.day(data.window.from),
                to: format.day(data.window.to),
              })
        }
        title={title}
        sub={t('productNumbers.sub')}
      />

      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>

      {isArchived ? (
        <Note state="watch" title={t('productNumbers.archived.title')} anchor="archived-readonly">
          {t('productNumbers.archived.about')}
        </Note>
      ) : null}

      <Reading read={query}>
        {(loaded) => (
          <Stack gap={24}>
            {loaded.next_cursor === null ? null : (
              <Note state="watch" title={t('productNumbers.links.not_read')} anchor="query-partial" />
            )}
            <Kpis items={kpiItems} />
            <MainAside
              aside={
                <Stack gap={16}>
                  <CollectorsCard
                    sourcesRead={sourcesRead}
                    runsRead={runsRead}
                    isArchived={isArchived}
                    onOpenPaid={() => setPaidOpen(true)}
                    onDone={(msg) => setTold(msg)}
                  />
                  <GapsCard sourcesRead={sourcesRead} />
                </Stack>
              }
            >
              <Stack gap={16}>
                <Card
                  title={t('productNumbers.chart.title')}
                  level={2}
                  actions={
                    <Button
                      label={t('productNumbers.add_mark')}
                      size="small"
                      disabled={isArchived}
                      reason={isArchived ? t('productNumbers.archived.about') : undefined}
                      onPress={() => setMarkOpen(true)}
                      anchor="open-add-mark"
                    />
                  }
                  footer={
                    <Row wrap gap={8}>
                      <Text size="small" tone="dim">
                        {t('productNumbers.chart.footer')}
                      </Text>
                      <Grow />
                      {type === 'store_app' ? (
                        <Link href={go.to('ProductStores', { product: product.key, window })} size="small">
                          {t('productNumbers.open_stores')}
                        </Link>
                      ) : null}
                    </Row>
                  }
                >
                  <Chart
                    anchor="chart"
                    label={t('productNumbers.chart.label', {
                      name: mainSeriesItem?.name ?? product.name,
                      product: product.name,
                      from: format.day(loaded.window.from),
                      to: format.day(loaded.window.to),
                    })}
                    form={width === 'phone' ? 'words' : 'drawing'}
                    series={[
                      {
                        id: 'main',
                        label: mainSeriesItem?.name ?? product.name,
                        kind: 'line',
                        tone: 'ours',
                        values: chartValues,
                      },
                    ]}
                    x={{
                      format: (ms) => format.day(new Date(ms).toISOString().slice(0, 10)),
                    }}
                    y={{ format: (val) => format.number(val), whole: true }}
                    marks={marks}
                    words={{
                      at: t('productNumbers.chart.at'),
                      gap: t('productNumbers.chart.gap'),
                      noted: t('productNumbers.chart.noted'),
                      hollow: t('productNumbers.chart.hollow'),
                    }}
                    none={{
                      says: t('productNumbers.chart.none_says'),
                      why: t('productNumbers.chart.none_why'),
                    }}
                    survey={{
                      from: [
                        {
                          source: mainSeriesItem?.source ?? product.name,
                          date: format.day(mainSeriesItem?.last_day ?? loaded.window.to),
                        },
                      ],
                    }}
                  />
                  {rawMarks.length === 0 ? null : (
                    <Stack gap={6}>
                      <Text size="tiny" face="mono" tone="faint">
                        {t('productNumbers.chart.marks_title')}
                      </Text>
                      <Row wrap gap={12}>
                        {rawMarks.map((mark, index) => (
                          <Row key={mark.id} gap={6} align="center">
                            <Text size="tiny" face="mono" weight={600} tone="magenta">
                              {format.number(index + 1)}
                            </Text>
                            <Text size="small" tone="dim">
                              {`${format.day(mark.starts_on)} · ${mark.note || mark.kind.replaceAll('_', ' ')}`}
                            </Text>
                          </Row>
                        ))}
                      </Row>
                    </Stack>
                  )}
                </Card>

                {type === 'store_app' ? <StoresCard items={loaded.items} /> : null}
                <KeywordsCard keywordsRead={keywordsRead} />
                <LinkStatsCard productKey={product.key} linksRead={linksRead} />
              </Stack>
            </MainAside>
          </Stack>
        )}
      </Reading>

      <AddMarkModal
        open={markOpen}
        onClose={() => setMarkOpen(false)}
        product={product}
        onDone={(msg) => setTold(msg)}
      />
      <PaidCollectModal
        open={paidOpen}
        onClose={() => setPaidOpen(false)}
        product={product}
        sources={sourcesRead.items}
        onDone={(msg) => setTold(msg)}
      />
    </Stack>
  );
}

function ProductNumbersScreen() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductNumbers')}
      gone={{
        says: t('productNumbers.gone', { product }),
        action: t('productNumbers.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProductNumbers key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductNumbers', {
  Component: ProductNumbersScreen,
  title: (t) => t('screen.ProductNumbers'),
});
