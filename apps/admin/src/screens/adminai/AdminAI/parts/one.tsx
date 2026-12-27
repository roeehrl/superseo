/** One provider drawer: key_set (secret), budget_set, model.save, routes, and disable/enable. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Card,
  Checkbox,
  Chip,
  Col,
  Drawer,
  Facts,
  Field,
  Input,
  Note,
  Row,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import {
  type AiProvider,
  type ProviderDetail,
  providerStateTone,
  providerStateWords,
  refreshProviders,
  tierWords,
} from './ai.ts';

const { useRead, useForm } = screenHooks('AdminAI');
type ProviderKey = 'anthropic' | 'gemini';
const tiers = ['most_capable', 'balanced', 'fast', 'embedding'] as const;

function KeyCard({ detail }: { detail: ProviderDetail }) {
  const { t } = useWords();
  const form = useForm('provider.key_set', {
    initial: { provider: detail.provider as ProviderKey },
    refresh: refreshProviders,
  });
  const key = form.field('key');
  const isEmpty = (key.value ?? '').trim() === '';

  return (
    <Card title={t('adminAI.one.key_title')} level={3} anchor="provider-key-form">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminAI.one.key_about')}
        </Text>
        <Field label={t('adminAI.one.key_field')} error={key.error}>
          <Input
            value={key.value ?? ''}
            onChange={key.onChange}
            secret
            mono
            autoComplete="off"
            anchor="provider-key-input"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminAI.one.key_save')}
          done={t('adminAI.one.key_saved')}
          kind="ink"
          anchor="provider-key-save"
          disabled={isEmpty}
          reason={isEmpty ? t('adminAI.one.key_empty') : undefined}
        />
      </Col>
    </Card>
  );
}

function BudgetCard({ detail }: { detail: ProviderDetail }) {
  const { t } = useWords();
  const form = useForm('provider.budget_set', {
    initial: {
      provider: detail.provider as ProviderKey,
      day_budget_micros: detail.budget.day.budget_micros,
      month_budget_micros: detail.budget.month.budget_micros,
      allowance_micros: detail.budget.allowance_micros,
      requests_per_minute: detail.today.requests.allowed,
    },
    refresh: refreshProviders,
  });
  const day = form.field('day_budget_micros');
  const month = form.field('month_budget_micros');
  const allowance = form.field('allowance_micros');
  const rpm = form.field('requests_per_minute');

  const setOpt = (raw: string, onChange: (v: number | null) => void) => {
    const trimmed = raw.trim();
    if (trimmed === '') onChange(null);
    else if (/^\d+$/.test(trimmed)) onChange(Number(trimmed));
    else onChange(Number.NaN);
  };
  const values = [day.value, month.value, allowance.value, rpm.value];
  const hasBad = values.some((v) => v !== null && v !== undefined && !Number.isInteger(v));

  return (
    <Card title={t('adminAI.one.budget_title')} level={3} anchor="provider-budget-form">
      <Col gap={12}>
        <Field label={t('adminAI.one.budget_day')} error={day.error}>
          <Input
            value={day.value == null || Number.isNaN(day.value) ? '' : String(day.value)}
            onChange={(v) => setOpt(v, day.onChange)}
            type="number"
            anchor="budget-day"
          />
        </Field>
        <Field label={t('adminAI.one.budget_month')} error={month.error}>
          <Input
            value={month.value == null || Number.isNaN(month.value) ? '' : String(month.value)}
            onChange={(v) => setOpt(v, month.onChange)}
            type="number"
            anchor="budget-month"
          />
        </Field>
        <Field label={t('adminAI.one.budget_allowance')} error={allowance.error}>
          <Input
            value={allowance.value == null || Number.isNaN(allowance.value) ? '' : String(allowance.value)}
            onChange={(v) => setOpt(v, allowance.onChange)}
            type="number"
            anchor="budget-allowance"
          />
        </Field>
        <Field label={t('adminAI.one.budget_rpm')} error={rpm.error}>
          <Input
            value={rpm.value == null || Number.isNaN(rpm.value) ? '' : String(rpm.value)}
            onChange={(v) => setOpt(v, rpm.onChange)}
            type="number"
            anchor="budget-rpm"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminAI.one.budget_save')}
          done={t('adminAI.one.budget_saved')}
          kind="danger"
          anchor="budget-save"
          disabled={hasBad}
          reason={hasBad ? t('adminAI.one.budget_bad') : undefined}
        />
      </Col>
    </Card>
  );
}

function ModelSaveCard({ detail }: { detail: ProviderDetail }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [caps, setCaps] = useState({
    tools: true,
    strict_tools: true,
    structured_output: true,
    images: true,
    prompt_cache: true,
    context_tokens: 200_000,
    max_output_tokens: 8_192,
    effort_levels: [] as ('low' | 'medium' | 'high')[],
    embeddings: false,
    batch: false,
  });
  const form = useForm('model.save', {
    initial: {
      provider: detail.provider as ProviderKey,
      model: '',
      tier: 'balanced' as const,
      capabilities: caps,
    },
    refresh: refreshProviders,
  });
  const model = form.field('model');
  const tier = form.field('tier');
  const capabilities = form.field('capabilities');

  const updateCaps = (patch: Partial<typeof caps>) => {
    const next = { ...caps, ...patch };
    setCaps(next);
    capabilities.onChange(next);
  };
  const incomplete = !(model.value ?? '').trim() || caps.context_tokens <= 0;

  return (
    <Card title={t('adminAI.one.model_add_title')} level={3} anchor="model-save-form">
      <Col gap={12}>
        <Field label={t('adminAI.one.models_id')} error={model.error}>
          <Input value={model.value ?? ''} onChange={model.onChange} mono anchor="model-id" />
        </Field>
        <Select
          label={t('adminAI.one.models_tier')}
          value={tier.value ?? 'balanced'}
          onChange={(v) => tier.onChange(v)}
          options={tiers.map((value) => ({ value, label: t(tierWords[value]) }))}
          closeLabel={words('answer.close')}
          anchor="model-tier"
        />
        <Row wrap gap={12}>
          <Field label={t('adminAI.one.model_context')}>
            <Input
              value={String(caps.context_tokens)}
              onChange={(v) => updateCaps({ context_tokens: /^\d+$/.test(v) ? Number(v) : 0 })}
              type="number"
              anchor="model-context"
            />
          </Field>
          <Field label={t('adminAI.one.model_max_out')}>
            <Input
              value={String(caps.max_output_tokens)}
              onChange={(v) => updateCaps({ max_output_tokens: /^\d+$/.test(v) ? Number(v) : 0 })}
              type="number"
              anchor="model-max-out"
            />
          </Field>
        </Row>
        <Row wrap gap={16}>
          <Checkbox
            label={t('adminAI.one.model_tools')}
            checked={caps.tools}
            onChange={(tools) => updateCaps({ tools })}
          />
          <Checkbox
            label={t('adminAI.one.model_structured')}
            checked={caps.structured_output}
            onChange={(structured_output) => updateCaps({ structured_output })}
          />
          <Checkbox
            label={t('adminAI.one.model_images')}
            checked={caps.images}
            onChange={(images) => updateCaps({ images })}
          />
          <Checkbox
            label={t('adminAI.one.model_cache')}
            checked={caps.prompt_cache}
            onChange={(prompt_cache) => updateCaps({ prompt_cache })}
          />
          <Checkbox
            label={t('adminAI.one.model_batch')}
            checked={caps.batch}
            onChange={(batch) => updateCaps({ batch })}
          />
          <Checkbox
            label={t('adminAI.one.model_embeddings')}
            checked={caps.embeddings}
            onChange={(embeddings) => updateCaps({ embeddings })}
          />
        </Row>
        <ActButton
          form={form}
          label={t('adminAI.one.model_save')}
          done={t('adminAI.one.model_saved')}
          kind="ink"
          anchor="model-save"
          disabled={incomplete}
          reason={incomplete ? t('adminAI.one.model_incomplete') : undefined}
        />
      </Col>
    </Card>
  );
}

function SwitchCard({ detail }: { detail: ProviderDetail }) {
  const { t } = useWords();
  const isOff = !detail.is_enabled;
  const form = useForm(isOff ? 'provider.enable' : 'provider.disable', {
    initial: { provider: detail.provider as ProviderKey, reason: '' },
    refresh: refreshProviders,
  });
  const reason = form.field('reason');
  const needsReason = !isOff && (reason.value ?? '').trim() === '';

  return (
    <Card
      title={t(isOff ? 'adminAI.one.switch_on_title' : 'adminAI.one.switch_off_title')}
      level={3}
      anchor="provider-switch"
    >
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t(isOff ? 'adminAI.one.switch_on_about' : 'adminAI.one.switch_off_about')}
        </Text>
        <Field label={t('adminAI.one.switch_reason')} error={reason.error}>
          <Input value={reason.value ?? ''} onChange={reason.onChange} anchor="provider-switch-reason" />
        </Field>
        <ActButton
          form={form}
          label={t(isOff ? 'adminAI.one.switch_on' : 'adminAI.one.switch_off')}
          done={t(isOff ? 'adminAI.one.switch_on_done' : 'adminAI.one.switch_off_done')}
          kind={isOff ? 'ink' : 'danger'}
          anchor="provider-switch-submit"
          disabled={needsReason}
          reason={needsReason ? t('adminAI.one.switch_reason_first') : undefined}
        />
      </Col>
    </Card>
  );
}

export function OneProvider({
  provider,
  onClose,
}: {
  provider: AiProvider | undefined;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const read = useRead(
    'provider.get',
    provider === undefined ? null : { provider: provider.provider as ProviderKey },
    { events: [] },
  );

  return (
    <Drawer
      open
      title={provider?.name ?? t('screen.AdminAI')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-provider"
    >
      {provider === undefined ? (
        <Text>{t('adminAI.one.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(detail) => (
            <Stack gap={16}>
              <Facts
                items={[
                  {
                    key: 'health',
                    term: t('adminAI.one.health'),
                    value: (
                      <Chip state={providerStateTone[detail.state]}>
                        {t(providerStateWords[detail.state])}
                      </Chip>
                    ),
                  },
                  ...(detail.check === null
                    ? []
                    : [
                        {
                          key: 'check',
                          term: t('adminAI.providers.check'),
                          value: t('adminAI.one.check_ms', {
                            ms: detail.check.ms ?? 0,
                            at: format.dateTime(detail.check.at),
                          }),
                        },
                      ]),
                  ...(detail.key === null
                    ? []
                    : [
                        {
                          key: 'key',
                          term: t('adminAI.providers.key'),
                          value: t('adminAI.one.key_replace', { at: format.date(detail.key.replace_by) }),
                        },
                      ]),
                ]}
              />
              {read.state === 'ready' && read.outside.length > 0 ? (
                <Note state="watch" title={read.outside[0]?.text ?? ''} />
              ) : null}
              <Card
                title={t('adminAI.one.models_title', { count: detail.models.length })}
                level={3}
                body="flush"
              >
                {detail.models.length === 0 ? (
                  <Col pad={16}>
                    <Text size="small" tone="dim">
                      {t('adminAI.one.models_empty')}
                    </Text>
                  </Col>
                ) : (
                  <Table
                    label={t('adminAI.one.models_title', { count: detail.models.length })}
                    rows={detail.models}
                    keyOf={({ id }) => id}
                    minWidth={480}
                    columns={[
                      {
                        key: 'model',
                        head: t('adminAI.one.models_id'),
                        text: ({ model }) => model,
                        cell: ({ model }) => (
                          <Text size="small" face="mono">
                            {model}
                          </Text>
                        ),
                      },
                      {
                        key: 'tier',
                        head: t('adminAI.one.models_tier'),
                        cell: ({ tier }) => <Chip>{t(tierWords[tier])}</Chip>,
                      },
                      {
                        key: 'price',
                        head: t('adminAI.one.models_price'),
                        cell: ({ has_price }) => (
                          <Chip state={has_price ? 'fair' : 'watch'}>
                            {t(has_price ? 'adminAI.one.models_yes' : 'adminAI.one.models_no')}
                          </Chip>
                        ),
                      },
                    ]}
                  />
                )}
              </Card>
              <Card title={t('adminAI.one.tasks_title', { count: detail.tasks.length })} level={3}>
                {detail.tasks.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('adminAI.one.tasks_empty')}
                  </Text>
                ) : (
                  <Col gap={4}>
                    {detail.tasks.map((task) => (
                      <Row key={`${task.task}-${task.place}`} wrap gap={8}>
                        <Text size="small" face="mono">
                          {task.task}
                        </Text>
                        <Text size="small" tone="faint">
                          {t('adminAI.one.tasks_place', { place: task.place + 1 })}
                        </Text>
                        {task.is_alone ? <Chip state="watch">{t('adminAI.one.tasks_alone')}</Chip> : null}
                      </Row>
                    ))}
                  </Col>
                )}
              </Card>
              <KeyCard detail={detail} />
              <BudgetCard detail={detail} />
              <ModelSaveCard detail={detail} />
              <SwitchCard key={`sw-${detail.is_enabled}`} detail={detail} />
            </Stack>
          )}
        </Reading>
      )}
    </Drawer>
  );
}
