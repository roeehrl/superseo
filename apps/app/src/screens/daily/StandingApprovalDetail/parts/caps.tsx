/** 4. The caps with what is used of them, the budget, the end date and the hold. Each only becomes stricter. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Card, Col, Facts, Progress, SectionHead, Stack, Text } from '@superseo/ui';
import { dayOf, endsBetween, Terms } from '../../StandingApprovals/parts/terms.tsx';
import { type Detail, isOver, refresh } from './detail.ts';
import { useTermWords } from './words.ts';

const { useForm } = screenHooks('StandingApprovalDetail');

const micros = 10_000;

function Used({ detail, compact = false }: { detail: Detail; compact?: boolean }) {
  const { t, format } = useWords();
  const { caps, used } = detail;
  const isWorking = detail.state === 'active' || detail.state === 'paused';
  const line = (which: 'day' | 'week', cap: number | null, count: number) =>
    !isWorking
      ? cap === null
        ? t('standingApprovalDetail.caps.no_cap')
        : format.number(cap)
      : cap === null
        ? t(
            which === 'day'
              ? 'standingApprovalDetail.caps.used_day_free'
              : 'standingApprovalDetail.caps.used_week_free',
            { used: format.number(count) },
          )
        : t(
            which === 'day'
              ? 'standingApprovalDetail.caps.used_day'
              : 'standingApprovalDetail.caps.used_week',
            { used: format.number(count), cap: format.number(cap) },
          );
  const spent = t('standingApprovalDetail.caps.spent', {
    spent: format.money(detail.spent_cents * micros),
    budget: format.money(detail.budget_cents * micros),
  });
  const isFull =
    detail.state === 'active' &&
    ((caps.per_day !== null && used.today >= caps.per_day) ||
      (caps.per_week !== null && used.this_week >= caps.per_week));
  const hold = useTermWords().holdOf;
  const bar = (label: string, share: number | null, value: string) => (
    <Col gap={4}>
      <Text size="small">{value}</Text>
      {isWorking && share !== null ? <Progress label={label} share={share} value={value} /> : null}
    </Col>
  );
  const share = (count: number, cap: number | null) =>
    cap === null ? null : cap === 0 ? 1 : Math.min(1, count / cap);
  if (compact && !isWorking) {
    return (
      <Text size="small" tone="dim">
        {t('standingApprovalDetail.caps.counts', { what: detail.caps_count })}
      </Text>
    );
  }
  return (
    <Stack gap={12}>
      <Facts
        termWidth={160}
        items={[
          ...(compact && caps.per_day === null
            ? []
            : [
                {
                  key: 'day',
                  term: t('standingApprovalDetail.caps.per_day'),
                  value: bar(
                    t('standingApprovalDetail.caps.per_day'),
                    share(used.today, caps.per_day),
                    line('day', caps.per_day, used.today),
                  ),
                },
              ]),
          ...(compact && caps.per_week === null
            ? []
            : [
                {
                  key: 'week',
                  term: t('standingApprovalDetail.caps.per_week'),
                  value: bar(
                    t('standingApprovalDetail.caps.per_week'),
                    share(used.this_week, caps.per_week),
                    line('week', caps.per_week, used.this_week),
                  ),
                },
              ]),
          {
            key: 'budget',
            term: t('standingApprovalDetail.caps.budget'),
            value: bar(
              t('standingApprovalDetail.caps.budget'),
              share(detail.spent_cents, detail.budget_cents),
              isWorking ? spent : format.money(detail.budget_cents * micros),
            ),
          },
          ...(compact
            ? []
            : [
                {
                  key: 'ends',
                  term: t('standingApprovalDetail.caps.ends'),
                  value: format.day(detail.ends_at),
                },
                {
                  key: 'hold',
                  term: t('standingApprovalDetail.caps.hold'),
                  value:
                    detail.hold_minutes === 0
                      ? t('standingApprovalDetail.caps.hold_none')
                      : hold(detail.hold_minutes),
                },
              ]),
        ]}
      />
      <Text size="small" tone="dim">
        {t('standingApprovalDetail.caps.counts', { what: detail.caps_count })}
      </Text>
      {isFull ? (
        <Text weight={600} anchor="cap-full">
          {t('standingApprovalDetail.caps.full')}
        </Text>
      ) : null}
    </Stack>
  );
}

function Stricter({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const { caps, budget_cents, ends_at, hold_minutes, cap_ceiling } = detail;
  const source = { caps, budget_cents, ends_at, hold_minutes };
  const form = useForm('standing.tighten', {
    initial: { standing_approval_id: detail.id, ...source },
    source,
    refresh,
  });
  const hint = (cap: number | null, ceiling: number | undefined) =>
    cap !== null
      ? t('standingApprovalDetail.caps.now', { n: format.number(cap) })
      : ceiling === undefined
        ? t('standingApprovalDetail.caps.no_cap')
        : t('standingApprovalDetail.caps.ceiling', { n: format.number(ceiling) });
  const words = useTermWords({
    day_hint: hint(caps.per_day, cap_ceiling?.per_day),
    week_hint: hint(caps.per_week, cap_ceiling?.per_week),
    budget_hint: t('standingApprovalDetail.caps.budget_now', { amount: format.money(budget_cents * micros) }),
    ends_hint: t('standingApprovalDetail.caps.ends_now', { day: format.day(ends_at) }),
  });
  return (
    <Stack>
      <ChangedNote
        changed={form.changed}
        labels={{
          caps: t('standingApprovalDetail.caps.title'),
          budget_cents: words.budget,
          ends_at: words.ends,
          hold_minutes: words.hold,
        }}
      />
      <Terms
        words={words}
        caps={form.field('caps')}
        capErrors={form.errors}
        budget={form.field('budget_cents')}
        ends={form.field('ends_at')}
        hold={form.field('hold_minutes')}
        between={{ min: endsBetween(clock.now().getTime()).min, max: dayOf(ends_at) }}
        leastHold={hold_minutes}
      />
      <Text size="small" tone="dim">
        {t('standingApprovalDetail.caps.stricter')}
      </Text>
      <ActButton
        form={form}
        label={t('standingApprovalDetail.caps.save')}
        done={t('standingApprovalDetail.caps.saved')}
        anchor="tighten"
        disabled={!form.isDirty}
        reason={form.isDirty ? undefined : t('standingApprovalDetail.caps.unchanged')}
      />
    </Stack>
  );
}

export function CapsAndEnd({ detail }: { detail: Detail }) {
  const { t } = useWords();
  return (
    <Stack gap={12}>
      <SectionHead title={t('standingApprovalDetail.caps.title')} index="04" />
      <Card anchor="caps" label={t('standingApprovalDetail.caps.title')}>
        <Stack gap={24}>
          <Used detail={detail} compact={!isOver(detail)} />
          {isOver(detail) ? null : <Stricter detail={detail} />}
        </Stack>
      </Card>
    </Stack>
  );
}
