/** What today cost against its budget, and the queue by group with its minutes. Chapter 18b section 6.7. */
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Card,
  Chip,
  Col,
  Display,
  Facts,
  HBar,
  Link,
  Mono,
  ProductDot,
  productColor,
  Row,
  Text,
} from '@superseo/ui';
import type { Queue } from './status.ts';

const { useGo } = screenHooks('PhoneStatus');

type Budget = DataOf<'main', 'budget.get'>;

export function Spent({ data }: { data: Budget }) {
  const { t, format } = useWords();
  const products = useProducts();
  const all = products.state === 'ready' ? products.data.items : [];
  const { budgets, spent, by_product, plan_day_limit_micros: plan, read_at } = data;
  const budget = budgets.find(({ subject, period }) => subject === 'organization' && period === 'day');
  const most = budget?.amount_micros ?? plan;
  const cost = spent.day_micros;
  const state = budget?.state ?? 'open';
  return (
    <Card title={t('phoneStatus.spent.title')} level={2} anchor="spent">
      <Col gap={8}>
        <Row wrap gap={8} align="baseline">
          <Display>{format.money(cost)}</Display>
          <Text size="small" tone="faint">
            {most === null
              ? t('phoneStatus.spent.no_budget')
              : t(budget === undefined ? 'phoneStatus.spent.plan' : 'phoneStatus.spent.of', {
                  budget: format.money(most),
                })}
          </Text>
          {state === 'open' ? null : (
            <Chip state={state === 'spent' ? 'foul' : 'watch'}>
              {t(state === 'spent' ? 'phoneStatus.spent.state.spent' : 'phoneStatus.spent.state.warned')}
            </Chip>
          )}
        </Row>
        {most === null || most === 0 ? null : (
          <HBar
            label={t('phoneStatus.spent.title')}
            share={Math.min(1, cost / most)}
            value={format.percent(cost / most)}
            state={state === 'spent' ? 'foul' : state === 'warned' ? 'watch' : 'sea'}
          />
        )}
        <Row wrap gap={12}>
          {by_product.map(({ product, day_micros }) => {
            const place = all.find(({ id }) => id === product?.id)?.place;
            return (
              <Row key={product?.id ?? 'none'} gap={6}>
                {place === undefined ? null : <ProductDot color={productColor(place)} />}
                <Text size="small">{product?.name ?? t('phoneStatus.spent.none')}</Text>
                <Mono size="small">{format.money(day_micros)}</Mono>
              </Row>
            );
          })}
        </Row>
        <Mono size="tiny" tone="faint">
          {t('phoneStatus.spent.source', { at: format.time(read_at) })}
        </Mono>
      </Col>
    </Card>
  );
}

const groups = [
  ['approve', 'phoneStatus.yours.approve', 'approve'],
  ['post_by_hand', 'phoneStatus.yours.by_hand', 'by_hand'],
  ['unblock', 'phoneStatus.yours.unblock', 'unblock'],
] as const;

export function Yours({ data }: { data: Queue }) {
  const { t, format } = useWords();
  const go = useGo();
  const rows = groups.map(([key, words, group]) => {
    const found = data.groups.find((one) => one.key === key);
    const all = [...(found?.tasks ?? []), ...(found?.others ?? [])];
    return {
      group,
      words,
      count: all.length,
      minutes: all.reduce((sum, one) => sum + (one.minutes ?? 0), 0),
    };
  });
  const count = rows.reduce((sum, row) => sum + row.count, 0);
  const minutes = rows.reduce((sum, row) => sum + row.minutes, 0);
  return (
    <Card
      title={t('phoneStatus.yours.title')}
      level={2}
      anchor="yours"
      footer={
        <Link href={go.to('PhoneToday', {})} anchor="open-today">
          {t('phoneStatus.yours.open')}
        </Link>
      }
    >
      {count === 0 ? (
        <Text size="small" tone="dim">
          {t('phoneStatus.yours.nothing')}
        </Text>
      ) : (
        <Col gap={8}>
          <Row wrap gap={8} align="baseline">
            <Display>{format.number(count)}</Display>
            {minutes === 0 ? null : (
              <Text size="small" tone="faint">
                {t('phoneStatus.yours.minutes', { count: minutes })}
              </Text>
            )}
          </Row>
          <Facts
            items={rows.map(({ group, words, count: of, minutes: time }) => ({
              key: group,
              term: t(words),
              value: (
                <Row wrap gap={8}>
                  <Link href={go.to('PhoneToday', { group })} anchor={`yours-${group}`}>
                    {format.number(of)}
                  </Link>
                  {time === 0 ? null : (
                    <Text size="small" tone="dim">
                      {t('phoneStatus.yours.minutes', { count: time })}
                    </Text>
                  )}
                </Row>
              ),
            }))}
          />
        </Col>
      )}
    </Card>
  );
}
