/** Providers table, second-reader warning, and Add Provider modal. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  Modal,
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
  type ModelList,
  providerOptions,
  providerStateTone,
  providerStateWords,
  refreshProviders,
  tierWords,
} from './ai.ts';

const { useAct, useForm, useGo } = screenHooks('AdminAI');

export function AddProviderButton() {
  const { t } = useWords();
  const { words } = useEngine();
  const [open, setOpen] = useState(false);
  const form = useForm('provider.add', {
    initial: { provider: 'anthropic' as const },
    refresh: refreshProviders,
    onDone: () => setOpen(false),
  });
  const provider = form.field('provider');
  const name = form.field('name');

  return (
    <>
      <Button
        label={t('adminAI.add.open')}
        icon="plus"
        anchor="add-provider-open"
        onPress={() => setOpen(true)}
      />
      <Modal
        open={open}
        title={t('adminAI.add.title')}
        closeLabel={words('answer.close')}
        onClose={() => setOpen(false)}
        anchor="add-provider-modal"
      >
        <Col gap={12}>
          <Text size="small" tone="dim">
            {t('adminAI.add.about')}
          </Text>
          <Select
            label={t('adminAI.add.provider')}
            value={provider.value ?? 'anthropic'}
            onChange={(value) => provider.onChange(value)}
            options={providerOptions}
            closeLabel={words('answer.close')}
            anchor="add-provider-key"
          />
          <Field label={t('adminAI.add.name')} error={name.error}>
            <Input
              value={name.value ?? ''}
              onChange={(v) => name.onChange(v.trim() === '' ? undefined : v)}
              anchor="add-provider-name"
            />
          </Field>
          <ActButton
            form={form}
            label={t('adminAI.add.submit')}
            done={t('adminAI.add.done')}
            kind="ink"
            anchor="add-provider-submit"
          />
        </Col>
      </Modal>
    </>
  );
}

export function ProvidersCard({
  providers,
  secondReaderCanRun,
  selected,
  range,
}: {
  providers: readonly AiProvider[];
  secondReaderCanRun: boolean;
  selected: string | null;
  range: '24h' | '7d' | '28d';
}) {
  const { t, format } = useWords();
  const go = useGo();
  const check = useAct('provider.check', { refresh: refreshProviders });

  return (
    <Stack gap={16}>
      {secondReaderCanRun ? null : (
        <Note state="foul" title={t('adminAI.second_reader.title')} anchor="second-reader-warning">
          <Text size="small">{t('adminAI.second_reader.body')}</Text>
        </Note>
      )}
      <Card title={t('adminAI.providers.title')} level={2} body="flush">
        <ActAnswer
          act={check}
          label={t('adminAI.providers.check')}
          done={t('adminAI.providers.check_done')}
        />
        {providers.length === 0 ? (
          <Empty icon="cpu">{t('adminAI.providers.empty')}</Empty>
        ) : (
          <Table
            label={t('adminAI.providers.title')}
            rows={providers}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `provider-${id}`}
            selected={selected ?? undefined}
            minWidth={820}
            columns={[
              {
                key: 'name',
                head: t('adminAI.providers.name'),
                text: ({ name }) => name,
                cell: ({ name, provider }) => (
                  <Col gap={2}>
                    <Text weight={600}>{name}</Text>
                    <Text size="small" face="mono" tone="faint">
                      {provider}
                    </Text>
                  </Col>
                ),
              },
              {
                key: 'state',
                head: t('adminAI.providers.state'),
                cell: ({ state }) => (
                  <Chip state={providerStateTone[state]}>{t(providerStateWords[state])}</Chip>
                ),
              },
              {
                key: 'key',
                head: t('adminAI.providers.key'),
                cell: ({ key }) =>
                  key === null ? (
                    <Text size="small" tone="faint">
                      {t('adminAI.providers.key_none')}
                    </Text>
                  ) : (
                    <Col gap={2}>
                      <Text size="small">
                        {t('adminAI.providers.key_set', { at: format.date(key.set_at) })}
                      </Text>
                      {key.is_due ? <Chip state="watch">{t('adminAI.providers.key_due')}</Chip> : null}
                    </Col>
                  ),
              },
              {
                key: 'budget',
                head: t('adminAI.providers.budget'),
                cell: ({ budget }) => (
                  <Text size="small" face="mono">
                    {t('adminAI.providers.spend_pair', {
                      day: format.money(budget.day.spent_micros),
                      month: format.money(budget.month.spent_micros),
                    })}
                  </Text>
                ),
              },
              {
                key: 'routes',
                head: t('adminAI.providers.routes'),
                cell: ({ routes }) => (
                  <Text size="small" tone="dim">
                    {t('adminAI.providers.routes_counts', {
                      first: routes.first,
                      later: routes.later,
                      alone: routes.alone,
                    })}
                  </Text>
                ),
              },
              {
                key: 'check',
                head: t('adminAI.providers.check'),
                quiet: true,
                cell: (one) => (
                  <ActButton
                    act={check}
                    input={{ provider: one.provider as 'anthropic' | 'gemini' }}
                    label={t('adminAI.providers.check')}
                    size="small"
                    elsewhere
                    anchor={`check-${one.id}`}
                  />
                ),
              },
              {
                key: 'open',
                head: t('adminAI.providers.open'),
                quiet: true,
                cell: (one) => (
                  <Button
                    label={t('adminAI.providers.manage')}
                    name={t('adminAI.providers.manage_one', { name: one.name })}
                    size="small"
                    href={go.to('AdminAI', { provider: one.id, range })}
                  />
                ),
              },
            ]}
          />
        )}
      </Card>
    </Stack>
  );
}

export function ModelsCatalogCard({ read }: { read: Read<ModelList> }) {
  const { t, format } = useWords();

  return (
    <Card title={t('adminAI.catalog.title')} level={2} body="flush" anchor="models-catalog">
      <Reading read={read}>
        {(data) =>
          data.models.length === 0 ? (
            <Empty icon="cpu">{t('adminAI.catalog.empty')}</Empty>
          ) : (
            <Table
              label={t('adminAI.catalog.title')}
              rows={data.models}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `catalog-model-${id}`}
              minWidth={760}
              columns={[
                {
                  key: 'provider',
                  head: t('adminAI.providers.name'),
                  cell: ({ provider_name, provider }) => (
                    <Col gap={2}>
                      <Text size="small" weight={600}>
                        {provider_name}
                      </Text>
                      <Text size="small" face="mono" tone="faint">
                        {provider}
                      </Text>
                    </Col>
                  ),
                },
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
                  key: 'capabilities',
                  head: t('adminAI.catalog.capabilities'),
                  share: 1.5,
                  cell: ({ capabilities }) => {
                    const flags = [
                      t('adminAI.catalog.cap_context', {
                        count: capabilities.context_tokens,
                      }),
                      capabilities.tools ? t('adminAI.catalog.cap_tools') : null,
                      capabilities.images ? t('adminAI.catalog.cap_images') : null,
                      capabilities.prompt_cache ? t('adminAI.catalog.cap_cache') : null,
                      capabilities.batch ? t('adminAI.catalog.cap_batch') : null,
                      capabilities.embeddings ? t('adminAI.catalog.cap_embeddings') : null,
                    ].filter((item): item is string => item !== null);
                    return (
                      <Row wrap gap={4}>
                        {flags.map((label) => (
                          <Chip key={label}>{label}</Chip>
                        ))}
                      </Row>
                    );
                  },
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
                  key: 'routes',
                  head: t('adminAI.catalog.routes'),
                  cell: ({ used_by }) => (
                    <Text size="small" face="mono">
                      {format.number(used_by.length)}
                    </Text>
                  ),
                },
              ]}
            />
          )
        }
      </Reading>
    </Card>
  );
}
