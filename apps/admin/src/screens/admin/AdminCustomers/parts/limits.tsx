/** The plan of one organization, and each limit with what is used of it now. */
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  Col,
  Drawer,
  Facts,
  Field,
  Progress,
  Segments,
  Select,
  Stack,
  type State,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { AmountField, amount } from './amount.tsx';
import { type Detail, dot, isBlank, type Limit, orgReadings, type Plan } from './customer.ts';
import { ReasonField } from './reason.tsx';

const { useForm } = screenHooks('AdminCustomers');

const refresh = ['plan.list', ...orgReadings] as const;

const useStates = {
  open: 'adminCustomers.limits.open',
  reached: 'adminCustomers.limits.reached',
  over: 'adminCustomers.limits.over',
} as const satisfies Record<Limit['state'], string>;
const colours = { open: 'plain', reached: 'watch', over: 'foul' } as const satisfies Record<
  Limit['state'],
  State
>;

const taxWords = {
  included: 'adminCustomers.plan.tax_included',
  added: 'adminCustomers.plan.tax_added',
} as const;

/** Each price of a plan on its own: a seller words the tax in its own way. None: it has no price. */
export function usePrices(): (prices: Plan['prices']) => string[] {
  const { t, format } = useWords();
  return (prices) =>
    prices.length === 0
      ? [t('adminCustomers.plan.free')]
      : prices.map(({ amount_cents, currency, per, tax }) =>
          [
            t(per === 'month' ? 'adminCustomers.plan.a_month' : 'adminCustomers.plan.a_year', {
              price: format.money(amount_cents * 10_000, currency),
            }),
            t(tax === null ? 'adminCustomers.plan.tax_unknown' : taxWords[tax]),
          ].join(', '),
        );
}

function PlanForm({ detail, plans }: { detail: Detail; plans: readonly Plan[] }) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('plan.assign', {
    initial: { org_id: detail.id, plan: detail.plan.key },
    source: { plan: detail.plan.key },
    refresh,
  });
  const plan = form.field('plan');
  const reason = form.field('reason');
  const isEmpty = isBlank(reason.value);
  const isSame = plan.value === detail.plan.key;
  return (
    <Col gap={12}>
      <ChangedNote changed={form.changed} labels={{ plan: t('adminCustomers.list.plan') }} />
      <Field
        label={t('adminCustomers.plan.move')}
        hint={t(isSame ? 'adminCustomers.plan.same' : 'adminCustomers.plan.other')}
        error={plan.error}
      >
        <Select
          options={plans.map(({ key, name }) => ({ value: key, label: name }))}
          value={plan.value ?? null}
          onChange={plan.onChange}
          closeLabel={words('answer.close')}
          anchor="assign-plan"
        />
      </Field>
      <ReasonField
        label={t('adminCustomers.reason.label')}
        hint={t('adminCustomers.reason.hint')}
        field={reason}
        anchor="assign-reason"
      />
      <ActButton
        form={form}
        label={t('adminCustomers.plan.assign')}
        anchor="assign-set"
        disabled={isEmpty}
        reason={isEmpty ? t('adminCustomers.reason.first') : undefined}
        done={t('adminCustomers.plan.assigned')}
      />
    </Col>
  );
}

export function PlanCard({ detail, plans }: { detail: Detail; plans: readonly Plan[] }) {
  const { t, format } = useWords();
  const prices = usePrices();
  const { plan } = detail.limits;
  return (
    <Card title={t('adminCustomers.plan.title')} level={2} anchor="plan">
      <Stack>
        <Facts
          items={[
            { key: 'plan', term: t('adminCustomers.list.plan'), value: plan.name, anchor: 'plan-name' },
            { key: 'price', term: t('adminCustomers.plan.price'), value: prices(plan.prices).join(dot) },
            {
              key: 'billing',
              term: t('adminCustomers.plan.billing'),
              value: t(
                detail.billing_connected
                  ? 'adminCustomers.plan.connected'
                  : 'adminCustomers.plan.not_connected',
              ),
            },
            {
              key: 'since',
              term: t('adminCustomers.plan.since'),
              value: format.date(detail.plan_since),
            },
          ]}
        />
        <PlanForm detail={detail} plans={plans} />
      </Stack>
    </Card>
  );
}

type Choice = 'own' | 'plan';

function LimitForm({ org, limit }: { org: string; limit: Limit }) {
  const { t, format } = useWords();
  const [choice, setChoice] = useState<Choice>('own');
  const form = useForm('plan.limit_set', {
    initial: { org_id: org, key: limit.key, value: limit.value },
    record: limit.key,
    source: { value: limit.value },
    refresh,
    onDone: () => setChoice('own'),
  });
  const activeChoice: Choice = limit.set_by === 'own' ? choice : 'own';
  const changed: typeof form.changed =
    form.changed === null
      ? null
      : {
          ...form.changed,
          takeTheirs: () => {
            setChoice('own');
            form.changed?.takeTheirs();
          },
        };
  const value = form.field('value');
  const reason = form.field('reason');
  const isEmpty = isBlank(reason.value);
  const isMissing = value.value === undefined;
  const isSame = activeChoice === 'own' && value.value === limit.value;
  const plan =
    limit.plan_value === null
      ? t('adminCustomers.limits.none')
      : amount(format, limit.unit, limit.plan_value);
  return (
    <Col gap={12}>
      <ChangedNote changed={changed} labels={{ value: limit.name }} />
      <Text size="small" tone="dim">
        {[limit.counts, t('adminCustomers.limits.plan_gives', { value: plan })].join(dot)}
      </Text>
      {limit.set_by === 'own' ? (
        <Segments<Choice>
          label={t('adminCustomers.limits.choice')}
          value={activeChoice}
          onChange={(next) => {
            setChoice(next);
            value.onChange(next === 'plan' ? 'plan' : limit.value);
          }}
          options={[
            { value: 'own', label: t('adminCustomers.limits.own'), anchor: 'limit-own' },
            { value: 'plan', label: t('adminCustomers.limits.as_plan'), anchor: 'limit-plan' },
          ]}
        />
      ) : null}
      {activeChoice === 'plan' ? null : (
        <AmountField
          label={limit.name}
          unit={limit.unit}
          value={value.value === 'plan' ? limit.value : value.value}
          onChange={value.onChange}
          error={value.error}
          anchor="limit-value"
        />
      )}
      <ReasonField
        label={t('adminCustomers.reason.label')}
        hint={t('adminCustomers.reason.hint')}
        field={reason}
        anchor="limit-reason"
      />
      <ActButton
        form={form}
        label={t('adminCustomers.limits.set')}
        kind="ink"
        anchor="limit-set"
        disabled={isEmpty || isMissing || isSame}
        reason={
          isMissing
            ? t('adminCustomers.limits.value_first')
            : isSame
              ? t('adminCustomers.limits.same')
              : isEmpty
                ? t('adminCustomers.reason.first')
                : undefined
        }
        done={t('adminCustomers.limits.done')}
      />
    </Col>
  );
}

export function Limits({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const why = useWhyNot('plan.limit_set');
  const [open, setOpen] = useState<Limit['key'] | null>(null);
  const { limits } = detail.limits;
  const opened = limits.find(({ key }) => key === open);
  const most = (value: number | null, unit: Limit['unit']) =>
    value === null ? t('adminCustomers.limits.none') : amount(format, unit, value);
  return (
    <Card
      title={t('adminCustomers.limits.title')}
      level={2}
      body="flush"
      note={t('adminCustomers.limits.about')}
      anchor="limits"
    >
      <Table
        label={t('adminCustomers.limits.title')}
        rows={limits}
        keyOf={({ key }) => key}
        anchorOf={({ key }) => `limit-${key}`}
        minWidth={680}
        columns={[
          {
            key: 'limit',
            head: t('adminCustomers.limits.limit'),
            share: 2.2,
            text: ({ name }) => name,
            cell: ({ name, counts, value, used, state, unit }) => (
              <Col gap={4}>
                <Text weight={600}>{name}</Text>
                <Text size="small" tone="dim">
                  {counts}
                </Text>
                {value === null || value === 0 ? null : (
                  <Progress
                    label={name}
                    share={used / value}
                    value={t('adminCustomers.list.of', {
                      used: amount(format, unit, used),
                      limit: amount(format, unit, value),
                    })}
                    state={colours[state]}
                  />
                )}
              </Col>
            ),
          },
          {
            key: 'used',
            head: t('adminCustomers.limits.used'),
            numeric: true,
            text: ({ used, unit }) => amount(format, unit, used),
            cell: ({ used, unit, state }) => (
              <Col gap={4}>
                <Text size="control" face="mono" align="end">
                  {amount(format, unit, used)}
                </Text>
                {state === 'open' ? null : <Chip state={colours[state]}>{t(useStates[state])}</Chip>}
              </Col>
            ),
          },
          {
            key: 'value',
            head: t('adminCustomers.limits.limit_head'),
            numeric: true,
            cell: ({ value, unit }) => most(value, unit),
          },
          {
            key: 'set_by',
            head: t('adminCustomers.limits.set_by'),
            share: 1.8,
            text: ({ set_by }) =>
              t(set_by === 'own' ? 'adminCustomers.limits.own' : 'adminCustomers.limits.as_plan'),
            cell: ({ own, plan_value, unit }) =>
              own === null ? (
                <Text size="small" tone="dim">
                  {t('adminCustomers.limits.as_plan')}
                </Text>
              ) : (
                <Text size="small" tone="dim">
                  {[
                    own.set_by === null
                      ? t('adminCustomers.limits.own_at', { at: format.date(own.set_at) })
                      : t('adminCustomers.limits.own_by', {
                          at: format.date(own.set_at),
                          name: own.set_by,
                        }),
                    own.reason,
                    t('adminCustomers.limits.plan_gives', { value: most(plan_value, unit) }),
                  ].join(dot)}
                </Text>
              ),
          },
          {
            key: 'do',
            head: t('adminCustomers.change.do'),
            quiet: true,
            share: 0.8,
            text: () => '',
            cell: ({ key, name }) => (
              <Button
                label={t('adminCustomers.change.change')}
                name={t('adminCustomers.change.change_one', { name })}
                size="small"
                disabled={why !== null}
                reason={why ?? undefined}
                anchor={`change-${key}`}
                onPress={() => setOpen(key)}
              />
            ),
          },
        ]}
      />
      {opened === undefined ? null : (
        <Drawer
          open
          title={opened.name}
          closeLabel={words('answer.close')}
          onClose={() => setOpen(null)}
          anchor="one-limit"
        >
          <LimitForm key={opened.key} org={detail.id} limit={opened} />
        </Drawer>
      )}
    </Card>
  );
}
