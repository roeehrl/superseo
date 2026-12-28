/** Dialogs and helpers for ProductStores. Chapter 18a section 10.6, settled in §14 rows 31 & 39. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { type Product, useAllProducts } from '@superseo/screens/shell';
import {
  Button,
  Empty,
  Field,
  Input,
  Modal,
  PageHead,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';

const { useRead, useForm, useGo } = screenHooks('ProductStores');

export type StoreExperiment = DataOf<'main', 'store.experiment_list'>['items'][number];
export type StoreReview = DataOf<'main', 'store.review_list'>['items'][number];
export type StandingRow = DataOf<'main', 'standing.list'>['items'][number];

export function useStoreLabel(): (key: string) => string {
  const { t } = useWords();
  return (key: string) => {
    if (key === 'app_store') return t('productStores.filter.app_store');
    if (key === 'google_play') return t('productStores.filter.google_play');
    if (key === 'chrome_web_store') return t('productStores.filter.chrome_web_store');
    return key;
  };
}

export function OfProduct({
  address,
  title,
  gone,
  children,
}: {
  address: string;
  title: string;
  gone: { says: string; action: string; href: string };
  children: (product: Product) => ReactNode;
}) {
  const products = useAllProducts();
  const product = products.data?.items.find(({ key }) => key === address);
  if (product !== undefined) return children(product);
  return (
    <Stack gap={24}>
      <PageHead title={title} />
      <Reading read={products}>
        {() => (
          <Empty
            icon="box"
            anchor="no-product"
            action={<Button label={gone.action} href={gone.href} anchor="all-products" />}
          >
            {gone.says}
          </Empty>
        )}
      </Reading>
    </Stack>
  );
}

export function HistoryDialog({
  productId,
  store,
  onClose,
}: {
  productId: string;
  store: string;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const storeLabel = useStoreLabel();
  useHold('dialog', true);
  const history = useRead(
    'store.listing_history',
    { product_id: productId, store, limit: 20 },
    { events: ['experiment.*', 'product.*'] },
  );
  return (
    <Modal
      open
      title={t('productStores.listings.history_title', { store: storeLabel(store) })}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Reading read={history}>
        {(data) =>
          data.items.length === 0 ? (
            <Text size="small" tone="dim">
              {t('productStores.listings.history_empty')}
            </Text>
          ) : (
            <Stack gap={12}>
              {data.items.map((item) => (
                <Row key={item.id} wrap gap={8}>
                  <Text size="small" weight={600}>
                    {format.dateTime(item.read_at)}
                  </Text>
                  <Text size="small" tone="dim">
                    {`${item.locale} · ${item.read_via}`}
                  </Text>
                  <Text size="small" tone="dim">
                    {item.is_first
                      ? t('productStores.listings.history_first')
                      : t('productStores.listings.history_changed', { count: item.changed.length })}
                  </Text>
                </Row>
              ))}
            </Stack>
          )
        }
      </Reading>
    </Modal>
  );
}

function storeOptionsOf(stores: readonly string[], label: (key: string) => string) {
  return stores.map((key) => ({ value: key, label: label(key) }));
}

export function AddTermDialog({
  productId,
  stores,
  defaultStore,
  onClose,
}: {
  productId: string;
  stores: readonly string[];
  defaultStore: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  const storeLabel = useStoreLabel();
  useHold('dialog', true);
  const form = useForm('store.keyword_save', {
    initial: {
      product_id: productId,
      action: 'add',
      store: defaultStore,
      text: '',
      country: '',
    },
    refresh: ['store.keyword_list'],
    onDone: onClose,
  });

  const store = form.field('store');
  const text = form.field('text');
  const country = form.field('country');
  const storeVal = store.value ?? defaultStore;
  const textVal = text.value ?? '';
  const countryVal = (country.value ?? '').trim().toLowerCase();
  const countryError =
    countryVal !== '' && !/^[a-z]{2}$/.test(countryVal)
      ? t('productStores.terms.error_country')
      : country.error;

  return (
    <Modal
      open
      title={t('productStores.terms.add_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            store: t('productStores.filter.store'),
            text: t('productStores.terms.add_text'),
            country: t('productStores.terms.add_country'),
          }}
        />
        <Field label={t('productStores.filter.store')} error={store.error}>
          <Select
            value={storeVal}
            onChange={store.onChange}
            options={storeOptionsOf(stores, storeLabel)}
            closeLabel={t('productStores.action.close')}
            anchor="term-store"
          />
        </Field>
        <Field label={t('productStores.terms.add_text')} error={text.error}>
          <Input value={textVal} onChange={text.onChange} anchor="term-text" />
        </Field>
        <Field label={t('productStores.terms.add_country')} error={countryError}>
          <Input
            value={country.value ?? ''}
            onChange={country.onChange}
            maxLength={2}
            anchor="term-country"
          />
        </Field>
        <ActAnswer
          act={form.act}
          label={t('productStores.action.save')}
          done={t('productStores.terms.saved')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={form.act}
            input={{
              product_id: productId,
              action: 'add',
              store: storeVal,
              text: textVal.trim(),
              ...(countryVal === '' ? {} : { country: countryVal }),
            }}
            label={t('productStores.action.save')}
            kind="ink"
            disabled={textVal.trim() === '' || (countryVal !== '' && !/^[a-z]{2}$/.test(countryVal))}
            anchor="term-save"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

const parseIds = (raw: string) =>
  raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');

export function PlanExperimentDialog({
  productId,
  stores,
  defaultStore,
  onClose,
}: {
  productId: string;
  stores: readonly string[];
  defaultStore: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  const storeLabel = useStoreLabel();
  useHold('dialog', true);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [draftId, setDraftId] = useState('');
  const [appIconName, setAppIconName] = useState('');
  const [assetIdsRaw, setAssetIdsRaw] = useState('');
  const [share, setShare] = useState('50');
  const [confidence, setConfidence] = useState('90');

  const form = useForm('store.experiment_save', {
    initial: {
      product_id: productId,
      store: defaultStore,
      element: 'description',
      field: 'short_description',
      share_percent: 50,
      size_that_matters: '',
      ...(defaultStore === 'google_play' ? { confidence_level: 90 } : {}),
    },
    refresh: ['store.experiment_list'],
    onDone: onClose,
  });

  const store = form.field('store');
  const element = form.field('element');
  const field = form.field('field');
  const size = form.field('size_that_matters');
  const storeVal = store.value ?? defaultStore;
  const elementVal = element.value ?? 'description';
  const fieldVal = field.value ?? 'short_description';
  const sizeVal = size.value ?? '';

  const shareNum = Number(share);
  const shareInvalid = share.trim() === '' || !Number.isInteger(shareNum) || shareNum < 1 || shareNum > 100;
  const confTrimmed = confidence.trim();
  const confNum = Number(confTrimmed);
  const confInvalid =
    storeVal === 'google_play' &&
    confTrimmed !== '' &&
    (!Number.isFinite(confNum) || confNum <= 0 || confNum >= 100);

  const assetIds = parseIds(assetIdsRaw);
  const variant = {
    name: name.trim(),
    ...(elementVal === 'description' && text.trim() !== '' ? { text: text.trim() } : {}),
    ...(elementVal === 'description' && draftId.trim() !== '' ? { draft_id: draftId.trim() } : {}),
    ...(elementVal === 'icon' && appIconName.trim() !== '' ? { app_icon_name: appIconName.trim() } : {}),
    ...((elementVal === 'screenshots' || elementVal === 'video') && assetIds.length > 0
      ? { asset_ids: assetIds }
      : {}),
  };

  return (
    <Modal
      open
      title={t('productStores.exp.save_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            store: t('productStores.filter.store'),
            element: t('productStores.exp.element'),
            field: t('productStores.exp.field'),
            size_that_matters: t('productStores.exp.size'),
          }}
        />
        <Field label={t('productStores.filter.store')} error={store.error}>
          <Select
            value={storeVal}
            onChange={store.onChange}
            options={storeOptionsOf(stores, storeLabel)}
            closeLabel={t('productStores.action.close')}
            anchor="exp-store"
          />
        </Field>
        <Field label={t('productStores.exp.element')} error={element.error}>
          <Select
            value={elementVal}
            onChange={(next) => element.onChange(next as typeof elementVal)}
            options={[
              { value: 'description', label: t('productStores.element.description') },
              { value: 'screenshots', label: t('productStores.element.screenshots') },
              { value: 'icon', label: t('productStores.element.icon') },
              { value: 'video', label: t('productStores.element.video') },
            ]}
            closeLabel={t('productStores.action.close')}
            anchor="exp-element"
          />
        </Field>
        {elementVal === 'description' && storeVal === 'google_play' ? (
          <Field label={t('productStores.exp.field')} error={field.error}>
            <Select
              value={fieldVal}
              onChange={(next) => field.onChange(next as typeof fieldVal)}
              options={[
                { value: 'short_description', label: t('productStores.exp.field_short_description') },
                { value: 'full_description', label: t('productStores.exp.field_full_description') },
              ]}
              closeLabel={t('productStores.action.close')}
              anchor="exp-field"
            />
          </Field>
        ) : null}
        <Field label={t('productStores.exp.name')}>
          <Input value={name} onChange={setName} anchor="exp-name" />
        </Field>
        {elementVal === 'description' ? (
          <>
            <Field label={t('productStores.exp.text')}>
              <Textarea value={text} onChange={setText} rows={3} anchor="exp-text" />
            </Field>
            <Field label={t('productStores.exp.draft_id')}>
              <Input value={draftId} onChange={setDraftId} anchor="exp-draft-id" />
            </Field>
          </>
        ) : null}
        {elementVal === 'icon' ? (
          <Field label={t('productStores.exp.app_icon_name')}>
            <Input value={appIconName} onChange={setAppIconName} anchor="exp-icon-name" />
          </Field>
        ) : null}
        {elementVal === 'screenshots' || elementVal === 'video' ? (
          <Field label={t('productStores.exp.asset_ids')}>
            <Input value={assetIdsRaw} onChange={setAssetIdsRaw} anchor="exp-asset-ids" />
          </Field>
        ) : null}
        <Field
          label={t('productStores.exp.share')}
          error={shareInvalid ? t('productStores.exp.error_share') : undefined}
        >
          <Input
            value={share}
            onChange={(next) => {
              setShare(next);
              const parsed = Number(next);
              if (Number.isInteger(parsed)) form.set({ share_percent: parsed });
            }}
            anchor="exp-share"
          />
        </Field>
        <Field label={t('productStores.exp.size')} error={size.error}>
          <Input value={sizeVal} onChange={size.onChange} anchor="exp-size" />
        </Field>
        {storeVal === 'google_play' ? (
          <Field
            label={t('productStores.exp.confidence')}
            error={confInvalid ? t('productStores.exp.error_confidence') : undefined}
          >
            <Input
              value={confidence}
              onChange={(next) => {
                setConfidence(next);
                const trimmed = next.trim();
                if (trimmed === '') form.set({ confidence_level: null });
                else if (Number.isFinite(Number(trimmed))) form.set({ confidence_level: Number(trimmed) });
              }}
              anchor="exp-confidence"
            />
          </Field>
        ) : null}
        <ActAnswer
          act={form.act}
          label={t('productStores.action.save')}
          done={t('productStores.exp.saved')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={form.act}
            input={{
              product_id: productId,
              store: storeVal,
              element: elementVal,
              ...(elementVal === 'description' && storeVal === 'google_play' ? { field: fieldVal } : {}),
              variant,
              share_percent: shareNum,
              size_that_matters: sizeVal.trim(),
              ...(storeVal === 'google_play' && confTrimmed !== '' ? { confidence_level: confNum } : {}),
            }}
            label={t('productStores.action.save')}
            kind="ink"
            disabled={name.trim() === '' || sizeVal.trim() === '' || shareInvalid || confInvalid}
            anchor="exp-save"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

const parseOptionalNonNegInt = (raw: string): { value: number | null; invalid: boolean } => {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: null, invalid: false };
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 0) return { value: null, invalid: true };
  return { value: n, invalid: false };
};

export function RecordExperimentDialog({
  experiment,
  onClose,
}: {
  experiment: StoreExperiment;
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [fileId, setFileId] = useState('');
  const [currVisitors, setCurrVisitors] = useState('');
  const [currInstalls, setCurrInstalls] = useState('');
  const [varVisitors, setVarVisitors] = useState('');
  const [varInstalls, setVarInstalls] = useState('');
  const [diffLow, setDiffLow] = useState('');
  const [diffHigh, setDiffHigh] = useState('');

  const form = useForm('store.experiment_record', {
    initial: {
      experiment_id: experiment.id,
      verdict: 'better',
      words: '',
      figures_until: experiment.read_after ?? '',
    },
    refresh: ['store.experiment_list', 'store.experiment_get'],
    onDone: onClose,
  });

  const verdict = form.field('verdict');
  const words = form.field('words');
  const until = form.field('figures_until');
  const verdictVal = verdict.value ?? 'better';
  const wordsVal = words.value ?? '';
  const untilVal = until.value ?? '';

  const cv = parseOptionalNonNegInt(currVisitors);
  const ci = parseOptionalNonNegInt(currInstalls);
  const vv = parseOptionalNonNegInt(varVisitors);
  const vi = parseOptionalNonNegInt(varInstalls);
  const hasDiffLow = diffLow.trim() !== '';
  const hasDiffHigh = diffHigh.trim() !== '';
  const lowNum = Number(diffLow);
  const highNum = Number(diffHigh);
  const diffInvalid =
    hasDiffLow !== hasDiffHigh ||
    (hasDiffLow && (!Number.isFinite(lowNum) || !Number.isFinite(highNum) || lowNum > highNum));

  const anyArmInvalid = cv.invalid || ci.invalid || vv.invalid || vi.invalid;
  const currentArm =
    cv.value !== null || ci.value !== null ? { visitors: cv.value, installs: ci.value } : undefined;
  const variantArm =
    vv.value !== null || vi.value !== null ? { visitors: vv.value, installs: vi.value } : undefined;

  return (
    <Modal
      open
      title={t('productStores.exp.record_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            verdict: t('productStores.exp.verdict'),
            words: t('productStores.exp.words'),
            figures_until: t('productStores.exp.figures_until'),
          }}
        />
        <Field label={t('productStores.exp.verdict')} error={verdict.error}>
          <Select
            value={verdictVal}
            onChange={(next) => verdict.onChange(next as typeof verdictVal)}
            options={[
              { value: 'better', label: t('productStores.verdict.better') },
              { value: 'worse', label: t('productStores.verdict.worse') },
              { value: 'none', label: t('productStores.verdict.none') },
            ]}
            closeLabel={t('productStores.action.close')}
            anchor="record-verdict"
          />
        </Field>
        <Field label={t('productStores.exp.words')} error={words.error}>
          <Textarea value={wordsVal} onChange={words.onChange} rows={3} anchor="record-words" />
        </Field>
        <Field label={t('productStores.exp.figures_until')} error={until.error}>
          <Input value={untilVal} onChange={until.onChange} anchor="record-until" />
        </Field>
        <Field label={t('productStores.exp.file_id')}>
          <Input value={fileId} onChange={setFileId} anchor="record-file-id" />
        </Field>
        <Row gap={12}>
          <Field
            label={t('productStores.exp.current_visitors')}
            error={cv.invalid ? t('productStores.exp.error_number') : undefined}
          >
            <Input value={currVisitors} onChange={setCurrVisitors} anchor="record-current-visitors" />
          </Field>
          <Field
            label={t('productStores.exp.current_installs')}
            error={ci.invalid ? t('productStores.exp.error_number') : undefined}
          >
            <Input value={currInstalls} onChange={setCurrInstalls} anchor="record-current-installs" />
          </Field>
        </Row>
        <Row gap={12}>
          <Field
            label={t('productStores.exp.variant_visitors')}
            error={vv.invalid ? t('productStores.exp.error_number') : undefined}
          >
            <Input value={varVisitors} onChange={setVarVisitors} anchor="record-variant-visitors" />
          </Field>
          <Field
            label={t('productStores.exp.variant_installs')}
            error={vi.invalid ? t('productStores.exp.error_number') : undefined}
          >
            <Input value={varInstalls} onChange={setVarInstalls} anchor="record-variant-installs" />
          </Field>
        </Row>
        <Row gap={12}>
          <Field
            label={t('productStores.exp.diff_low')}
            error={diffInvalid ? t('productStores.exp.error_diff') : undefined}
          >
            <Input value={diffLow} onChange={setDiffLow} anchor="record-diff-low" />
          </Field>
          <Field label={t('productStores.exp.diff_high')}>
            <Input value={diffHigh} onChange={setDiffHigh} anchor="record-diff-high" />
          </Field>
        </Row>
        <ActAnswer
          act={form.act}
          label={t('productStores.action.record')}
          done={t('productStores.exp.recorded')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={form.act}
            input={{
              experiment_id: experiment.id,
              verdict: verdictVal,
              words: wordsVal.trim(),
              figures_until: untilVal.trim(),
              ...(fileId.trim() === '' ? {} : { file_id: fileId.trim() }),
              ...(currentArm !== undefined ? { current: currentArm } : {}),
              ...(variantArm !== undefined ? { variant: variantArm } : {}),
              ...(hasDiffLow && hasDiffHigh && !diffInvalid
                ? { difference_percent: { low: lowNum, high: highNum } }
                : {}),
            }}
            label={t('productStores.action.record')}
            kind="ink"
            disabled={wordsVal.trim() === '' || untilVal.trim() === '' || anyArmInvalid || diffInvalid}
            anchor="record-submit"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function EditReplyDialog({ review, onClose }: { review: StoreReview; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const draftId = review.reply.draft?.id ?? null;
  const fullDraft = useRead('draft.get', draftId !== null ? { draft_id: draftId } : null, {
    events: ['draft.*'],
  });
  const serverBody =
    fullDraft.state === 'ready'
      ? (fullDraft.data.versions.at(-1)?.body ?? '')
      : (review.reply.draft?.text ?? '');

  const form = useForm('draft.save', {
    initial: {
      ...(draftId !== null ? { draft_id: draftId } : {}),
      body: review.reply.draft?.text ?? '',
    },
    source: {
      body: serverBody,
    },
    refresh: ['store.review_list', 'draft.get'],
    onDone: onClose,
  });

  const body = form.field('body');
  const bodyVal = body.value ?? '';

  return (
    <Modal
      open
      title={t('productStores.reviews.edit_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote changed={form.changed} labels={{ body: t('productStores.reviews.edit_body') }} />
        <Field label={t('productStores.reviews.edit_body')} error={body.error}>
          <Textarea value={bodyVal} onChange={body.onChange} rows={5} anchor="reply-body" />
        </Field>
        <ActAnswer
          act={form.act}
          label={t('productStores.action.save')}
          done={t('productStores.reviews.edit_saved')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={form.act}
            input={{
              ...(draftId !== null ? { draft_id: draftId } : {}),
              body: bodyVal,
            }}
            label={t('productStores.action.save')}
            kind="ink"
            disabled={bodyVal.trim() === ''}
            anchor="reply-save"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function ProposeStoreStandingDialog({
  productId,
  stores,
  defaultStore,
  onClose,
}: {
  productId: string;
  stores: readonly string[];
  defaultStore: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  const storeLabel = useStoreLabel();
  const go = useGo();
  useHold('dialog', true);
  const [kind, setKind] = useState<'review_reply' | 'listing_change'>('review_reply');
  const [store, setStore] = useState(defaultStore);
  const [fromStar, setFromStar] = useState('4');
  const [toStar, setToStar] = useState('5');
  const [fields, setFields] = useState('short_description');
  const [perDay, setPerDay] = useState('5');
  const [budgetCents, setBudgetCents] = useState('200');

  const form = useForm('standing.propose', {
    initial: {
      product_id: productId,
      kind: 'review_reply',
      route: 'api',
      scope: {
        listing: { store: defaultStore, product_source_id: null },
        star_range: { from: 4, to: 5 },
      },
      caps: { per_day: 5 },
      budget_cents: 200,
      reason: '',
    },
    refresh: ['standing.list'],
    thenGo: (res) => {
      onClose();
      go('StandingApprovalDetail', { standing: res.standing_approval.id });
    },
  });

  const reason = form.field('reason');
  const reasonVal = reason.value ?? '';

  const fromNum = Number(fromStar);
  const toNum = Number(toStar);
  const starInvalid =
    kind === 'review_reply' &&
    (fromStar.trim() === '' ||
      toStar.trim() === '' ||
      !Number.isInteger(fromNum) ||
      !Number.isInteger(toNum) ||
      fromNum < 1 ||
      fromNum > 5 ||
      toNum < 1 ||
      toNum > 5 ||
      fromNum > toNum);

  const parsedFields = fields
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  const fieldsInvalid = kind === 'listing_change' && parsedFields.length === 0;

  const perDayNum = Number(perDay);
  const perDayInvalid = perDay.trim() === '' || !Number.isInteger(perDayNum) || perDayNum < 1;

  const budgetNum = Number(budgetCents);
  const budgetInvalid = budgetCents.trim() === '' || !Number.isInteger(budgetNum) || budgetNum < 0;

  const scopeFor = (
    nextKind: 'review_reply' | 'listing_change',
    nextStore: string,
    nextFrom: number,
    nextTo: number,
    nextFields: readonly string[],
  ) =>
    nextKind === 'review_reply'
      ? {
          listing: { store: nextStore, product_source_id: null },
          star_range: { from: nextFrom, to: nextTo },
        }
      : {
          listing: { store: nextStore, product_source_id: null },
          fields: [...nextFields],
        };

  return (
    <Modal
      open
      title={t('productStores.propose.title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productStores.propose.kind')}>
          <Select
            value={kind}
            onChange={(next) => {
              const nextKind = next as typeof kind;
              setKind(nextKind);
              form.set({
                kind: nextKind,
                scope: scopeFor(nextKind, store, fromNum, toNum, parsedFields),
              });
            }}
            options={[
              { value: 'review_reply', label: t('productStores.standing_kind.review_reply') },
              { value: 'listing_change', label: t('productStores.standing_kind.listing_change') },
            ]}
            closeLabel={t('productStores.action.close')}
            anchor="store-propose-kind"
          />
        </Field>
        <Field label={t('productStores.propose.store')}>
          <Select
            value={store}
            onChange={(nextStore) => {
              setStore(nextStore);
              form.set({ scope: scopeFor(kind, nextStore, fromNum, toNum, parsedFields) });
            }}
            options={storeOptionsOf(stores, storeLabel)}
            closeLabel={t('productStores.action.close')}
            anchor="store-propose-store"
          />
        </Field>
        {kind === 'review_reply' ? (
          <Row gap={12}>
            <Field
              label={t('productStores.propose.from_star')}
              error={starInvalid ? t('productStores.propose.error_star_range') : undefined}
            >
              <Input
                value={fromStar}
                onChange={(next) => {
                  setFromStar(next);
                  const n = Number(next);
                  if (Number.isInteger(n) && n >= 1 && n <= 5) {
                    form.set({ scope: scopeFor(kind, store, n, toNum, parsedFields) });
                  }
                }}
                anchor="store-propose-from"
              />
            </Field>
            <Field label={t('productStores.propose.to_star')}>
              <Input
                value={toStar}
                onChange={(next) => {
                  setToStar(next);
                  const n = Number(next);
                  if (Number.isInteger(n) && n >= 1 && n <= 5) {
                    form.set({ scope: scopeFor(kind, store, fromNum, n, parsedFields) });
                  }
                }}
                anchor="store-propose-to"
              />
            </Field>
          </Row>
        ) : (
          <Field
            label={t('productStores.propose.fields')}
            error={fieldsInvalid ? t('productStores.propose.error_fields') : undefined}
          >
            <Input
              value={fields}
              onChange={(next) => {
                setFields(next);
                const list = next
                  .split(',')
                  .map((s) => s.trim())
                  .filter((s) => s !== '');
                form.set({ scope: scopeFor(kind, store, fromNum, toNum, list) });
              }}
              anchor="store-propose-fields"
            />
          </Field>
        )}
        <Field
          label={t('productStores.propose.per_day')}
          error={perDayInvalid ? t('productStores.propose.error_per_day') : undefined}
        >
          <Input
            value={perDay}
            onChange={(next) => {
              setPerDay(next);
              const n = Number(next);
              if (Number.isInteger(n) && n >= 1) form.set({ caps: { per_day: n } });
            }}
            anchor="store-propose-per-day"
          />
        </Field>
        <Field
          label={t('productStores.propose.budget')}
          error={budgetInvalid ? t('productStores.propose.error_budget') : undefined}
        >
          <Input
            value={budgetCents}
            onChange={(next) => {
              setBudgetCents(next);
              const n = Number(next);
              if (Number.isInteger(n) && n >= 0) form.set({ budget_cents: n });
            }}
            anchor="store-propose-budget"
          />
        </Field>
        <Field label={t('productStores.propose.reason')} error={reason.error}>
          <Textarea value={reasonVal} onChange={reason.onChange} rows={3} anchor="store-propose-reason" />
        </Field>
        <ActAnswer
          act={form.act}
          label={t('productStores.action.propose_standing')}
          done={t('productStores.propose.sent')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            form={form}
            label={t('productStores.action.propose_standing')}
            kind="ink"
            disabled={
              reasonVal.trim().length < 3 || starInvalid || fieldsInvalid || perDayInvalid || budgetInvalid
            }
            anchor="store-propose-submit"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}
