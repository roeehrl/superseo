/** Modals for Dispute, Remind, and Save insight. Chapter 18a §12.3. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { Button, DateInput, Field, Input, Modal, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { confidenceWords, kindWords, surfaceWords } from './shared.tsx';

const { useForm } = screenHooks('Insights');

const surfaces = ['search', 'answers', 'stores', 'oss', 'communities', 'outreach'] as const;
const confidences = ['fact', 'measured', 'likely', 'possible', 'too_few_to_tell'] as const;
const kinds = [
  'change',
  'no_change',
  'mechanism',
  'test',
  'missing_number',
  'answer_gap',
  'answer_moved',
  'described_wrong',
  'source_lost',
  'engine_changed',
] as const;

export function DisputeModal({
  insightId,
  onClose,
  onDone,
}: {
  insightId: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('insight.dispute', {
    initial: { insight_id: insightId ?? '', objection: '' },
    refresh: ['insight.list', 'insight.get'],
    onDone: () => {
      onDone(t('insights.dispute_done'));
      onClose();
    },
  });
  const objection = form.field('objection');

  return (
    <Modal
      open={insightId !== null}
      title={t('insights.dispute_title')}
      closeLabel={t('insights.card.close_detail')}
      onClose={onClose}
      anchor="dispute-modal"
      footer={
        <>
          <Button label={t('insights.card.close_detail')} kind="ghost" onPress={onClose} />
          <ActButton form={form} label={t('insights.dispute_submit')} kind="ink" anchor="dispute-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Field
          label={t('insights.dispute_objection')}
          note={t('insights.dispute_objection_hint')}
          error={objection.error}
        >
          <Textarea value={objection.value ?? ''} onChange={objection.onChange} anchor="field-objection" />
        </Field>
      </Stack>
    </Modal>
  );
}

export function RemindModal({
  insight,
  defaultDate,
  onClose,
  onDone,
}: {
  insight: { id: string; product_id: string; sentence: string } | null;
  defaultDate: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t, format } = useWords();
  const form = useForm('task.create', {
    initial: {
      product_id: insight?.product_id ?? '',
      kind: 'other',
      title:
        insight === null ? '' : `${t('insights.remind_default_title')}: ${insight.sentence.slice(0, 80)}`,
      due_date: defaultDate,
      ...(insight === null ? {} : { record: { kind: 'insight', id: insight.id } }),
      gates: [],
    },
    refresh: ['queue.calendar'],
    onDone: (created) => {
      onDone(t('insights.remind_done', { day: format.day(created.due_date) }));
      onClose();
    },
  });
  const dueDate = form.field('due_date');
  const note = form.field('note');

  return (
    <Modal
      open={insight !== null}
      title={t('insights.remind_title')}
      closeLabel={t('insights.card.close_detail')}
      onClose={onClose}
      anchor="remind-modal"
      footer={
        <>
          <Button label={t('insights.card.close_detail')} kind="ghost" onPress={onClose} />
          <ActButton form={form} label={t('insights.remind_submit')} kind="ink" anchor="remind-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Field label={t('insights.remind_date')} error={dueDate.error}>
          <DateInput
            value={dueDate.value ?? defaultDate}
            onChange={dueDate.onChange}
            anchor="field-remind-date"
          />
        </Field>
        <Field label={t('insights.remind_note')} error={note.error}>
          <Input value={note.value ?? ''} onChange={note.onChange} anchor="field-remind-note" />
        </Field>
      </Stack>
    </Modal>
  );
}

export function SaveInsightModal({
  open,
  products,
  defaultProductId,
  onClose,
  onDone,
}: {
  open: boolean;
  products: readonly Product[];
  defaultProductId: string | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const [evidenceText, setEvidenceText] = useState('');
  const form = useForm('insight.save', {
    initial: {
      product_id: defaultProductId ?? products[0]?.id ?? null,
      surface: 'search',
      kind: 'change',
      sentence: '',
      slots: [],
      evidence: [],
      confidence: 'possible',
      confidence_reason: '',
      mechanism: '',
      other_explanations: [],
    },
    refresh: ['insight.list'],
    onDone: () => {
      setEvidenceText('');
      onDone(t('insights.save.done'));
      onClose();
    },
  });

  const product = form.field('product_id');
  const surface = form.field('surface');
  const kind = form.field('kind');
  const sentence = form.field('sentence');
  const evidence = form.field('evidence');
  const confidence = form.field('confidence');
  const reason = form.field('confidence_reason');
  const mechanism = form.field('mechanism');

  return (
    <Modal
      open={open}
      title={t('insights.save.title')}
      closeLabel={t('insights.card.close_detail')}
      onClose={onClose}
      anchor="save-insight-modal"
      footer={
        <>
          <Button label={t('insights.card.close_detail')} kind="ghost" onPress={onClose} />
          <ActButton form={form} label={t('insights.save.submit')} kind="ink" anchor="save-insight-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('insights.save.about')}
        </Text>
        <Field label={t('insights.save.product')} error={product.error}>
          <Select
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            value={product.value ?? null}
            onChange={(val) => product.onChange(val)}
            closeLabel={t('insights.card.close_detail')}
            anchor="field-save-product"
          />
        </Field>
        <Field label={t('insights.save.surface')} error={surface.error}>
          <Select
            options={surfaces.map((s) => ({
              value: s,
              label: t(surfaceWords[s]),
            }))}
            value={surface.value ?? 'search'}
            onChange={(val) => surface.onChange(val as (typeof surfaces)[number])}
            closeLabel={t('insights.card.close_detail')}
            anchor="field-save-surface"
          />
        </Field>
        <Field label={t('insights.save.kind')} error={kind.error}>
          <Select
            options={kinds.map((k) => ({ value: k, label: t(kindWords[k]) }))}
            value={kind.value ?? 'change'}
            onChange={(val) => kind.onChange(val as (typeof kinds)[number])}
            closeLabel={t('insights.card.close_detail')}
            anchor="field-save-kind"
          />
        </Field>
        <Field
          label={t('insights.save.sentence')}
          note={t('insights.save.sentence_hint')}
          error={sentence.error}
        >
          <Textarea value={sentence.value ?? ''} onChange={sentence.onChange} anchor="field-save-sentence" />
        </Field>
        <Field
          label={t('insights.save.evidence')}
          note={t('insights.save.evidence_hint')}
          error={evidence.error}
        >
          <Input
            value={evidenceText}
            onChange={(val) => {
              setEvidenceText(val);
              const trimmed = val
                .split(',')
                .map((one) => one.trim())
                .filter((one) => one !== '');
              evidence.onChange(trimmed);
            }}
            anchor="field-save-evidence"
          />
        </Field>
        <Field label={t('insights.save.confidence')} error={confidence.error}>
          <Select
            options={confidences.map((c) => ({ value: c, label: t(confidenceWords[c]) }))}
            value={confidence.value ?? 'possible'}
            onChange={(val) => confidence.onChange(val as (typeof confidences)[number])}
            closeLabel={t('insights.card.close_detail')}
            anchor="field-save-confidence"
          />
        </Field>
        <Field label={t('insights.save.reason')} error={reason.error}>
          <Textarea value={reason.value ?? ''} onChange={reason.onChange} anchor="field-save-reason" />
        </Field>
        <Field label={t('insights.save.mechanism')} error={mechanism.error}>
          <Textarea
            value={mechanism.value ?? ''}
            onChange={mechanism.onChange}
            anchor="field-save-mechanism"
          />
        </Field>
      </Stack>
    </Modal>
  );
}
