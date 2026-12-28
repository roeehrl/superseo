/** Cost today by product, pace, most expensive run, median and 28-day total. Chapter 18b section 2.1. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Empty, Facts, Link, Rule, Stack, Text } from '@superseo/ui';
import { Split } from '@superseo/ui/charts';
import { shortId } from './shared.ts';

const { useGo } = screenHooks('Agents');

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const a = sorted[mid - 1] ?? 0;
  const b = sorted[mid] ?? 0;
  return (a + b) / 2;
}

export function CostTodayCard({
  budgetRead,
  ledgerRead,
  runsRead,
  dayStartedAt,
}: {
  budgetRead: Read<DataOf<'main', 'budget.get'>>;
  ledgerRead: Read<DataOf<'main', 'budget.ledger'>>;
  runsRead: Read<DataOf<'main', 'run.list'>>;
  dayStartedAt: string | null;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const todayNote = budgetRead.state === 'ready' ? format.money(budgetRead.data.spent.day_micros) : undefined;

  return (
    <Card
      level={2}
      title={t('agents.cost.title')}
      note={todayNote}
      anchor="cost"
      footer={
        <>
          <Text size="small" tone="dim">
            {t('agents.cost.footer')}
          </Text>
          <Button
            size="small"
            kind="ghost"
            label={t('agents.cost.budgets_link')}
            href={go.to('Control', {})}
          />
        </>
      }
    >
      <Reading read={budgetRead}>
        {(budget) => {
          const orgDayBudget = budget.budgets.find((b) => b.subject === 'organization' && b.period === 'day');
          const mostBudget = Math.max(
            orgDayBudget?.amount_micros ?? 0,
            ...budget.by_product.map((p) => p.day_micros),
          );
          const parts = budget.by_product.map((item) => {
            const productBudget =
              item.product === null
                ? orgDayBudget
                : budget.budgets.find(
                    (b) => b.subject === 'product' && b.subject_id === item.product?.id && b.period === 'day',
                  );
            return {
              id: item.product?.id ?? 'org',
              label: item.product?.name ?? t('agents.cost.org'),
              value: item.day_micros,
              says:
                productBudget !== undefined
                  ? t('agents.cost.of_budget', {
                      spent: format.money(item.day_micros),
                      budget: format.money(productBudget.amount_micros),
                    })
                  : format.money(item.day_micros),
              tone: item.product === null ? ('quiet' as const) : ('agent' as const),
            };
          });

          const allRuns = runsRead.state === 'ready' ? runsRead.data.items : [];
          const runs =
            dayStartedAt === null
              ? []
              : allRuns.filter((r) => (r.started_at ?? r.created_at) >= dayStartedAt);
          const isCapped = runsRead.state === 'ready' && runsRead.data.next_cursor !== null;
          const mostExpensive = runs.reduce<(typeof runs)[number] | null>(
            (best, one) =>
              best === null || one.cost_with_subagents_micros > best.cost_with_subagents_micros ? one : best,
            null,
          );
          const finishedCosts = runs
            .filter((r) => r.state === 'done')
            .map((r) => r.cost_with_subagents_micros);
          const medianCost = median(finishedCosts);

          const ledgerTotal = ledgerRead.state === 'ready' ? ledgerRead.data.total.cost_micros : null;

          return (
            <Stack gap={12}>
              {parts.length === 0 ? (
                <Empty>{t('agents.cost.none')}</Empty>
              ) : (
                <Split
                  label={t('agents.cost.split_label')}
                  parts={parts}
                  {...(mostBudget > 0 ? { most: mostBudget } : {})}
                />
              )}
              <Rule />
              {isCapped ? (
                <Text size="small" tone="faint">
                  {t('agents.cost.capped_note')}
                </Text>
              ) : null}
              <Facts
                items={[
                  ...(orgDayBudget !== undefined
                    ? [
                        {
                          key: 'pace',
                          term: t('agents.cost.pace'),
                          value: (
                            <Text size="small" face="mono">
                              {format.money(orgDayBudget.pace_micros)}
                            </Text>
                          ),
                        },
                      ]
                    : []),
                  ...(mostExpensive !== null
                    ? [
                        {
                          key: 'expensive',
                          term: t('agents.cost.most_expensive'),
                          value: (
                            <Link href={go.to('RunDetail', { run: mostExpensive.id })}>
                              {t('agents.cost.run_cost', {
                                id: shortId(mostExpensive.id),
                                cost: format.money(mostExpensive.cost_with_subagents_micros),
                              })}
                            </Link>
                          ),
                        },
                      ]
                    : []),
                  ...(medianCost !== null
                    ? [
                        {
                          key: 'median',
                          term: t('agents.cost.median'),
                          value: (
                            <Text size="small" face="mono">
                              {format.money(medianCost)}
                            </Text>
                          ),
                        },
                      ]
                    : []),
                  ...(ledgerTotal !== null
                    ? [
                        {
                          key: 'last28',
                          term: t('agents.cost.last_28'),
                          value: (
                            <Text size="small" face="mono">
                              {format.money(ledgerTotal)}
                            </Text>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
