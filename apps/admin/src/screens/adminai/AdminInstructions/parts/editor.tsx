/** Draft editor modal for instruction layers and playbooks, backed by useForm. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Field, Input, Modal, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import type { InstructionVersion, PlaybookVersion } from './types.ts';

const { useForm, useParams } = screenHooks('AdminInstructions');

type ActionKind = 'add' | 'rewrite' | 'retire';

export function LayerDraftModal({
  open,
  version,
  onClose,
}: {
  open: boolean;
  version: InstructionVersion;
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();
  const [action, setAction] = useState<ActionKind>('add');
  const [ruleId, setRuleId] = useState(version.rules[0]?.id ?? '');
  const [ruleText, setRuleText] = useState('');
  const [ruleSource, setRuleSource] = useState('');

  const items =
    action === 'add'
      ? ruleText.trim().length >= 3 && ruleSource.trim().length >= 1
        ? [{ do: 'add' as const, text: ruleText.trim(), source: ruleSource.trim() }]
        : []
      : action === 'rewrite'
        ? ruleId.trim().length >= 1 && ruleText.trim().length >= 3
          ? [
              {
                do: 'rewrite' as const,
                id: ruleId.trim(),
                text: ruleText.trim(),
                ...(ruleSource.trim() === '' ? {} : { source: ruleSource.trim() }),
              },
            ]
          : []
        : ruleId.trim().length >= 1
          ? [{ do: 'retire' as const, id: ruleId.trim() }]
          : [];

  const isEditingDraft = version.state === 'draft';
  const form = useForm('instruction.draft_save', {
    initial: {
      layer: version.layer,
      ...(isEditingDraft ? { version: version.version } : {}),
      items,
      note: '',
      summary: version.summary,
    },
    record: `${version.layer}:${version.version}`,
    refresh: ['instruction.list', 'instruction.get'],
    onDone: (saved) => {
      setParams({ layer: saved.layer, version: saved.version });
      onClose();
    },
  });

  const payload = {
    layer: version.layer,
    ...(isEditingDraft ? { version: version.version } : {}),
    items,
    note: String(form.values.note ?? ''),
    ...(form.values.summary ? { summary: String(form.values.summary) } : {}),
  };

  return (
    <Modal
      open={open}
      size="large"
      title={
        isEditingDraft
          ? t('adminInstructions.editor.title_edit', { version: version.version })
          : t('adminInstructions.editor.title_new')
      }
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="draft-editor"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminInstructions.editor.sub')}
        </Text>
        <ChangedNote
          changed={form.changed}
          labels={{
            note: t('adminInstructions.editor.note'),
            summary: t('adminInstructions.editor.summary'),
          }}
        />
        <Field label={t('adminInstructions.editor.action_label')}>
          <Select
            value={action}
            onChange={(value) => setAction(value as ActionKind)}
            closeLabel={words('answer.close')}
            options={[
              { value: 'add', label: t('adminInstructions.editor.action_add') },
              { value: 'rewrite', label: t('adminInstructions.editor.action_rewrite') },
              { value: 'retire', label: t('adminInstructions.editor.action_retire') },
            ]}
          />
        </Field>
        {action === 'add' ? null : (
          <Field label={t('adminInstructions.editor.rule_id')}>
            <Select
              value={ruleId}
              onChange={setRuleId}
              closeLabel={words('answer.close')}
              options={version.rules.map((r) => ({ value: r.id, label: r.id }))}
            />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.text')}>
            <Textarea value={ruleText} onChange={setRuleText} anchor="draft-rule-text" />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.source')}>
            <Input value={ruleSource} onChange={setRuleSource} anchor="draft-rule-source" />
          </Field>
        )}
        <Field
          label={t('adminInstructions.editor.summary')}
          hint={t('adminInstructions.editor.summary_hint')}
          error={form.errors.summary}
        >
          <Input
            value={String(form.values.summary ?? '')}
            onChange={(value) => form.set({ summary: value })}
            anchor="draft-summary"
          />
        </Field>
        <Field
          label={t('adminInstructions.editor.note')}
          hint={t('adminInstructions.editor.note_hint')}
          error={form.errors.note}
        >
          <Input
            value={String(form.values.note ?? '')}
            onChange={(value) => form.set({ note: value })}
            anchor="draft-note"
          />
        </Field>
        <ActButton
          act={form.act}
          input={payload}
          label={t('adminInstructions.editor.save')}
          kind="primary"
          anchor="draft-save"
          done={t('adminInstructions.editor.saved', { version: version.version })}
        />
      </Stack>
    </Modal>
  );
}

export function PlaybookDraftModal({
  open,
  version,
  onClose,
}: {
  open: boolean;
  version: PlaybookVersion;
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();
  const [action, setAction] = useState<ActionKind>('add');
  const [ruleId, setRuleId] = useState(version.layer[0]?.id ?? '');
  const [ruleText, setRuleText] = useState('');
  const [ruleSource, setRuleSource] = useState('');

  const items =
    action === 'add'
      ? ruleText.trim().length >= 3 && ruleSource.trim().length >= 1
        ? [{ do: 'add' as const, text: ruleText.trim(), source: ruleSource.trim() }]
        : []
      : action === 'rewrite'
        ? ruleId.trim().length >= 1 && ruleText.trim().length >= 3
          ? [
              {
                do: 'rewrite' as const,
                id: ruleId.trim(),
                text: ruleText.trim(),
                ...(ruleSource.trim() === '' ? {} : { source: ruleSource.trim() }),
              },
            ]
          : []
        : ruleId.trim().length >= 1
          ? [{ do: 'retire' as const, id: ruleId.trim() }]
          : [];

  const isEditingDraft = version.state === 'draft';
  const form = useForm('playbook.draft_save', {
    initial: {
      product_type: version.product_type,
      ...(isEditingDraft ? { version: version.version } : {}),
      items,
      rows: [],
      note: '',
      summary: version.summary,
    },
    record: `${version.product_type}:${version.version}`,
    refresh: ['playbook.list', 'playbook.get'],
    onDone: (saved) => {
      setParams({ playbook: saved.product_type, version: saved.version });
      onClose();
    },
  });

  const payload = {
    product_type: version.product_type,
    ...(isEditingDraft ? { version: version.version } : {}),
    items,
    rows: [],
    note: String(form.values.note ?? ''),
    ...(form.values.summary ? { summary: String(form.values.summary) } : {}),
  };

  return (
    <Modal
      open={open}
      size="large"
      title={
        isEditingDraft
          ? t('adminInstructions.editor.title_edit', { version: version.version })
          : t('adminInstructions.editor.title_new')
      }
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="draft-editor"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminInstructions.editor.sub')}
        </Text>
        <ChangedNote
          changed={form.changed}
          labels={{
            note: t('adminInstructions.editor.note'),
            summary: t('adminInstructions.editor.summary'),
          }}
        />
        <Field label={t('adminInstructions.editor.action_label')}>
          <Select
            value={action}
            onChange={(value) => setAction(value as ActionKind)}
            closeLabel={words('answer.close')}
            options={[
              { value: 'add', label: t('adminInstructions.editor.action_add') },
              { value: 'rewrite', label: t('adminInstructions.editor.action_rewrite') },
              { value: 'retire', label: t('adminInstructions.editor.action_retire') },
            ]}
          />
        </Field>
        {action === 'add' ? null : (
          <Field label={t('adminInstructions.editor.rule_id')}>
            <Select
              value={ruleId}
              onChange={setRuleId}
              closeLabel={words('answer.close')}
              options={version.layer.map((r) => ({ value: r.id, label: r.id }))}
            />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.text')}>
            <Textarea value={ruleText} onChange={setRuleText} anchor="draft-rule-text" />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.source')}>
            <Input value={ruleSource} onChange={setRuleSource} anchor="draft-rule-source" />
          </Field>
        )}
        <Field
          label={t('adminInstructions.editor.summary')}
          hint={t('adminInstructions.editor.summary_hint')}
          error={form.errors.summary}
        >
          <Input
            value={String(form.values.summary ?? '')}
            onChange={(value) => form.set({ summary: value })}
            anchor="draft-summary"
          />
        </Field>
        <Field
          label={t('adminInstructions.editor.note')}
          hint={t('adminInstructions.editor.note_hint')}
          error={form.errors.note}
        >
          <Input
            value={String(form.values.note ?? '')}
            onChange={(value) => form.set({ note: value })}
            anchor="draft-note"
          />
        </Field>
        <ActButton
          act={form.act}
          input={payload}
          label={t('adminInstructions.editor.save')}
          kind="primary"
          anchor="draft-save"
          done={t('adminInstructions.editor.saved', { version: version.version })}
        />
      </Stack>
    </Modal>
  );
}
