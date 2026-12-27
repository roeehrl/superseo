/** Layer editor (instruction.save saves a draft; never alters live runs until activated). 18b §2.4 & §8 row 10. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Field, Input, Note, Row, Segments, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { isOwnLayer, type LayerRow } from './shared.ts';

const { useForm } = screenHooks('Instructions');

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
  const [mode, setMode] = useState<'add' | 'rewrite' | 'retire'>('add');
  const [ruleId, setRuleId] = useState<string>(existingItems[0]?.id ?? '');
  const [ruleText, setRuleText] = useState('');
  const [note, setNote] = useState('');

  const ownKind = layer === null ? null : isOwnLayer(layer);
  const targetRuleId = ruleId || existingItems[0]?.id || '';

  const form = useForm('instruction.save', {
    initial: {
      layer: ownKind ?? 'role',
      ...(ownKind === 'product' && productId ? { product_id: productId } : {}),
      ...(ownKind === 'role' && agentId ? { agent_id: agentId } : {}),
      ...(ownKind === 'role' && !agentId && agentType ? { agent_type: agentType as 'drafter' } : {}),
      items: [{ do: 'add', text: '' }],
      note: '',
    },
    refresh: ['instruction.get', 'instruction.list', 'instruction.version_list'],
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

  const syncForm = (
    nextMode: 'add' | 'rewrite' | 'retire',
    nextId: string,
    nextText: string,
    nextNote: string,
  ) => {
    const change =
      nextMode === 'add'
        ? { do: 'add' as const, text: nextText }
        : nextMode === 'rewrite'
          ? { do: 'rewrite' as const, id: nextId, text: nextText }
          : { do: 'retire' as const, id: nextId };
    form.field('items').onChange([change]);
    form.field('note').onChange(nextNote);
    form.field('layer').onChange(ownKind);
    if (ownKind === 'product' && productId) form.field('product_id').onChange(productId);
    if (ownKind === 'role' && agentId) form.field('agent_id').onChange(agentId);
    if (ownKind === 'role' && !agentId && agentType)
      form.field('agent_type').onChange(agentType as 'drafter');
  };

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

        <Segments<'add' | 'rewrite' | 'retire'>
          label={t('instructions.editor.mode')}
          value={mode}
          anchor="editor-mode"
          onChange={(next) => {
            setMode(next);
            syncForm(next, targetRuleId, ruleText, note);
          }}
          options={[
            { value: 'add', label: t('instructions.editor.mode.add') },
            { value: 'rewrite', label: t('instructions.editor.mode.rewrite') },
            { value: 'retire', label: t('instructions.editor.mode.retire') },
          ]}
        />

        {mode !== 'add' && existingItems.length > 0 ? (
          <Select
            label={t('instructions.editor.rule_id')}
            value={targetRuleId}
            closeLabel={t('instructions.picker.close')}
            anchor="editor-rule-id"
            onChange={(next) => {
              setRuleId(next);
              const existing = existingItems.find((i) => i.id === next);
              const text = mode === 'rewrite' && existing ? existing.text : ruleText;
              setRuleText(text);
              syncForm(mode, next, text, note);
            }}
            options={existingItems.map((i) => ({
              value: i.id,
              label: i.text.slice(0, 80),
            }))}
          />
        ) : null}

        {mode === 'retire' ? null : (
          <Field label={t('instructions.editor.rule_text')}>
            <Textarea
              value={ruleText}
              onChange={(next) => {
                setRuleText(next);
                syncForm(mode, targetRuleId, next, note);
              }}
              placeholder={t('instructions.editor.rule_text_placeholder')}
              anchor="editor-rule-text"
            />
          </Field>
        )}

        <Field label={t('instructions.editor.note')}>
          <Input
            value={note}
            onChange={(next) => {
              setNote(next);
              syncForm(mode, targetRuleId, ruleText, next);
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
            disabled={mode !== 'retire' && ruleText.trim().length < 3}
            done={
              form.act.now.state === 'ok'
                ? t('instructions.editor.saved', { version: form.act.now.data.version })
                : undefined
            }
          />
        </Row>
      </Stack>
    </Card>
  );
}
