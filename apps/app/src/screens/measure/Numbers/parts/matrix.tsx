/** KPIs with the 3-rung confidence ladder and the products-against-surfaces matrix. Chapter 18a section 12.1. */
import { screenHooks, useWords } from '@superseo/screens/define';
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
  hasSurface,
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

function deltaFor(
  item: MetricQueried,
  format: ReturnType<typeof useWords>['format'],
  t: ReturnType<typeof useWords>['t'],
): { text: string; good: boolean | null } | null {
  if (item.difference === null) return null;
  const isRate = item.unit === 'share' || item.unit === 'rate';
  const signed = (n: number) => format.number(n, { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
  const text = isRate
    ? t('numbers.points', { points: signed(item.difference * 100) })
    : item.percent_change !== null
      ? format.number(item.percent_change, {
          style: 'percent',
          maximumFractionDigits: 0,
          signDisplay: 'exceptZero',
        })
      : signed(item.difference);
  const rawGood = item.change === 'up' ? true : item.change === 'down' ? false : null;
  return { text, good: rawGood === null ? null : lowerIsBetter.has(item.metric) ? !rawGood : rawGood };
}

function sumMetric(items: readonly MetricQueried[], metrics: readonly string[]): MetricQueried | null {
  const matched = items.filter(
    (one) => metrics.includes(one.metric) && Object.keys(one.dimensions).length === 0,
  );
  if (matched.length === 0) return null;
  if (matched.length === 1) return matched[0] ?? null;
  const known = matched.filter((one) => one.value !== null);
  const first = matched[0];
  if (first === undefined) return null;
  if (known.length === 0) return first;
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
      .sort()
      .at(-1) ?? null;
  return {
    ...first,
    value,
    previous,
    difference,
    percent_change,
    state: 'ok',
    last_day: lastDay,
    source: [...new Set(known.map((one) => one.source))].join(' · '),
  };
}

export function HeadlineKpis({
  items,
  window,
  firstProductKey,
}: {
  items: readonly MetricQueried[];
  window: NumbersWindow;
  firstProductKey: string | undefined;
}) {
  const { t, format } = useWords();
  const defs: readonly { key: string; label: string; metrics: readonly string[] }[] = [
    { key: 'search', label: t('numbers.kpi.search'), metrics: ['search.clicks'] },
    { key: 'answers', label: t('numbers.kpi.answers'), metrics: ['answers.named'] },
    {
      key: 'stores',
      label: t('numbers.kpi.stores'),
      metrics: ['appstore.first_downloads', 'play.installs'],
    },
    { key: 'outcomes', label: t('numbers.kpi.outcomes'), metrics: ['outcome.customer'] },
  ];

  const kpis: Kpi[] = defs.map(({ key, label, metrics }) => {
    const item = sumMetric(items, metrics);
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
    const isRate = item.unit === 'share' || item.unit === 'rate';
    const delta = deltaFor(item, format, t);
    const rung = rungOf(item);
    const note =
      rung === 'holds'
        ? t('numbers.ladder.note_holds')
        : rung === 'direction'
          ? t('numbers.ladder.note_direction')
          : t('numbers.ladder.note_counted');
    const lineage: Readonly<Record<string, string>> =
      firstProductKey === undefined
        ? { metric: item.metric, window: narrowWindow(window) }
        : { metric: item.metric, product: firstProductKey, window: narrowWindow(window) };
    return {
      key,
      anchor: `kpi-${key}`,
      label,
      value: isRate ? format.percent(item.value, 0) : format.number(item.value),
      drawing: (
        <Stack gap={8}>
          <Row wrap gap={8}>
            {delta === null ? null : <Delta good={delta.good}>{delta.text}</Delta>}
            {item.previous === null ? null : (
              <Text size="tiny" tone="faint">
                {t('numbers.was', {
                  value: isRate ? format.percent(item.previous, 0) : format.number(item.previous),
                })}
              </Text>
            )}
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
            item.low !== null && item.high !== null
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
): string {
  const w = narrowWindow(window);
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
      return go.to('Leads', { product: productKey });
    default:
      return go.to('ProductNumbers', { product: productKey, window: w });
  }
}

export function MatrixCard({
  products,
  items,
  window,
}: {
  products: readonly Product[];
  items: readonly MetricQueried[];
  window: NumbersWindow;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const firstProduct = products[0];

  const cellFor = (product: Product, surface: MatrixSurface) => {
    const anchor = `cell-${product.key}-${surface}`;
    if (!hasSurface(product, surface)) {
      return (
        <View testID={anchor}>
          <Text size="small" tone="faint">
            {t('numbers.not_a_surface')}
          </Text>
        </View>
      );
    }
    const forProduct = items.filter((one) => one.product_id === product.id);
    const cell = sumMetric(forProduct, primaryMetricBySurface[surface]);
    if (cell === null || cell.state === 'not_connected') {
      return (
        <View testID={anchor}>
          <MissingNumber
            gone={{
              gap: 'not_connected',
              why: cell?.state_text ?? undefined,
              connection: true,
            }}
          />
        </View>
      );
    }
    if (cell.value === null) {
      if (cell.state === 'withheld') {
        return (
          <View testID={anchor}>
            <MissingNumber gone={{ under: 5 }} />
          </View>
        );
      }
      return (
        <View testID={anchor}>
          <MissingNumber
            gone={{
              gap: cell.state === 'turned_off' ? 'not_connected' : 'not_in_yet',
              why: cell.state_text ?? undefined,
            }}
          />
        </View>
      );
    }
    const isRate = cell.unit === 'share' || cell.unit === 'rate';
    const delta = deltaFor(cell, format, t);
    const lineageHref = go.to('NumberLineage', {
      metric: cell.metric,
      product: product.key,
      window: narrowWindow(window),
    });
    const surfaceHref = surfacePageFor(go, surface, product.key, window);
    return (
      <Stack gap={4} anchor={anchor}>
        {isRate && cell.low !== null && cell.high !== null ? (
          <Sounding
            value={cell.value}
            low={cell.low}
            high={cell.high}
            says={format.percent(cell.value, 0)}
            range={`${Math.round(cell.low * 100)}–${Math.round(cell.high * 100)}`}
            label={`${cell.name}: ${format.shareWithRange(cell.value, cell.low, cell.high)}`}
          />
        ) : (
          <Row wrap gap={8}>
            <Link href={surfaceHref} anchor={`open-${product.key}-${surface}`}>
              <Text size="large" weight={600}>
                {isRate ? format.percent(cell.value, 0) : format.number(cell.value)}
              </Text>
            </Link>
            {delta === null ? null : <Delta good={delta.good}>{delta.text}</Delta>}
            {cell.previous === null ? null : (
              <Text size="tiny" tone="faint">
                {t('numbers.was', {
                  value: isRate ? format.percent(cell.previous, 0) : format.number(cell.previous),
                })}
              </Text>
            )}
          </Row>
        )}
        {cell.is_provisional ? <Chip state="watch">{t('numbers.provisional')}</Chip> : null}
        <SourceMark
          from={[{ source: cell.source, through: cell.last_day }]}
          lineage={{ metric: cell.metric, product: product.key, window }}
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
              href={go.to('ProductNumbers', { product: firstProduct.key, window: narrowWindow(window) })}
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
