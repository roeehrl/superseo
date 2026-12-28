/** Modals for proposing a knowledge edit and starting a research run. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import {
  allItemKinds,
  allProductTypes,
  allRetiredReasons,
  allStrengths,
  allSurfaces,
  type EvidenceStrength,
  itemKindWords,
  type KnowledgeKind,
  type KnowledgeSurface,
  type ProductType,
  productTypeWords,
  type RetiredReason,
  retiredReasonWords,
  strengthWords,
  surfaceWords,
} from './types.ts';

const { useForm, useAct, useParams } = screenHooks('AdminKnowledge');

type ProposeAction = 'add' | 'edit' | 'retire' | 'merge';

interface EvidenceDraft {
  readonly id: number;
  readonly url: string;
  readonly publisher: string;
  readonly source_kind: EvidenceStrength;
  readonly read_on: string;
  readonly opened: boolean;
  readonly quote: string;
}

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!URL.canParse(trimmed)) return false;
  const proto = new URL(trimmed).protocol;
  return proto === 'https:' || proto === 'http:';
}

export function ProposeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const { words, clock } = useEngine();
  const [, setParams] = useParams();

  const [action, setAction] = useState<ProposeAction>('add');
  const [itemId, setItemId] = useState('');
  const [mergeItemId, setMergeItemId] = useState('');
  const [basedOn, setBasedOn] = useState('1');
  const [mergeBasedOn, setMergeBasedOn] = useState('1');
  const [kind, setKind] = useState<KnowledgeKind>('tactic');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [statement, setStatement] = useState('');
  const [surface, setSurface] = useState<KnowledgeSurface>('answers');
  const [productTypes, setProductTypes] = useState<readonly ProductType[]>([]);
  const [retireReason, setRetireReason] = useState<RetiredReason>('contradicted');
  const [replacedBy, setReplacedBy] = useState('');
  const [evidenceRows, setEvidenceRows] = useState<readonly EvidenceDraft[]>([]);
  const [nextEvidenceId, setNextEvidenceId] = useState(1);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const today = clock.now().toISOString().slice(0, 10);

  const form = useForm('knowledge.propose', {
    initial: {
      changes: [],
      note: '',
      weakened_by: '',
      evidence: [],
    },
    refresh: ['review.list'],
    onDone: (created) => {
      setConfirmDiscard(false);
      setParams({ proposal: created.id });
      onClose();
    },
  });

  const hasLocalDraft =
    form.isDirty ||
    title.trim() !== '' ||
    summary.trim() !== '' ||
    statement.trim() !== '' ||
    itemId.trim() !== '' ||
    mergeItemId.trim() !== '' ||
    productTypes.length > 0 ||
    evidenceRows.length > 0;

  useHold('dialog', open);
  useHold('dirty', open && hasLocalDraft);

  const buildPayload = (next: {
    action?: ProposeAction;
    itemId?: string;
    mergeItemId?: string;
    basedOn?: string;
    mergeBasedOn?: string;
    kind?: KnowledgeKind;
    title?: string;
    summary?: string;
    statement?: string;
    surface?: KnowledgeSurface;
    productTypes?: readonly ProductType[];
    retireReason?: RetiredReason;
    replacedBy?: string;
    evidenceRows?: readonly EvidenceDraft[];
  }) => {
    const curAction = next.action ?? action;
    const curItemId = (next.itemId ?? itemId).trim();
    const curMergeId = (next.mergeItemId ?? mergeItemId).trim();
    const curBasedOn = parsePositiveInt(next.basedOn ?? basedOn);
    const curMergeBasedOn = parsePositiveInt(next.mergeBasedOn ?? mergeBasedOn);
    const curKind = next.kind ?? kind;
    const curTitle = (next.title ?? title).trim();
    const curSummary = (next.summary ?? summary).trim();
    const curStatement = (next.statement ?? statement).trim();
    const curSurface = next.surface ?? surface;
    const curTypes = [...(next.productTypes ?? productTypes)];
    const curRetireReason = next.retireReason ?? retireReason;
    const curReplacedBy = (next.replacedBy ?? replacedBy).trim();
    const curEvidence = (next.evidenceRows ?? evidenceRows)
      .filter((row) => isValidHttpUrl(row.url) && /^\d{4}-\d{2}-\d{2}$/.test(row.read_on.trim()))
      .map((row) => ({
        url: row.url.trim(),
        publisher: row.publisher.trim(),
        source_kind: row.source_kind,
        source_date: null,
        read_on: row.read_on.trim(),
        opened: row.opened,
        quote: row.quote.trim(),
      }));

    const changes =
      curAction === 'add'
        ? curTitle.length >= 3
          ? [
              {
                action: 'add' as const,
                values: {
                  key: null,
                  kind: curKind,
                  title: curTitle,
                  summary: curSummary,
                  statement: curStatement,
                  works_when: '',
                  fails_when: '',
                  surface: curSurface,
                  product_types: curTypes,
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
          : []
        : curAction === 'edit'
          ? curItemId !== '' && curBasedOn !== null && curTitle.length >= 3
            ? [
                {
                  action: 'edit' as const,
                  knowledge_item_id: curItemId,
                  based_on_version: curBasedOn,
                  values: {
                    kind: curKind,
                    title: curTitle,
                    ...(curSummary === '' ? {} : { summary: curSummary }),
                    ...(curStatement === '' ? {} : { statement: curStatement }),
                    surface: curSurface,
                    product_types: curTypes,
                  },
                },
              ]
            : []
          : curAction === 'retire'
            ? curItemId !== '' && curBasedOn !== null
              ? [
                  {
                    action: 'retire' as const,
                    knowledge_item_id: curItemId,
                    based_on_version: curBasedOn,
                    reason: curRetireReason,
                    replaced_by: curReplacedBy === '' ? null : curReplacedBy,
                  },
                ]
              : []
            : curItemId !== '' &&
                curBasedOn !== null &&
                curMergeId !== '' &&
                curMergeBasedOn !== null &&
                curTitle.length >= 3
              ? [
                  {
                    action: 'edit' as const,
                    knowledge_item_id: curItemId,
                    based_on_version: curBasedOn,
                    values: {
                      kind: curKind,
                      title: curTitle,
                      ...(curSummary === '' ? {} : { summary: curSummary }),
                      ...(curStatement === '' ? {} : { statement: curStatement }),
                      surface: curSurface,
                      product_types: curTypes,
                    },
                  },
                  {
                    action: 'retire' as const,
                    knowledge_item_id: curMergeId,
                    based_on_version: curMergeBasedOn,
                    reason: 'merged' as const,
                    replaced_by: curItemId,
                  },
                ]
              : [];

    form.set({ changes, evidence: curEvidence });
  };

  const basedOnNum = parsePositiveInt(basedOn);
  const mergeBasedOnNum = parsePositiveInt(mergeBasedOn);
  const basedOnError =
    action !== 'add' && basedOnNum === null ? t('adminKnowledge.propose.based_on_invalid') : undefined;
  const mergeBasedOnError =
    action === 'merge' && mergeBasedOnNum === null ? t('adminKnowledge.propose.based_on_invalid') : undefined;
  const hasInvalidEvidence = evidenceRows.some(
    (row) => !isValidHttpUrl(row.url) || !/^\d{4}-\d{2}-\d{2}$/.test(row.read_on.trim()),
  );

  const noteText = String(form.values.note ?? '').trim();
  const canSubmit =
    noteText.length >= 3 &&
    !hasInvalidEvidence &&
    basedOnError === undefined &&
    mergeBasedOnError === undefined &&
    Array.isArray(form.values.changes) &&
    form.values.changes.length > 0;

  const submitReason = hasInvalidEvidence
    ? t('adminKnowledge.propose.evidence_invalid')
    : (basedOnError ??
      mergeBasedOnError ??
      (!canSubmit ? t('adminKnowledge.propose.incomplete') : undefined));

  const toggleProductType = (pt: ProductType, checked: boolean) => {
    const next = checked ? [...new Set([...productTypes, pt])] : productTypes.filter((x) => x !== pt);
    setProductTypes(next);
    buildPayload({ productTypes: next });
  };

  const addEvidence = () => {
    const next: EvidenceDraft = {
      id: nextEvidenceId,
      url: '',
      publisher: '',
      source_kind: 'practitioner',
      read_on: today,
      opened: true,
      quote: '',
    };
    setNextEvidenceId(nextEvidenceId + 1);
    const updated = [...evidenceRows, next];
    setEvidenceRows(updated);
    buildPayload({ evidenceRows: updated });
  };

  const updateEvidence = (id: number, patch: Partial<EvidenceDraft>) => {
    const updated = evidenceRows.map((row) => (row.id === id ? { ...row, ...patch } : row));
    setEvidenceRows(updated);
    buildPayload({ evidenceRows: updated });
  };

  const removeEvidence = (id: number) => {
    const updated = evidenceRows.filter((row) => row.id !== id);
    setEvidenceRows(updated);
    buildPayload({ evidenceRows: updated });
  };

  const requestClose = () => {
    if (hasLocalDraft) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      size="large"
      title={t('adminKnowledge.propose.title')}
      closeLabel={words('answer.close')}
      onClose={requestClose}
      anchor="propose-modal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminKnowledge.propose.sub')}
        </Text>
        {confirmDiscard ? (
          <Note
            state="watch"
            title={t('adminKnowledge.propose.discard_title')}
            anchor="propose-discard-note"
            actions={
              <Row wrap gap={8}>
                <Button
                  label={t('adminKnowledge.propose.discard_keep')}
                  size="small"
                  onPress={() => setConfirmDiscard(false)}
                />
                <Button
                  label={t('adminKnowledge.propose.discard_yes')}
                  size="small"
                  kind="danger"
                  anchor="propose-discard-yes"
                  onPress={() => {
                    setConfirmDiscard(false);
                    onClose();
                  }}
                />
              </Row>
            }
          />
        ) : null}

        <Field label={t('adminKnowledge.propose.action_label')}>
          <Select
            value={action}
            onChange={(value) => {
              const next = value as ProposeAction;
              setAction(next);
              buildPayload({ action: next });
            }}
            closeLabel={words('answer.close')}
            options={[
              { value: 'add', label: t('adminKnowledge.propose.action_add') },
              { value: 'edit', label: t('adminKnowledge.propose.action_edit') },
              { value: 'retire', label: t('adminKnowledge.propose.action_retire') },
              { value: 'merge', label: t('adminKnowledge.propose.action_merge') },
            ]}
          />
        </Field>

        {action === 'add' ? null : (
          <Row wrap gap={12}>
            <Field label={t('adminKnowledge.propose.item_id')}>
              <Input
                value={itemId}
                onChange={(value) => {
                  setItemId(value);
                  buildPayload({ itemId: value });
                }}
                anchor="propose-item-id"
              />
            </Field>
            <Field label={t('adminKnowledge.propose.based_on')} error={basedOnError}>
              <Input
                value={basedOn}
                onChange={(value) => {
                  setBasedOn(value);
                  buildPayload({ basedOn: value });
                }}
                anchor="propose-based-on"
              />
            </Field>
          </Row>
        )}

        {action === 'merge' ? (
          <Row wrap gap={12}>
            <Field label={t('adminKnowledge.propose.merge_into_id')}>
              <Input
                value={mergeItemId}
                onChange={(value) => {
                  setMergeItemId(value);
                  buildPayload({ mergeItemId: value });
                }}
                anchor="propose-merge-item-id"
              />
            </Field>
            <Field label={t('adminKnowledge.propose.based_on')} error={mergeBasedOnError}>
              <Input
                value={mergeBasedOn}
                onChange={(value) => {
                  setMergeBasedOn(value);
                  buildPayload({ mergeBasedOn: value });
                }}
                anchor="propose-merge-based-on"
              />
            </Field>
          </Row>
        ) : null}

        {action === 'retire' ? (
          <>
            <Field label={t('adminKnowledge.propose.retire_reason')}>
              <Select
                value={retireReason}
                onChange={(value) => {
                  const next = value as RetiredReason;
                  setRetireReason(next);
                  buildPayload({ retireReason: next });
                }}
                closeLabel={words('answer.close')}
                options={allRetiredReasons.map((r) => ({ value: r, label: t(retiredReasonWords[r]) }))}
              />
            </Field>
            <Field label={t('adminKnowledge.propose.replaced_by')}>
              <Input
                value={replacedBy}
                onChange={(value) => {
                  setReplacedBy(value);
                  buildPayload({ replacedBy: value });
                }}
                anchor="propose-replaced-by"
              />
            </Field>
          </>
        ) : (
          <>
            <Field label={t('adminKnowledge.propose.item_kind')}>
              <Select
                value={kind}
                onChange={(value) => {
                  const next = value as KnowledgeKind;
                  setKind(next);
                  buildPayload({ kind: next });
                }}
                closeLabel={words('answer.close')}
                options={allItemKinds.map((k) => ({ value: k, label: t(itemKindWords[k]) }))}
              />
            </Field>
            <Field label={t('adminKnowledge.propose.item_title')}>
              <Input
                value={title}
                onChange={(value) => {
                  setTitle(value);
                  buildPayload({ title: value });
                }}
                anchor="propose-title"
              />
            </Field>
            <Field label={t('adminKnowledge.propose.summary')}>
              <Input
                value={summary}
                onChange={(value) => {
                  setSummary(value);
                  buildPayload({ summary: value });
                }}
                anchor="propose-summary"
              />
            </Field>
            <Field label={t('adminKnowledge.propose.statement')}>
              <Textarea
                value={statement}
                onChange={(value) => {
                  setStatement(value);
                  buildPayload({ statement: value });
                }}
                anchor="propose-statement"
              />
            </Field>
            <Field label={t('adminKnowledge.propose.surface')}>
              <Select
                value={surface}
                onChange={(value) => {
                  const next = value as KnowledgeSurface;
                  setSurface(next);
                  buildPayload({ surface: next });
                }}
                closeLabel={words('answer.close')}
                options={allSurfaces.map((s) => ({ value: s, label: t(surfaceWords[s]) }))}
              />
            </Field>
            <Stack gap={6}>
              <Text size="small" weight={600}>
                {t('adminKnowledge.propose.product_types')}
              </Text>
              <Text size="small" tone="faint">
                {t('adminKnowledge.propose.product_types_hint')}
              </Text>
              <Row wrap gap={12}>
                {allProductTypes.map((pt) => (
                  <Checkbox
                    key={pt}
                    label={t(productTypeWords[pt])}
                    checked={productTypes.includes(pt)}
                    onChange={(checked) => toggleProductType(pt, checked)}
                    anchor={`propose-pt-${pt}`}
                  />
                ))}
              </Row>
            </Stack>
          </>
        )}

        <Field label={t('adminKnowledge.propose.note')} error={form.errors.note}>
          <Textarea
            value={String(form.values.note ?? '')}
            onChange={(value) => form.set({ note: value })}
            anchor="propose-note"
          />
        </Field>
        <Field label={t('adminKnowledge.propose.weakened_by')} error={form.errors.weakened_by}>
          <Textarea
            value={String(form.values.weakened_by ?? '')}
            onChange={(value) => form.set({ weakened_by: value })}
            anchor="propose-weakened"
          />
        </Field>

        <Stack gap={8}>
          <Row justify="spread" align="center">
            <Text size="small" weight={600}>
              {t('adminKnowledge.propose.evidence_title')}
            </Text>
            <Button
              label={t('adminKnowledge.propose.evidence_add')}
              size="small"
              icon="plus"
              anchor="propose-evidence-add"
              onPress={addEvidence}
            />
          </Row>
          {evidenceRows.map((row, idx) => (
            <Card key={row.id} level={4} anchor={`propose-evidence-${idx + 1}`}>
              <Stack gap={8}>
                <Row wrap gap={12}>
                  <Field label={t('adminKnowledge.propose.evidence_url')}>
                    <Input
                      value={row.url}
                      onChange={(value) => updateEvidence(row.id, { url: value })}
                      anchor={`propose-evidence-url-${idx + 1}`}
                    />
                  </Field>
                  <Field label={t('adminKnowledge.propose.evidence_publisher')}>
                    <Input
                      value={row.publisher}
                      onChange={(value) => updateEvidence(row.id, { publisher: value })}
                      anchor={`propose-evidence-pub-${idx + 1}`}
                    />
                  </Field>
                </Row>
                <Row wrap gap={12}>
                  <Field label={t('adminKnowledge.propose.evidence_kind')}>
                    <Select
                      value={row.source_kind}
                      onChange={(value) => updateEvidence(row.id, { source_kind: value as EvidenceStrength })}
                      closeLabel={words('answer.close')}
                      options={allStrengths.map((s) => ({ value: s, label: t(strengthWords[s]) }))}
                    />
                  </Field>
                  <Field label={t('adminKnowledge.propose.evidence_read_on')}>
                    <Input
                      value={row.read_on}
                      onChange={(value) => updateEvidence(row.id, { read_on: value })}
                    />
                  </Field>
                </Row>
                <Field label={t('adminKnowledge.propose.evidence_quote')}>
                  <Textarea
                    value={row.quote}
                    onChange={(value) => updateEvidence(row.id, { quote: value })}
                  />
                </Field>
                <Row justify="spread" wrap gap={8} align="center">
                  <Checkbox
                    label={t('adminKnowledge.propose.evidence_opened')}
                    checked={row.opened}
                    onChange={(checked) => updateEvidence(row.id, { opened: checked })}
                  />
                  <Button
                    label={t('adminKnowledge.propose.evidence_remove')}
                    size="small"
                    kind="ghost"
                    onPress={() => removeEvidence(row.id)}
                  />
                </Row>
              </Stack>
            </Card>
          ))}
        </Stack>

        <ActButton
          form={form}
          label={t('adminKnowledge.propose.submit')}
          kind="primary"
          anchor="propose-submit"
          reason={submitReason}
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

  useHold('dialog', open);
  useHold('dirty', open && kind !== 'scan' && itemId.trim() !== '');

  const start = useAct('research.run_start', {
    refresh: ['review.list'],
    onDone: () => {
      setItemId('');
      onClose();
    },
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
