/** Modals for Reject, Roll back (DANGER), and Propose a lesson. Chapter 18a §12.6, §14 row 14. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import type { Product } from '@superseo/screens/shell';
import { Button, Field, Input, Modal, Row, Segments, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import {
  type ChangeAction,
  changeActions,
  changeActionWords,
  evidenceKinds,
  evidenceKindWords,
  type OwnLayer,
  ownLayers,
  ownLayerWords,
} from './shared.ts';

const { useForm } = screenHooks('Lessons');

type EvidenceKind = (typeof evidenceKinds)[number];
interface EvidenceDraft {
  readonly key: number;
  readonly kind: EvidenceKind;
  readonly id: string;
}

export function RejectLessonModal({
  lessonId,
  onClose,
  onDone,
}: {
  lessonId: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  useHold('dialog', lessonId !== null);
  if (lessonId === null) return null;
  return <RejectLessonModalBody lessonId={lessonId} onClose={onClose} onDone={onDone} />;
}

function RejectLessonModalBody({
  lessonId,
  onClose,
  onDone,
}: {
  lessonId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('lesson.reject', {
    initial: { id: lessonId, reason: '' },
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => {
      onDone(t('lessons.reject_done'));
      onClose();
    },
  });
  const reason = form.field('reason');
  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      open
      title={t('lessons.reject_title')}
      closeLabel={t('lessons.modal.close')}
      onClose={handleClose}
      anchor="reject-modal"
      footer={
        <>
          <Button label={t('lessons.modal.cancel')} kind="ghost" onPress={handleClose} />
          <ActButton form={form} label={t('lessons.reject_submit')} kind="ink" anchor="reject-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <ChangedNote changed={form.changed} labels={{ reason: t('lessons.reject_reason') }} />
        <Field label={t('lessons.reject_reason')} error={reason.error}>
          <Textarea value={reason.value ?? ''} onChange={reason.onChange} anchor="field-reject-reason" />
        </Field>
      </Stack>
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
  useHold('dialog', lessonId !== null);
  if (lessonId === null) return null;
  return <RollbackLessonModalBody lessonId={lessonId} onClose={onClose} onDone={onDone} />;
}

function RollbackLessonModalBody({
  lessonId,
  onClose,
  onDone,
}: {
  lessonId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('lesson.rollback', {
    initial: { id: lessonId, reason: '' },
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => {
      onDone(t('lessons.rollback_done'));
      onClose();
    },
  });
  const reason = form.field('reason');
  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      open
      title={t('lessons.rollback_title')}
      closeLabel={t('lessons.modal.close')}
      onClose={handleClose}
      anchor="rollback-modal"
      footer={
        <>
          <Button label={t('lessons.modal.cancel')} kind="ghost" onPress={handleClose} />
          <ActButton
            form={form}
            label={t('lessons.rollback_submit')}
            kind="danger"
            anchor="rollback-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <ChangedNote changed={form.changed} labels={{ reason: t('lessons.rollback_reason') }} />
        <Field label={t('lessons.rollback_reason')} error={reason.error}>
          <Textarea value={reason.value ?? ''} onChange={reason.onChange} anchor="field-rollback-reason" />
        </Field>
      </Stack>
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
  useHold('dialog', open);
  if (!open) return null;
  return <ProposeLessonModalBody products={products} onClose={onClose} onDone={onDone} />;
}

function ProposeLessonModalBody({
  products,
  onClose,
  onDone,
}: {
  products: readonly Product[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const [evRows, setEvRows] = useState<readonly EvidenceDraft[]>([{ key: 1, kind: 'insight', id: '' }]);
  const [nextEvKey, setNextEvKey] = useState(2);
  const [changeMode, setChangeMode] = useState<'text' | 'structured'>('text');
  const [changeText, setChangeText] = useState('');
  const [changeLayer, setChangeLayer] = useState<OwnLayer>('organization');
  const [changeAction, setChangeAction] = useState<ChangeAction>('add');
  const [changeItemId, setChangeItemId] = useState('');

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
      onDone(t('lessons.propose.done'));
      onClose();
    },
  });

  const product = form.field('product_id');
  const statement = form.field('statement');
  const change = form.field('change');
  const prediction = form.field('prediction');

  const syncEvidence = (rows: readonly EvidenceDraft[]) => {
    setEvRows(rows);
    const evidence = rows
      .map((row) => ({ kind: row.kind, id: row.id.trim() }))
      .filter((row) => row.id !== '');
    const insightIds = evidence.filter((row) => row.kind === 'insight').map((row) => row.id);
    form.set({ evidence, insight_ids: insightIds });
  };

  const syncChange = (
    mode: 'text' | 'structured',
    layer: OwnLayer,
    action: ChangeAction,
    itemId: string,
    text: string,
  ) => {
    setChangeMode(mode);
    setChangeLayer(layer);
    setChangeAction(action);
    setChangeItemId(itemId);
    setChangeText(text);
    if (mode === 'text') {
      form.set({ change: text });
      return;
    }
    const trimmedId = itemId.trim();
    const trimmedText = text.trim();
    form.set({
      change: {
        layer,
        do: action,
        ...(trimmedId === '' ? {} : { item_id: trimmedId }),
        ...(action === 'retire' || trimmedText === '' ? {} : { text: trimmedText }),
      },
    });
  };

  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      open
      title={t('lessons.propose.title')}
      closeLabel={t('lessons.modal.close')}
      onClose={handleClose}
      anchor="propose-lesson-modal"
      footer={
        <>
          <Button label={t('lessons.modal.cancel')} kind="ghost" onPress={handleClose} />
          <ActButton form={form} label={t('lessons.propose.submit')} kind="ink" anchor="propose-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('lessons.propose.about')}
        </Text>
        <ChangedNote
          changed={form.changed}
          labels={{
            product_id: t('lessons.propose.product'),
            statement: t('lessons.propose.statement'),
            change: t('lessons.propose.change'),
            prediction: t('lessons.propose.prediction'),
          }}
        />
        <Field label={t('lessons.propose.product')} error={product.error}>
          <Select
            options={[
              { value: 'org', label: t('lessons.propose.org_wide') },
              ...products.map((p) => ({ value: p.id, label: p.name })),
            ]}
            value={product.value ?? 'org'}
            onChange={(val) => product.onChange(val === 'org' ? null : val)}
            closeLabel={t('lessons.modal.close')}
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
        <Segments
          label={t('lessons.propose.change_mode')}
          value={changeMode}
          onChange={(next) =>
            syncChange(next as 'text' | 'structured', changeLayer, changeAction, changeItemId, changeText)
          }
          options={[
            { value: 'text', label: t('lessons.propose.change_mode_text') },
            { value: 'structured', label: t('lessons.propose.change_mode_structured') },
          ]}
          anchor="field-lesson-change-mode"
        />
        {changeMode === 'structured' ? (
          <Stack gap={8}>
            <Row wrap gap={8}>
              <Field label={t('lessons.propose.change_layer')}>
                <Select
                  options={ownLayers.map((layer) => ({ value: layer, label: t(ownLayerWords[layer]) }))}
                  value={changeLayer}
                  onChange={(val) =>
                    syncChange('structured', val as OwnLayer, changeAction, changeItemId, changeText)
                  }
                  closeLabel={t('lessons.modal.close')}
                  anchor="field-lesson-change-layer"
                />
              </Field>
              <Field label={t('lessons.propose.change_do')}>
                <Select
                  options={changeActions.map((act) => ({ value: act, label: t(changeActionWords[act]) }))}
                  value={changeAction}
                  onChange={(val) =>
                    syncChange('structured', changeLayer, val as ChangeAction, changeItemId, changeText)
                  }
                  closeLabel={t('lessons.modal.close')}
                  anchor="field-lesson-change-do"
                />
              </Field>
            </Row>
            {changeAction === 'add' ? null : (
              <Field label={t('lessons.propose.change_item_id')}>
                <Input
                  value={changeItemId}
                  onChange={(val) => syncChange('structured', changeLayer, changeAction, val, changeText)}
                  anchor="field-lesson-change-item-id"
                />
              </Field>
            )}
          </Stack>
        ) : null}
        {changeMode === 'structured' && changeAction === 'retire' ? null : (
          <Field label={t('lessons.propose.change')} error={change.error}>
            <Textarea
              value={changeText}
              onChange={(val) => syncChange(changeMode, changeLayer, changeAction, changeItemId, val)}
              anchor="field-lesson-change"
            />
          </Field>
        )}
        <Stack gap={8}>
          <Row wrap gap={8}>
            <Text size="label" face="mono" tone="faint">
              {t('lessons.propose.evidence')}
            </Text>
            <Button
              label={t('lessons.propose.evidence_add')}
              size="small"
              kind="ghost"
              icon="plus"
              anchor="lesson-ev-add"
              onPress={() => {
                syncEvidence([...evRows, { key: nextEvKey, kind: 'insight', id: '' }]);
                setNextEvKey(nextEvKey + 1);
              }}
            />
          </Row>
          {evRows.map((row, idx) => (
            <Row key={row.key} wrap gap={8}>
              <Field label={t('lessons.propose.evidence_kind')}>
                <Select
                  options={evidenceKinds.map((k) => ({ value: k, label: t(evidenceKindWords[k]) }))}
                  value={row.kind}
                  onChange={(val) =>
                    syncEvidence(
                      evRows.map((r) => (r.key === row.key ? { ...r, kind: val as EvidenceKind } : r)),
                    )
                  }
                  closeLabel={t('lessons.modal.close')}
                  anchor={idx === 0 ? 'field-lesson-ev-kind' : `field-lesson-ev-kind-${idx}`}
                />
              </Field>
              <Field label={t('lessons.propose.evidence_id')}>
                <Input
                  value={row.id}
                  onChange={(val) =>
                    syncEvidence(evRows.map((r) => (r.key === row.key ? { ...r, id: val } : r)))
                  }
                  anchor={idx === 0 ? 'field-lesson-ev-id' : `field-lesson-ev-id-${idx}`}
                />
              </Field>
              {evRows.length > 1 ? (
                <Button
                  label={t('lessons.propose.evidence_remove')}
                  size="small"
                  kind="ghost"
                  icon="x"
                  onPress={() => syncEvidence(evRows.filter((r) => r.key !== row.key))}
                />
              ) : null}
            </Row>
          ))}
        </Stack>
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
