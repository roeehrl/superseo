/** Prices table (`price.list` with `price-<id>` anchors) and Add/replace price modal (`price.set`). */
import { ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  DateInput,
  Empty,
  Field,
  Input,
  Modal,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { priceStateWords, refreshPrices, tokenKindWords } from './ai.ts';

const { useReadPages, useForm } = screenHooks('AdminAI');
const tokenKinds = ['input', 'output', 'cache_read', 'cache_write', 'reasoning'] as const;
const providers = ['anthropic', 'gemini'] as const;

function AddPriceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const { words, clock } = useEngine();
  const today = clock.now().toISOString().slice(0, 10);
  const form = useForm('price.set', {
    initial: {
      provider: 'anthropic' as const,
      model: '',
      token_kind: 'input' as const,
      is_batch: false,
      from_input_tokens: 0,
      price_per_million_micros: 0,
      starts_on: today,
    },
    refresh: refreshPrices,
    onDone: onClose,
  });
  const provider = form.field('provider');
  const model = form.field('model');
  const tokenKind = form.field('token_kind');
  const micros = form.field('price_per_million_micros');
  const startsOn = form.field('starts_on');

  const incomplete = !(model.value ?? '').trim() || !(startsOn.value ?? '').trim();

  return (
    <Modal
      open={open}
      title={t('adminAI.prices.add_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="add-price-modal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminAI.prices.add_about')}
        </Text>
        <Select
          label={t('adminAI.prices.provider')}
          value={provider.value ?? 'anthropic'}
          onChange={(v) => provider.onChange(v)}
          options={providers.map((value) => ({ value, label: value }))}
          closeLabel={words('answer.close')}
          anchor="price-provider"
        />
        <Field label={t('adminAI.prices.model')} error={model.error}>
          <Input value={model.value ?? ''} onChange={model.onChange} mono anchor="price-model" />
        </Field>
        <Select
          label={t('adminAI.prices.kind')}
          value={tokenKind.value ?? 'input'}
          onChange={(v) => tokenKind.onChange(v)}
          options={tokenKinds.map((value) => ({ value, label: t(tokenKindWords[value]) }))}
          closeLabel={words('answer.close')}
          anchor="price-kind"
        />
        <Field
          label={t('adminAI.prices.field_micros')}
          hint={t('adminAI.prices.field_micros_hint')}
          error={micros.error}
        >
          <Input
            value={micros.value === undefined ? '' : String(micros.value)}
            onChange={(v) => micros.onChange(/^\d+$/.test(v) ? Number(v) : 0)}
            type="number"
            anchor="price-micros"
          />
        </Field>
        <DateInput
          label={t('adminAI.prices.field_starts')}
          value={startsOn.value ?? today}
          onChange={(v) => startsOn.onChange(v)}
          anchor="price-starts"
        />
        <ActButton
          form={form}
          label={t('adminAI.prices.add_submit')}
          done={t('adminAI.prices.add_done')}
          kind="ink"
          anchor="price-submit"
          disabled={incomplete}
          reason={incomplete ? t('adminAI.prices.add_incomplete') : undefined}
        />
      </Stack>
    </Modal>
  );
}

export function PricesCard() {
  const { t, format } = useWords();
  const [open, setOpen] = useState(false);
  const list = useReadPages('price.list', { limit: 50 }, { events: [] });

  return (
    <>
      <Card
        title={t('adminAI.prices.title')}
        level={2}
        body="flush"
        actions={
          <Button
            label={t('adminAI.prices.add_open')}
            icon="plus"
            size="small"
            anchor="add-price-open"
            onPress={() => setOpen(true)}
          />
        }
      >
        <ListReading read={list} empty={<Empty icon="tag">{t('adminAI.prices.empty')}</Empty>}>
          {(rows) => (
            <Table
              label={t('adminAI.prices.title')}
              rows={rows}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `price-${id}`}
              minWidth={720}
              columns={[
                {
                  key: 'provider',
                  head: t('adminAI.prices.provider'),
                  cell: ({ provider }) => (
                    <Text size="small" face="mono">
                      {provider}
                    </Text>
                  ),
                },
                {
                  key: 'model',
                  head: t('adminAI.prices.model'),
                  cell: ({ model }) => (
                    <Text size="small" face="mono">
                      {model}
                    </Text>
                  ),
                },
                {
                  key: 'kind',
                  head: t('adminAI.prices.kind'),
                  cell: ({ token_kind }) => <Text size="small">{t(tokenKindWords[token_kind])}</Text>,
                },
                {
                  key: 'price',
                  head: t('adminAI.prices.price'),
                  cell: ({ price_per_million_micros }) => (
                    <Text size="small" face="mono">
                      {format.money(price_per_million_micros)}
                    </Text>
                  ),
                },
                {
                  key: 'starts',
                  head: t('adminAI.prices.starts'),
                  cell: ({ starts_on }) => (
                    <Text size="small" face="mono">
                      {format.day(starts_on)}
                    </Text>
                  ),
                },
                {
                  key: 'state',
                  head: t('adminAI.prices.state'),
                  cell: ({ state }) => (
                    <Chip state={state === 'current' ? 'fair' : 'plain'}>{t(priceStateWords[state])}</Chip>
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      </Card>
      <AddPriceModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
