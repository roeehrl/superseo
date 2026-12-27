/** One provider drawer: metadata, outside errors, key_set (secret), budget_set, model.save, routes, and disable/enable. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Outside } from '@superseo/screens/records';
import {
  Button,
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
  type ModelEntry,
  type ModelProviderKey,
  type ProviderDetail,
  providerStateTone,
  providerStateWords,
  refreshProviders,
  tierWords,
} from './ai.ts';

const { useRead, useForm } = screenHooks('AdminAI');
const tiers = ['most_capable', 'balanced', 'fast', 'embedding'] as const;
const effortOptions = ['low', 'medium', 'high'] as const;
type EffortLevel = (typeof effortOptions)[number];

const effortWords = {
  low: 'adminAI.one.model_effort_low',
  medium: 'adminAI.one.model_effort_medium',
  high: 'adminAI.one.model_effort_high',
} as const satisfies Record<EffortLevel, string>;

const parseOptionalNonNegInt = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 0 ? n : Number.NaN;
};

const parseOptionalPosInt = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : Number.NaN;
};

const parseStrictInt = (raw: string, allowZero: boolean): number | null => {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) return null;
  return allowZero ? (n >= 0 ? n : null) : n > 0 ? n : null;
};

function KeyCard({ detail }: { detail: ProviderDetail }) {
  const { t } = useWords();
  const form = useForm('provider.key_set', {
    initial: { provider: detail.provider as ModelProviderKey },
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
  const sourceFields = {
    day_budget_micros: detail.budget.day.budget_micros,
    month_budget_micros: detail.budget.month.budget_micros,
    allowance_micros: detail.budget.allowance_micros,
    requests_per_minute: detail.today.requests.allowed,
    input_tokens_per_minute: detail.today.input_tokens.allowed,
    output_tokens_per_minute: detail.today.output_tokens.allowed,
  };
  const form = useForm('provider.budget_set', {
    initial: {
      provider: detail.provider as ModelProviderKey,
      ...sourceFields,
    },
    source: sourceFields,
    refresh: refreshProviders,
  });
  const day = form.field('day_budget_micros');
  const month = form.field('month_budget_micros');
  const allowance = form.field('allowance_micros');
  const rpm = form.field('requests_per_minute');
  const itpm = form.field('input_tokens_per_minute');
  const otpm = form.field('output_tokens_per_minute');

  const nonNegValues = [day.value, month.value, allowance.value];
  const posValues = [rpm.value, itpm.value, otpm.value];
  const hasBad =
    nonNegValues.some((v) => v !== null && v !== undefined && (!Number.isInteger(v) || v < 0)) ||
    posValues.some((v) => v !== null && v !== undefined && (!Number.isInteger(v) || v <= 0));

  const formatNum = (value: number | null | undefined) =>
    value == null || Number.isNaN(value) ? '' : String(value);

  return (
    <Card title={t('adminAI.one.budget_title')} level={3} anchor="provider-budget-form">
      <Col gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            day_budget_micros: t('adminAI.one.budget_day'),
            month_budget_micros: t('adminAI.one.budget_month'),
            allowance_micros: t('adminAI.one.budget_allowance'),
            requests_per_minute: t('adminAI.one.budget_rpm'),
            input_tokens_per_minute: t('adminAI.one.budget_itpm'),
            output_tokens_per_minute: t('adminAI.one.budget_otpm'),
          }}
        />
        <Field label={t('adminAI.one.budget_day')} error={day.error}>
          <Input
            value={formatNum(day.value)}
            onChange={(v) => day.onChange(parseOptionalNonNegInt(v))}
            type="number"
            anchor="budget-day"
          />
        </Field>
        <Field label={t('adminAI.one.budget_month')} error={month.error}>
          <Input
            value={formatNum(month.value)}
            onChange={(v) => month.onChange(parseOptionalNonNegInt(v))}
            type="number"
            anchor="budget-month"
          />
        </Field>
        <Field label={t('adminAI.one.budget_allowance')} error={allowance.error}>
          <Input
            value={formatNum(allowance.value)}
            onChange={(v) => allowance.onChange(parseOptionalNonNegInt(v))}
            type="number"
            anchor="budget-allowance"
          />
        </Field>
        <Field label={t('adminAI.one.budget_rpm')} error={rpm.error}>
          <Input
            value={formatNum(rpm.value)}
            onChange={(v) => rpm.onChange(parseOptionalPosInt(v))}
            type="number"
            anchor="budget-rpm"
          />
        </Field>
        <Field label={t('adminAI.one.budget_itpm')} error={itpm.error}>
          <Input
            value={formatNum(itpm.value)}
            onChange={(v) => itpm.onChange(parseOptionalPosInt(v))}
            type="number"
            anchor="budget-itpm"
          />
        </Field>
        <Field label={t('adminAI.one.budget_otpm')} error={otpm.error}>
          <Input
            value={formatNum(otpm.value)}
            onChange={(v) => otpm.onChange(parseOptionalPosInt(v))}
            type="number"
            anchor="budget-otpm"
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

const defaultCaps: ModelEntry['capabilities'] = {
  tools: true,
  strict_tools: true,
  structured_output: true,
  images: true,
  prompt_cache: true,
  context_tokens: 200_000,
  max_output_tokens: 8_192,
  effort_levels: [],
  embeddings: false,
  batch: false,
};

function ModelSaveCard({
  detail,
  editing,
  onClearEditing,
}: {
  detail: ProviderDetail;
  editing: ModelEntry | null;
  onClearEditing: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const initialCaps = editing === null ? defaultCaps : editing.capabilities;
  const [caps, setCaps] = useState<ModelEntry['capabilities']>(initialCaps);
  const [contextText, setContextText] = useState(String(initialCaps.context_tokens));
  const [maxOutText, setMaxOutText] = useState(String(initialCaps.max_output_tokens));

  const form = useForm('model.save', {
    initial: {
      provider: detail.provider as ModelProviderKey,
      model: editing?.model ?? '',
      tier: editing?.tier ?? ('balanced' as const),
      capabilities: initialCaps,
    },
    ...(editing === null
      ? {}
      : {
          record: editing.id,
          source: {
            model: editing.model,
            tier: editing.tier,
            capabilities: editing.capabilities,
          },
        }),
    refresh: refreshProviders,
  });
  const model = form.field('model');
  const tier = form.field('tier');
  const capabilities = form.field('capabilities');

  const updateCaps = (patch: Partial<ModelEntry['capabilities']>) => {
    const next = { ...caps, ...patch };
    setCaps(next);
    capabilities.onChange(next);
  };

  const toggleEffort = (level: EffortLevel, checked: boolean) => {
    const current = new Set(caps.effort_levels);
    if (checked) current.add(level);
    else current.delete(level);
    const ordered = effortOptions.filter((item) => current.has(item));
    updateCaps({ effort_levels: ordered });
  };

  const parsedContext = parseStrictInt(contextText, false);
  const parsedMaxOut = parseStrictInt(maxOutText, true);
  const contextError = parsedContext === null ? t('adminAI.one.model_bad_number') : undefined;
  const maxOutError =
    parsedMaxOut === null || (!caps.embeddings && parsedMaxOut === 0)
      ? t('adminAI.one.model_bad_number')
      : undefined;
  const currentTier = tier.value ?? 'balanced';
  const embeddingMismatch =
    (caps.embeddings && currentTier !== 'embedding') || (!caps.embeddings && currentTier === 'embedding');

  const incomplete =
    !(model.value ?? '').trim() ||
    parsedContext === null ||
    parsedMaxOut === null ||
    (!caps.embeddings && parsedMaxOut === 0);

  return (
    <Card
      title={
        editing === null
          ? t('adminAI.one.model_add_title')
          : t('adminAI.one.model_edit_title', { model: editing.model })
      }
      level={3}
      anchor="model-save-form"
      actions={
        editing === null ? null : (
          <Button
            label={t('adminAI.one.model_edit_clear')}
            size="small"
            anchor="model-edit-clear"
            onPress={onClearEditing}
          />
        )
      }
    >
      <Col gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            model: t('adminAI.one.models_id'),
            tier: t('adminAI.one.models_tier'),
            capabilities: t('adminAI.catalog.capabilities'),
          }}
        />
        <Field label={t('adminAI.one.models_id')} error={model.error}>
          <Input value={model.value ?? ''} onChange={model.onChange} mono anchor="model-id" />
        </Field>
        <Select
          label={t('adminAI.one.models_tier')}
          value={currentTier}
          onChange={(v) => tier.onChange(v)}
          options={tiers.map((value) => ({ value, label: t(tierWords[value]) }))}
          closeLabel={words('answer.close')}
          anchor="model-tier"
        />
        {embeddingMismatch ? (
          <Note
            state="watch"
            title={t('adminAI.one.model_embedding_mismatch')}
            anchor="model-embedding-mismatch"
          />
        ) : null}
        <Row wrap gap={12}>
          <Field label={t('adminAI.one.model_context')} error={contextError}>
            <Input
              value={contextText}
              onChange={(v) => {
                setContextText(v);
                const parsed = parseStrictInt(v, false);
                updateCaps({ context_tokens: parsed ?? Number.NaN });
              }}
              type="number"
              anchor="model-context"
            />
          </Field>
          <Field label={t('adminAI.one.model_max_out')} error={maxOutError}>
            <Input
              value={maxOutText}
              onChange={(v) => {
                setMaxOutText(v);
                const parsed = parseStrictInt(v, true);
                updateCaps({ max_output_tokens: parsed ?? Number.NaN });
              }}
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
            label={t('adminAI.one.model_strict_tools')}
            checked={caps.strict_tools}
            onChange={(strict_tools) => updateCaps({ strict_tools })}
            anchor="model-strict-tools"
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
            anchor="model-embeddings"
          />
        </Row>
        <Col gap={6}>
          <Text size="small" tone="dim">
            {t('adminAI.one.model_effort')}
          </Text>
          <Row wrap gap={16}>
            {effortOptions.map((level) => (
              <Checkbox
                key={level}
                label={t(effortWords[level])}
                checked={caps.effort_levels.includes(level)}
                onChange={(checked) => toggleEffort(level, checked)}
                anchor={`model-effort-${level}`}
              />
            ))}
          </Row>
        </Col>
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
    initial: { provider: detail.provider as ModelProviderKey, reason: '' },
    source: { reason: detail.switched_off?.reason ?? '' },
    sourceBy: detail.switched_off?.by ?? undefined,
    refresh: refreshProviders,
  });
  const reason = form.field('reason');
  const needsReason = !isOff && (reason.value ?? '').trim().length < 3;

  return (
    <Card
      title={t(isOff ? 'adminAI.one.switch_on_title' : 'adminAI.one.switch_off_title')}
      level={3}
      anchor="provider-switch"
    >
      <Col gap={12}>
        <ChangedNote changed={form.changed} labels={{ reason: t('adminAI.one.switch_reason') }} />
        <Text size="small" tone="dim">
          {t(isOff ? 'adminAI.one.switch_on_about' : 'adminAI.one.switch_off_about')}
        </Text>
        {!isOff && detail.routes.alone > 0 ? (
          <Note
            state="foul"
            title={t('adminAI.one.switch_alone_warning', { count: detail.routes.alone })}
            anchor="provider-switch-alone-warning"
          />
        ) : null}
        <Field
          label={t('adminAI.one.switch_reason')}
          hint={t('adminAI.one.switch_reason_hint')}
          error={reason.error}
        >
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
  listState,
  onClose,
}: {
  provider: AiProvider | undefined;
  listState: 'loading' | 'ready' | 'refused' | 'failed' | 'idle';
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const [editingModel, setEditingModel] = useState<ModelEntry | null>(null);
  const read = useRead(
    'provider.get',
    provider === undefined ? null : { provider: provider.provider as ModelProviderKey },
    { events: [] },
  );

  const formatPeak = (metric: ProviderDetail['today']['requests']) =>
    metric.allowed === null
      ? t('adminAI.one.today_unbounded', { peak: format.number(metric.peak) })
      : t('adminAI.one.today_ratio', {
          peak: format.number(metric.peak),
          allowed: format.number(metric.allowed),
        });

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
        listState === 'loading' ? (
          <Text tone="dim" anchor="one-provider-loading">
            {t('adminAI.one.loading')}
          </Text>
        ) : (
          <Text>{t('adminAI.one.gone')}</Text>
        )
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
                  ...(detail.switched_off === null
                    ? []
                    : [
                        {
                          key: 'switched_off',
                          term: t('adminAI.one.switched_off'),
                          value:
                            detail.switched_off.by === null
                              ? t('adminAI.one.switched_off_at', {
                                  at: format.dateTime(detail.switched_off.at),
                                  reason: detail.switched_off.reason,
                                })
                              : t('adminAI.one.switched_off_by', {
                                  at: format.dateTime(detail.switched_off.at),
                                  by: detail.switched_off.by,
                                  reason: detail.switched_off.reason,
                                }),
                        },
                      ]),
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
                          value: (
                            <Col gap={2}>
                              <Text size="small">
                                {detail.key.set_by === null
                                  ? t('adminAI.one.key_set_at', { at: format.dateTime(detail.key.set_at) })
                                  : t('adminAI.one.key_set_by', {
                                      at: format.dateTime(detail.key.set_at),
                                      by: detail.key.set_by,
                                    })}
                              </Text>
                              <Text size="small" tone="dim">
                                {detail.key.last_used_at === null
                                  ? t('adminAI.one.key_never_used')
                                  : t('adminAI.one.key_last_used', {
                                      at: format.dateTime(detail.key.last_used_at),
                                    })}
                              </Text>
                              <Text size="small" tone={detail.key.is_due ? 'watch' : 'dim'}>
                                {t('adminAI.one.key_replace', { at: format.date(detail.key.replace_by) })}
                              </Text>
                            </Col>
                          ),
                        },
                      ]),
                  {
                    key: 'today_calls',
                    term: t('adminAI.one.today_calls'),
                    value: format.number(detail.today.calls),
                  },
                  {
                    key: 'today_rpm',
                    term: t('adminAI.one.today_rpm'),
                    value: formatPeak(detail.today.requests),
                  },
                  {
                    key: 'today_itpm',
                    term: t('adminAI.one.today_itpm'),
                    value: formatPeak(detail.today.input_tokens),
                  },
                  {
                    key: 'today_otpm',
                    term: t('adminAI.one.today_otpm'),
                    value: formatPeak(detail.today.output_tokens),
                  },
                ]}
              />
              {detail.models_down.length === 0 ? null : (
                <Note state="watch" title={t('adminAI.one.models_down')} anchor="models-down-note">
                  <Row wrap gap={6}>
                    {detail.models_down.map((modelName) => (
                      <Chip key={modelName} state="watch">
                        {modelName}
                      </Chip>
                    ))}
                  </Row>
                </Note>
              )}
              {read.state === 'ready' && read.outside.length > 0 ? (
                <Stack gap={8} anchor="provider-outside">
                  {read.outside.map((item, index) => (
                    <Outside key={`${item.read_at}-${item.from}-${index}`} text={item} />
                  ))}
                </Stack>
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
                    anchorOf={({ id }) => `provider-model-${id}`}
                    selected={editingModel?.id}
                    minWidth={520}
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
                      {
                        key: 'edit',
                        head: t('adminAI.one.model_edit'),
                        quiet: true,
                        cell: (entry) => (
                          <Button
                            label={t('adminAI.one.model_edit')}
                            name={t('adminAI.one.model_edit_one', { model: entry.model })}
                            size="small"
                            anchor={`edit-model-${entry.id}`}
                            onPress={() => setEditingModel(entry)}
                          />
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
              <ModelSaveCard
                key={editingModel?.id ?? 'new-model'}
                detail={detail}
                editing={editingModel}
                onClearEditing={() => setEditingModel(null)}
              />
              <SwitchCard key={`sw-${detail.is_enabled}`} detail={detail} />
            </Stack>
          )}
        </Reading>
      )}
    </Drawer>
  );
}
