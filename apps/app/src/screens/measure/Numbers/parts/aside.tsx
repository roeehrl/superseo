/** Aside cards for Numbers: small-number rule, source retention, metric catalog, value lookup, and manual entries. */
import { ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Empty,
  Facts,
  Field,
  HBar,
  Input,
  Link,
  Modal,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import {
  isSmallNumber,
  type MetricQueried,
  type MetricSource,
  type NumbersWindow,
  narrowWindow,
  outcomeTypeKeys,
} from './format.ts';

const { useRead, useReadPages, useForm, useGo } = screenHooks('Numbers');

export function SmallNumberRuleCard({ items }: { items: readonly MetricQueried[] }) {
  const { t } = useWords();
  const affected = items.filter(isSmallNumber).length;
  return (
    <Card title={t('numbers.rule.title')} level={2} anchor="rule">
      <Stack gap={12}>
        <Text size="large" weight={600}>
          {t('numbers.rule.headline')}
        </Text>
        <Text size="small" tone="dim">
          {t('numbers.rule.body')}
        </Text>
        <Facts
          termWidth={112}
          items={[
            { key: 'u30', term: t('numbers.rule.under_30'), value: t('numbers.rule.under_30_val') },
            { key: 'o30', term: t('numbers.rule.over_30'), value: t('numbers.rule.over_30_val') },
            { key: 'bu', term: t('numbers.rule.base_under'), value: t('numbers.rule.base_under_val') },
            { key: 'bo', term: t('numbers.rule.base_over'), value: t('numbers.rule.base_over_val') },
            { key: 's', term: t('numbers.rule.sample'), value: t('numbers.rule.sample_val') },
            { key: 'c', term: t('numbers.rule.change'), value: t('numbers.rule.change_val') },
            { key: 'l', term: t('numbers.rule.ladder'), value: t('numbers.rule.ladder_val') },
          ]}
        />
        {affected === 0 ? null : (
          <Text size="small" tone="dim">
            {t('numbers.rule.affected', { count: affected })}
          </Text>
        )}
      </Stack>
    </Card>
  );
}

function retentionEntriesOf(
  sources: readonly MetricSource[],
  t: ReturnType<typeof useWords>['t'],
): { key: string; label: string; days: number; atRisk: boolean }[] {
  const seen = new Set<string>();
  const rows: { key: string; label: string; days: number; atRisk: boolean }[] = [];
  for (const one of sources) {
    if (seen.has(one.source_name)) continue;
    if (one.expires_after_days !== null) {
      seen.add(one.source_name);
      rows.push({
        key: one.id,
        label: one.source_name,
        days: one.expires_after_days,
        atRisk: one.standing === 'at_risk',
      });
      continue;
    }
    if (one.source_keeps === null) continue;
    const parts = one.source_keeps.split(',').map((s) => s.trim());
    let matchedAny = false;
    for (const part of parts) {
      const m = /^(?:([a-z0-9._-]+)\s+)?(\d+)\s*days?\b/i.exec(part);
      if (m === null) continue;
      const days = Number.parseInt(m[2] ?? '0', 10);
      if (!Number.isFinite(days) || days <= 0) continue;
      matchedAny = true;
      const subLabel = m[1]?.trim();
      rows.push({
        key: `${one.id}-${subLabel ?? days}`,
        label:
          subLabel === undefined || subLabel === ''
            ? one.source_name
            : t('numbers.forget.source_part', { source: one.source_name, part: subLabel }),
        days,
        atRisk: one.standing === 'at_risk',
      });
    }
    if (matchedAny) seen.add(one.source_name);
  }
  return rows.toSorted((a, b) => a.days - b.days);
}

export function SourcesForgetCard({ sources }: { sources: readonly MetricSource[] }) {
  const { t } = useWords();
  const expiring = retentionEntriesOf(sources, t);
  const maxDays = Math.max(70, ...expiring.map((one) => one.days));

  return (
    <Card title={t('numbers.forget.title')} level={2} anchor="sources-forget">
      <Stack gap={8}>
        {expiring.length === 0 ? (
          <Text size="small" tone="dim">
            {t('numbers.forget.none')}
          </Text>
        ) : (
          expiring.map((one) => (
            <HBar
              key={one.key}
              label={one.label}
              share={one.days / maxDays}
              value={t('numbers.forget.days', { count: one.days })}
              state={one.atRisk ? 'foul' : undefined}
            />
          ))
        )}
        <Text size="small" tone="dim">
          {t('numbers.forget.body')}
        </Text>
      </Stack>
    </Card>
  );
}

export function CatalogAndActionsCard({
  products,
  window,
  onDone,
}: {
  products: readonly Product[];
  window: NumbersWindow;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const [openModal, setOpenModal] = useState<'catalog' | 'lookup' | 'value' | 'answer' | null>(null);

  return (
    <Card title={t('numbers.catalog.title')} level={2} anchor="catalog-actions">
      <Stack gap={8}>
        <Text size="small" tone="dim">
          {t('numbers.catalog.about')}
        </Text>
        <Row wrap gap={8}>
          <Button
            label={t('numbers.open_catalog')}
            size="small"
            onPress={() => setOpenModal('catalog')}
            anchor="open-catalog"
          />
          <Button
            label={t('numbers.lookup_value')}
            size="small"
            onPress={() => setOpenModal('lookup')}
            anchor="open-lookup"
          />
          <Button
            label={t('numbers.record_value')}
            size="small"
            onPress={() => setOpenModal('value')}
            anchor="open-value-record"
          />
          <Button
            label={t('numbers.record_answer')}
            size="small"
            onPress={() => setOpenModal('answer')}
            anchor="open-answer-record"
          />
        </Row>
      </Stack>
      {openModal === 'catalog' ? <CatalogModal onClose={() => setOpenModal(null)} window={window} /> : null}
      {openModal === 'lookup' ? (
        <LookupModal onClose={() => setOpenModal(null)} products={products} window={window} />
      ) : null}
      {openModal === 'value' ? (
        <ValueRecordModal onClose={() => setOpenModal(null)} products={products} onDone={onDone} />
      ) : null}
      {openModal === 'answer' ? (
        <AnswerRecordModal onClose={() => setOpenModal(null)} products={products} onDone={onDone} />
      ) : null}
    </Card>
  );
}

function CatalogModal({ onClose, window }: { onClose: () => void; window: NumbersWindow }) {
  const { t } = useWords();
  const { clock } = useEngine();
  const nowMs = clock.now().getTime();
  useHold('dialog', true);
  const go = useGo();
  const list = useReadPages('metric.list', { limit: 20 }, { events: [], idOf: ({ key }) => key });

  return (
    <Modal
      open
      title={t('numbers.catalog.title')}
      closeLabel={t('answer.close')}
      onClose={onClose}
      anchor="catalog-modal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('numbers.catalog.about')}
        </Text>
        <ListReading read={list} empty={<Empty icon="chart">{t('numbers.catalog.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              {items.map((def) => (
                <Row key={def.key} wrap gap={8}>
                  <Stack gap={2}>
                    <Text weight={600}>{def.name}</Text>
                    <Text size="tiny" face="mono" tone="faint">
                      {def.key}
                    </Text>
                  </Stack>
                  <Link
                    href={go.to('NumberLineage', {
                      metric: def.key,
                      window: narrowWindow(window, null, nowMs),
                    })}
                    size="small"
                  >
                    {t('numbers.catalog.inspect')}
                  </Link>
                </Row>
              ))}
            </Stack>
          )}
        </ListReading>
      </Stack>
    </Modal>
  );
}

function LookupModal({
  onClose,
  products,
  window,
}: {
  onClose: () => void;
  products: readonly Product[];
  window: NumbersWindow;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const nowMs = clock.now().getTime();
  useHold('dialog', true);
  const go = useGo();
  const [metricKey, setMetricKey] = useState('search.clicks');
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [asked, setAsked] = useState<{ metric: string; product_id?: string } | null>(null);

  const read = useRead(
    'metric.get',
    asked === null
      ? null
      : {
          metric: asked.metric,
          ...(asked.product_id ? { product_id: asked.product_id } : {}),
          window: window.replace('..', '_'),
        },
    { events: ['metric_source.*', 'run.*'] },
  );
  const selectedProduct = products.find((p) => p.id === asked?.product_id);

  return (
    <Modal
      open
      title={t('numbers.lookup.title')}
      closeLabel={t('answer.close')}
      onClose={onClose}
      anchor="lookup-modal"
      footer={
        <>
          <Button label={t('answer.close')} onPress={onClose} />
          <Button
            label={t('numbers.lookup.submit')}
            kind="ink"
            onPress={() =>
              setAsked({
                metric: metricKey.trim(),
                ...(productId ? { product_id: productId } : {}),
              })
            }
            anchor="lookup-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('numbers.lookup.about')}
        </Text>
        <Field label={t('numbers.lookup.metric')}>
          <Input value={metricKey} onChange={setMetricKey} anchor="lookup-metric" />
        </Field>
        <Field label={t('numbers.lookup.product')}>
          <Select
            value={productId}
            onChange={setProductId}
            closeLabel={t('answer.close')}
            options={[
              { value: '', label: t('numbers.lookup.no_product') },
              ...products.map((p) => ({ value: p.id, label: p.name })),
            ]}
            anchor="lookup-product"
          />
        </Field>
        {asked === null ? null : (
          <Reading read={read}>
            {(val) => (
              <Stack gap={4}>
                <Text weight={600}>
                  {val.value === null ? t('numbers.chart.gap') : format.number(val.value)} {val.name}
                </Text>
                <Text size="small" tone="dim">
                  {val.source}
                </Text>
                <Link
                  href={go.to('NumberLineage', {
                    metric: val.metric,
                    ...(selectedProduct ? { product: selectedProduct.key } : {}),
                    window: narrowWindow(window, val.window, nowMs),
                  })}
                  size="small"
                >
                  {t('numbers.lookup.open_lineage')}
                </Link>
              </Stack>
            )}
          </Reading>
        )}
      </Stack>
    </Modal>
  );
}

function ValueRecordModal({
  onClose,
  products,
  onDone,
}: {
  onClose: () => void;
  products: readonly Product[];
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [countText, setCountText] = useState('1');
  const countInvalid = countText.trim() === '' || !/^\d+$/.test(countText.trim());
  const form = useForm('metric.value_record', {
    initial: {
      product_id: products[0]?.id,
      outcome_type: 'customer',
      value: 1,
      day: undefined,
      note: '',
    },
    refresh: ['metric.query'],
    onDone: () => {
      onDone(t('numbers.value.saved'));
      onClose();
    },
  });

  return (
    <Modal
      open
      title={t('numbers.value.title')}
      closeLabel={t('answer.close')}
      onClose={onClose}
      anchor="value-record-modal"
      footer={
        <>
          <Button label={t('answer.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('numbers.value.submit')} kind="ink" anchor="value-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('numbers.value.about')}
        </Text>
        <Field label={t('numbers.value.product')} error={form.field('product_id').error}>
          <Select
            value={String(form.field('product_id').value ?? '')}
            onChange={(val) => form.field('product_id').onChange(val || undefined)}
            closeLabel={t('answer.close')}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            anchor="value-product"
          />
        </Field>
        <Field label={t('numbers.value.type')} error={form.field('outcome_type').error}>
          <Select
            value={String(form.field('outcome_type').value ?? 'customer')}
            onChange={(val) => form.field('outcome_type').onChange(val as keyof typeof outcomeTypeKeys)}
            closeLabel={t('answer.close')}
            options={Object.entries(outcomeTypeKeys).map(([value, key]) => ({
              value,
              label: t(key),
            }))}
            anchor="value-type"
          />
        </Field>
        <Field
          label={t('numbers.value.count')}
          error={form.field('value').error ?? (countInvalid ? t('numbers.value.invalid_count') : undefined)}
        >
          <Input
            value={countText}
            onChange={(text) => {
              setCountText(text);
              const trimmed = text.trim();
              form.field('value').onChange(/^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN);
            }}
            anchor="value-count"
          />
        </Field>
        <Field label={t('numbers.value.day')} error={form.field('day').error}>
          <Input
            value={String(form.field('day').value ?? '')}
            onChange={(text) => form.field('day').onChange(text.trim() || undefined)}
            placeholder={t('numbers.value.day_placeholder')}
            anchor="value-day"
          />
        </Field>
        <Field label={t('numbers.value.note')} error={form.field('note').error}>
          <Textarea
            value={String(form.field('note').value ?? '')}
            onChange={(text) => form.field('note').onChange(text)}
            rows={3}
            anchor="value-note"
          />
        </Field>
      </Stack>
    </Modal>
  );
}

function AnswerRecordModal({
  onClose,
  products,
  onDone,
}: {
  onClose: () => void;
  products: readonly Product[];
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const form = useForm('metric.answer_record', {
    initial: {
      product_id: products[0]?.id ?? '',
      answer: '',
      day: undefined,
    },
    refresh: ['metric.query'],
    onDone: () => {
      onDone(t('numbers.answer.saved'));
      onClose();
    },
  });

  return (
    <Modal
      open
      title={t('numbers.answer.title')}
      closeLabel={t('answer.close')}
      onClose={onClose}
      anchor="answer-record-modal"
      footer={
        <>
          <Button label={t('answer.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('numbers.answer.submit')} kind="ink" anchor="answer-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('numbers.answer.about')}
        </Text>
        <Field label={t('numbers.answer.product')} error={form.field('product_id').error}>
          <Select
            value={String(form.field('product_id').value ?? '')}
            onChange={(val) => form.field('product_id').onChange(val)}
            closeLabel={t('answer.close')}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            anchor="answer-product"
          />
        </Field>
        <Field label={t('numbers.answer.text')} error={form.field('answer').error}>
          <Textarea
            value={String(form.field('answer').value ?? '')}
            onChange={(text) => form.field('answer').onChange(text)}
            rows={4}
            anchor="answer-text"
          />
        </Field>
        <Field label={t('numbers.answer.day')} error={form.field('day').error}>
          <Input
            value={String(form.field('day').value ?? '')}
            onChange={(text) => form.field('day').onChange(text.trim() || undefined)}
            placeholder={t('numbers.value.day_placeholder')}
            anchor="answer-day"
          />
        </Field>
      </Stack>
    </Modal>
  );
}
