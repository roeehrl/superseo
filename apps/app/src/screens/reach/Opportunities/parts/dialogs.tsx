/** Dialogs to add a conversation manually and edit listening terms or run a live search. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Checkbox,
  Chip,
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
import { healthWords } from './types.ts';

const { useRead, useAct, useForm } = screenHooks('Opportunities');

export function AddOpportunityDialog({
  products,
  defaultProductId,
  onClose,
  onAdded,
}: {
  products: readonly Product[];
  defaultProductId: string | undefined;
  onClose: () => void;
  onAdded: (id: string) => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const initialProduct = defaultProductId ?? products[0]?.id ?? '';
  const form = useForm('venue.opportunity_add', {
    initial: { product_id: initialProduct, url: '', title: '', text: '' },
    refresh: ['venue.opportunity_list'],
    onDone: (data) => {
      onAdded(data.id);
      onClose();
    },
  });

  const url = form.field('url');
  const title = form.field('title');
  const text = form.field('text');
  const productId = form.field('product_id');
  const urlVal = url.value ?? '';
  const titleVal = title.value ?? '';
  const textVal = text.value ?? '';
  const productVal = productId.value ?? '';

  const input = {
    product_id: productVal,
    url: urlVal.trim(),
    ...(titleVal.trim() === '' ? {} : { title: titleVal.trim() }),
    ...(textVal.trim() === '' ? {} : { text: textVal.trim() }),
  };

  return (
    <Modal
      open
      title={t('opportunities.add.title')}
      closeLabel={t('opportunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('opportunities.add.about')}
        </Text>
        <Field label={t('opportunities.add.product')} error={productId.error}>
          <Select
            value={productVal}
            onChange={(next) => productId.onChange(next)}
            options={products.map((item) => ({ value: item.id, label: item.name }))}
            closeLabel={t('opportunities.action.close')}
            anchor="add-product"
          />
        </Field>
        <Field label={t('opportunities.add.url')} error={url.error}>
          <Input
            value={urlVal}
            onChange={url.onChange}
            placeholder={t('opportunities.add.url_placeholder')}
            anchor="add-url"
          />
        </Field>
        <Field label={t('opportunities.add.title_field')} error={title.error}>
          <Input value={titleVal} onChange={title.onChange} anchor="add-title" />
        </Field>
        <Field label={t('opportunities.add.text_field')} error={text.error}>
          <Textarea value={textVal} onChange={text.onChange} rows={4} anchor="add-text" />
        </Field>
        <ActAnswer act={form.act} label={t('opportunities.add.submit')} done={t('opportunities.add.done')} />
        <Row justify="end" gap={8}>
          <Button
            label={t('opportunities.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="add-cancel"
          />
          <ActButton
            act={form.act}
            input={input}
            label={t('opportunities.add.submit')}
            kind="ink"
            anchor="add-submit"
            disabled={productVal === '' || urlVal.trim() === ''}
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

interface QueryDraft {
  query: string;
  language: string;
  state: 'active' | 'paused';
}

export function ListeningTermsDialog({
  products,
  venues,
  defaultProductId,
  defaultVenueId,
  onClose,
}: {
  products: readonly Product[];
  venues: readonly { id: string; name: string }[];
  defaultProductId: string | undefined;
  defaultVenueId: string | undefined;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  useHold('dialog', true);
  const [productId, setProductId] = useState(defaultProductId ?? products[0]?.id ?? '');
  const [venueId, setVenueId] = useState(defaultVenueId ?? venues[0]?.id ?? '');
  const [newQuery, setNewQuery] = useState('');
  const [newLang, setNewLang] = useState('en');
  const [edited, setEdited] = useState<QueryDraft[] | null>(null);
  const [searchText, setSearchText] = useState('');

  const listen = useRead(
    'venue.listen_get',
    productId !== '' && venueId !== '' ? { product_id: productId, venue_id: venueId } : null,
    { events: ['venue.*', 'connection.*'] },
  );
  const save = useAct('venue.listen_set', {
    refresh: ['venue.listen_get', 'venue.opportunity_list'],
    onDone: () => setEdited(null),
  });
  const search = useAct('venue.search');

  const currentQueries: QueryDraft[] =
    edited ??
    (listen.state === 'ready'
      ? listen.data.queries.map((q) => ({ query: q.query, language: q.language, state: q.state }))
      : []);

  const addTerm = () => {
    const trimmed = newQuery.trim();
    if (trimmed.length < 2) return;
    setEdited([
      ...currentQueries,
      { query: trimmed, language: newLang.trim().toLowerCase() || 'en', state: 'active' },
    ]);
    setNewQuery('');
  };

  return (
    <Modal
      open
      title={t('opportunities.terms.title')}
      closeLabel={t('opportunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={16}>
        <Text size="small" tone="dim">
          {t('opportunities.terms.about')}
        </Text>
        <Row wrap gap={12}>
          <Field label={t('opportunities.terms.product')}>
            <Select
              value={productId}
              onChange={(next) => {
                setProductId(next);
                setEdited(null);
              }}
              options={products.map((item) => ({ value: item.id, label: item.name }))}
              closeLabel={t('opportunities.action.close')}
              anchor="terms-product"
            />
          </Field>
          {venues.length > 0 ? (
            <Field label={t('opportunities.terms.venue')}>
              <Select
                value={venueId}
                onChange={(next) => {
                  setVenueId(next);
                  setEdited(null);
                }}
                options={venues.map((item) => ({ value: item.id, label: item.name }))}
                closeLabel={t('opportunities.action.close')}
                anchor="terms-venue"
              />
            </Field>
          ) : null}
        </Row>

        {productId !== '' && venueId !== '' ? (
          <Reading read={listen}>
            {(data) => (
              <Stack gap={12}>
                {data.paid_reads !== null ? (
                  <Note
                    state={data.paid_reads.is_spent ? 'watch' : 'plain'}
                    icon="wallet"
                    title={t('opportunities.terms.paid_reads', {
                      month: data.paid_reads.month,
                      cost: format.money(data.paid_reads.cost_micros),
                      budget:
                        data.paid_reads.budget_micros === null
                          ? '–'
                          : format.money(data.paid_reads.budget_micros),
                    })}
                    anchor="terms-paid-reads"
                  >
                    {data.paid_reads.is_spent
                      ? t('opportunities.terms.paid_spent', {
                          at: format.dateTime(data.paid_reads.starts_again_at),
                        })
                      : null}
                  </Note>
                ) : null}

                <Stack gap={6}>
                  <Text size="small" weight={600}>
                    {t('opportunities.terms.sources')}
                  </Text>
                  {data.sources.length === 0 ? (
                    <Text size="small" tone="dim">
                      {t('opportunities.terms.no_sources')}
                    </Text>
                  ) : (
                    data.sources.map((src) => (
                      <Row key={`${src.provider}-${src.kind}`} wrap gap={8}>
                        <Text size="small" weight={600}>
                          {src.name}
                        </Text>
                        <Chip state={src.state === 'healthy' ? 'fair' : 'watch'}>{src.state}</Chip>
                        {src.last_ok_at !== null ? (
                          <Text size="small" tone="dim">
                            {format.dateTime(src.last_ok_at)}
                          </Text>
                        ) : null}
                      </Row>
                    ))
                  )}
                </Stack>

                <Stack gap={6}>
                  <Text size="small" weight={600}>
                    {t('opportunities.terms.queries')}
                  </Text>
                  {currentQueries.length === 0 ? (
                    <Text size="small" tone="dim">
                      {t('opportunities.terms.empty')}
                    </Text>
                  ) : (
                    currentQueries.map((item, idx) => {
                      const stored = data.queries[idx];
                      return (
                        <Row key={`${item.query}-${idx}`} wrap gap={8}>
                          <Text size="small" face="mono">
                            {item.query}
                          </Text>
                          <Chip state="plain">{item.language}</Chip>
                          {stored !== undefined ? (
                            <Chip state={stored.health === 'healthy' ? 'fair' : 'watch'}>
                              {t(healthWords[stored.health])}
                            </Chip>
                          ) : null}
                          <Checkbox
                            label={t('opportunities.terms.query_state')}
                            checked={item.state === 'active'}
                            onChange={(checked) =>
                              setEdited(
                                currentQueries.map((q, i) =>
                                  i === idx ? { ...q, state: checked ? 'active' : 'paused' } : q,
                                ),
                              )
                            }
                            anchor={`terms-active-${idx}`}
                          />
                          <Button
                            label={t('opportunities.action.remove_term')}
                            size="small"
                            kind="ghost"
                            onPress={() => setEdited(currentQueries.filter((_, i) => i !== idx))}
                            anchor={`terms-remove-${idx}`}
                          />
                        </Row>
                      );
                    })
                  )}
                  <Row wrap gap={8} align="end">
                    <Field label={t('opportunities.terms.query_field')}>
                      <Input
                        value={newQuery}
                        onChange={setNewQuery}
                        placeholder={t('opportunities.terms.query_placeholder')}
                        anchor="terms-new-query"
                      />
                    </Field>
                    <Field label={t('opportunities.terms.language')}>
                      <Input value={newLang} onChange={setNewLang} maxLength={2} anchor="terms-new-lang" />
                    </Field>
                    <Button
                      label={t('opportunities.action.add_term')}
                      size="small"
                      onPress={addTerm}
                      disabled={newQuery.trim().length < 2}
                      anchor="terms-add-btn"
                    />
                  </Row>
                </Stack>

                <ActAnswer
                  act={save}
                  label={t('opportunities.action.save_terms')}
                  done={t('opportunities.terms.saved')}
                />
                <Row justify="end" gap={8}>
                  <ActButton
                    act={save}
                    input={{ product_id: productId, venue_id: venueId, queries: currentQueries }}
                    label={t('opportunities.action.save_terms')}
                    kind="ink"
                    anchor="terms-save"
                    elsewhere
                  />
                </Row>

                <Stack gap={8}>
                  <Text size="small" weight={600}>
                    {t('opportunities.terms.search_title')}
                  </Text>
                  <Row wrap gap={8} align="end">
                    <Field label={t('opportunities.terms.search_query')}>
                      <Input value={searchText} onChange={setSearchText} anchor="terms-search-input" />
                    </Field>
                    <ActButton
                      act={search}
                      input={{ venue_id: venueId, query: searchText.trim(), limit: 10 }}
                      label={t('opportunities.action.search')}
                      disabled={searchText.trim().length < 2}
                      anchor="terms-search-btn"
                    />
                  </Row>
                  {search.now.state === 'ok' ? (
                    <Stack gap={6}>
                      {search.now.data.results.length === 0 ? (
                        <Text size="small" tone="dim">
                          {t('opportunities.terms.search_empty')}
                        </Text>
                      ) : (
                        search.now.data.results.map((res) => (
                          <Row key={res.url} wrap gap={8}>
                            <Text size="small" face="mono">
                              {`#${res.position}`}
                            </Text>
                            <Text size="small" face="mono">
                              {res.url}
                            </Text>
                            <Chip state="plain">{res.kind}</Chip>
                          </Row>
                        ))
                      )}
                      {search.now.data.has_more ? (
                        <Text size="small" tone="dim">
                          {t('opportunities.terms.search_more')}
                        </Text>
                      ) : null}
                    </Stack>
                  ) : null}
                </Stack>
              </Stack>
            )}
          </Reading>
        ) : null}
      </Stack>
    </Modal>
  );
}
