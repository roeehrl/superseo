/** Where a number comes from: `/numbers/lineage`. Chapter 18a section 12.2. */
import { windowWord } from '@superseo/i18n';
import { ListReading, Reading } from '@superseo/screens/answer';
import { useShowCall } from '@superseo/screens/call';
import { defineScreen, type ParamsOf, screenHooks, useWords } from '@superseo/screens/define';
import { useAllProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Chip,
  Cols,
  Empty,
  Field,
  HBar,
  Link,
  MainAside,
  Note,
  PageHead,
  Row,
  Select,
  Stack,
  Table,
  Text,
  Way,
} from '@superseo/ui';
import { Contours } from '@superseo/ui/charts';
import { useState } from 'react';
import { CorrectionsCard, DerivedInsightsCard, FreshnessCard, MeaningCard } from './parts/aside.tsx';
import { RawRowsCard, RunsCard, StepsCard } from './parts/evidence.tsx';
import { askedWindow, byChoices } from './parts/lineage.ts';

const { useRead, useReadPages, useParams, useGo } = screenHooks('NumberLineage');

function UnknownMetricCatalog({
  productKey,
  window,
}: {
  productKey: string | null | undefined;
  window: ParamsOf<'NumberLineage'>['window'];
}) {
  const { t } = useWords();
  const go = useGo();
  const list = useReadPages('metric.list', { limit: 30 }, { events: [], idOf: ({ key }) => key });
  return (
    <Card
      title={t('numberLineage.catalog.title')}
      level={2}
      note={t('numberLineage.catalog.about')}
      anchor="metric-catalog"
    >
      <ListReading read={list} empty={<Empty icon="chart">{t('numberLineage.catalog.empty')}</Empty>}>
        {(items) => (
          <Cols min={240} gap={12}>
            {items.map((def) => (
              <Card key={def.key} ground="chart" label={def.name}>
                <Stack gap={4}>
                  <Text weight={600}>{def.name}</Text>
                  <Text size="tiny" face="mono" tone="faint">
                    {def.key}
                  </Text>
                  <Link
                    href={go.to('NumberLineage', {
                      metric: def.key,
                      ...(productKey ? { product: productKey } : {}),
                      window,
                    })}
                    size="small"
                  >
                    {t('numberLineage.catalog.open', { metric: def.key })}
                  </Link>
                </Stack>
              </Card>
            ))}
          </Cols>
        )}
      </ListReading>
    </Card>
  );
}

function wayStepsFor(
  state: ParamsOf<'NumberLineage'> extends never
    ? never
    : import('./parts/lineage.ts').LineageData['value']['state'],
  hasFailedRun: boolean,
): readonly ('done' | 'now' | 'ahead' | 'failed')[] {
  if (state === 'not_connected') return ['now', 'ahead', 'ahead', 'ahead', 'ahead', 'ahead'];
  if (state === 'turned_off') return ['done', 'done', 'ahead', 'ahead', 'ahead', 'ahead'];
  if (state === 'no_data') {
    return ['done', 'done', hasFailedRun ? 'failed' : 'now', 'ahead', 'ahead', 'ahead'];
  }
  if (state === 'withheld') return ['done', 'done', 'done', 'now', 'ahead', 'ahead'];
  return ['done', 'done', hasFailedRun ? 'failed' : 'done', 'done', 'done', 'now'];
}

function NumberLineageScreen() {
  const { t, format, locale } = useWords();
  const [{ metric, product: productKey, window, by }, setParams] = useParams();
  const go = useGo();
  const showCall = useShowCall();
  const [told, setTold] = useState<string | null>(null);

  const productsRead = useAllProducts();
  const product = productsRead.data?.items.find(({ key }) => key === productKey);
  const hasProductParam = productKey !== null && productKey !== '';
  const productUnknown = hasProductParam && productsRead.state === 'ready' && product === undefined;
  const productLoading = hasProductParam && productsRead.state === 'loading';
  const apiWindow = askedWindow(window);

  const metricKey = metric ?? '';
  const hasMetric = metricKey !== '';
  const queryInput =
    hasMetric && !productUnknown && !productLoading && (product !== undefined || metricKey.startsWith('ops.'))
      ? {
          metric: metricKey,
          ...(product === undefined ? {} : { product_id: product.id }),
          window: apiWindow,
        }
      : null;

  const lineageRead = useRead('metric.lineage', queryInput, {
    events: ['metric_source.*', 'run.*'],
  });
  // `metric.get` keeps the summary header synchronized with `metric.lineage`.
  const valueRead = useRead('metric.get', queryInput, {
    events: ['metric_source.*', 'run.*'],
  });
  const splitRead = useRead(
    'metric.query',
    hasMetric && product !== undefined && by !== null && by !== ''
      ? {
          product_id: product.id,
          metrics: [metricKey],
          by,
          window: apiWindow,
          limit: 50,
        }
      : null,
    { events: ['metric_source.*', 'run.*'] },
  );
  const lineage = lineageRead.state === 'ready' ? lineageRead.data : null;
  const collectorsForRuns = [
    ...new Set(
      (lineage?.definition.sources ?? [])
        .filter(
          (entry) =>
            lineage === null ||
            lineage.value.parts.length === 0 ||
            lineage.value.parts.some((part) => part.source === entry.source),
        )
        .flatMap((entry) => (entry.collector === null ? [] : [entry.collector])),
    ),
  ];
  const runsSource =
    collectorsForRuns.length === 1
      ? collectorsForRuns[0]
      : lineage?.value.parts.length === 1
        ? lineage.value.parts[0]?.source
        : undefined;
  // `metric.runs` filters by UTC run creation day (`created_at`), whereas `lineage.value.window`
  // is the covered data window (typically ending yesterday), so omit `from`/`to` here.
  const runsRead = useReadPages(
    'metric.runs',
    product === undefined || lineage === null
      ? null
      : {
          product_id: product.id,
          ...(runsSource === undefined ? {} : { source: runsSource }),
          limit: 20,
        },
    { events: ['run.*', 'metric_source.*'] },
  );
  const insightsRead = useRead(
    'insight.list',
    hasMetric && !productUnknown && !productLoading
      ? {
          metric: metricKey,
          ...(product === undefined ? {} : { product_id: product.id }),
          limit: 10,
        }
      : null,
    { events: ['insight.*'] },
  );
  const linksRead = useReadPages(
    'link.stats',
    product === undefined ? null : { product_id: product.id, window: apiWindow, limit: 10 },
    { events: ['placement.*'], idOf: ({ link }) => link.id },
  );

  const shownValue = valueRead.state === 'ready' ? valueRead.data : (lineage?.value ?? null);
  const formattedWindow =
    window === '28d' || window === 'prev' || window === '6w'
      ? windowWord(locale, window)
      : (() => {
          const [from, to] = window.split('..');
          return from && to
            ? t('window.between', { from: format.day(from), to: format.day(to) })
            : windowWord(locale, 'dates');
        })();

  const eyebrow =
    hasMetric && product !== undefined
      ? t('numberLineage.eyebrow_product', {
          metric: metricKey,
          product: product.name,
          window: formattedWindow,
        })
      : hasMetric
        ? t('numberLineage.eyebrow', { metric: metricKey, window: formattedWindow })
        : undefined;

  function formatLineageValue(
    unit: string,
    value: number,
    count: number | null,
    base: number | null,
    format: ReturnType<typeof useWords>['format'],
    t: ReturnType<typeof useWords>['t'],
  ): string {
    const isRate = unit === 'share' || unit === 'rate';
    if (isRate && base !== null && base < 100) {
      return t('numberLineage.hero.of_base', {
        count: count ?? Math.round(value * base),
        base: format.number(base),
      });
    }
    return isRate ? format.percent(value, 0) : format.number(value);
  }

  const title = !hasMetric
    ? t('numberLineage.title.unknown')
    : productUnknown || productLoading || lineageRead.state === 'loading'
      ? t('numberLineage.title.loading')
      : shownValue === null
        ? t('numberLineage.title.loading')
        : shownValue.value === null
          ? (shownValue.unit === 'share' || shownValue.unit === 'rate') &&
            shownValue.base !== null &&
            shownValue.base < 100 &&
            shownValue.count !== null
            ? t('numberLineage.title.value', {
                value: t('numberLineage.hero.of_base', {
                  count: shownValue.count,
                  base: format.number(shownValue.base),
                }),
                name: shownValue.name,
              })
            : t('numberLineage.title.no_value', { name: shownValue.name })
          : t('numberLineage.title.value', {
              value: formatLineageValue(
                shownValue.unit,
                shownValue.value,
                shownValue.count,
                shownValue.base,
                format,
                t,
              ),
              name: shownValue.name,
            });

  const pathWords = {
    done: t('numberLineage.path.state.done'),
    now: t('numberLineage.path.state.now'),
    ahead: t('numberLineage.path.state.ahead'),
    failed: t('numberLineage.path.state.failed'),
  };

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('numberLineage.sub')}
        actions={
          <Row wrap gap={8}>
            {showCall !== null && queryInput !== null ? (
              <Button
                label={t('numberLineage.show_call')}
                icon="code"
                kind="ghost"
                onPress={() =>
                  showCall({
                    kind: 'operation',
                    control: t('numberLineage.show_call'),
                    operation: 'metric.lineage',
                    input: queryInput,
                    ...(lineage === null ? {} : { data: lineage }),
                  })
                }
                anchor="show-call"
              />
            ) : null}
            <Button
              label={t('numberLineage.all_numbers')}
              icon="chart"
              href={go.to('Numbers', { window })}
              anchor="all-numbers"
            />
          </Row>
        }
      />

      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>

      {productLoading ? (
        <Reading read={productsRead}>{() => null}</Reading>
      ) : productUnknown ? (
        <Empty
          icon="box"
          anchor="unknown-product"
          action={
            <Button
              label={t('numberLineage.all_numbers')}
              href={go.to('Numbers', { window })}
              anchor="unknown-product-back"
            />
          }
        >
          {t('numberLineage.unknown_product', { product: productKey })}
        </Empty>
      ) : !hasMetric ? (
        <UnknownMetricCatalog productKey={productKey ?? undefined} window={window} />
      ) : (
        <Stack gap={16}>
          <Reading read={lineageRead}>
            {(data) => {
              const isPerson = data.parts.some((p) => p.days.some((d) => d.entered_by !== null));
              const maxPart = Math.max(1, ...data.value.parts.map((part) => part.value ?? 0));
              const hasFailedRun = data.runs.some((run) => run.failed);
              const [s1, s2, s3, s4, s5, s6] = wayStepsFor(data.value.state, hasFailedRun);
              return (
                <Stack gap={24}>
                  <Contours>
                    <Card title={t('numberLineage.hero.title')} level={2} ground="none" anchor="lineage-hero">
                      <Stack gap={12}>
                        <Row wrap gap={12}>
                          <Text size="figure" weight={600}>
                            {data.value.value === null
                              ? (data.value.unit === 'share' || data.value.unit === 'rate') &&
                                data.value.base !== null &&
                                data.value.base < 100 &&
                                data.value.count !== null
                                ? t('numberLineage.hero.of_base', {
                                    count: data.value.count,
                                    base: format.number(data.value.base),
                                  })
                                : t('numberLineage.hero.missing')
                              : formatLineageValue(
                                  data.value.unit,
                                  data.value.value,
                                  data.value.count,
                                  data.value.base,
                                  format,
                                  t,
                                )}
                          </Text>
                          {data.value.previous === null ? null : (
                            <Text size="small" tone="faint">
                              {t('numberLineage.hero.was', {
                                value: formatLineageValue(
                                  data.value.unit,
                                  data.value.previous,
                                  data.value.previous_count,
                                  data.value.previous_base,
                                  format,
                                  t,
                                ),
                              })}
                            </Text>
                          )}
                          {data.value.is_provisional ? (
                            <Chip state="watch">{t('numberLineage.hero.preliminary')}</Chip>
                          ) : (
                            <Chip state="fair">{t('numberLineage.hero.final')}</Chip>
                          )}
                        </Row>
                        {isPerson ? (
                          <Note
                            state="plain"
                            title={t('numberLineage.hero.person_entered')}
                            anchor="person-entered"
                          >
                            {t('numberLineage.hero.person_note')}
                          </Note>
                        ) : null}
                        <Text size="small" tone="dim">
                          {t('numberLineage.hero.days_covered', {
                            covered: data.value.days_covered,
                          })}
                          {data.value.is_provisional ? ` · ${t('numberLineage.hero.provisional')}` : ''}
                        </Text>
                      </Stack>
                    </Card>
                  </Contours>

                  <Card
                    title={t('numberLineage.path.title')}
                    level={2}
                    note={
                      data.freshness.last_day === null
                        ? undefined
                        : t('numberLineage.path.note', { day: format.day(data.freshness.last_day) })
                    }
                    anchor="path"
                  >
                    <Way
                      label={t('numberLineage.path.title')}
                      words={pathWords}
                      steps={[
                        {
                          key: 'source',
                          label: t('numberLineage.path.step.source'),
                          note: t('numberLineage.path.step.source_note'),
                          state: s1 ?? 'done',
                          anchor: 'step-1',
                        },
                        {
                          key: 'report',
                          label: t('numberLineage.path.step.report'),
                          note: t('numberLineage.path.step.report_note'),
                          state: s2 ?? 'done',
                          anchor: 'step-2',
                        },
                        {
                          key: 'collector',
                          label: t('numberLineage.path.step.collector'),
                          note: t('numberLineage.path.step.collector_note'),
                          state: s3 ?? 'done',
                          anchor: 'step-3',
                        },
                        {
                          key: 'rules',
                          label: t('numberLineage.path.step.rules'),
                          note: t('numberLineage.path.step.rules_note'),
                          state: s4 ?? 'done',
                          anchor: 'step-4',
                        },
                        {
                          key: 'snapshot',
                          label: t('numberLineage.path.step.snapshot'),
                          note: t('numberLineage.path.step.snapshot_note'),
                          state: s5 ?? 'done',
                          anchor: 'step-5',
                        },
                        {
                          key: 'screen',
                          label: t('numberLineage.path.step.screen'),
                          note: t('numberLineage.path.step.screen_note'),
                          state: s6 ?? 'now',
                          anchor: 'step-6',
                        },
                      ]}
                    />
                  </Card>

                  <MainAside
                    aside={
                      <Stack gap={16}>
                        <FreshnessCard lineage={data} />
                        <CorrectionsCard lineage={data} />
                        <MeaningCard lineage={data} productKey={productKey ?? undefined} window={window} />
                        <DerivedInsightsCard insightsRead={insightsRead} />
                      </Stack>
                    }
                  >
                    <Stack gap={16}>
                      <Card
                        title={
                          by ? t('numberLineage.parts.split_title', { by }) : t('numberLineage.parts.title')
                        }
                        level={2}
                        anchor="parts"
                        actions={
                          <Field label={t('numberLineage.parts.by_label')}>
                            <Select
                              value={by ?? ''}
                              onChange={(next) => setParams({ by: next === '' ? undefined : next })}
                              closeLabel={t('answer.close')}
                              options={byChoices.map((one) => ({
                                value: one.value,
                                label: t(one.labelKey),
                              }))}
                              anchor="split-by"
                            />
                          </Field>
                        }
                      >
                        <Stack gap={12}>
                          {by ? (
                            <Reading read={splitRead}>
                              {({ items }) =>
                                items.length === 0 ? (
                                  <Text size="small" tone="dim">
                                    {t('numberLineage.parts.empty')}
                                  </Text>
                                ) : (
                                  <Stack gap={8}>
                                    {items.map((item) => {
                                      const maxSplit = Math.max(1, ...items.map((one) => one.value ?? 0));
                                      const label = Object.values(item.dimensions).join(' · ') || item.name;
                                      return (
                                        <HBar
                                          key={item.lineage}
                                          label={label}
                                          share={(item.value ?? 0) / maxSplit}
                                          value={
                                            item.value === null
                                              ? t('numberLineage.hero.missing')
                                              : format.number(item.value)
                                          }
                                        />
                                      );
                                    })}
                                  </Stack>
                                )
                              }
                            </Reading>
                          ) : data.value.parts.length === 0 ? (
                            <Text size="small" tone="dim">
                              {t('numberLineage.parts.empty')}
                            </Text>
                          ) : (
                            data.value.parts.map((part) => (
                              <HBar
                                key={part.source}
                                label={part.source_name}
                                share={(part.value ?? 0) / maxPart}
                                value={
                                  part.value === null
                                    ? t('numberLineage.hero.missing')
                                    : format.number(part.value)
                                }
                              />
                            ))
                          )}
                        </Stack>
                      </Card>

                      {product === undefined ? null : (
                        <Card title={t('numberLineage.parts.links_title')} level={2} body="flush">
                          <ListReading
                            read={linksRead}
                            empty={<Empty icon="link">{t('numberLineage.parts.links_empty')}</Empty>}
                          >
                            {(items) => {
                              const renderCount = (
                                count: {
                                  value: number | null;
                                  why_none: 'not_connected' | 'not_read' | 'withheld' | null;
                                  floor: number | null;
                                } | null,
                              ) => {
                                if (count === null) return t('numberLineage.parts.link_none');
                                if (count.value !== null) return format.number(count.value);
                                if (count.why_none === 'withheld') {
                                  return t('numberLineage.parts.link_under', {
                                    floor: format.number(count.floor ?? 5),
                                  });
                                }
                                if (count.why_none === 'not_connected') {
                                  return t('numberLineage.parts.link_not_connected');
                                }
                                return t('numberLineage.parts.link_not_read');
                              };
                              return (
                                <Table
                                  label={t('numberLineage.parts.links_title')}
                                  rows={items.map((row) => ({ ...row, id: row.link.id }))}
                                  keyOf={({ id }) => id}
                                  columns={[
                                    {
                                      key: 'tag',
                                      head: t('numberLineage.parts.link_tag'),
                                      share: 1.4,
                                      cell: (row) => (
                                        <Text size="small" face="mono">
                                          {row.link.tag}
                                        </Text>
                                      ),
                                    },
                                    {
                                      key: 'clicks',
                                      head: t('numberLineage.parts.link_clicks'),
                                      numeric: true,
                                      cell: (row) => (
                                        <Text size="small" face="mono">
                                          {renderCount(row.clicks)}
                                        </Text>
                                      ),
                                    },
                                    {
                                      key: 'visits',
                                      head: t('numberLineage.parts.link_visits'),
                                      numeric: true,
                                      cell: (row) => (
                                        <Text size="small" face="mono">
                                          {renderCount(row.visits)}
                                        </Text>
                                      ),
                                    },
                                    {
                                      key: 'installs',
                                      head: t('numberLineage.parts.link_installs'),
                                      numeric: true,
                                      cell: (row) => (
                                        <Text size="small" face="mono">
                                          {renderCount(row.installs)}
                                        </Text>
                                      ),
                                    },
                                  ]}
                                />
                              );
                            }}
                          </ListReading>
                        </Card>
                      )}

                      <RunsCard runsRead={runsRead} totalInWindow={data.runs_in_window} />
                      <StepsCard steps={data.steps} />
                      <RawRowsCard
                        lineage={data}
                        outside={lineageRead.outside}
                        onDownloaded={(msg) => setTold(msg)}
                      />
                    </Stack>
                  </MainAside>
                </Stack>
              );
            }}
          </Reading>
          {lineageRead.state === 'refused' && lineageRead.refusal?.reason === 'not_found' ? (
            <UnknownMetricCatalog productKey={productKey ?? undefined} window={window} />
          ) : null}
        </Stack>
      )}
    </Stack>
  );
}

export default defineScreen('NumberLineage', {
  Component: NumberLineageScreen,
  title: (t) => t('screen.NumberLineage'),
});
