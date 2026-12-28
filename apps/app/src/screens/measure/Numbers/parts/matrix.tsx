/** KPIs with the 3-rung confidence ladder and the products-against-surfaces matrix. Chapter 18a section 12.1. */
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Card,
  Chip,
  Delta,
  Grow,
  type Kpi,
  Kpis,
  Link,
  productColor,
  Row,
  Stack,
  Table,
  Text,
  Way,
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { View } from 'react-native';
import {
  daysInWindow,
  hasSurface,
  isSmallNumber,
  lowerIsBetter,
  type MatrixSurface,
  type MetricQueried,
  type NumbersWindow,
  narrowWindow,
  primaryMetricBySurface,
  rungOf,
  surfaceAboutKeys,
  surfaceLabelKeys,
  surfaceOrder,
} from './format.ts';

const { useGo } = screenHooks('Numbers');

function Ladder({ item }: { item: MetricQueried }) {
  const { t } = useWords();
  const rung = rungOf(item);
  const words = {
    done: t('numbers.ladder.done'),
    now: t('numbers.ladder.now'),
    ahead: t('numbers.ladder.ahead'),
    failed: t('numbers.ladder.failed'),
  };
  return (
    <Way
      label={t('numbers.ladder.label')}
      words={words}
      steps={[
        {
          key: 'counted',
          label: t('numbers.ladder.counted'),
          state: rung === 'counted' ? 'now' : 'done',
        },
        {
          key: 'direction',
          label: t('numbers.ladder.direction'),
          state: rung === 'direction' ? 'now' : rung === 'holds' ? 'done' : 'ahead',
        },
        {
          key: 'holds',
          label: t('numbers.ladder.holds'),
          state: rung === 'holds' ? 'now' : 'ahead',
        },
      ]}
    />
  );
}

function isSmallRate(item: MetricQueried): boolean {
  const isRate = item.unit === 'share' || item.unit === 'rate';
  return isRate && item.base !== null && item.base < 100;
}

function formatMetricValue(
  item: MetricQueried,
  value: number,
  count: number | null,
  base: number | null,
  format: ReturnType<typeof useWords>['format'],
  t: ReturnType<typeof useWords>['t'],
): string {
  const isRate = item.unit === 'share' || item.unit === 'rate';
  if (isRate && base !== null && base < 100) {
    return t('numbers.of_base', {
      count: count ?? Math.round(value * base),
      base: format.number(base),
    });
  }
  return isRate ? format.percent(value, 0) : format.number(value);
}

function deltaFor(
  item: MetricQueried,
  format: ReturnType<typeof useWords>['format'],
  t: ReturnType<typeof useWords>['t'],
): { text: string; good: boolean | null } | null {
  if (item.difference === null) return null;
  if (isSmallRate(item)) return null;
  const isRate = item.unit === 'share' || item.unit === 'rate';
  const signed = (n: number) => format.number(n, { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
  const text = isRate
    ? t('numbers.points', { points: signed(item.difference * 100) })
    : !isSmallNumber(item) && item.percent_change !== null
      ? format.number(item.percent_change, {
          style: 'percent',
          maximumFractionDigits: 0,
          signDisplay: 'exceptZero',
        })
      : signed(item.difference);
  const rawGood = item.change === 'up' ? true : item.change === 'down' ? false : null;
  return { text, good: rawGood === null ? null : lowerIsBetter.has(item.metric) ? !rawGood : rawGood };
}

type AggregatedMetric =
  | { readonly kind: 'ok'; readonly item: MetricQueried }
  | { readonly kind: 'not_summed'; readonly source: string }
  | { readonly kind: 'none' };

function sumMetric(items: readonly MetricQueried[], metrics: readonly string[]): AggregatedMetric {
  const allMatched = items.filter(
    (one) => metrics.includes(one.metric) && Object.keys(one.dimensions).length === 0,
  );
  if (allMatched.length === 0) return { kind: 'none' };
  const orgLevel = allMatched.find((one) => one.product_id === null);
  if (orgLevel !== undefined) return { kind: 'ok', item: orgLevel };
  const connected = allMatched.filter((one) => one.state !== 'not_connected');
  const matched = connected.length > 0 ? connected : allMatched;
  if (matched.length === 1) {
    const only = matched[0];
    return only === undefined ? { kind: 'none' } : { kind: 'ok', item: only };
  }
  const first = matched[0];
  if (first === undefined) return { kind: 'none' };
  // Never sum shares or rates across products or metrics client-side.
  if (matched.some((one) => one.unit === 'share' || one.unit === 'rate')) {
    return {
      kind: 'not_summed',
      source: [...new Set(matched.map((one) => one.source))].join(' · '),
    };
  }
  // Do not treat missing/null product rows as zero when summing counts.
  const known = matched.filter((one) => one.value !== null);
  if (known.length !== matched.length) {
    return {
      kind: 'ok',
      item: {
        ...first,
        value: null,
        previous: null,
        difference: null,
        percent_change: null,
        change: null,
        low: null,
        high: null,
        count: null,
        base: null,
        previous_count: null,
        previous_base: null,
        difference_low: null,
        difference_high: null,
        not_compared_because: null,
      },
    };
  }
  const value = known.reduce((sum, one) => sum + (one.value ?? 0), 0);
  const prevKnown = known.filter((one) => one.previous !== null);
  const previous =
    prevKnown.length === known.length ? prevKnown.reduce((sum, one) => sum + (one.previous ?? 0), 0) : null;
  const difference = previous === null ? null : value - previous;
  const percent_change =
    previous !== null && previous >= 30 && value >= 30 && difference !== null ? difference / previous : null;
  const lastDay =
    known
      .map((one) => one.last_day)
      .filter((d): d is string => d !== null)
      .toSorted()
      .at(-1) ?? null;
  const productIds = new Set(known.map((one) => one.product_id));
  const sharedProductId = productIds.size === 1 ? (first.product_id ?? null) : null;
  return {
    kind: 'ok',
    item: {
      ...first,
      product_id: sharedProductId,
      value,
      previous,
      difference,
      percent_change,
      change: null,
      not_compared_because: null,
      low: null,
      high: null,
      count: null,
      base: null,
      previous_count: null,
      previous_base: null,
      difference_low: null,
      difference_high: null,
      state: known.some((one) => one.state === 'late') ? 'late' : 'ok',
      is_provisional: known.some((one) => one.is_provisional),
      days_covered: Math.min(...known.map((one) => one.days_covered)),
      last_day: lastDay,
      source: [...new Set(known.map((one) => one.source))].join(' · '),
    },
  };
}

function cleanStateText(raw: string | null, t: ReturnType<typeof useWords>['t']): string | undefined {
  if (raw === null) return undefined;
  const needsMatch = /^Fewer than (\d+) needs, so counts only$/i.exec(raw.trim());
  if (needsMatch !== null) {
    return t('numbers.matrix.under_needs', { count: Number.parseInt(needsMatch[1] ?? '10', 10) });
  }
  return raw;
}

export function HeadlineKpis({
  items,
  products,
  window,
}: {
  items: readonly MetricQueried[];
  products: readonly Product[];
  window: NumbersWindow;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const nowMs = clock.now().getTime();
  const defs: readonly { key: string; label: string; metrics: readonly string[] }[] = [
    { key: 'search', label: t('numbers.kpi.search'), metrics: ['search.clicks'] },
    { key: 'answers', label: t('numbers.kpi.answers'), metrics: ['answers.named'] },
    {
      key: 'stores',
      label: t('numbers.kpi.stores'),
      metrics: ['appstore.first_downloads', 'play.installs', 'cws.installs'],
    },
    { key: 'outcomes', label: t('numbers.kpi.outcomes'), metrics: ['outcome.customer'] },
  ];

  const kpis: Kpi[] = defs.map(({ key, label, metrics }) => {
    const scopedItems =
      key === 'stores'
        ? items.filter((one) => {
            if (one.product_id === null) return true;
            const prod = products.find((p) => p.id === one.product_id);
            return prod === undefined || hasSurface(prod, 'stores');
          })
        : items;
    const agg = sumMetric(scopedItems, metrics);
    if (agg.kind === 'not_summed') {
      return {
        key,
        anchor: `kpi-${key}`,
        label,
        value: '',
        gap: t('numbers.chart.gap'),
        source: (
          <Text size="small" tone="dim">
            {t('numbers.kpi.not_summed')}
          </Text>
        ),
      };
    }
    const item = agg.kind === 'ok' ? agg.item : null;
    if (item === null || item.value === null) {
      return {
        key,
        anchor: `kpi-${key}`,
        label,
        value: '',
        gap: item?.state === 'not_connected' ? t('numbers.matrix.legend_gap') : t('numbers.chart.gap'),
        source: (
          <Text size="small" tone="dim">
            {item?.state_text ?? t('numbers.first_window')}
          </Text>
        ),
      };
    }
    const delta = deltaFor(item, format, t);
    const rung = rungOf(item);
    const note =
      rung === 'holds'
        ? t('numbers.ladder.note_holds')
        : rung === 'direction'
          ? t('numbers.ladder.note_direction')
          : t('numbers.ladder.note_counted');
    const ownerProduct =
      item.product_id === null ? undefined : products.find((one) => one.id === item.product_id);
    const lineage: Readonly<Record<string, string>> =
      ownerProduct === undefined
        ? { metric: item.metric, window: narrowWindow(window, item.window, nowMs) }
        : {
            metric: item.metric,
            product: ownerProduct.key,
            window: narrowWindow(window, item.window, nowMs),
          };
    const totalWindowDays = daysInWindow(item.window);
    const isPartial = totalWindowDays > 0 && item.days_covered < totalWindowDays;
    return {
      key,
      anchor: `kpi-${key}`,
      label,
      value: formatMetricValue(item, item.value, item.count, item.base, format, t),
      drawing: (
        <Stack gap={8}>
          <Row wrap gap={8}>
            {delta === null ? null : <Delta good={delta.good}>{delta.text}</Delta>}
            {item.previous === null ? null : (
              <Text size="tiny" tone="faint">
                {t('numbers.was', {
                  value: formatMetricValue(
                    item,
                    item.previous,
                    item.previous_count,
                    item.previous_base,
                    format,
                    t,
                  ),
                })}
              </Text>
            )}
            {isPartial ? (
              <Chip state="watch">
                {`${t('numbers.partial')} · ${t('numbers.days_covered', {
                  covered: item.days_covered,
                  total: totalWindowDays,
                })}`}
              </Chip>
            ) : null}
          </Row>
          <Ladder item={item} />
          <Text size="small" tone="dim">
            {note}
          </Text>
        </Stack>
      ),
      source: (
        <SourceMark
          from={[{ source: item.source, through: item.last_day }]}
          lineage={lineage}
          note={
            !isSmallRate(item) && item.low !== null && item.high !== null
              ? t('numbers.range', {
                  low: format.percent(item.low, 0),
                  high: format.percent(item.high, 0),
                })
              : undefined
          }
        />
      ),
    };
  });

  return <Kpis items={kpis} />;
}

function surfacePageFor(
  go: ReturnType<typeof useGo>,
  surface: MatrixSurface,
  productKey: string,
  window: NumbersWindow,
  range: { readonly from: string; readonly to: string } | null,
  nowMs: number,
): string | null {
  const w = narrowWindow(window, range, nowMs);
  switch (surface) {
    case 'search':
      return go.to('ProductSearch', { product: productKey, window: w });
    case 'answers':
      return go.to('ProductAIAnswers', { product: productKey, window: w });
    case 'stores':
      return go.to('ProductStores', { product: productKey, window: w });
    case 'oss':
      return go.to('ProductOpenSource', { product: productKey });
    case 'communities':
      return go.to('ProductCommunities', { product: productKey });
    case 'outreach':
      return go.to('Sequences', { product: productKey });
    default:
      return go.to('ProductNumbers', { product: productKey, window: w });
  }
}

export function MatrixCard({
  products,
  items,
  window,
  floorByMetric,
}: {
  products: readonly Product[];
  items: readonly MetricQueried[];
  window: NumbersWindow;
  floorByMetric: ReadonlyMap<string, number>;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const nowMs = clock.now().getTime();
  const go = useGo();
  const firstProduct = products[0];

  const cellFor = (product: Product, surface: MatrixSurface) => {
    const anchor = `cell-${product.key}-${surface}`;
    if (!hasSurface(product, surface)) {
      return (
        <Stack gap={4} anchor={anchor}>
          <Text size="small" tone="faint">
            {t('numbers.not_a_surface')}
          </Text>
        </Stack>
      );
    }
    const forProduct = items.filter((one) => one.product_id === product.id);
    const agg = sumMetric(forProduct, primaryMetricBySurface[surface]);
    const cell = agg.kind === 'ok' ? agg.item : null;
    if (cell === null || cell.state === 'not_connected') {
      return (
        <Stack gap={4} anchor={anchor}>
          <MissingNumber
            gone={{
              gap: 'not_connected',
              why: cleanStateText(cell?.state_text ?? null, t),
              connection: true,
            }}
          />
        </Stack>
      );
    }
    if (cell.value === null) {
      if (cell.state === 'withheld') {
        return (
          <Stack gap={4} anchor={anchor}>
            <MissingNumber gone={{ under: floorByMetric.get(cell.metric) ?? 5 }} />
          </Stack>
        );
      }
      return (
        <Stack gap={4} anchor={anchor}>
          <MissingNumber
            gone={{
              gap: cell.state === 'turned_off' ? 'not_connected' : 'not_in_yet',
              why: cleanStateText(cell.state_text, t),
            }}
          />
        </Stack>
      );
    }
    const isRate = cell.unit === 'share' || cell.unit === 'rate';
    const smallRate = isSmallRate(cell);
    const delta = deltaFor(cell, format, t);
    const w = narrowWindow(window, cell.window, nowMs);
    const lineageHref = go.to('NumberLineage', {
      metric: cell.metric,
      product: product.key,
      window: w,
    });
    const surfaceHref = surfacePageFor(go, surface, product.key, window, cell.window, nowMs);
    const formattedValue = formatMetricValue(cell, cell.value, cell.count, cell.base, format, t);
    const totalWindowDays = daysInWindow(cell.window);
    const isPartial = totalWindowDays > 0 && cell.days_covered < totalWindowDays;
    return (
      <Stack gap={4} anchor={anchor}>
        {isRate && !smallRate && cell.low !== null && cell.high !== null ? (
          <Sounding
            value={cell.value}
            low={cell.low}
            high={cell.high}
            says={formattedValue}
            range={t('numbers.range_short', {
              low: format.number(Math.round(cell.low * 100)),
              high: format.number(Math.round(cell.high * 100)),
            })}
            label={`${cell.name}: ${format.shareWithRange(cell.value, cell.low, cell.high)}`}
          />
        ) : (
          <Row wrap gap={8}>
            {surfaceHref === null ? (
              <Text size="large" weight={600}>
                {formattedValue}
              </Text>
            ) : (
              <Link href={surfaceHref} anchor={`open-${product.key}-${surface}`}>
                <Text size="large" weight={600}>
                  {formattedValue}
                </Text>
              </Link>
            )}
            {delta === null ? null : <Delta good={delta.good}>{delta.text}</Delta>}
            {cell.previous === null ? null : (
              <Text size="tiny" tone="faint">
                {t('numbers.was', {
                  value: formatMetricValue(
                    cell,
                    cell.previous,
                    cell.previous_count,
                    cell.previous_base,
                    format,
                    t,
                  ),
                })}
              </Text>
            )}
          </Row>
        )}
        <Row wrap gap={4}>
          {cell.is_provisional ? <Chip state="watch">{t('numbers.provisional')}</Chip> : null}
          {isPartial ? <Chip state="watch">{t('numbers.partial')}</Chip> : null}
        </Row>
        <SourceMark
          from={[{ source: cell.source, through: cell.last_day }]}
          lineage={{ metric: cell.metric, product: product.key, window: w }}
        />
        <Link href={lineageHref} size="small">
          {t('numbers.open_lineage')}
        </Link>
      </Stack>
    );
  };

  return (
    <Card
      title={t('numbers.matrix.title')}
      level={2}
      body="flush"
      anchor="matrix"
      footer={
        <Row wrap gap={8}>
          <Text size="small" tone="dim">
            {t('numbers.matrix.footer')}
          </Text>
          <Grow />
          {firstProduct === undefined ? null : (
            <Link
              href={go.to('ProductNumbers', {
                product: firstProduct.key,
                window: narrowWindow(window, items[0]?.window ?? null, nowMs),
              })}
              size="small"
              anchor="open-product-numbers"
            >
              {t('numbers.open_product_numbers')}
            </Link>
          )}
        </Row>
      }
    >
      <Table
        label={t('numbers.matrix.title')}
        rows={surfaceOrder.map((surface) => ({ id: surface, surface }))}
        keyOf={({ id }) => id}
        columns={[
          {
            key: 'surface',
            head: t('numbers.matrix.surface_col'),
            share: 1.2,
            cell: ({ surface }) => (
              <Stack gap={2}>
                <Text weight={600}>{t(surfaceLabelKeys[surface])}</Text>
                <Text size="small" tone="faint">
                  {t(surfaceAboutKeys[surface])}
                </Text>
              </Stack>
            ),
          },
          ...products.map((product) => ({
            key: product.key,
            head: product.name,
            share: 1.4,
            cell: ({ surface }: { id: MatrixSurface; surface: MatrixSurface }) => (
              <Stack gap={4}>
                <Row gap={4}>
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: productColor(product.place),
                    }}
                  />
                </Row>
                {cellFor(product, surface)}
              </Stack>
            ),
          })),
        ]}
      />
    </Card>
  );
}
