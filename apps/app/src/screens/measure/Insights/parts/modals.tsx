/** Modals for Dispute, Remind, and Save insight. Chapter 18a §12.3. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import type { Product } from '@superseo/screens/shell';
import { Button, DateInput, Field, Input, Modal, Row, Select, Stack, Text, Textarea } from '@superseo/ui';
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

const slotValues = ['now', 'before', 'difference'] as const;
type SlotValue = (typeof slotValues)[number];
const slotValueWords = {
  now: 'insights.save.slot_value.now',
  before: 'insights.save.slot_value.before',
  difference: 'insights.save.slot_value.difference',
} as const satisfies Record<SlotValue, string>;

interface SlotDraft {
  readonly key: number;
  readonly slot: string;
  readonly lineage: string;
  readonly value: SlotValue;
}

export function DisputeModal({
  insightId,
  onClose,
  onDone,
}: {
  insightId: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  useHold('dialog', insightId !== null);
  if (insightId === null) return null;
  return <DisputeModalBody insightId={insightId} onClose={onClose} onDone={onDone} />;
}

function DisputeModalBody({
  insightId,
  onClose,
  onDone,
}: {
  insightId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('insight.dispute', {
    initial: { insight_id: insightId, objection: '' },
    refresh: ['insight.list', 'insight.get'],
    onDone: () => {
      onDone(t('insights.dispute_done'));
      onClose();
    },
  });
  const objection = form.field('objection');
  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      open
      title={t('insights.dispute_title')}
      closeLabel={t('insights.close')}
      onClose={handleClose}
      anchor="dispute-modal"
      footer={
        <>
          <Button label={t('insights.cancel')} kind="ghost" onPress={handleClose} />
          <ActButton form={form} label={t('insights.dispute_submit')} kind="ink" anchor="dispute-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <ChangedNote changed={form.changed} labels={{ objection: t('insights.dispute_objection') }} />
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
  useHold('dialog', insight !== null);
  if (insight === null) return null;
  return <RemindModalBody insight={insight} defaultDate={defaultDate} onClose={onClose} onDone={onDone} />;
}

function RemindModalBody({
  insight,
  defaultDate,
  onClose,
  onDone,
}: {
  insight: { id: string; product_id: string; sentence: string };
  defaultDate: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t, format } = useWords();
  const form = useForm('task.create', {
    initial: {
      product_id: insight.product_id,
      kind: 'other',
      title: `${t('insights.remind_default_title')}: ${insight.sentence.slice(0, 80)}`,
      due_date: defaultDate,
      record: { kind: 'insight', id: insight.id },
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
  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      open
      title={t('insights.remind_title')}
      closeLabel={t('insights.close')}
      onClose={handleClose}
      anchor="remind-modal"
      footer={
        <>
          <Button label={t('insights.cancel')} kind="ghost" onPress={handleClose} />
          <ActButton form={form} label={t('insights.remind_submit')} kind="ink" anchor="remind-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            due_date: t('insights.remind_date'),
            note: t('insights.remind_note'),
          }}
        />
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
  useHold('dialog', open);
  if (!open) return null;
  return (
    <SaveInsightModalBody
      products={products}
      defaultProductId={defaultProductId}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

function SaveInsightModalBody({
  products,
  defaultProductId,
  onClose,
  onDone,
}: {
  products: readonly Product[];
  defaultProductId: string | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const [evidenceText, setEvidenceText] = useState('');
  const [slotRows, setSlotRows] = useState<readonly SlotDraft[]>([]);
  const [nextSlotKey, setNextSlotKey] = useState(1);
  const [otherText, setOtherText] = useState('');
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

  const syncSlots = (rows: readonly SlotDraft[]) => {
    setSlotRows(rows);
    form.set({
      slots: rows
        .map((r) => ({ slot: r.slot.trim(), lineage: r.lineage.trim(), value: r.value }))
        .filter((r) => r.slot !== '' && r.lineage !== ''),
    });
  };

  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      open
      title={t('insights.save.title')}
      closeLabel={t('insights.close')}
      onClose={handleClose}
      anchor="save-insight-modal"
      footer={
        <>
          <Button label={t('insights.cancel')} kind="ghost" onPress={handleClose} />
          <ActButton form={form} label={t('insights.save.submit')} kind="ink" anchor="save-insight-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('insights.save.about')}
        </Text>
        <ChangedNote
          changed={form.changed}
          labels={{
            product_id: t('insights.save.product'),
            surface: t('insights.save.surface'),
            kind: t('insights.save.kind'),
            sentence: t('insights.save.sentence'),
            evidence: t('insights.save.evidence'),
            confidence: t('insights.save.confidence'),
            confidence_reason: t('insights.save.reason'),
            mechanism: t('insights.save.mechanism'),
            other_explanations: t('insights.save.other_explanations'),
          }}
        />
        <Field label={t('insights.save.product')} error={product.error}>
          <Select
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            value={product.value ?? null}
            onChange={(val) => product.onChange(val)}
            closeLabel={t('insights.close')}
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
            closeLabel={t('insights.close')}
            anchor="field-save-surface"
          />
        </Field>
        <Field label={t('insights.save.kind')} error={kind.error}>
          <Select
            options={kinds.map((k) => ({ value: k, label: t(kindWords[k]) }))}
            value={kind.value ?? 'change'}
            onChange={(val) => kind.onChange(val as (typeof kinds)[number])}
            closeLabel={t('insights.close')}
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
        <Stack gap={8}>
          <Row wrap gap={8}>
            <Text size="label" face="mono" tone="faint">
              {t('insights.save.slots')}
            </Text>
            <Button
              label={t('insights.save.slot_add')}
              size="small"
              kind="ghost"
              icon="plus"
              anchor="save-slot-add"
              onPress={() => {
                syncSlots([...slotRows, { key: nextSlotKey, slot: '', lineage: '', value: 'now' }]);
                setNextSlotKey(nextSlotKey + 1);
              }}
            />
          </Row>
          {slotRows.map((row, idx) => (
            <Row key={row.key} wrap gap={8}>
              <Field label={t('insights.save.slot_name')}>
                <Input
                  value={row.slot}
                  onChange={(val) =>
                    syncSlots(slotRows.map((r) => (r.key === row.key ? { ...r, slot: val } : r)))
                  }
                  anchor={`field-save-slot-name-${idx}`}
                />
              </Field>
              <Field label={t('insights.save.slot_lineage')}>
                <Input
                  value={row.lineage}
                  onChange={(val) =>
                    syncSlots(slotRows.map((r) => (r.key === row.key ? { ...r, lineage: val } : r)))
                  }
                  anchor={`field-save-slot-lineage-${idx}`}
                />
              </Field>
              <Field label={t('insights.save.slot_value')}>
                <Select
                  options={slotValues.map((sv) => ({ value: sv, label: t(slotValueWords[sv]) }))}
                  value={row.value}
                  onChange={(val) =>
                    syncSlots(
                      slotRows.map((r) => (r.key === row.key ? { ...r, value: val as SlotValue } : r)),
                    )
                  }
                  closeLabel={t('insights.close')}
                  anchor={`field-save-slot-value-${idx}`}
                />
              </Field>
              <Button
                label={t('insights.save.slot_remove')}
                size="small"
                kind="ghost"
                icon="x"
                onPress={() => syncSlots(slotRows.filter((r) => r.key !== row.key))}
              />
            </Row>
          ))}
        </Stack>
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
            closeLabel={t('insights.close')}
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
        <Field
          label={t('insights.save.other_explanations')}
          note={t('insights.save.other_explanations_hint')}
        >
          <Textarea
            value={otherText}
            onChange={(val) => {
              setOtherText(val);
              const lines = val
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => line !== '');
              form.set({ other_explanations: lines });
            }}
            anchor="field-save-other-explanations"
          />
        </Field>
      </Stack>
    </Modal>
  );
}
