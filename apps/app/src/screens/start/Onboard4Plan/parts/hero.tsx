/** Hero split for Onboard4Plan: what runs alone, effort/budget, and key dates (18a §7.5, §14 row 38). */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Card,
  Col,
  Cols,
  Empty,
  Field,
  HBar,
  Input,
  MainAside,
  Row,
  Stack,
  Text,
  Timeline,
  type TimelineItem,
} from '@superseo/ui';
import { Contours } from '@superseo/ui/charts';
import { useState } from 'react';

const { useAct } = screenHooks('Onboard4Plan');

type PlanData = DataOf<'main', 'plan.get'>;
type BudgetData = DataOf<'main', 'budget.get'>;

const surfaceKey = {
  search: 'onboard4Plan.surface.search',
  answers: 'onboard4Plan.surface.answers',
  stores: 'onboard4Plan.surface.stores',
  oss: 'onboard4Plan.surface.oss',
  communities: 'onboard4Plan.surface.communities',
  outreach: 'onboard4Plan.surface.outreach',
  site: 'onboard4Plan.surface.site',
  platform: 'onboard4Plan.surface.platform',
} as const satisfies Record<string, string>;

export function PlanHero({
  productId,
  plan,
  budget,
  initialMinutes,
}: {
  productId: string;
  plan: PlanData;
  budget: BudgetData | null;
  initialMinutes: number;
}) {
  const { t, format } = useWords();
  const [minutesInput, setMinutesInput] = useState(String(initialMinutes));
  const update = useAct('product.update', { refresh: ['product.list', 'plan.get'] });

  const aloneItems = plan.items.filter((item) => item.runs.how === 'alone');
  const bySurface = new Map<string, { alone: number; total: number }>();
  for (const item of plan.items) {
    const entry = bySurface.get(item.surface) ?? { alone: 0, total: 0 };
    entry.total += 1;
    if (item.runs.how === 'alone') entry.alone += 1;
    bySurface.set(item.surface, entry);
  }

  const dates: TimelineItem[] = [];
  for (const item of plan.items) {
    if (item.blocked_until !== null) {
      dates.push({
        key: `${item.id}-blocked`,
        when: format.day(item.blocked_until),
        title: item.title,
        ...(item.blocked_on !== null ? { detail: item.blocked_on } : {}),
        state: 'sea',
        stateLabel: t('onboard4Plan.dates.opens', { day: format.day(item.blocked_until) }),
      });
    }
  }
  dates.sort((a, b) => a.when.localeCompare(b.when));

  const dailyBudget = budget?.budgets.find((b) => b.period === 'day') ?? null;
  const parsedMinutes = Number.parseInt(minutesInput, 10);
  const validMinutes = Number.isInteger(parsedMinutes) && parsedMinutes >= 0;

  return (
    <MainAside
      width="normal"
      aside={
        <Card title={t('onboard4Plan.dates.title')} level={2}>
          {dates.length === 0 ? (
            <Empty icon="calendar">{t('onboard4Plan.dates.empty')}</Empty>
          ) : (
            <Timeline label={t('onboard4Plan.dates.title')} items={dates.slice(0, 6)} />
          )}
        </Card>
      }
    >
      <Card level={2} ground="card">
        <Contours>
          <Stack gap={20}>
            <Col gap={8} anchor="alone" label={t('onboard4Plan.alone.title')}>
              <Text size="tiny" face="mono" tone="faint">
                {t('onboard4Plan.alone.title')}
              </Text>
              <Text weight={600} size="large">
                {t('onboard4Plan.alone.summary', {
                  alone: aloneItems.length,
                  total: plan.items.length,
                })}
              </Text>
              <Stack gap={4}>
                {[...bySurface.entries()].map(([surface, counts]) => {
                  const key = surfaceKey[surface as keyof typeof surfaceKey];
                  const label = key !== undefined ? t(key) : surface;
                  return (
                    <HBar
                      key={surface}
                      label={label}
                      share={counts.total > 0 ? counts.alone / counts.total : 0}
                      value={`${counts.alone}/${counts.total}`}
                      state="sea"
                    />
                  );
                })}
              </Stack>
            </Col>

            <Col gap={12} anchor="effort" label={t('onboard4Plan.effort.title')}>
              <Text size="tiny" face="mono" tone="faint">
                {t('onboard4Plan.effort.title')}
              </Text>
              <Cols min={160} gap={12}>
                <Col gap={2}>
                  <Text size="figure" face="title" weight={600}>
                    {format.number(plan.totals.weekly_minutes)}
                  </Text>
                  <Text size="small" tone="dim">
                    {t('onboard4Plan.effort.weekly', { minutes: plan.totals.weekly_minutes })}
                  </Text>
                </Col>
                <Col gap={2}>
                  <Text size="tiny" tone="faint">
                    {t('onboard4Plan.effort.once')}
                  </Text>
                  <Text weight={600}>
                    {t('onboard4Plan.effort.once_value', { minutes: plan.totals.once_minutes })}
                  </Text>
                </Col>
                <Col gap={2}>
                  <Text size="tiny" tone="faint">
                    {t('onboard4Plan.effort.by_hand')}
                  </Text>
                  <Text weight={600}>
                    {t('onboard4Plan.effort.by_hand_value', { minutes: plan.totals.by_hand_minutes })}
                  </Text>
                </Col>
                <Col gap={2}>
                  <Text size="tiny" tone="faint">
                    {t('onboard4Plan.effort.cost')}
                  </Text>
                  <Text weight={600}>
                    {t('onboard4Plan.effort.cost_value', {
                      cost: format.money(plan.totals.cost_cents * 10_000),
                    })}
                  </Text>
                  {dailyBudget !== null ? (
                    <Text size="tiny" tone="faint">
                      {t('onboard4Plan.effort.budget_day', {
                        amount: format.money(dailyBudget.amount_micros),
                      })}
                    </Text>
                  ) : null}
                </Col>
              </Cols>

              <ActAnswer
                act={update}
                label={t('onboard4Plan.effort.save')}
                done={t('onboard4Plan.effort.saved')}
              />
              <Row gap={8} align="end" wrap>
                <Col grow>
                  <Field label={t('onboard4Plan.effort.edit_label')}>
                    <Input
                      anchor="weekly-minutes-input"
                      type="number"
                      value={minutesInput}
                      onChange={setMinutesInput}
                    />
                  </Field>
                </Col>
                <ActButton
                  act={update}
                  input={{ product_id: productId, weekly_minutes: validMinutes ? parsedMinutes : 0 }}
                  label={t('onboard4Plan.effort.save')}
                  size="small"
                  disabled={!validMinutes}
                  elsewhere
                />
              </Row>
            </Col>
          </Stack>
        </Contours>
      </Card>
    </MainAside>
  );
}
