/** One figure for each surface in use, by product, with its change, its source and its date. Chapter 15. */
import { ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Card, Cols, Link, ProductDot, productColor, Row, Stack, Text } from '@superseo/ui';
import { Sounding, Spark } from '@superseo/ui/charts';

const { useRead, useReadPages, useGo } = screenHooks('Main');

type Value = DataOf<'main', 'metric.query'>['items'][number];
type Share = DataOf<'main', 'sample.share'>['items'][number];

/** The stores and the code host have a figure each: a product is in some of them, and seldom in all. */
const reached = ['appstore.first_downloads', 'play.installs', 'cws.installs', 'github.stars'] as const;
const metrics = ['search.clicks', ...reached, 'conversations.started'] as const;

const wayOf = { up: 'main.figure.up', down: 'main.figure.down', flat: 'main.figure.flat' } as const;

/** The change against as long before, with the range where it is a share. Too few of it is no change. */
function useChange() {
  const { t, format } = useWords();
  return ({ percent_change, difference }: Value): string | null => {
    if (percent_change !== null)
      return t(wayOf[percent_change > 0 ? 'up' : percent_change < 0 ? 'down' : 'flat'], {
        by: format.percent(Math.abs(percent_change)),
      });
    if (difference === null) return null;
    return t(wayOf[difference > 0 ? 'up' : difference < 0 ? 'down' : 'flat'], {
      by: format.number(Math.abs(difference)),
    });
  };
}

function ProductName({ product }: { product: Product | undefined }) {
  return product === undefined ? null : (
    <Row gap={6}>
      <ProductDot color={productColor(product.place)} />
      <Text size="small" tone="dim">
        {product.name}
      </Text>
    </Row>
  );
}

function OneValue({ value, product }: { value: Value; product: Product | undefined }) {
  const { format } = useWords();
  const changeOf = useChange();
  const change = changeOf(value);
  return (
    <Stack gap={2}>
      <ProductName product={product} />
      {value.value === null ? (
        <MissingNumber
          gone={
            value.state === 'withheld'
              ? { under: 5 }
              : value.state === 'under_floor'
                ? {
                    gap: 'not_reported',
                    ...(value.state_text === null ? {} : { why: value.state_text }),
                  }
                : value.state === 'not_connected' || value.state === 'turned_off'
                  ? {
                      gap: 'not_connected',
                      connection: true,
                      ...(value.state_text === null ? {} : { why: value.state_text }),
                    }
                  : {
                      gap: 'not_in_yet',
                      ...(value.state_text === null ? {} : { why: value.state_text }),
                    }
          }
        />
      ) : (
        <Row wrap gap={8} align="end" justify="spread">
          <Row wrap gap={8} align="end">
            <Text size="figure">{format.number(value.value)}</Text>
            {change === null ? null : <Text size="small">{change}</Text>}
          </Row>
          {value.series !== null && value.series.length > 1 ? (
            <Spark
              values={value.series.map((point) => point.value)}
              tone={
                value.percent_change !== null && value.percent_change < 0
                  ? 'foul'
                  : value.percent_change !== null && value.percent_change > 0
                    ? 'fair'
                    : 'ours'
              }
              width={72}
              height={22}
            />
          ) : null}
        </Row>
      )}
      {value.value !== null && value.state_text !== null ? (
        <Text size="tiny" tone="dim">
          {value.state_text}
        </Text>
      ) : null}
      <SourceMark
        from={[{ source: value.source, through: value.last_day }]}
        lineage={{
          metric: value.metric,
          window: `${value.window.from}_${value.window.to}`,
          ...(product === undefined ? {} : { product: product.key }),
        }}
      />
    </Stack>
  );
}

function OneShare({ share, product }: { share: Share; product: Product | undefined }) {
  const { t, format } = useWords();
  const { value, low, high, count, base, state_text, window } = share;
  return (
    <Stack gap={2}>
      <ProductName product={product} />
      {value === null ? (
        // Too few for a share. How many of how many is known all the same.
        base === 0 ? (
          <MissingNumber gone={{ gap: 'not_in_yet', ...(state_text === null ? {} : { why: state_text }) }} />
        ) : (
          <Stack gap={2}>
            <Text>{t('main.figure.of', { named: format.number(count), count: base })}</Text>
            {state_text === null ? null : (
              <Text size="tiny" tone="dim">
                {state_text}
              </Text>
            )}
          </Stack>
        )
      ) : (
        <Sounding
          value={value}
          low={low ?? undefined}
          high={high ?? undefined}
          says={format.percent(value)}
          range={
            low === null || high === null
              ? undefined
              : t('main.figure.range', { low: format.percent(low), high: format.percent(high) })
          }
          label={t('main.figure.named_in', {
            name: product?.name ?? share.name,
            share: format.percent(value),
            count: base,
          })}
        />
      )}
      <SourceMark
        from={[{ source: t('main.figure.sampled'), through: window.to }]}
        note={t('main.figure.answers', { count: base })}
        lineage={{
          metric: 'answers.named',
          window: `${window.from}_${window.to}`,
          ...(product === undefined ? {} : { product: product.key }),
        }}
      />
    </Stack>
  );
}

export function Figures({
  product_id,
  products,
}: {
  product_id: string | undefined;
  products: readonly Product[];
}) {
  const { t } = useWords();
  const go = useGo();
  const of = product_id === undefined ? {} : { product_id };
  const values = useReadPages(
    'metric.query',
    { ...of, metrics: [...metrics], window: '28d', series: 'day', limit: 200 },
    {
      events: ['placement.*', 'thread.*', 'connection.*'],
      idOf: (row: Value) => `${row.metric}\n${row.product_id ?? ''}\n${JSON.stringify(row.dimensions)}`,
    },
  );
  useEveryPage(values);
  const shares = useRead('sample.share', { ...of, by: 'engine' }, { events: ['round.*'] });
  const productOf = (id: string | null) =>
    products.length < 2 ? undefined : products.find((one) => one.id === id);
  const named = (
    <Card title={t('main.figure.named')} level={2} anchor="figure-answers.named">
      <Reading read={shares}>
        {({ items }) => {
          const across = items.filter(({ engine, metric }) => engine === null && metric === 'answers.named');
          return across.length === 0 ? (
            <Text size="small" tone="dim">
              {t('main.figure.not_sampled')}
            </Text>
          ) : (
            <Stack gap={12}>
              {across.map((share) => (
                <OneShare key={share.product_id} share={share} product={productOf(share.product_id)} />
              ))}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
  return (
    <Stack gap={8}>
      {values.state === 'ready' ? null : <Cols min={240}>{named}</Cols>}
      <ListReading read={values} empty={<Cols min={240}>{named}</Cols>}>
        {(items) => {
          const inUse = (metric: string) =>
            items.filter(
              (one) => one.metric === metric && one.state !== 'not_connected' && one.state !== 'turned_off',
            );
          // A surface that nobody connected keeps one line, with the way to connect it.
          const shown = (metric: string) => {
            const used = inUse(metric);
            return used.length > 0 ? used : items.filter((one) => one.metric === metric).slice(0, 1);
          };
          const names = (metric: string) => items.find((one) => one.metric === metric)?.name;
          const cards = [
            'search.clicks',
            ...reached.filter((metric) => inUse(metric).length > 0),
            'conversations.started',
          ];
          return (
            <Cols min={240}>
              {named}
              {cards.map((key) => {
                const name = names(key);
                return name === undefined ? null : (
                  <Card
                    key={key}
                    title={name}
                    level={2}
                    note={t('main.figure.days')}
                    anchor={`figure-${key}`}
                  >
                    <Stack gap={12}>
                      {shown(key).map((value) => (
                        <OneValue
                          key={`${value.product_id} ${JSON.stringify(value.dimensions)}`}
                          value={value}
                          product={productOf(value.product_id)}
                        />
                      ))}
                    </Stack>
                  </Card>
                );
              })}
            </Cols>
          );
        }}
      </ListReading>
      <Row>
        <Link href={go.to('Numbers', {})}>{t('main.figure.all')}</Link>
      </Row>
    </Stack>
  );
}
