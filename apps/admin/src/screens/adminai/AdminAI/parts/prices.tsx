/** Prices table (`price.list` with `price-<id>` anchors) and Add/replace price modal (`price.set`). */
import { ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Checkbox,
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
import { priceStateWords, providerOptions, refreshPrices, tokenKindWords } from './ai.ts';

const { useReadPages, useForm } = screenHooks('AdminAI');
const tokenKinds = ['input', 'output', 'cache_read', 'cache_write', 'reasoning'] as const;

const parseNonNegInt = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

function AddPriceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const { words, clock } = useEngine();
  const today = clock.now().toISOString().slice(0, 10);
  const [microsText, setMicrosText] = useState('');
  const [fromTokensText, setFromTokensText] = useState('0');
  const form = useForm('price.set', {
    initial: {
      provider: 'anthropic' as const,
      model: '',
      token_kind: 'input' as const,
      is_batch: false,
      from_input_tokens: 0,
      starts_on: today,
    },
    refresh: refreshPrices,
    onDone: () => {
      setMicrosText('');
      setFromTokensText('0');
      onClose();
    },
  });
  const provider = form.field('provider');
  const model = form.field('model');
  const tokenKind = form.field('token_kind');
  const isBatch = form.field('is_batch');
  const fromTokens = form.field('from_input_tokens');
  const micros = form.field('price_per_million_micros');
  const startsOn = form.field('starts_on');

  const parsedMicros = parseNonNegInt(microsText);
  const parsedFromTokens = parseNonNegInt(fromTokensText);
  const microsError =
    microsText.trim() !== '' && parsedMicros === null ? t('adminAI.prices.field_bad_number') : micros.error;
  const fromTokensError =
    fromTokensText.trim() !== '' && parsedFromTokens === null
      ? t('adminAI.prices.field_bad_number')
      : fromTokens.error;

  const incomplete =
    !(model.value ?? '').trim() ||
    !(startsOn.value ?? '').trim() ||
    parsedMicros === null ||
    parsedFromTokens === null;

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
          options={providerOptions}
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
        <Checkbox
          label={t('adminAI.prices.field_is_batch')}
          checked={isBatch.value ?? false}
          onChange={(v) => isBatch.onChange(v)}
          anchor="price-batch"
        />
        <Field
          label={t('adminAI.prices.field_from_tokens')}
          hint={t('adminAI.prices.field_from_tokens_hint')}
          error={fromTokensError}
        >
          <Input
            value={fromTokensText}
            onChange={(v) => {
              setFromTokensText(v);
              const parsed = parseNonNegInt(v);
              fromTokens.onChange(parsed === null ? Number.NaN : parsed);
            }}
            type="number"
            anchor="price-from-tokens"
          />
        </Field>
        <Field
          label={t('adminAI.prices.field_micros')}
          hint={t('adminAI.prices.field_micros_hint')}
          error={microsError}
        >
          <Input
            value={microsText}
            onChange={(v) => {
              setMicrosText(v);
              const parsed = parseNonNegInt(v);
              micros.onChange(parsed === null ? Number.NaN : parsed);
            }}
            type="number"
            anchor="price-micros"
          />
        </Field>
        <Field label={t('adminAI.prices.field_starts')} hint={t('adminAI.prices.field_starts_hint')}>
          <DateInput
            value={startsOn.value ?? today}
            onChange={(v) => startsOn.onChange(v)}
            anchor="price-starts"
          />
        </Field>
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
              minWidth={980}
              columns={[
                {
                  key: 'provider',
                  head: t('adminAI.prices.provider'),
                  share: 1.0,
                  cell: ({ provider }) => (
                    <Text size="small" face="mono">
                      {provider}
                    </Text>
                  ),
                },
                {
                  key: 'model',
                  head: t('adminAI.prices.model'),
                  share: 1.9,
                  cell: ({ model }) => (
                    <Text size="small" face="mono">
                      {model}
                    </Text>
                  ),
                },
                {
                  key: 'kind',
                  head: t('adminAI.prices.kind'),
                  share: 1.0,
                  cell: ({ token_kind }) => <Text size="small">{t(tokenKindWords[token_kind])}</Text>,
                },
                {
                  key: 'batch',
                  head: t('adminAI.prices.batch'),
                  share: 0.7,
                  cell: ({ is_batch }) => (
                    <Chip state={is_batch ? 'sea' : 'plain'}>
                      {t(is_batch ? 'adminAI.prices.batch_yes' : 'adminAI.prices.batch_no')}
                    </Chip>
                  ),
                },
                {
                  key: 'from_tokens',
                  head: t('adminAI.prices.from_tokens'),
                  share: 1.0,
                  cell: ({ from_input_tokens }) => (
                    <Text size="small" face="mono">
                      {format.number(from_input_tokens)}
                    </Text>
                  ),
                },
                {
                  key: 'price',
                  head: t('adminAI.prices.price'),
                  share: 0.9,
                  cell: ({ price_per_million_micros }) => (
                    <Text size="small" face="mono">
                      {format.money(price_per_million_micros)}
                    </Text>
                  ),
                },
                {
                  key: 'starts',
                  head: t('adminAI.prices.starts'),
                  share: 1.0,
                  cell: ({ starts_on }) => (
                    <Text size="small" face="mono">
                      {format.day(starts_on)}
                    </Text>
                  ),
                },
                {
                  key: 'ends',
                  head: t('adminAI.prices.ends'),
                  share: 0.8,
                  cell: ({ ends_on }) => (
                    <Text size="small" face="mono" tone={ends_on === null ? 'faint' : 'ink'}>
                      {ends_on === null ? '—' : format.day(ends_on)}
                    </Text>
                  ),
                },
                {
                  key: 'state',
                  head: t('adminAI.prices.state'),
                  share: 0.9,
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
