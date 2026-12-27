/** Draft editor modal for instruction layers and playbooks, backed by useForm. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Field, Input, Modal, Note, Row, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import type { InstructionVersion, PlaybookVersion } from './types.ts';

const { useForm, useParams } = screenHooks('AdminInstructions');

type ActionKind = 'add' | 'rewrite' | 'retire';
type CatalogAction = 'none' | 'set' | 'retire';

type RuleItemChange =
  | { readonly do: 'add'; readonly text: string; readonly source: string }
  | { readonly do: 'rewrite'; readonly id: string; readonly text: string; readonly source?: string }
  | { readonly do: 'retire'; readonly id: string };

type CatalogRowChange =
  | { readonly do: 'set'; readonly knowledge_item_id: string; readonly version?: number }
  | { readonly do: 'retire'; readonly knowledge_item_id: string };

function buildRuleItems(
  action: ActionKind,
  ruleId: string,
  ruleText: string,
  ruleSource: string,
): RuleItemChange[] {
  const trimmedId = ruleId.trim();
  const trimmedText = ruleText.trim();
  const trimmedSource = ruleSource.trim();
  if (action === 'add') {
    return trimmedText.length >= 3 && trimmedSource.length >= 1
      ? [{ do: 'add', text: trimmedText, source: trimmedSource }]
      : [];
  }
  if (action === 'rewrite') {
    return trimmedId.length >= 1 && trimmedText.length >= 3
      ? [
          {
            do: 'rewrite',
            id: trimmedId,
            text: trimmedText,
            ...(trimmedSource === '' ? {} : { source: trimmedSource }),
          },
        ]
      : [];
  }
  return trimmedId.length >= 1 ? [{ do: 'retire', id: trimmedId }] : [];
}

function ruleFieldErrors(
  action: ActionKind,
  ruleId: string,
  ruleText: string,
  ruleSource: string,
  touched: boolean,
  t: ReturnType<typeof useWords>['t'],
): { ruleIdError?: string; ruleTextError?: string; ruleSourceError?: string } {
  const trimmedId = ruleId.trim();
  const trimmedText = ruleText.trim();
  const trimmedSource = ruleSource.trim();
  if (!touched && trimmedText === '' && trimmedSource === '') return {};
  return {
    ...(action !== 'add' && trimmedId === '' ? { ruleIdError: t('adminInstructions.editor.need_rule') } : {}),
    ...(action !== 'retire' && trimmedText.length < 3
      ? { ruleTextError: t('adminInstructions.editor.need_text') }
      : {}),
    ...(action === 'add' && trimmedSource === ''
      ? { ruleSourceError: t('adminInstructions.editor.need_source') }
      : {}),
  };
}

function parseOptionalPositiveInt(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const num = Number(trimmed);
  return Number.isSafeInteger(num) && num >= 1 ? num : 'invalid';
}

export function LayerDraftModal({
  open,
  version,
  onClose,
  onSaved,
}: {
  open: boolean;
  version: InstructionVersion;
  onClose: () => void;
  onSaved?: (savedVersion: number) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();
  const [action, setAction] = useState<ActionKind>('add');
  const [ruleId, setRuleId] = useState(version.rules[0]?.id ?? '');
  const [ruleText, setRuleText] = useState('');
  const [ruleSource, setRuleSource] = useState('');
  const [touchedRule, setTouchedRule] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const isEditingDraft = version.state === 'draft';
  const form = useForm('instruction.draft_save', {
    initial: {
      layer: version.layer,
      ...(isEditingDraft ? { version: version.version } : {}),
      items: [],
      note: '',
      summary: version.summary,
    },
    source: {
      note: version.note,
      summary: version.summary,
    },
    sourceBy: version.saved_by ?? undefined,
    record: `${version.layer}:${version.version}`,
    refresh: ['instruction.list', 'instruction.get'],
    onDone: (saved) => {
      setConfirmDiscard(false);
      onSaved?.(saved.version);
      setParams({ layer: saved.layer, version: saved.version });
      onClose();
    },
  });

  const hasEdits = form.isDirty || ruleText.trim() !== '' || ruleSource.trim() !== '';
  useHold('dialog', open);
  useHold('dirty', open && hasEdits);

  const syncItems = (next: {
    action?: ActionKind;
    ruleId?: string;
    ruleText?: string;
    ruleSource?: string;
  }) => {
    const items = buildRuleItems(
      next.action ?? action,
      next.ruleId ?? ruleId,
      next.ruleText ?? ruleText,
      next.ruleSource ?? ruleSource,
    );
    form.set({ items });
  };

  const { ruleIdError, ruleTextError, ruleSourceError } = ruleFieldErrors(
    action,
    ruleId,
    ruleText,
    ruleSource,
    touchedRule,
    t,
  );
  const currentItems = Array.isArray(form.values.items) ? form.values.items : [];
  const noteVal = String(form.values.note ?? '').trim();
  const blockReason =
    ruleIdError ??
    ruleTextError ??
    ruleSourceError ??
    (currentItems.length === 0 ? t('adminInstructions.editor.need_change') : undefined) ??
    (noteVal.length < 3 ? t('adminInstructions.editor.need_note') : undefined);

  const requestClose = () => {
    if (hasEdits) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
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
      onClose={requestClose}
      anchor="draft-editor"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminInstructions.editor.sub')}
        </Text>
        {confirmDiscard ? (
          <Note
            state="watch"
            title={t('adminInstructions.editor.discard_title')}
            anchor="draft-discard-note"
            actions={
              <Row wrap gap={8}>
                <Button
                  label={t('adminInstructions.editor.discard_keep')}
                  size="small"
                  onPress={() => setConfirmDiscard(false)}
                />
                <Button
                  label={t('adminInstructions.editor.discard_yes')}
                  size="small"
                  kind="danger"
                  anchor="draft-discard-yes"
                  onPress={() => {
                    setConfirmDiscard(false);
                    onClose();
                  }}
                />
              </Row>
            }
          />
        ) : null}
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
            onChange={(value) => {
              const next = value as ActionKind;
              setAction(next);
              setTouchedRule(true);
              syncItems({ action: next });
            }}
            closeLabel={words('answer.close')}
            options={[
              { value: 'add', label: t('adminInstructions.editor.action_add') },
              { value: 'rewrite', label: t('adminInstructions.editor.action_rewrite') },
              { value: 'retire', label: t('adminInstructions.editor.action_retire') },
            ]}
          />
        </Field>
        {action === 'add' ? null : (
          <Field label={t('adminInstructions.editor.rule_id')} error={ruleIdError}>
            <Select
              value={ruleId}
              onChange={(value) => {
                setRuleId(value);
                setTouchedRule(true);
                syncItems({ ruleId: value });
              }}
              closeLabel={words('answer.close')}
              options={version.rules.map((r) => ({ value: r.id, label: r.id }))}
            />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.text')} error={ruleTextError}>
            <Textarea
              value={ruleText}
              onChange={(value) => {
                setRuleText(value);
                setTouchedRule(true);
                syncItems({ ruleText: value });
              }}
              anchor="draft-rule-text"
            />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.source')} error={ruleSourceError}>
            <Input
              value={ruleSource}
              onChange={(value) => {
                setRuleSource(value);
                setTouchedRule(true);
                syncItems({ ruleSource: value });
              }}
              anchor="draft-rule-source"
            />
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
        <Field
          label={t('adminInstructions.editor.proposal_id')}
          hint={t('adminInstructions.editor.proposal_id_hint')}
          error={form.errors.proposal_id}
        >
          <Input
            value={String(form.values.proposal_id ?? '')}
            onChange={(value) => form.set({ proposal_id: value === '' ? undefined : value })}
            anchor="draft-proposal-id"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminInstructions.editor.save')}
          kind="primary"
          anchor="draft-save"
          reason={blockReason}
        />
      </Stack>
    </Modal>
  );
}

export function PlaybookDraftModal({
  open,
  version,
  onClose,
  onSaved,
}: {
  open: boolean;
  version: PlaybookVersion;
  onClose: () => void;
  onSaved?: (savedVersion: number) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();
  const [action, setAction] = useState<ActionKind>('add');
  const [ruleId, setRuleId] = useState(version.layer[0]?.id ?? '');
  const [ruleText, setRuleText] = useState('');
  const [ruleSource, setRuleSource] = useState('');
  const [touchedRule, setTouchedRule] = useState(false);

  const [catalogAction, setCatalogAction] = useState<CatalogAction>('none');
  const [catalogItemId, setCatalogItemId] = useState('');
  const [catalogVersion, setCatalogVersion] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const isEditingDraft = version.state === 'draft';
  const form = useForm('playbook.draft_save', {
    initial: {
      product_type: version.product_type,
      ...(isEditingDraft ? { version: version.version } : {}),
      items: [],
      rows: [],
      note: '',
      summary: version.summary,
    },
    source: {
      note: version.note,
      summary: version.summary,
    },
    sourceBy: version.saved_by ?? undefined,
    record: `${version.product_type}:${version.version}`,
    refresh: ['playbook.list', 'playbook.get'],
    onDone: (saved) => {
      setConfirmDiscard(false);
      onSaved?.(saved.version);
      setParams({ playbook: saved.product_type, version: saved.version });
      onClose();
    },
  });

  const hasEdits =
    form.isDirty ||
    ruleText.trim() !== '' ||
    ruleSource.trim() !== '' ||
    catalogAction !== 'none' ||
    catalogItemId.trim() !== '';
  useHold('dialog', open);
  useHold('dirty', open && hasEdits);

  const buildRows = (catAct: CatalogAction, catItem: string, catVer: string): CatalogRowChange[] => {
    const id = catItem.trim();
    if (catAct === 'none' || id === '') return [];
    if (catAct === 'retire') return [{ do: 'retire', knowledge_item_id: id }];
    const parsed = parseOptionalPositiveInt(catVer);
    if (parsed === 'invalid') return [];
    return [{ do: 'set', knowledge_item_id: id, ...(parsed === null ? {} : { version: parsed }) }];
  };

  const syncDraft = (next: {
    action?: ActionKind;
    ruleId?: string;
    ruleText?: string;
    ruleSource?: string;
    catalogAction?: CatalogAction;
    catalogItemId?: string;
    catalogVersion?: string;
  }) => {
    const items = buildRuleItems(
      next.action ?? action,
      next.ruleId ?? ruleId,
      next.ruleText ?? ruleText,
      next.ruleSource ?? ruleSource,
    );
    const rows = buildRows(
      next.catalogAction ?? catalogAction,
      next.catalogItemId ?? catalogItemId,
      next.catalogVersion ?? catalogVersion,
    );
    form.set({ items, rows });
  };

  const { ruleIdError, ruleTextError, ruleSourceError } = ruleFieldErrors(
    action,
    ruleId,
    ruleText,
    ruleSource,
    touchedRule && catalogAction === 'none',
    t,
  );
  const catalogVersionParsed = parseOptionalPositiveInt(catalogVersion);
  const catalogItemError =
    catalogAction !== 'none' && catalogItemId.trim() === ''
      ? t('adminInstructions.editor.need_catalog_item')
      : undefined;
  const catalogVersionError =
    catalogAction === 'set' && catalogVersionParsed === 'invalid'
      ? t('adminInstructions.editor.need_catalog_version')
      : undefined;

  const currentItems = Array.isArray(form.values.items) ? form.values.items : [];
  const currentRows = Array.isArray(form.values.rows) ? form.values.rows : [];
  const noteVal = String(form.values.note ?? '').trim();

  const blockReason =
    catalogItemError ??
    catalogVersionError ??
    (currentItems.length === 0 && currentRows.length === 0
      ? (ruleIdError ?? ruleTextError ?? ruleSourceError ?? t('adminInstructions.editor.need_change'))
      : undefined) ??
    (noteVal.length < 3 ? t('adminInstructions.editor.need_note') : undefined);

  const requestClose = () => {
    if (hasEdits) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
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
      onClose={requestClose}
      anchor="draft-editor"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminInstructions.editor.sub')}
        </Text>
        {confirmDiscard ? (
          <Note
            state="watch"
            title={t('adminInstructions.editor.discard_title')}
            anchor="draft-discard-note"
            actions={
              <Row wrap gap={8}>
                <Button
                  label={t('adminInstructions.editor.discard_keep')}
                  size="small"
                  onPress={() => setConfirmDiscard(false)}
                />
                <Button
                  label={t('adminInstructions.editor.discard_yes')}
                  size="small"
                  kind="danger"
                  anchor="draft-discard-yes"
                  onPress={() => {
                    setConfirmDiscard(false);
                    onClose();
                  }}
                />
              </Row>
            }
          />
        ) : null}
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
            onChange={(value) => {
              const next = value as ActionKind;
              setAction(next);
              setTouchedRule(true);
              syncDraft({ action: next });
            }}
            closeLabel={words('answer.close')}
            options={[
              { value: 'add', label: t('adminInstructions.editor.action_add') },
              { value: 'rewrite', label: t('adminInstructions.editor.action_rewrite') },
              { value: 'retire', label: t('adminInstructions.editor.action_retire') },
            ]}
          />
        </Field>
        {action === 'add' ? null : (
          <Field label={t('adminInstructions.editor.rule_id')} error={ruleIdError}>
            <Select
              value={ruleId}
              onChange={(value) => {
                setRuleId(value);
                setTouchedRule(true);
                syncDraft({ ruleId: value });
              }}
              closeLabel={words('answer.close')}
              options={version.layer.map((r) => ({ value: r.id, label: r.id }))}
            />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.text')} error={ruleTextError}>
            <Textarea
              value={ruleText}
              onChange={(value) => {
                setRuleText(value);
                setTouchedRule(true);
                syncDraft({ ruleText: value });
              }}
              anchor="draft-rule-text"
            />
          </Field>
        )}
        {action === 'retire' ? null : (
          <Field label={t('adminInstructions.editor.source')} error={ruleSourceError}>
            <Input
              value={ruleSource}
              onChange={(value) => {
                setRuleSource(value);
                setTouchedRule(true);
                syncDraft({ ruleSource: value });
              }}
              anchor="draft-rule-source"
            />
          </Field>
        )}

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminInstructions.editor.catalog_section')}
          </Text>
          <Field label={t('adminInstructions.editor.catalog_action')}>
            <Select
              value={catalogAction}
              onChange={(value) => {
                const next = value as CatalogAction;
                setCatalogAction(next);
                syncDraft({ catalogAction: next });
              }}
              closeLabel={words('answer.close')}
              options={[
                { value: 'none', label: t('adminInstructions.editor.catalog_action_none') },
                { value: 'set', label: t('adminInstructions.editor.catalog_action_set') },
                { value: 'retire', label: t('adminInstructions.editor.catalog_action_retire') },
              ]}
            />
          </Field>
          {catalogAction === 'none' ? null : (
            <Row wrap gap={12}>
              <Field label={t('adminInstructions.editor.catalog_item_id')} error={catalogItemError}>
                <Input
                  value={catalogItemId}
                  onChange={(value) => {
                    setCatalogItemId(value);
                    syncDraft({ catalogItemId: value });
                  }}
                  anchor="draft-catalog-item"
                />
              </Field>
              {catalogAction === 'set' ? (
                <Field
                  label={t('adminInstructions.editor.catalog_version')}
                  hint={t('adminInstructions.editor.catalog_version_hint')}
                  error={catalogVersionError}
                >
                  <Input
                    value={catalogVersion}
                    onChange={(value) => {
                      setCatalogVersion(value);
                      syncDraft({ catalogVersion: value });
                    }}
                    anchor="draft-catalog-version"
                  />
                </Field>
              ) : null}
            </Row>
          )}
        </Stack>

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
        <Field
          label={t('adminInstructions.editor.proposal_id')}
          hint={t('adminInstructions.editor.proposal_id_hint')}
          error={form.errors.proposal_id}
        >
          <Input
            value={String(form.values.proposal_id ?? '')}
            onChange={(value) => form.set({ proposal_id: value === '' ? undefined : value })}
            anchor="draft-proposal-id"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminInstructions.editor.save')}
          kind="primary"
          anchor="draft-save"
          reason={blockReason}
        />
      </Stack>
    </Modal>
  );
}
