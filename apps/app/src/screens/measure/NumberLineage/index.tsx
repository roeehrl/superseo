/** Where a number comes from: `/numbers/lineage`. Chapter 18a section 12.2. */
import { ListReading, Reading } from '@superseo/screens/answer';
import { defineScreen, type ParamsOf, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Chip,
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
          <Stack gap={12}>
            {items.map((def) => (
              <Row key={def.key} wrap gap={12}>
                <Stack gap={2}>
                  <Text weight={600}>{def.name}</Text>
                  <Text size="tiny" face="mono" tone="faint">
                    {def.key}
                  </Text>
                </Stack>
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
              </Row>
            ))}
          </Stack>
        )}
      </ListReading>
    </Card>
  );
}

function NumberLineageScreen() {
  const { t, format } = useWords();
  const [{ metric, product: productKey, window, by }, setParams] = useParams();
  const go = useGo();
  const [told, setTold] = useState<string | null>(null);

  const productsRead = useProducts();
  const product = productsRead.data?.items.find(({ key }) => key === productKey);
  const apiWindow = askedWindow(window);

  const metricKey = metric ?? '';
  const hasMetric = metricKey !== '';
  const queryInput =
    hasMetric && (product !== undefined || metricKey.startsWith('ops.'))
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
  const runsRead = useRead(
    'metric.runs',
    product === undefined
      ? null
      : {
          product_id: product.id,
          limit: 20,
        },
    { events: ['run.*', 'metric_source.*'] },
  );
  const insightsRead = useRead(
    'insight.list',
    hasMetric
      ? {
          metric: metricKey,
          ...(product === undefined ? {} : { product_id: product.id }),
          limit: 10,
        }
      : null,
    { events: ['insight.*'] },
  );
  const linksRead = useRead(
    'link.stats',
    product === undefined ? null : { product_id: product.id, window: apiWindow, limit: 10 },
    { events: ['placement.*'] },
  );

  const lineage = lineageRead.state === 'ready' ? lineageRead.data : null;
  const shownValue = valueRead.state === 'ready' ? valueRead.data : (lineage?.value ?? null);

  const eyebrow =
    hasMetric && product !== undefined
      ? t('numberLineage.eyebrow_product', { metric: metricKey, product: product.name, window })
      : hasMetric
        ? t('numberLineage.eyebrow', { metric: metricKey, window })
        : undefined;

  const title = !hasMetric
    ? t('numberLineage.title.unknown')
    : lineageRead.state === 'loading'
      ? t('numberLineage.title.loading')
      : shownValue === null
        ? t('numberLineage.title.loading')
        : shownValue.value === null
          ? t('numberLineage.title.no_value', { name: shownValue.name })
          : t('numberLineage.title.value', {
              value:
                shownValue.unit === 'share' || shownValue.unit === 'rate'
                  ? format.percent(shownValue.value, 0)
                  : format.number(shownValue.value),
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

      {!hasMetric ? (
        <UnknownMetricCatalog productKey={productKey ?? undefined} window={window} />
      ) : (
        <Reading read={lineageRead}>
          {(data) => {
            const isPerson = data.parts.some((p) => p.days.some((d) => d.entered_by !== null));
            const maxPart = Math.max(1, ...data.value.parts.map((part) => part.value ?? 0));
            return (
              <Stack gap={24}>
                <Contours>
                  <Card title={t('numberLineage.hero.title')} level={2} ground="none" anchor="lineage-hero">
                    <Stack gap={12}>
                      <Row wrap gap={12}>
                        <Text size="figure" weight={600}>
                          {data.value.value === null
                            ? '–'
                            : data.value.unit === 'share' || data.value.unit === 'rate'
                              ? format.percent(data.value.value, 0)
                              : format.number(data.value.value)}
                        </Text>
                        {data.value.previous === null ? null : (
                          <Text size="small" tone="faint">
                            {t('numberLineage.hero.was', {
                              value:
                                data.value.unit === 'share' || data.value.unit === 'rate'
                                  ? format.percent(data.value.previous, 0)
                                  : format.number(data.value.previous),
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
                        state: 'done',
                        anchor: 'step-1',
                      },
                      {
                        key: 'report',
                        label: t('numberLineage.path.step.report'),
                        note: t('numberLineage.path.step.report_note'),
                        state: 'done',
                        anchor: 'step-2',
                      },
                      {
                        key: 'collector',
                        label: t('numberLineage.path.step.collector'),
                        note: t('numberLineage.path.step.collector_note'),
                        state: 'done',
                        anchor: 'step-3',
                      },
                      {
                        key: 'rules',
                        label: t('numberLineage.path.step.rules'),
                        note: t('numberLineage.path.step.rules_note'),
                        state: 'done',
                        anchor: 'step-4',
                      },
                      {
                        key: 'snapshot',
                        label: t('numberLineage.path.step.snapshot'),
                        note: t('numberLineage.path.step.snapshot_note'),
                        state: 'done',
                        anchor: 'step-5',
                      },
                      {
                        key: 'screen',
                        label: t('numberLineage.path.step.screen'),
                        note: t('numberLineage.path.step.screen_note'),
                        state: 'now',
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
                                        value={item.value === null ? '–' : format.number(item.value)}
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
                              value={part.value === null ? '–' : format.number(part.value)}
                            />
                          ))
                        )}
                      </Stack>
                    </Card>

                    {product === undefined ? null : (
                      <Card title={t('numberLineage.parts.links_title')} level={2} body="flush">
                        <Reading read={linksRead}>
                          {({ items }) =>
                            items.length === 0 ? (
                              <Empty icon="link">{t('numberLineage.parts.links_empty')}</Empty>
                            ) : (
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
                                        {row.clicks?.value === null || row.clicks === null
                                          ? t('numberLineage.parts.link_none')
                                          : format.number(row.clicks.value)}
                                      </Text>
                                    ),
                                  },
                                  {
                                    key: 'visits',
                                    head: t('numberLineage.parts.link_visits'),
                                    numeric: true,
                                    cell: (row) => (
                                      <Text size="small" face="mono">
                                        {row.visits?.value === null || row.visits === null
                                          ? t('numberLineage.parts.link_none')
                                          : format.number(row.visits.value)}
                                      </Text>
                                    ),
                                  },
                                  {
                                    key: 'installs',
                                    head: t('numberLineage.parts.link_installs'),
                                    numeric: true,
                                    cell: (row) => (
                                      <Text size="small" face="mono">
                                        {row.installs?.value === null || row.installs === null
                                          ? t('numberLineage.parts.link_none')
                                          : format.number(row.installs.value)}
                                      </Text>
                                    ),
                                  },
                                ]}
                              />
                            )
                          }
                        </Reading>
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
      )}
    </Stack>
  );
}

export default defineScreen('NumberLineage', {
  Component: NumberLineageScreen,
  title: (t) => t('screen.NumberLineage'),
});
