/** Modals for proposing a knowledge edit and starting a research run. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Field, Input, Modal, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import {
  allProductTypes,
  allSurfaces,
  type KnowledgeSurface,
  type ProductType,
  productTypeWords,
  surfaceWords,
} from './types.ts';

const { useAct, useParams } = screenHooks('AdminKnowledge');

export function ProposeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();
  const [action, setAction] = useState<'add' | 'edit'>('add');
  const [itemId, setItemId] = useState('');
  const [basedOn, setBasedOn] = useState('1');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [statement, setStatement] = useState('');
  const [surface, setSurface] = useState<KnowledgeSurface>('answers');
  const [note, setNote] = useState('');
  const [weakenedBy, setWeakenedBy] = useState('');

  const propose = useAct('knowledge.propose', {
    refresh: ['review.list'],
    onDone: (created) => {
      setParams({ proposal: created.id });
      onClose();
    },
  });

  const canSubmit =
    note.trim().length >= 3 &&
    (action === 'add'
      ? title.trim().length >= 3
      : itemId.trim().length > 0 && Number(basedOn) >= 1 && title.trim().length >= 3);

  const changes =
    action === 'add'
      ? [
          {
            action: 'add' as const,
            values: {
              key: null,
              kind: 'tactic' as const,
              title: title.trim(),
              summary: summary.trim(),
              statement: statement.trim(),
              works_when: '',
              fails_when: '',
              surface,
              product_types: [],
              also_for: [],
              needs: [],
              phase: null,
              route: null,
              text_tier: null,
              mechanism: '',
              mechanism_check: '',
              effort_minutes: null,
              lead_time_days: null,
              gates: [],
              evidence_strength: 'practitioner' as const,
              confidence: 'medium' as const,
              verify_every_days: 90,
              effective_on: null,
            },
          },
        ]
      : [
          {
            action: 'edit' as const,
            knowledge_item_id: itemId.trim(),
            based_on_version: Math.max(1, Number(basedOn) || 1),
            values: {
              title: title.trim(),
              ...(summary.trim() === '' ? {} : { summary: summary.trim() }),
              ...(statement.trim() === '' ? {} : { statement: statement.trim() }),
              surface,
            },
          },
        ];

  return (
    <Modal
      open={open}
      size="large"
      title={t('adminKnowledge.propose.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="propose-modal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminKnowledge.propose.sub')}
        </Text>
        <Field label={t('adminKnowledge.propose.action_label')}>
          <Select
            value={action}
            onChange={(value) => setAction(value as 'add' | 'edit')}
            closeLabel={words('answer.close')}
            options={[
              { value: 'add', label: t('adminKnowledge.propose.action_add') },
              { value: 'edit', label: t('adminKnowledge.propose.action_edit') },
            ]}
          />
        </Field>
        {action === 'edit' ? (
          <>
            <Field label={t('adminKnowledge.propose.item_id')}>
              <Input value={itemId} onChange={setItemId} anchor="propose-item-id" />
            </Field>
            <Field label={t('adminKnowledge.propose.based_on')}>
              <Input value={basedOn} onChange={setBasedOn} anchor="propose-based-on" />
            </Field>
          </>
        ) : null}
        <Field label={t('adminKnowledge.propose.item_title')}>
          <Input value={title} onChange={setTitle} anchor="propose-title" />
        </Field>
        <Field label={t('adminKnowledge.propose.summary')}>
          <Input value={summary} onChange={setSummary} anchor="propose-summary" />
        </Field>
        <Field label={t('adminKnowledge.propose.statement')}>
          <Textarea value={statement} onChange={setStatement} anchor="propose-statement" />
        </Field>
        <Field label={t('adminKnowledge.propose.surface')}>
          <Select
            value={surface}
            onChange={(value) => setSurface(value as KnowledgeSurface)}
            closeLabel={words('answer.close')}
            options={allSurfaces.map((s) => ({ value: s, label: t(surfaceWords[s]) }))}
          />
        </Field>
        <Field label={t('adminKnowledge.propose.note')}>
          <Textarea value={note} onChange={setNote} anchor="propose-note" />
        </Field>
        <Field label={t('adminKnowledge.propose.weakened_by')}>
          <Textarea value={weakenedBy} onChange={setWeakenedBy} anchor="propose-weakened" />
        </Field>
        <ActButton
          act={propose}
          input={{
            changes,
            note: note.trim(),
            weakened_by: weakenedBy.trim(),
            evidence: [],
          }}
          label={t('adminKnowledge.propose.submit')}
          kind="primary"
          anchor="propose-submit"
          reason={!canSubmit ? t('adminKnowledge.propose.incomplete') : undefined}
          done={t('adminKnowledge.propose.done')}
        />
      </Stack>
    </Modal>
  );
}

export function ResearchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [kind, setKind] = useState<'scan' | 'verify' | 'watch'>('scan');
  const [productType, setProductType] = useState<ProductType>('business_platform');
  const [surface, setSurface] = useState<KnowledgeSurface>('answers');
  const [itemId, setItemId] = useState('');

  const start = useAct('research.run_start', {
    refresh: ['review.list'],
    onDone: onClose,
  });

  const input =
    kind === 'scan'
      ? { kind, product_type: productType, surface }
      : { kind, knowledge_item_id: itemId.trim() };

  const blocked = kind !== 'scan' && itemId.trim() === '';

  return (
    <Modal
      open={open}
      title={t('adminKnowledge.research.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="research-modal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminKnowledge.research.sub')}
        </Text>
        <Field label={t('adminKnowledge.research.kind_label')}>
          <Select
            value={kind}
            onChange={(value) => setKind(value as 'scan' | 'verify' | 'watch')}
            closeLabel={words('answer.close')}
            options={[
              { value: 'scan', label: t('adminKnowledge.research.kind_scan') },
              { value: 'verify', label: t('adminKnowledge.research.kind_verify') },
              { value: 'watch', label: t('adminKnowledge.research.kind_watch') },
            ]}
          />
        </Field>
        {kind === 'scan' ? (
          <>
            <Field label={t('adminKnowledge.research.product_type')}>
              <Select
                value={productType}
                onChange={(value) => setProductType(value as ProductType)}
                closeLabel={words('answer.close')}
                options={allProductTypes.map((pt) => ({ value: pt, label: t(productTypeWords[pt]) }))}
              />
            </Field>
            <Field label={t('adminKnowledge.research.surface')}>
              <Select
                value={surface}
                onChange={(value) => setSurface(value as KnowledgeSurface)}
                closeLabel={words('answer.close')}
                options={allSurfaces.map((s) => ({ value: s, label: t(surfaceWords[s]) }))}
              />
            </Field>
          </>
        ) : (
          <Field label={t('adminKnowledge.research.item_id')}>
            <Input value={itemId} onChange={setItemId} anchor="research-item-id" />
          </Field>
        )}
        <ActButton
          act={start}
          input={input}
          label={t('adminKnowledge.research.submit')}
          kind="danger"
          anchor="research-submit"
          reason={blocked ? t('adminKnowledge.research.item_id') : undefined}
          done={t('adminKnowledge.research.done')}
        />
      </Stack>
    </Modal>
  );
}
