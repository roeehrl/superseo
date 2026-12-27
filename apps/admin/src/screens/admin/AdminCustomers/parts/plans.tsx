/** The plans of the platform, and the level that a new organization on each begins with. */
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import { observabilityWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Drawer,
  Empty,
  Field,
  Input,
  Select,
  Stack,
  Switch,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { AmountField } from './amount.tsx';
import { dot, isBlank, type Level, levels, type Plan } from './customer.ts';
import { usePrices } from './limits.tsx';
import { ReasonField } from './reason.tsx';

const { useForm } = screenHooks('AdminCustomers');

type LimitValues = Record<PlanLimitKey, number | null>;

/** Every limit has to be there. A new plan begins without any. */
const limitsOf = (plan: Plan | null): LimitValues =>
  Object.fromEntries(
    planLimits.map(({ key }) => [key, plan?.limits.find((one) => one.key === key)?.value ?? null]),
  ) as LimitValues;

/** The whole plan is sent. Saving one that exists replaces what it was, and changes nobody who is on it. */
function PlanForm({ plan }: { plan: Plan | null }) {
  const { t } = useWords();
  const held = {
    name: plan?.name ?? '',
    limits: limitsOf(plan),
    is_offered: plan?.is_offered ?? false,
  };
  const form = useForm('plan.save', {
    initial: { ...held, ...(plan === null ? {} : { key: plan.key }) },
    record: plan?.key ?? 'new',
    ...(plan === null ? {} : { source: held }),
    refresh: ['plan.list'],
  });
  const [key, name, limits, offered] = [
    form.field('key'),
    form.field('name'),
    form.field('limits'),
    form.field('is_offered'),
  ];
  // Only what the payment provider sells can be offered. One that is offered all the same can be taken back.
  const isSold = plan?.is_sold ?? false;
  // Not a number yet: the contract takes a number or none, and an empty field is neither.
  const [missing, setMissing] = useState<readonly PlanLimitKey[]>([]);
  const isEmpty = isBlank(key.value) || isBlank(name.value);
  return (
    <Stack>
      <ChangedNote
        changed={form.changed}
        labels={{
          name: t('adminCustomers.plans.name'),
          limits: t('adminCustomers.limits.title'),
          is_offered: t('adminCustomers.plans.offered'),
        }}
      />
      <Text size="small" tone="dim">
        {t('adminCustomers.plans.save_about')}
      </Text>
      {plan === null ? (
        <Field
          label={t('adminCustomers.plans.key')}
          hint={t('adminCustomers.plans.key_hint')}
          error={key.error}
        >
          <Input mono value={key.value ?? ''} onChange={key.onChange} maxLength={40} anchor="plan-key" />
        </Field>
      ) : null}
      <Field label={t('adminCustomers.plans.name')} error={name.error}>
        <Input value={name.value ?? ''} onChange={name.onChange} maxLength={60} anchor="plan-label" />
      </Field>
      <Cols min={240}>
        {planLimits.map((limit) => (
          <AmountField
            key={limit.key}
            label={limit.name}
            hint={limit.counts}
            unit={limit.unit}
            value={missing.includes(limit.key) ? undefined : (limits.value?.[limit.key] ?? null)}
            onChange={(value) => {
              setMissing((all) => [
                ...all.filter((one) => one !== limit.key),
                ...(value === undefined ? [limit.key] : []),
              ]);
              if (value !== undefined)
                limits.onChange({ ...limitsOf(null), ...limits.value, [limit.key]: value });
            }}
            error={form.errors[`limits.${limit.key}`]}
            anchor={`plan-limit-${limit.key}`}
          />
        ))}
      </Cols>
      <Switch
        label={t('adminCustomers.plans.offered')}
        detail={t(isSold ? 'adminCustomers.plans.offered_about' : 'adminCustomers.plans.offered_first')}
        on={offered.value ?? false}
        onChange={offered.onChange}
        disabled={!isSold && offered.value !== true}
        anchor="plan-offered"
      />
      <Text size="small" tone="dim">
        {t('adminCustomers.plans.price_about')}
      </Text>
      <ActButton
        form={form}
        label={t('adminCustomers.plans.save')}
        kind="ink"
        anchor="plan-save"
        disabled={isEmpty || missing.length > 0}
        reason={
          isEmpty
            ? t('adminCustomers.plans.first')
            : missing.length > 0
              ? t('adminCustomers.plans.missing')
              : undefined
        }
        done={t('adminCustomers.plans.saved')}
      />
    </Stack>
  );
}

const every = 'every-plan';
const follows = 'default';

function StartingLevel({ plans }: { plans: readonly Plan[] }) {
  const { t, locale } = useWords();
  const { words } = useEngine();
  const form = useForm('level.default_set', { initial: { plan: null }, refresh: ['plan.list', 'level.get'] });
  const plan = form.field('plan');
  const level = form.field('level');
  const reason = form.field('reason');
  const isEmpty = isBlank(reason.value) || level.value === undefined;
  const forOne = plan.value != null;
  return (
    <Card title={t('adminCustomers.starting.title')} level={3} anchor="starting-level">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminCustomers.starting.about')}
        </Text>
        <Cols min={200}>
          <Field label={t('adminCustomers.starting.for')} error={plan.error}>
            <Select
              options={[
                { value: every, label: t('adminCustomers.starting.every') },
                ...plans.map(({ key, name }) => ({ value: key, label: name })),
              ]}
              value={plan.value ?? every}
              onChange={(value) => {
                const next = value === every ? null : value;
                // Only one plan can go back to the level for all, so that choice goes with it.
                form.set({
                  plan: next,
                  ...(next === null && level.value === null ? { level: undefined } : {}),
                });
              }}
              closeLabel={words('answer.close')}
              anchor="starting-plan"
            />
          </Field>
          <Field label={t('adminCustomers.level.level')} error={level.error}>
            <Select
              options={[
                ...levels.map((value) => ({
                  value: value as string,
                  label: observabilityWord(locale, value),
                })),
                ...(forOne ? [{ value: follows, label: t('adminCustomers.starting.follow') }] : []),
              ]}
              value={level.value === undefined ? null : (level.value ?? follows)}
              empty={t('adminCustomers.starting.choose')}
              onChange={(value) => level.onChange(value === follows ? null : (value as Level))}
              closeLabel={words('answer.close')}
              anchor="starting-choice"
            />
          </Field>
        </Cols>
        <ReasonField
          label={t('adminCustomers.reason.label')}
          hint={t('adminCustomers.reason.hint')}
          field={reason}
          anchor="starting-reason"
        />
        <ActButton
          form={form}
          label={t('adminCustomers.starting.set')}
          anchor="starting-set"
          disabled={isEmpty}
          reason={isEmpty ? t('adminCustomers.starting.first') : undefined}
          done={t('adminCustomers.starting.done')}
        />
      </Col>
    </Card>
  );
}

const newPlan = Symbol('new');

export function Plans({ plans }: { plans: readonly Plan[] }) {
  const { t, format, locale } = useWords();
  const { words } = useEngine();
  const prices = usePrices();
  const why = useWhyNot('plan.save');
  const [open, setOpen] = useState<string | typeof newPlan | null>(null);
  const opened = plans.find(({ key }) => key === open) ?? null;
  const off = { disabled: why !== null, reason: why ?? undefined };
  return (
    <Card
      title={t('adminCustomers.plans.title')}
      level={2}
      note={t('adminCustomers.plans.about')}
      anchor="plans"
      actions={
        <Button
          label={t('adminCustomers.plans.new')}
          size="small"
          icon="plus"
          anchor="plan-new"
          {...off}
          onPress={() => setOpen(newPlan)}
        />
      }
    >
      <Stack>
        <Table
          label={t('adminCustomers.plans.title')}
          rows={plans}
          keyOf={({ key }) => key}
          anchorOf={({ key }) => `plan-${key}`}
          minWidth={640}
          empty={<Empty icon="layers">{t('adminCustomers.plans.none')}</Empty>}
          columns={[
            {
              key: 'name',
              head: t('adminCustomers.list.plan'),
              share: 1.6,
              text: ({ name }) => name,
              cell: ({ name, key, is_offered, is_sold }) => (
                <Col gap={4}>
                  <Text weight={600}>{name}</Text>
                  <Text size="small" tone="dim" face="mono">
                    {key}
                  </Text>
                  <Chip state={is_offered ? 'fair' : 'plain'}>
                    {t(is_offered ? 'adminCustomers.plans.is_offered' : 'adminCustomers.plans.not_offered')}
                  </Chip>
                  {is_sold ? (
                    <Text size="small" tone="dim">
                      {t('adminCustomers.plans.is_sold')}
                    </Text>
                  ) : null}
                </Col>
              ),
            },
            {
              key: 'price',
              head: t('adminCustomers.plan.price'),
              share: 1.2,
              text: (plan) => prices(plan.prices).join(dot),
              cell: (plan) => (
                <Col gap={2}>
                  {prices(plan.prices).map((price) => (
                    <Text key={price} size="control">
                      {price}
                    </Text>
                  ))}
                </Col>
              ),
            },
            {
              key: 'organizations',
              head: t('adminCustomers.plans.on_it'),
              numeric: true,
              cell: ({ organizations }) => format.number(organizations),
            },
            {
              key: 'starting',
              head: t('adminCustomers.starting.head'),
              cell: ({ starting_level }) => observabilityWord(locale, starting_level),
            },
            {
              key: 'changed',
              head: t('adminCustomers.plans.changed'),
              share: 1.4,
              text: ({ changed_at }) => changed_at ?? '',
              cell: ({ changed_at, changed_by, is_sold }) => (
                <Text size="small" tone="dim">
                  {changed_at === null
                    ? t(is_sold ? 'adminCustomers.plans.never_sold' : 'adminCustomers.plans.never')
                    : [format.date(changed_at), ...(changed_by === null ? [] : [changed_by])].join(dot)}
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
                  anchor={`change-plan-${key}`}
                  {...off}
                  onPress={() => setOpen(key)}
                />
              ),
            },
          ]}
        />
        <StartingLevel plans={plans} />
      </Stack>
      {open === newPlan || opened !== null ? (
        <Drawer
          open
          title={opened === null ? t('adminCustomers.plans.new') : opened.name}
          width="wide"
          closeLabel={words('answer.close')}
          onClose={() => setOpen(null)}
          anchor="one-plan"
        >
          <PlanForm key={opened?.key ?? 'new'} plan={opened} />
        </Drawer>
      ) : null}
    </Card>
  );
}
