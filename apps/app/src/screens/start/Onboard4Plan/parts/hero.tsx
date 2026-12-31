/** Hero split for Onboard4Plan: what runs alone, effort/budget, and key dates (18a §7.5, §14 row 38). */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Card,
  Col,
  Cols,
  Empty,
  Field,
  HBar,
  Input,
  Link,
  MainAside,
  Row,
  Stack,
  Text,
  Timeline,
  type TimelineItem,
} from '@superseo/ui';
import { Contours } from '@superseo/ui/charts';
import { useState } from 'react';
import { View } from 'react-native';

const { useAct, useGo } = screenHooks('Onboard4Plan');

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
  measure: 'onboard4Plan.surface.measure',
  knowledge: 'onboard4Plan.surface.knowledge',
} as const satisfies Record<string, string>;

const monthNumbers: Readonly<Record<string, string>> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

const isoDatePattern = /\b(\d{4}-\d{2}-\d{2})\b/;
const englishDatePattern =
  /\b((?:in the week of|week of|from|merge from|after|by|on)\s+)?(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(\d{4}))?\b/i;

function normalizeDatePhrase(
  prefix: string | undefined,
  dayRaw: string,
  monthRaw: string,
  year: number,
): string {
  const day = String(Number.parseInt(dayRaw, 10));
  const month = `${monthRaw[0]?.toUpperCase() ?? ''}${monthRaw.slice(1).toLowerCase()}`;
  const core = `${day} ${month} ${year}`;
  if (prefix === undefined || prefix.trim() === '') return core;
  const cleaned = prefix.trim().replace(/^in the\s+/i, '');
  const label = `${cleaned[0]?.toUpperCase() ?? ''}${cleaned.slice(1).toLowerCase()}`;
  return `${label} ${core}`;
}

function resolveYearForMonth(monthNum: number, referenceIso: string): number {
  const refYear = Number.parseInt(referenceIso.slice(0, 4), 10);
  const refMonth = Number.parseInt(referenceIso.slice(5, 7), 10);
  return refMonth - monthNum > 6 ? refYear + 1 : refYear;
}

function extractPlanDate(
  item: PlanData['items'][number],
  referenceIso: string,
  formatDay: (iso: string) => string,
): { iso: string; item: TimelineItem } | null {
  if (item.blocked_until !== null) {
    return {
      iso: item.blocked_until,
      item: {
        key: `${item.id}-blocked`,
        when: formatDay(item.blocked_until),
        title: item.title,
        ...(item.blocked_on !== null ? { detail: item.blocked_on } : {}),
      },
    };
  }
  const gateIsos = item.gates
    .map((gate) => gate.opens_on)
    .filter((day): day is string => day !== null && isoDatePattern.test(day))
    .sort();
  const latestGateIso = gateIsos.at(-1);
  if (latestGateIso !== undefined) {
    return {
      iso: latestGateIso,
      item: {
        key: `${item.id}-gate-date`,
        when: formatDay(latestGateIso),
        title: item.title,
      },
    };
  }
  const referenceDay = referenceIso.slice(0, 10);
  const gateText = item.gates.map((g) => `${g.says} ${g.needs ?? ''}`).join(' ');
  const proseText = `${gateText} ${item.detail} ${item.reason}`;
  const isoMatch = isoDatePattern.exec(proseText);
  const engMatch = englishDatePattern.exec(proseText);
  if (isoMatch?.[1] !== undefined && (engMatch === null || isoMatch.index <= engMatch.index)) {
    const iso = isoMatch[1];
    if (iso < referenceDay) return null;
    return {
      iso,
      item: {
        key: `${item.id}-copy-date`,
        when: formatDay(iso),
        title: item.title,
      },
    };
  }
  if (engMatch?.[2] !== undefined && engMatch[3] !== undefined) {
    const monthStr = monthNumbers[engMatch[3].toLowerCase()];
    if (monthStr === undefined) return null;
    const dayInt = Number.parseInt(engMatch[2], 10);
    if (!Number.isFinite(dayInt) || dayInt < 1 || dayInt > 31) return null;
    const year =
      engMatch[4] !== undefined
        ? Number.parseInt(engMatch[4], 10)
        : resolveYearForMonth(Number.parseInt(monthStr, 10), referenceIso);
    const iso = `${year}-${monthStr}-${String(dayInt).padStart(2, '0')}`;
    if (iso < referenceDay) return null;
    const rawPrefix = engMatch[1]?.trim() ?? '';
    const hasRangePrefix = rawPrefix !== '' && !/^on$/i.test(rawPrefix);
    return {
      iso,
      item: {
        key: `${item.id}-copy-date`,
        when: hasRangePrefix
          ? normalizeDatePhrase(engMatch[1], engMatch[2], engMatch[3], year)
          : formatDay(iso),
        title: item.title,
      },
    };
  }
  return null;
}

const runsAloneAfterStep5 = (item: PlanData['items'][number]): boolean =>
  item.runs.how === 'alone' ||
  (item.runs.how !== 'by_hand' &&
    (item.runs.standing_kind !== null ||
      item.route === 'pull_request' ||
      (item.route === null && item.runs.how === 'nothing')));

export function PlanHero({
  productId,
  productKey,
  plan,
  budgetRead,
  initialMinutes,
}: {
  productId: string;
  productKey: string;
  plan: PlanData;
  budgetRead: Read<BudgetData>;
  initialMinutes: number;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [minutesInput, setMinutesInput] = useState(String(initialMinutes));
  const replan = useAct('plan.replan', { refresh: ['product.list', 'plan.get'] });
  const update = useAct('product.update', {
    refresh: ['product.list', 'plan.get'],
    onDone: () => {
      void replan.act({ product_id: productId });
    },
  });
  const fullPlanWay = go.way('ProductPlan', { product: productKey });

  const aloneItems = plan.items.filter(runsAloneAfterStep5);
  const bySurface = new Map<string, { alone: number; total: number }>();
  for (const item of plan.items) {
    const entry = bySurface.get(item.surface) ?? { alone: 0, total: 0 };
    entry.total += 1;
    if (runsAloneAfterStep5(item)) entry.alone += 1;
    bySurface.set(item.surface, entry);
  }

  const referenceIso = plan.plan?.made.at ?? clock.now().toISOString();
  const rawDates: { iso: string; item: TimelineItem }[] = [];
  for (const item of plan.items) {
    const extracted = extractPlanDate(item, referenceIso, format.day);
    if (extracted !== null) rawDates.push(extracted);
  }
  rawDates.sort((a, b) => a.iso.localeCompare(b.iso) || a.item.title.localeCompare(b.item.title));
  const dates = rawDates.map((entry) => entry.item);

  const parsedMinutes = Number.parseInt(minutesInput, 10);
  const validMinutes = Number.isInteger(parsedMinutes) && parsedMinutes >= 0;
  const isOverMinutes = initialMinutes > 0 && plan.totals.weekly_minutes > initialMinutes;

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
                      value={t('onboard4Plan.alone.ratio', {
                        alone: format.number(counts.alone),
                        total: format.number(counts.total),
                      })}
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
                  <Text size="tiny" tone="faint">
                    {t('onboard4Plan.effort.weekly_label')}
                  </Text>
                  <Text size="figure" face="title" weight={600}>
                    {format.number(plan.totals.weekly_minutes)}
                  </Text>
                  <Text size="small" tone="dim">
                    {t('onboard4Plan.effort.weekly_unit')}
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
                  <Reading read={budgetRead}>
                    {(budget) => {
                      const dailyBudget = budget.budgets.find((b) => b.period === 'day') ?? null;
                      return dailyBudget !== null ? (
                        <Text size="tiny" tone="faint">
                          {t('onboard4Plan.effort.budget_day', {
                            amount: format.money(dailyBudget.amount_micros),
                          })}
                        </Text>
                      ) : null;
                    }}
                  </Reading>
                </Col>
              </Cols>

              {isOverMinutes ? (
                <Text size="small" tone="watch">
                  {t('onboard4Plan.effort.over_cap', {
                    planned: plan.totals.weekly_minutes,
                    cap: initialMinutes,
                  })}
                </Text>
              ) : null}
              <ActAnswer
                act={update}
                label={t('onboard4Plan.effort.save')}
                done={t('onboard4Plan.effort.saved')}
              />
              <ActAnswer
                act={replan}
                label={t('onboard4Plan.effort.replan')}
                done={t('onboard4Plan.effort.replanned')}
              />
              {update.now.state === 'ok' && fullPlanWay.href !== undefined ? (
                <Link href={fullPlanWay.href}>{t('onboard4Plan.effort.open_full_plan')}</Link>
              ) : null}
              <Row gap={8} align="end" wrap>
                <View style={{ width: 220, maxWidth: '100%' }}>
                  <Field label={t('onboard4Plan.effort.edit_label')}>
                    <Input
                      anchor="weekly-minutes-input"
                      type="number"
                      value={minutesInput}
                      onChange={setMinutesInput}
                    />
                  </Field>
                </View>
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
