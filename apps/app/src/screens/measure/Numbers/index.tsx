/** Numbers across products and surfaces: `/numbers`. Chapter 18a section 12.1. */
import { windowWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Card,
  Empty,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { useState } from 'react';
import { CatalogAndActionsCard, SmallNumberRuleCard, SourcesForgetCard } from './parts/aside.tsx';
import { CollectorsCard, PaidCollectModal } from './parts/collectors.tsx';
import { askedWindow, primaryMetricBySurface } from './parts/format.ts';
import { HeadlineKpis, MatrixCard } from './parts/matrix.tsx';

const { useRead, useReadPages, useParams, useAct } = screenHooks('Numbers');

const windows = ['28d', '12w', '6w', 'prev'] as const;
const matrixMetrics = [...new Set(Object.values(primaryMetricBySurface).flat()), 'outcome.customer'];

function NumbersScreen() {
  const { t, format, locale } = useWords();
  const { platform } = useEngine();
  const { width } = useTheme();
  const [{ window }, setParams] = useParams();
  const [paidOpen, setPaidOpen] = useState(false);
  const [told, setTold] = useState<string | null>(null);

  const productsRead = useProducts();
  const products = productsRead.data?.items ?? [];

  const query = useRead(
    'metric.query',
    {
      metrics: matrixMetrics,
      window: askedWindow(window),
      series: 'day',
      limit: 200,
    },
    { events: ['metric_source.*', 'connection.*', 'run.*', 'placement.*', 'lead.*', 'product.*'] },
  );

  const annotations = useRead('metric.annotation_list', { limit: 50 }, { events: ['metric_source.*'] });

  const sourcesRead = useReadPages(
    'metric.source_list',
    { limit: 50 },
    { events: ['metric_source.*', 'connection.*', 'run.*'] },
  );
  useEveryPage(sourcesRead);

  const catalogRead = useReadPages('metric.list', { limit: 200 }, { events: [], idOf: ({ key }) => key });
  useEveryPage(catalogRead);
  const floorByMetric = new Map<string, number>();
  for (const def of catalogRead.items) {
    if (def.floor !== null) floorByMetric.set(def.key, def.floor);
  }

  // Also read recent collector runs so the `metric.runs` operation stays live on this screen.
  const runsRead = useRead('metric.runs', { limit: 10 }, { events: ['run.*', 'metric_source.*'] });

  const collectNow = useAct('metric.collect', {
    refresh: ['metric.source_list', 'metric.runs', 'metric.query'],
    onDone: () => setTold(t('numbers.collect_started')),
  });
  const firstFreeSource = sourcesRead.items.find((one) => !one.is_paid && one.is_on);

  const exporter = useAct('metric.export', {
    onDone: (file) => {
      void platform.files.save({
        name: file.name,
        contentType: file.content_type,
        link: file.link,
      });
      setTold(t('numbers.exported', { name: file.name }));
    },
  });

  const data = query.state === 'ready' ? query.data : null;
  const isListed = windows.some((one) => one === window);

  const eyebrow =
    data === null
      ? undefined
      : data.previous_window === null
        ? t('numbers.eyebrow', { from: format.day(data.window.from), to: format.day(data.window.to) })
        : t('numbers.eyebrow_vs', {
            from: format.day(data.window.from),
            to: format.day(data.window.to),
            prevFrom: format.day(data.previous_window.from),
            prevTo: format.day(data.previous_window.to),
          });

  const title =
    query.state === 'loading'
      ? t('numbers.title.loading')
      : data !== null && data.items.length === 0
        ? t('numbers.title.empty')
        : t('numbers.title.summary');

  // Build daily search clicks series without treating missing/null product days as zero.
  const clickItems =
    data === null
      ? []
      : data.items.filter(
          (item) =>
            item.metric === 'search.clicks' &&
            Object.keys(item.dimensions).length === 0 &&
            item.series !== null,
        );
  const orgClicks = clickItems.find((item) => item.product_id === null);
  const seriesItems = orgClicks !== undefined ? [orgClicks] : clickItems;
  const allDays = [
    ...new Set(seriesItems.flatMap((item) => (item.series ?? []).map((pt) => pt.day))),
  ].toSorted();
  const seriesByDay = seriesItems.map(
    (item) => new Map((item.series ?? []).map((pt) => [pt.day, pt] as const)),
  );
  const chartValues = allDays.map((day) => {
    let sum = 0;
    let provisional = false;
    let complete = seriesByDay.length > 0;
    for (const dayMap of seriesByDay) {
      const pt = dayMap.get(day);
      if (pt === undefined || pt.value === null || pt.withheld) {
        complete = false;
        break;
      }
      sum += pt.value;
      provisional ||= pt.is_provisional;
    }
    return {
      x: Date.parse(`${day}T00:00:00.000Z`),
      y: complete ? sum : null,
      hollow: provisional,
    };
  });
  const chartSources = [...new Set(seriesItems.map((item) => item.source))];

  const orderedMarks =
    annotations.state === 'ready'
      ? [...annotations.data.items].toSorted((a, b) => a.starts_on.localeCompare(b.starts_on))
      : [];
  const marks = orderedMarks.map((mark, idx) => ({
    id: mark.id,
    at: Date.parse(`${mark.starts_on}T00:00:00.000Z`),
    label: String(idx + 1),
  }));

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('numbers.sub')}
        actions={
          <Row wrap gap={8}>
            <Segments
              label={t('numbers.window')}
              value={window}
              onChange={(next) => setParams({ window: next })}
              options={[
                ...windows.map((value) => ({
                  value,
                  label: value === '12w' ? t('numbers.window_12w') : windowWord(locale, value),
                })),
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
            <ActButton
              act={collectNow}
              input={{ metric_source_id: firstFreeSource?.id ?? '' }}
              label={t('numbers.collect_now')}
              icon="play"
              disabled={firstFreeSource === undefined}
              reason={firstFreeSource === undefined ? t('numbers.collect_none_free') : undefined}
              elsewhere
              anchor="collect-now"
            />
            <ActButton
              act={exporter}
              input={{ format: 'csv', window: askedWindow(window) }}
              label={t('numbers.export')}
              icon="download"
              elsewhere
              anchor="export"
            />
          </Row>
        }
      />

      <ActAnswer act={collectNow} label={t('numbers.collect_now')} />
      <ActAnswer act={exporter} label={t('numbers.export')} />

      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>

      <Reading read={query}>
        {(loaded) =>
          loaded.items.length === 0 && products.length === 0 ? (
            <Empty icon="chart" anchor="empty">
              {`${t('numbers.no_products')} ${t('numbers.no_products_next')}`}
            </Empty>
          ) : (
            <Stack gap={24}>
              {loaded.next_cursor === null ? null : (
                <Note state="watch" title={t('numbers.partial')} anchor="query-partial" />
              )}
              <HeadlineKpis items={loaded.items} products={products} window={window} />
              <MatrixCard
                products={products}
                items={loaded.items}
                window={window}
                floorByMetric={floorByMetric}
              />
              <MainAside
                aside={
                  <Stack gap={16}>
                    <SmallNumberRuleCard items={loaded.items} />
                    <SourcesForgetCard sources={sourcesRead.items} />
                    <CatalogAndActionsCard
                      products={products}
                      window={window}
                      onDone={(msg) => setTold(msg)}
                    />
                  </Stack>
                }
              >
                <Stack gap={16}>
                  <Card
                    title={t('numbers.chart.title')}
                    level={2}
                    footer={
                      <Stack gap={8}>
                        {orderedMarks.length === 0 ? null : (
                          <Stack gap={4} anchor="chart-annotations">
                            <Text size="label" face="mono" tone="faint">
                              {t('numbers.chart.annotations_title')}
                            </Text>
                            <Row wrap gap={12}>
                              {orderedMarks.map((mark, idx) => (
                                <Row key={mark.id} gap={6} align="center">
                                  <Text size="tiny" face="mono" weight={600}>
                                    {`[${idx + 1}]`}
                                  </Text>
                                  <Text size="tiny" face="mono" tone="faint">
                                    {format.day(mark.starts_on)}
                                  </Text>
                                  <Text size="tiny" tone="dim">
                                    {mark.note || mark.kind}
                                  </Text>
                                </Row>
                              ))}
                            </Row>
                          </Stack>
                        )}
                        <Text size="small" tone="dim">
                          {t('numbers.chart.footer')}
                        </Text>
                      </Stack>
                    }
                  >
                    <Chart
                      anchor="chart"
                      label={t('numbers.chart.label', {
                        from: format.day(loaded.window.from),
                        to: format.day(loaded.window.to),
                      })}
                      form={width === 'phone' ? 'words' : 'drawing'}
                      series={[
                        {
                          id: 'clicks',
                          label: t('numbers.chart.this_window'),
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
                        at: t('numbers.chart.at'),
                        gap: t('numbers.chart.gap'),
                        noted: t('numbers.chart.noted'),
                        hollow: t('numbers.chart.hollow'),
                      }}
                      none={{
                        says: t('numbers.chart.none_says'),
                        why: t('numbers.chart.none_why'),
                      }}
                      survey={{
                        from: chartSources.map((source) => ({
                          source,
                          date: format.day(loaded.window.to),
                        })),
                      }}
                    />
                  </Card>

                  <CollectorsCard
                    sourcesRead={sourcesRead}
                    products={products}
                    onOpenPaid={() => setPaidOpen(true)}
                    onDone={(msg) => setTold(msg)}
                  />

                  <Card title={t('numbers.runs.title')} level={2} anchor="recent-runs">
                    <Reading read={runsRead}>
                      {({ items }) =>
                        items.length === 0 ? (
                          <Text size="small" tone="dim">
                            {t('numbers.runs.empty')}
                          </Text>
                        ) : (
                          <Stack gap={8}>
                            {items.slice(0, 5).map((run) => (
                              <Row key={run.id} wrap gap={8}>
                                <Text size="small" weight={600}>
                                  {run.source_name}
                                </Text>
                                <Text size="tiny" face="mono" tone="faint">
                                  {format.dateTime(run.created_at)}
                                </Text>
                                <Text size="tiny" tone="dim">
                                  {t('numbers.runs.rows', { count: run.rows_read })}
                                </Text>
                              </Row>
                            ))}
                          </Stack>
                        )
                      }
                    </Reading>
                  </Card>
                </Stack>
              </MainAside>
            </Stack>
          )
        }
      </Reading>

      <PaidCollectModal
        open={paidOpen}
        onClose={() => setPaidOpen(false)}
        products={products}
        sources={sourcesRead.items}
        onDone={(msg) => setTold(msg)}
      />
    </Stack>
  );
}

export default defineScreen('Numbers', {
  Component: NumbersScreen,
  title: (t) => t('screen.Numbers'),
});
