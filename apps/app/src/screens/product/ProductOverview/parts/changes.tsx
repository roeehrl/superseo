/**
 * The largest changes against the window before, each with its surface and how sure it is. What the Analyst read
 * comes first, in its own sentences. A number that moved, and that no insight speaks of, stands after them.
 */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Delta, Empty, List, ListRow, Row, Stack, Tag, Text } from '@superseo/ui';
import { askedWindow, useNumbers, useSurfaceName, useSurfacePage, type Window } from './overview.ts';

const { useReadPages, useGo } = screenHooks('ProductOverview');

type Insight = DataOf<'main', 'insight.list'>['items'][number];
type Queried = DataOf<'main', 'metric.query'>['items'][number];

const rungWords = {
  Counted: 'productOverview.rung.counted',
  Direction: 'productOverview.rung.direction',
  Holds: 'productOverview.rung.holds',
} as const satisfies Record<NonNullable<Insight['rung']>, string>;

/** The rest stands on the page of the numbers, which the last line names. */
const mostShown = 8;

const metricOf = (reference: string) => reference.split('?')[0] ?? '';

/** Whether its numbers are of this window. One that rests on no number of a window belongs to none. */
const isOf = ({ evidence }: Insight, { from, to }: { from: string; to: string }): boolean =>
  evidence.some((reference) => {
    const query = reference.split('?')[1];
    if (query === undefined) return false;
    const params = new URLSearchParams(query);
    return params.get('from') === from && params.get('to') === to;
  });

export function Changes({
  product,
  window,
  days,
}: {
  product: Product;
  window: Window;
  days: { readonly from: string; readonly to: string } | null;
}) {
  const { t, format } = useWords();
  const { say, movedOf } = useNumbers();
  const nameOf = useSurfaceName();
  const pageOf = useSurfacePage(product.key, window);
  const go = useGo();
  const insights = useReadPages(
    'insight.list',
    { product_id: product.id, states: ['new', 'acted'], limit: 200 },
    { events: ['insight.*'] },
  );
  const numbers = useReadPages(
    'metric.query',
    { product_id: product.id, window: askedWindow(window), limit: 200 },
    { events: ['placement.*', 'connection.*', 'lead.*'], idOf: ({ lineage }) => lineage },
  );
  const hasInsights = useEveryPage(insights);
  const hasNumbers = useEveryPage(numbers);

  const read = days === null ? [] : insights.items.filter((one) => isOf(one, days));
  const spokenOf = new Set(read.flatMap(({ evidence }) => evidence.map(metricOf)));
  const moved = numbers.items
    .filter(
      ({ metric, change, dimensions }) =>
        (change === 'up' || change === 'down') &&
        Object.keys(dimensions).length === 0 &&
        !spokenOf.has(metric),
    )
    .toSorted((one, other) => {
      if (one.percent_change !== null && other.percent_change !== null) {
        return Math.abs(other.percent_change) - Math.abs(one.percent_change);
      }
      if (one.percent_change === null && other.percent_change === null) {
        return Math.abs(other.difference ?? 0) - Math.abs(one.difference ?? 0);
      }
      // Small-count changes carry no percent_change (15 §11.1); keep them visible instead of sorting as 0.
      return one.percent_change === null ? -1 : 1;
    });
  const numberAt = (reference: string): Queried | undefined =>
    numbers.items.find(({ lineage }) => lineage === reference);

  const open = (surface: string, about: string) => (
    <Button
      label={t('productOverview.changes.open')}
      name={t('productOverview.changes.open_name', { surface: nameOf(surface), about })}
      size="small"
      href={pageOf(surface)}
    />
  );
  const delta = (value: Queried | undefined) => {
    if (value === undefined) return null;
    const { says, isUp } = movedOf(value);
    return says === null ? null : <Delta good={isUp}>{says}</Delta>;
  };

  const rows = [
    ...read.map((insight) => {
      const values = insight.evidence.flatMap((reference) => numberAt(reference) ?? []);
      const first = values.find(({ difference }) => difference !== null);
      return (
        <ListRow
          key={insight.id}
          title={insight.sentence}
          anchor={`change-${insight.id}`}
          top
          lead={<Tag>{nameOf(insight.surface)}</Tag>}
          trail={
            <Row gap={12}>
              {delta(first)}
              {open(insight.surface, insight.sentence)}
            </Row>
          }
        >
          <Stack gap={6}>
            {insight.mechanism === '' ? null : (
              <Text size="small" tone="dim">
                {insight.mechanism}
              </Text>
            )}
            <Row wrap gap={8}>
              {insight.rung === null ? (
                <Tag look="shallows">{t('productOverview.rung.fact')}</Tag>
              ) : (
                <Tag look="shallows">{t(rungWords[insight.rung])}</Tag>
              )}
              <Text size="small" tone="dim">
                {insight.confidence_reason}
              </Text>
            </Row>
            {values.length === 0 ? null : (
              <SourceMark
                from={[...new Map(values.map((one) => [one.source, one])).values()].map(
                  ({ source, last_day }) => ({ source, through: last_day }),
                )}
              />
            )}
          </Stack>
        </ListRow>
      );
    }),
    ...moved.flatMap((value) => {
      const now = say(value);
      if (now === null) return [];
      const title =
        value.previous === null
          ? t('productOverview.changes.moved_no_before', { name: value.name, now })
          : t('productOverview.changes.moved', {
              name: value.name,
              now,
              before: format.number(value.previous, { maximumFractionDigits: 1 }),
            });
      return [
        <ListRow
          key={value.lineage}
          title={title}
          anchor={`change-${value.metric}`}
          top
          lead={<Tag>{nameOf(value.surface)}</Tag>}
          trail={
            <Row gap={12}>
              {delta(value)}
              {open(value.surface, title)}
            </Row>
          }
          meta={
            <SourceMark
              from={[{ source: value.source, through: value.last_day }]}
              lineage={{ metric: value.metric, product: product.key, window }}
              {...(value.is_provisional ? { note: t('productOverview.changes.provisional') } : {})}
            />
          }
        />,
      ];
    }),
  ];
  const shown = rows.slice(0, mostShown);
  const before = numbers.beside?.previous_window ?? null;
  const title = t('productOverview.changes.title');
  return (
    <Card
      title={title}
      level={2}
      body="flush"
      anchor="changes"
      note={
        before === null
          ? undefined
          : t('productOverview.changes.against', { from: format.day(before.from), to: format.day(before.to) })
      }
      actions={
        <Button
          label={t('productOverview.changes.insights')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Insights', { product: product.key })}
          anchor="open-insights"
        />
      }
      footer={
        rows.length <= mostShown ? undefined : (
          <Text size="small" tone="dim">
            {t('productOverview.changes.more', { count: rows.length - mostShown })}
          </Text>
        )
      }
    >
      <ListReading read={insights} empty={null}>
        {() => null}
      </ListReading>
      <ListReading read={numbers} empty={null}>
        {() => null}
      </ListReading>
      {shown.length > 0 ? (
        <List label={title}>{shown}</List>
      ) : hasInsights && hasNumbers && days !== null ? (
        numbers.items.length === 0 ? (
          <Row pad={16}>
            <MissingNumber gone={{ gap: 'not_in_yet', why: t('productOverview.changes.no_numbers') }} />
          </Row>
        ) : (
          <Empty icon="trend">{t('productOverview.changes.none')}</Empty>
        )
      ) : null}
    </Card>
  );
}
