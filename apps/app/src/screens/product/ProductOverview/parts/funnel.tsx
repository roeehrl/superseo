/**
 * The steps from being seen to the main outcome of the product's type (15 section 17), and the leads by stage where
 * the type has leads. A step that nothing reports is a gap, and never a zero.
 */
import { gapWord, stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Delta,
  Eyebrow,
  Grow,
  type Kpi,
  Kpis,
  Link,
  Row,
  Stack,
  Text,
  useTheme,
  Way,
} from '@superseo/ui';
import { Drawing, linearScale, type Shape, Spark, SurveyMark, tones } from '@superseo/ui/charts';
import { askedWindow, useNumbers, type Window } from './overview.ts';

const { useRead, useGo } = screenHooks('ProductOverview');

const keepDayTogether = (day: string) => day.replaceAll(' ', '\u00a0');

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

type Queried = DataOf<'main', 'metric.query'>['items'][number];
type ProductType = NonNullable<Product['type']>;

interface Step {
  readonly key: keyof typeof stepWords;
  /** Added up where a step has several, such as two stores. Empty: nothing in the catalog reports it. */
  readonly metrics: readonly string[];
}

const productTypeWords = {
  store_app: 'product_type.store_app',
  browser_extension: 'product_type.browser_extension',
  desktop_plugin: 'product_type.desktop_plugin',
  open_source: 'product_type.open_source',
  appliance: 'product_type.appliance',
  business_platform: 'product_type.business_platform',
} as const satisfies Record<ProductType, string>;

const stepWords = {
  impressions: { name: 'productOverview.step.impressions', about: 'productOverview.about.impressions' },
  store_shown: { name: 'productOverview.step.impressions', about: 'productOverview.about.store_shown' },
  page_views: { name: 'productOverview.step.page_views', about: 'productOverview.about.page_views' },
  installs: { name: 'productOverview.step.installs', about: 'productOverview.about.installs' },
  first_use: { name: 'productOverview.step.first_use', about: 'productOverview.about.first_use' },
  kept: { name: 'productOverview.step.kept', about: 'productOverview.about.kept' },
  weekly_users: { name: 'productOverview.step.weekly_users', about: 'productOverview.about.weekly_users' },
  uninstalls: { name: 'productOverview.step.uninstalls', about: 'productOverview.about.uninstalls' },
  visits: { name: 'productOverview.step.visits', about: 'productOverview.about.visits' },
  downloads: { name: 'productOverview.step.downloads', about: 'productOverview.about.downloads' },
  first_runs: { name: 'productOverview.step.first_runs', about: 'productOverview.about.first_runs' },
  visitors: { name: 'productOverview.step.visitors', about: 'productOverview.about.visitors' },
  cloners: { name: 'productOverview.step.cloners', about: 'productOverview.about.cloners' },
  stars: { name: 'productOverview.step.stars', about: 'productOverview.about.stars' },
  outside_work: { name: 'productOverview.step.outside_work', about: 'productOverview.about.outside_work' },
  contributors: { name: 'productOverview.step.contributors', about: 'productOverview.about.contributors' },
  demos: { name: 'productOverview.step.demos', about: 'productOverview.about.demos' },
  pilots: { name: 'productOverview.step.pilots', about: 'productOverview.about.pilots' },
  customers: { name: 'productOverview.step.customers', about: 'productOverview.about.customers' },
} as const satisfies Record<string, { name: string; about: string }>;

const funnels: Readonly<Record<ProductType, readonly Step[]>> = {
  store_app: [
    { key: 'store_shown', metrics: ['appstore.impressions'] },
    { key: 'page_views', metrics: ['appstore.page_views', 'play.listing_visitors'] },
    { key: 'installs', metrics: ['appstore.first_downloads', 'play.installs'] },
    { key: 'first_use', metrics: ['appstore.sessions'] },
    { key: 'kept', metrics: ['appstore.kept_7d'] },
  ],
  browser_extension: [
    { key: 'store_shown', metrics: ['cws.impressions'] },
    { key: 'page_views', metrics: ['cws.page_views'] },
    { key: 'installs', metrics: ['cws.installs'] },
    { key: 'weekly_users', metrics: ['cws.users'] },
    { key: 'uninstalls', metrics: ['cws.uninstalls'] },
  ],
  desktop_plugin: [
    { key: 'visits', metrics: ['site.sessions'] },
    { key: 'downloads', metrics: ['site.key_events'] },
    { key: 'first_runs', metrics: [] },
  ],
  open_source: [
    { key: 'visitors', metrics: ['github.visitors'] },
    { key: 'cloners', metrics: ['github.cloners'] },
    { key: 'stars', metrics: ['github.stars'] },
    { key: 'outside_work', metrics: ['github.outside_issues', 'github.outside_prs'] },
    { key: 'contributors', metrics: ['github.new_contributors'] },
  ],
  appliance: [
    { key: 'impressions', metrics: ['search.impressions'] },
    { key: 'visits', metrics: ['site.sessions'] },
    { key: 'demos', metrics: ['site.key_events'] },
    { key: 'pilots', metrics: ['outcome.trial_started'] },
    { key: 'customers', metrics: ['outcome.customer'] },
  ],
  business_platform: [
    { key: 'impressions', metrics: ['search.impressions'] },
    { key: 'visits', metrics: ['site.sessions'] },
    { key: 'demos', metrics: ['site.key_events'] },
    { key: 'customers', metrics: ['outcome.customer'] },
  ],
};

/** One value for each metric of a step: the one that is split by nothing, or all of its parts. */
const valuesOf = ({ metrics }: Step, items: readonly Queried[]): readonly Queried[] =>
  metrics.flatMap((metric) => {
    const all = items.filter((one) => one.metric === metric);
    const whole = all.filter(({ dimensions }) => Object.keys(dimensions).length === 0);
    return whole.length > 0 ? whole : all;
  });

function Funnel({ product, window }: { product: Product; window: Window }) {
  const { t, format, locale } = useWords();
  const { movedOf } = useNumbers();
  const go = useGo();
  // A product without a type is still being set up, and that opens another page.
  const type = product.type ?? 'business_platform';
  const steps = funnels[type];
  const read = useRead(
    'metric.query',
    {
      product_id: product.id,
      metrics: steps.flatMap(({ metrics }) => [...metrics]),
      window: askedWindow(window),
      series: 'day',
      limit: 200,
    },
    { events: ['placement.*', 'lead.*', 'connection.*'] },
  );

  const cellOf = (step: Step, place: number, items: readonly Queried[]): Kpi => {
    const words = stepWords[step.key];
    const values = valuesOf(step, items);
    const known = values.filter(({ value }) => value !== null);
    const missing = values.filter(({ value }) => value === null);
    const isPartial = known.length > 0 && missing.length > 0;
    const isComplete = known.length > 0 && missing.length === 0;
    const [first] = missing.length > 0 ? missing : values;
    const isOff = known.length === 0 && first?.state === 'not_connected';
    const hasAnyOff = missing.some(({ state }) => state === 'not_connected');
    const [only] = known;
    const moved = only !== undefined && isComplete && known.length === 1 ? movedOf(only) : null;
    const series = only !== undefined && isComplete && known.length === 1 ? (only.series ?? []) : [];
    const gapOf = (one: Queried | undefined) => {
      if (one?.state === 'withheld' && one.state_text !== null) return one.state_text;
      return gapWord(
        locale,
        one?.state === 'not_connected' ? 'not_connected' : one === undefined ? 'not_reported' : 'not_in_yet',
      );
    };
    return {
      key: step.key,
      anchor: `funnel-${step.key}`,
      label: t('productOverview.funnel.step', { n: place + 1, name: t(words.name) }),
      value: isComplete ? format.number(known.reduce((sum, { value }) => sum + (value ?? 0), 0)) : '',
      ...(isComplete
        ? {}
        : {
            gap: isPartial ? t('productOverview.funnel.incomplete') : gapOf(first),
          }),
      drawing: (
        <Stack gap={4}>
          {moved === null && series.length < 2 ? null : (
            <Row wrap align="center" gap={12}>
              {series.length < 2 ? null : (
                <MetricSpark values={series.map(({ value }) => value)} label={t(words.name)} />
              )}
              {moved?.says == null ? null : <Delta good={moved.isUp}>{moved.says}</Delta>}
            </Row>
          )}
          {known.length >= 2 || isPartial
            ? known.map((one) => (
                <Text key={one.lineage} size="small" tone="dim">
                  {t('productOverview.funnel.part', {
                    name: one.name,
                    source: one.source,
                    value: format.number(one.value ?? 0),
                  })}
                </Text>
              ))
            : null}
          {isPartial
            ? missing.map((one) => (
                <Text key={one.lineage} size="small" tone="dim">
                  {t('productOverview.funnel.part_gap', {
                    name: one.name,
                    source: one.source,
                    gap: gapOf(one),
                  })}
                </Text>
              ))
            : null}
        </Stack>
      ),
      source: (
        <Stack gap={4}>
          <Text size="small" tone="dim">
            {t(words.about)}
          </Text>
          {isComplete || first?.state_text == null ? null : (
            <Text size="small" tone="dim">
              {first.state_text}
            </Text>
          )}
          {isOff || hasAnyOff ? (
            <Link size="small" href={go.to('Connections', {})}>
              {t('productOverview.connect')}
            </Link>
          ) : null}
          {known.map((one) => (
            <SurveyMark
              key={one.lineage}
              from={[
                {
                  source: one.source,
                  ...(one.last_day === null
                    ? {}
                    : {
                        date: t('productOverview.to_day', {
                          day: keepDayTogether(format.day(one.last_day)),
                        }),
                      }),
                },
              ]}
              href={go.to('NumberLineage', { metric: one.metric, product: product.key, window })}
              opens={t('productOverview.funnel.open_lineage')}
            />
          ))}
        </Stack>
      ),
    };
  };

  return (
    <Reading read={read}>
      {({ items }) => <Kpis items={steps.map((step, place) => cellOf(step, place, items))} />}
    </Reading>
  );
}

const stages = ['found', 'qualified', 'in_sequence', 'replied', 'in_conversation', 'won', 'closed'] as const;

/** How many leads stand at each stage. They are places and no steps that were done, so each says its count alone. */
function Pipeline({ product }: { product: Product }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  // One row is asked for: the counts beside it are over all of them.
  const read = useRead('lead.list', { product_id: product.id, limit: 1 }, { events: ['lead.*'] });
  const said = t('productOverview.pipeline.stage');
  return (
    <Stack gap={12} anchor="pipeline" label={t('productOverview.pipeline.title')}>
      <Reading read={read}>
        {({ counts }) => (
          <Stack gap={12}>
            <Row wrap gap={12}>
              <Eyebrow>{t('productOverview.pipeline.count', { count: counts.all })}</Eyebrow>
              <Grow />
              <Link href={go.to('Leads', { product: product.key })} size="small" anchor="open-leads">
                {t('productOverview.pipeline.open')}
              </Link>
            </Row>
            {counts.all === 0 ? (
              <Text size="small" tone="dim">
                {t('productOverview.pipeline.none')}
              </Text>
            ) : (
              <Way
                label={t('productOverview.pipeline.title')}
                words={{ done: said, now: said, ahead: said, failed: said }}
                steps={stages.map((stage) => ({
                  key: stage,
                  label: format.number(counts.by_stage[stage]),
                  note: stateWord(locale, 'leads', stage),
                  state:
                    stage === 'won' || stage === 'closed'
                      ? 'ahead'
                      : stage === 'in_conversation'
                        ? 'now'
                        : 'done',
                  anchor: `stage-${stage}`,
                }))}
              />
            )}
          </Stack>
        )}
      </Reading>
    </Stack>
  );
}

export function FunnelCard({
  product,
  window,
  days,
  hasLeads,
}: {
  product: Product;
  window: Window;
  days: { readonly from: string; readonly to: string } | null;
  hasLeads: boolean;
}) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const go = useGo();
  return (
    <Card
      title={t('productOverview.funnel.title')}
      level={2}
      note={
        product.type === null || days === null
          ? undefined
          : t('productOverview.funnel.note', {
              type: t(productTypeWords[product.type]),
              from: format.day(days.from),
              to: format.day(days.to),
            })
      }
      actions={
        <Button
          label={t('productOverview.funnel.numbers')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('ProductNumbers', { product: product.key, window })}
          anchor="open-numbers"
        />
      }
      body={width === 'phone' ? 'tight' : 'normal'}
      anchor="funnel"
    >
      <Stack gap={24}>
        <Funnel product={product} window={window} />
        {hasLeads ? <Pipeline product={product} /> : null}
      </Stack>
    </Card>
  );
}
