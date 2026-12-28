/** Layer editor (instruction.save saves a draft; never alters live runs until activated). 18b §2.4 & §8 row 10. */
import { ActButton } from '@superseo/screens/answer';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Field, Input, Note, Row, Segments, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { isOwnLayer, type LayerRow } from './shared.ts';

type ItemChange = InputOf<'main', 'instruction.save'>['items'][number];

const { useForm } = screenHooks('Instructions');

type EditMode = 'add' | 'rewrite' | 'retire';

export function LayerEditorCard({
  layer,
  productId,
  agentType,
  agentId,
  existingItems,
}: {
  layer: LayerRow | null;
  productId: string | undefined;
  agentType: string | undefined;
  agentId: string | undefined;
  existingItems: readonly { id: string; text: string }[];
}) {
  const { t } = useWords();
  const [savedVersion, setSavedVersion] = useState<number | null>(null);

  const ownKind = layer === null ? null : isOwnLayer(layer);
  const canEditExisting = existingItems.length > 0;
  const isCampaignMissing = ownKind === 'campaign';

  const makeInitial = () => ({
    layer: ownKind ?? 'role',
    ...(ownKind === 'product' && productId ? { product_id: productId } : {}),
    ...(ownKind === 'role' && agentId ? { agent_id: agentId } : {}),
    ...(ownKind === 'role' && !agentId && agentType ? { agent_type: agentType as 'drafter' } : {}),
    items: [{ do: 'add' as const, text: '' }],
    note: '',
  });

  const form = useForm('instruction.save', {
    initial: makeInitial(),
    refresh: ['instruction.get', 'instruction.list', 'instruction.version_list'],
    onDone: (data) => {
      setSavedVersion(data.version);
      form.set({
        items: [{ do: 'add', text: '' }],
        note: '',
      });
    },
  });

  if (layer === null) {
    return (
      <Card level={2} title={t('instructions.editor.title')} note={t('instructions.editor.sub')}>
        <Text size="small" tone="dim">
          {t('instructions.editor.no_layer')}
        </Text>
      </Card>
    );
  }

  if (ownKind === null) {
    return (
      <Card level={2} title={t('instructions.editor.title')}>
        <Note state="plain" title={t('instructions.editor.platform_readonly')} />
      </Card>
    );
  }

  if (isCampaignMissing) {
    return (
      <Card
        level={2}
        title={`${t('instructions.editor.title')} · ${layer.name}`}
        note={t('instructions.editor.sub')}
      >
        <Note state="watch" title={t('instructions.editor.campaign_required')} />
      </Card>
    );
  }

  const itemsField = form.field('items');
  const noteField = form.field('note');
  const currentItem: ItemChange = itemsField.value?.[0] ?? { do: 'add', text: '' };
  const mode: EditMode = currentItem.do;
  const selectedRuleId =
    currentItem.do === 'add' ? (existingItems[0]?.id ?? '') : currentItem.id || (existingItems[0]?.id ?? '');
  const ruleText = currentItem.do === 'retire' ? '' : currentItem.text;
  const noteText = noteField.value ?? '';

  const setItem = (next: ItemChange) => {
    setSavedVersion(null);
    itemsField.onChange([next]);
  };

  const handleModeChange = (next: EditMode) => {
    if (next === 'add') {
      setItem({ do: 'add', text: '' });
      return;
    }
    if (!canEditExisting) return;
    const target = existingItems.find((i) => i.id === selectedRuleId) ?? existingItems[0];
    if (!target) return;
    if (next === 'rewrite') {
      setItem({ do: 'rewrite', id: target.id, text: target.text });
    } else {
      setItem({ do: 'retire', id: target.id });
    }
  };

  const isInvalid =
    (mode === 'add' && ruleText.trim().length < 3) ||
    (mode === 'rewrite' && (selectedRuleId === '' || ruleText.trim().length < 3)) ||
    (mode === 'retire' && selectedRuleId === '');

  return (
    <Card
      level={2}
      title={`${t('instructions.editor.title')} · ${layer.name}`}
      note={t('instructions.editor.sub')}
    >
      <Stack gap={12}>
        {ownKind === 'organization' ? (
          <Note state="watch" title={t('instructions.editor.admin_only')} />
        ) : null}

        {!canEditExisting ? (
          <Text size="small" tone="dim">
            {t('instructions.editor.no_rules_to_change')}
          </Text>
        ) : null}

        <Segments<EditMode>
          label={t('instructions.editor.mode')}
          value={mode}
          anchor="editor-mode"
          onChange={handleModeChange}
          options={[
            { value: 'add', label: t('instructions.editor.mode.add') },
            { value: 'rewrite', label: t('instructions.editor.mode.rewrite'), disabled: !canEditExisting },
            { value: 'retire', label: t('instructions.editor.mode.retire'), disabled: !canEditExisting },
          ]}
        />

        {mode !== 'add' && canEditExisting ? (
          <Select
            label={t('instructions.editor.rule_id')}
            value={selectedRuleId}
            closeLabel={t('instructions.picker.close')}
            anchor="editor-rule-id"
            onChange={(nextId) => {
              const existing = existingItems.find((i) => i.id === nextId);
              if (mode === 'rewrite') {
                setItem({ do: 'rewrite', id: nextId, text: existing?.text ?? '' });
              } else {
                setItem({ do: 'retire', id: nextId });
              }
            }}
            options={existingItems.map((i) => ({
              value: i.id,
              label: i.text.slice(0, 80),
            }))}
          />
        ) : null}

        {mode === 'retire' ? null : (
          <Field label={t('instructions.editor.rule_text')} error={itemsField.error}>
            <Textarea
              value={ruleText}
              onChange={(nextText) => {
                if (mode === 'add') {
                  setItem({ do: 'add', text: nextText });
                } else {
                  setItem({ do: 'rewrite', id: selectedRuleId, text: nextText });
                }
              }}
              placeholder={t('instructions.editor.rule_text_placeholder')}
              anchor="editor-rule-text"
            />
          </Field>
        )}

        <Field label={t('instructions.editor.note')} error={noteField.error}>
          <Input
            value={noteText}
            onChange={(nextNote) => {
              setSavedVersion(null);
              noteField.onChange(nextNote);
            }}
            placeholder={t('instructions.editor.note_placeholder')}
            anchor="editor-note"
          />
        </Field>

        <Row wrap gap={8}>
          <ActButton
            form={form}
            label={t('instructions.editor.save')}
            kind="ink"
            anchor="editor-save"
            disabled={isInvalid}
            done={
              savedVersion !== null ? t('instructions.editor.saved', { version: savedVersion }) : undefined
            }
          />
        </Row>
      </Stack>
    </Card>
  );
}
