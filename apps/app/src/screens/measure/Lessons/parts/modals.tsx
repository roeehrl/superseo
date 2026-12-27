/** Modals for Reject, Roll back (DANGER), and Propose a lesson. Chapter 18a §12.6, §14 row 14. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { Button, Field, Input, Modal, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { evidenceKinds, evidenceKindWords } from './shared.ts';

const { useForm } = screenHooks('Lessons');

export function RejectLessonModal({
  lessonId,
  onClose,
  onDone,
}: {
  lessonId: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('lesson.reject', {
    initial: { id: lessonId ?? '', reason: '' },
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => {
      onDone(t('lessons.reject_done'));
      onClose();
    },
  });
  const reason = form.field('reason');

  return (
    <Modal
      open={lessonId !== null}
      title={t('lessons.reject_title')}
      closeLabel={t('lessons.detail.back_to_list')}
      onClose={onClose}
      anchor="reject-modal"
      footer={
        <>
          <Button label={t('lessons.detail.back_to_list')} kind="ghost" onPress={onClose} />
          <ActButton form={form} label={t('lessons.reject_submit')} kind="ink" anchor="reject-submit" />
        </>
      }
    >
      <Field label={t('lessons.reject_reason')} error={reason.error}>
        <Textarea value={reason.value ?? ''} onChange={reason.onChange} anchor="field-reject-reason" />
      </Field>
    </Modal>
  );
}

export function RollbackLessonModal({
  lessonId,
  onClose,
  onDone,
}: {
  lessonId: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('lesson.rollback', {
    initial: { id: lessonId ?? '', reason: '' },
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => {
      onDone(t('lessons.rollback_done'));
      onClose();
    },
  });
  const reason = form.field('reason');

  return (
    <Modal
      open={lessonId !== null}
      title={t('lessons.rollback_title')}
      closeLabel={t('lessons.detail.back_to_list')}
      onClose={onClose}
      anchor="rollback-modal"
      footer={
        <>
          <Button label={t('lessons.detail.back_to_list')} kind="ghost" onPress={onClose} />
          <ActButton
            form={form}
            label={t('lessons.rollback_submit')}
            kind="danger"
            anchor="rollback-submit"
          />
        </>
      }
    >
      <Field label={t('lessons.rollback_reason')} error={reason.error}>
        <Textarea value={reason.value ?? ''} onChange={reason.onChange} anchor="field-rollback-reason" />
      </Field>
    </Modal>
  );
}

export function ProposeLessonModal({
  open,
  products,
  onClose,
  onDone,
}: {
  open: boolean;
  products: readonly Product[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const [evKind, setEvKind] = useState<(typeof evidenceKinds)[number]>('insight');
  const [evId, setEvId] = useState('');

  const form = useForm('lesson.propose', {
    initial: {
      product_id: null,
      statement: '',
      insight_ids: [],
      evidence: [],
      change: '',
      prediction: '',
    },
    refresh: ['lesson.list'],
    onDone: () => {
      setEvId('');
      onDone(t('lessons.propose.done'));
      onClose();
    },
  });

  const product = form.field('product_id');
  const statement = form.field('statement');
  const change = form.field('change');
  const prediction = form.field('prediction');

  const syncEvidence = (kind: (typeof evidenceKinds)[number], id: string) => {
    setEvKind(kind);
    setEvId(id);
    const trimmed = id.trim();
    form.set({
      evidence: trimmed === '' ? [] : [{ kind, id: trimmed }],
      insight_ids: kind === 'insight' && trimmed !== '' ? [trimmed] : [],
    });
  };

  return (
    <Modal
      open={open}
      title={t('lessons.propose.title')}
      closeLabel={t('lessons.detail.back_to_list')}
      onClose={onClose}
      anchor="propose-lesson-modal"
      footer={
        <>
          <Button label={t('lessons.detail.back_to_list')} kind="ghost" onPress={onClose} />
          <ActButton form={form} label={t('lessons.propose.submit')} kind="ink" anchor="propose-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('lessons.propose.about')}
        </Text>
        <Field label={t('lessons.propose.product')} error={product.error}>
          <Select
            options={[
              { value: 'org', label: t('lessons.propose.org_wide') },
              ...products.map((p) => ({ value: p.id, label: p.name })),
            ]}
            value={product.value ?? 'org'}
            onChange={(val) => product.onChange(val === 'org' ? null : val)}
            closeLabel={t('lessons.detail.back_to_list')}
            anchor="field-lesson-product"
          />
        </Field>
        <Field
          label={t('lessons.propose.statement')}
          note={t('lessons.propose.statement_hint')}
          error={statement.error}
        >
          <Textarea
            value={statement.value ?? ''}
            onChange={statement.onChange}
            anchor="field-lesson-statement"
          />
        </Field>
        <Field label={t('lessons.propose.change')} error={change.error}>
          <Textarea
            value={typeof change.value === 'string' ? change.value : ''}
            onChange={(val) => change.onChange(val)}
            anchor="field-lesson-change"
          />
        </Field>
        <Field label={t('lessons.propose.evidence_kind')}>
          <Select
            options={evidenceKinds.map((k) => ({ value: k, label: t(evidenceKindWords[k]) }))}
            value={evKind}
            onChange={(val) => syncEvidence(val as (typeof evidenceKinds)[number], evId)}
            closeLabel={t('lessons.detail.back_to_list')}
            anchor="field-lesson-ev-kind"
          />
        </Field>
        <Field label={t('lessons.propose.evidence_id')}>
          <Input value={evId} onChange={(val) => syncEvidence(evKind, val)} anchor="field-lesson-ev-id" />
        </Field>
        <Field label={t('lessons.propose.prediction')} error={prediction.error}>
          <Input
            value={prediction.value ?? ''}
            onChange={prediction.onChange}
            anchor="field-lesson-prediction"
          />
        </Field>
      </Stack>
    </Modal>
  );
}
