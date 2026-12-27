/** Dialogs and helpers for ProductStores. Chapter 18a section 10.6, settled in §14 rows 31 & 39. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { type Product, useProducts } from '@superseo/screens/shell';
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

const { useRead, useAct } = screenHooks('ProductStores');

export type StoreExperiment = DataOf<'main', 'store.experiment_list'>['items'][number];
export type StoreReview = DataOf<'main', 'store.review_list'>['items'][number];
export type StandingRow = DataOf<'main', 'standing.list'>['items'][number];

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
  const products = useProducts();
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
  useHold('dialog', true);
  const history = useRead(
    'store.listing_history',
    { product_id: productId, store, limit: 20 },
    { events: ['round.*'] },
  );
  return (
    <Modal
      open
      title={t('productStores.listings.history_title', { store })}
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

export function AddTermDialog({
  productId,
  defaultStore,
  onClose,
}: {
  productId: string;
  defaultStore: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [store, setStore] = useState(defaultStore);
  const [text, setText] = useState('');
  const [country, setCountry] = useState('us');
  const save = useAct('store.keyword_save', {
    refresh: ['store.keyword_list'],
    onDone: onClose,
  });

  return (
    <Modal
      open
      title={t('productStores.terms.add_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productStores.filter.store')}>
          <Select
            value={store}
            onChange={setStore}
            options={[
              { value: 'app_store', label: t('productStores.filter.app_store') },
              { value: 'google_play', label: t('productStores.filter.google_play') },
            ]}
            closeLabel={t('productStores.action.close')}
            anchor="term-store"
          />
        </Field>
        <Field label={t('productStores.terms.add_text')}>
          <Input value={text} onChange={setText} anchor="term-text" />
        </Field>
        <Field label={t('productStores.terms.add_country')}>
          <Input value={country} onChange={setCountry} maxLength={2} anchor="term-country" />
        </Field>
        <ActAnswer act={save} label={t('productStores.action.save')} done={t('productStores.terms.saved')} />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={save}
            input={{
              product_id: productId,
              action: 'add',
              store,
              text: text.trim(),
              country: country.trim().toLowerCase() || 'us',
            }}
            label={t('productStores.action.save')}
            kind="ink"
            disabled={text.trim() === ''}
            anchor="term-save"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function PlanExperimentDialog({
  productId,
  defaultStore,
  onClose,
}: {
  productId: string;
  defaultStore: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [store, setStore] = useState(defaultStore);
  const [element, setElement] = useState<'description' | 'screenshots' | 'icon' | 'video'>('description');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [share, setShare] = useState('50');
  const [size, setSize] = useState('');
  const [confidence, setConfidence] = useState('90');

  const save = useAct('store.experiment_save', {
    refresh: ['store.experiment_list'],
    onDone: onClose,
  });

  return (
    <Modal
      open
      title={t('productStores.exp.save_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productStores.filter.store')}>
          <Select
            value={store}
            onChange={setStore}
            options={[
              { value: 'app_store', label: t('productStores.filter.app_store') },
              { value: 'google_play', label: t('productStores.filter.google_play') },
            ]}
            closeLabel={t('productStores.action.close')}
            anchor="exp-store"
          />
        </Field>
        <Field label={t('productStores.exp.element')}>
          <Select
            value={element}
            onChange={(next) => setElement(next as typeof element)}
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
        <Field label={t('productStores.exp.name')}>
          <Input value={name} onChange={setName} anchor="exp-name" />
        </Field>
        {element === 'description' ? (
          <Field label={t('productStores.exp.text')}>
            <Textarea value={text} onChange={setText} rows={3} anchor="exp-text" />
          </Field>
        ) : null}
        <Field label={t('productStores.exp.share')}>
          <Input value={share} onChange={setShare} anchor="exp-share" />
        </Field>
        <Field label={t('productStores.exp.size')}>
          <Input value={size} onChange={setSize} anchor="exp-size" />
        </Field>
        {store === 'google_play' ? (
          <Field label={t('productStores.exp.confidence')}>
            <Input value={confidence} onChange={setConfidence} anchor="exp-confidence" />
          </Field>
        ) : null}
        <ActAnswer act={save} label={t('productStores.action.save')} done={t('productStores.exp.saved')} />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={save}
            input={{
              product_id: productId,
              store,
              element,
              variant: {
                name: name.trim(),
                ...(element === 'description' && text.trim() !== '' ? { text: text.trim() } : {}),
              },
              share_percent: Math.min(100, Math.max(1, Number(share) || 50)),
              size_that_matters: size.trim(),
              ...(store === 'google_play' && Number(confidence) > 0
                ? { confidence_level: Number(confidence) }
                : {}),
            }}
            label={t('productStores.action.save')}
            kind="ink"
            disabled={name.trim() === '' || size.trim() === ''}
            anchor="exp-save"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function RecordExperimentDialog({
  experiment,
  onClose,
}: {
  experiment: StoreExperiment;
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [verdict, setVerdict] = useState<'better' | 'worse' | 'none'>('better');
  const [words, setWords] = useState('');
  const [until, setUntil] = useState(experiment.read_after ?? '');
  const record = useAct('store.experiment_record', {
    refresh: ['store.experiment_list', 'store.experiment_get'],
    onDone: onClose,
  });

  return (
    <Modal
      open
      title={t('productStores.exp.record_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productStores.exp.verdict')}>
          <Select
            value={verdict}
            onChange={(next) => setVerdict(next as typeof verdict)}
            options={[
              { value: 'better', label: t('productStores.verdict.better') },
              { value: 'worse', label: t('productStores.verdict.worse') },
              { value: 'none', label: t('productStores.verdict.none') },
            ]}
            closeLabel={t('productStores.action.close')}
            anchor="record-verdict"
          />
        </Field>
        <Field label={t('productStores.exp.words')}>
          <Textarea value={words} onChange={setWords} rows={3} anchor="record-words" />
        </Field>
        <Field label={t('productStores.exp.figures_until')}>
          <Input value={until} onChange={setUntil} anchor="record-until" />
        </Field>
        <ActAnswer
          act={record}
          label={t('productStores.action.record')}
          done={t('productStores.exp.recorded')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={record}
            input={{
              experiment_id: experiment.id,
              verdict,
              words: words.trim(),
              figures_until: until.trim(),
            }}
            label={t('productStores.action.record')}
            kind="ink"
            disabled={words.trim() === '' || until.trim() === ''}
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
  const [body, setBody] = useState(review.reply.draft?.text ?? '');
  const save = useAct('draft.save', {
    refresh: ['store.review_list', 'draft.get'],
    onDone: onClose,
  });

  const currentText =
    body !== '' ? body : fullDraft.state === 'ready' ? (fullDraft.data.versions.at(-1)?.body ?? '') : '';

  return (
    <Modal
      open
      title={t('productStores.reviews.edit_title')}
      closeLabel={t('productStores.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productStores.reviews.edit_body')}>
          <Textarea value={currentText} onChange={setBody} rows={5} anchor="reply-body" />
        </Field>
        <ActAnswer
          act={save}
          label={t('productStores.action.save')}
          done={t('productStores.reviews.edit_saved')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={save}
            input={{
              ...(draftId !== null ? { draft_id: draftId } : {}),
              body: currentText,
            }}
            label={t('productStores.action.save')}
            kind="ink"
            disabled={currentText.trim() === ''}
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
  defaultStore,
  onClose,
}: {
  productId: string;
  defaultStore: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [kind, setKind] = useState<'review_reply' | 'listing_change'>('review_reply');
  const [store, setStore] = useState(defaultStore);
  const [fromStar, setFromStar] = useState('4');
  const [toStar, setToStar] = useState('5');
  const [fields, setFields] = useState('short_description');
  const [perDay, setPerDay] = useState('5');
  const [budgetCents, setBudgetCents] = useState('200');
  const [reason, setReason] = useState('');

  const propose = useAct('standing.propose', {
    refresh: ['standing.list'],
    onDone: onClose,
  });

  const scope =
    kind === 'review_reply'
      ? {
          listing: { store, product_source_id: null },
          star_range: { from: Number(fromStar) || 4, to: Number(toStar) || 5 },
        }
      : {
          listing: { store, product_source_id: null },
          fields: fields
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s !== ''),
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
            onChange={(next) => setKind(next as typeof kind)}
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
            onChange={setStore}
            options={[
              { value: 'google_play', label: t('productStores.filter.google_play') },
              { value: 'app_store', label: t('productStores.filter.app_store') },
            ]}
            closeLabel={t('productStores.action.close')}
            anchor="store-propose-store"
          />
        </Field>
        {kind === 'review_reply' ? (
          <Row gap={12}>
            <Field label={t('productStores.propose.from_star')}>
              <Input value={fromStar} onChange={setFromStar} anchor="store-propose-from" />
            </Field>
            <Field label={t('productStores.propose.to_star')}>
              <Input value={toStar} onChange={setToStar} anchor="store-propose-to" />
            </Field>
          </Row>
        ) : (
          <Field label={t('productStores.propose.fields')}>
            <Input value={fields} onChange={setFields} anchor="store-propose-fields" />
          </Field>
        )}
        <Field label={t('productStores.propose.per_day')}>
          <Input value={perDay} onChange={setPerDay} anchor="store-propose-per-day" />
        </Field>
        <Field label={t('productStores.propose.budget')}>
          <Input value={budgetCents} onChange={setBudgetCents} anchor="store-propose-budget" />
        </Field>
        <Field label={t('productStores.propose.reason')}>
          <Textarea value={reason} onChange={setReason} rows={3} anchor="store-propose-reason" />
        </Field>
        <ActAnswer
          act={propose}
          label={t('productStores.action.propose_standing')}
          done={t('productStores.propose.sent')}
        />
        <Row justify="end" gap={8}>
          <Button label={t('productStores.action.close')} kind="ghost" onPress={onClose} />
          <ActButton
            act={propose}
            input={{
              product_id: productId,
              kind,
              route: 'api',
              scope,
              caps: { per_day: Math.max(1, Number(perDay) || 1) },
              budget_cents: Math.max(0, Number(budgetCents) || 0),
              reason: reason.trim(),
            }}
            label={t('productStores.action.propose_standing')}
            kind="ink"
            disabled={reason.trim().length < 3}
            anchor="store-propose-submit"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}
